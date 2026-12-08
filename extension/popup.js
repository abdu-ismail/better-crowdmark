'use strict';

const { defaults, studyRoute } = CBFCommon;
const appearance = CBFAppearance.create(document, { popup: true });
const $ = selector => document.querySelector(selector);
const inputs = [...document.querySelectorAll('[data-setting]')];
const actionStatus = $('#status');
const syncStatus = $('#cache-status');
const lastSync = $('#last-sync');
const refreshButton = $('#cache-refresh');
const toolsButton = $('#open-tools');
const pageActions = [...document.querySelectorAll('[data-action]')];
const connection = $('#connection');
const titles = { index: 'Courses', course: 'Course', assessment: 'Assignment' };
const labels = { index: 'Open saved activity', course: 'Open course tools', assessment: 'Open question history' };
let tab, route;
let dataRequest = 0;
let preferenceRequest = 0;
$('#version').textContent = 'v' + chrome.runtime.getManifest().version;

function isCrowdmark(url) {
  try { return new URL(url).origin === 'https://app.crowdmark.com'; }
  catch { return false; }
}

function showConnection(text, state) {
  connection.textContent = text;
  connection.dataset.state = state;
}

function askPage(target, message) {
  return chrome.tabs.sendMessage(target.id, message, { frameId: 0 }).catch(() => null);
}

function notify(message, tone = 'neutral') {
  actionStatus.dataset.tone = tone;
  actionStatus.textContent = message;
}

async function send(message) {
  try {
    return await chrome.runtime.sendMessage(message) || { ok: false };
  } catch {
    return { ok: false, error: 'BetterCrowdmark could not connect. Reload the extension and try again.' };
  }
}

async function loadData(refresh = false) {
  const request = ++dataRequest;
  refreshButton.disabled = true;
  try {
    const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (request !== dataRequest) return;
    const changed = active?.id !== tab?.id || active?.url !== tab?.url;
    if (changed) {
      lastSync.hidden = true;
      $('#page-name').hidden = true;
      toolsButton.hidden = true;
      for (const button of pageActions) button.hidden = true;
    }
    tab = active;
    route = studyRoute(tab?.url);
    refreshButton.hidden = !route;
    $('#current-page').textContent = titles[route?.type] || (isCrowdmark(tab?.url) ? 'Crowdmark page' : 'Current tab');
    if (!isCrowdmark(tab?.url)) {
      showConnection('Crowdmark not open', 'offline');
      syncStatus.textContent = 'Open a Crowdmark student page to use page tools.';
      return;
    }
    if (changed) showConnection('Checking Crowdmark…', 'pending');
    if (route) toolsButton.textContent = labels[route.type];
    syncStatus.textContent = refresh ? 'Reading the current Crowdmark page…' : 'Checking local data…';
    const [result, tools, page] = await Promise.all([
      route ? send({ type: refresh ? 'CBF_CACHE_REFRESH' : 'CBF_CACHE_STATUS' }) : null,
      route ? askPage(tab, { type: 'CBF_STUDY_READY', url: route.url }) : null,
      askPage(tab, { type: 'CBF_POPUP_PAGE', url: tab.url })
    ]);
    if (request !== dataRequest) return;
    $('#current-page').textContent = page?.graded ? 'Graded assignment' : titles[route?.type] || 'Crowdmark page';
    const name = $('#page-name');
    name.textContent = page?.name || '';
    name.hidden = !name.textContent;
    toolsButton.hidden = !tools?.ok;
    for (const button of pageActions) button.hidden = !page?.actions?.includes(button.dataset.action);
    if (!page?.ok) showConnection('Page controls unavailable', 'error');
    else if (page.signedIn) showConnection('Connected to Crowdmark', 'connected');
    else showConnection('Crowdmark open · account unavailable', 'offline');
    if (!route) {
      syncStatus.textContent = 'Sync is available on student course and assignment pages.';
      return;
    }
    if (!result.ok) syncStatus.textContent = result.error || 'Saved data is unavailable for this page.';
    else {
      lastSync.hidden = !result.lastSync;
      if (result.lastSync) lastSync.textContent = 'Last synced ' + new Date(result.lastSync).toLocaleString();
      if (refresh) syncStatus.textContent = result.updated
        ? `Updated ${result.updated} of ${result.checked} records.` : 'Page checked. Saved data is up to date.';
      else if (result.syncState?.phase === 'reading') syncStatus.textContent = 'Reading visible Crowdmark data…';
      else if (result.syncState?.phase === 'saving') syncStatus.textContent = 'Saving changes locally…';
      else if (result.syncState?.phase === 'error') {
        syncStatus.textContent = result.syncState.error || 'Automatic sync failed. Try Sync current page.';
      } else syncStatus.textContent = result.lastSync ? 'Automatic sync is active.' : 'Waiting for Crowdmark to render student data.';
    }
  } catch {
    if (request === dataRequest) syncStatus.textContent = 'BetterCrowdmark could not check the current tab.';
  } finally {
    if (request === dataRequest) refreshButton.disabled = false;
  }
}

async function loadSettings() {
  const request = ++preferenceRequest;
  try {
    const { settings } = await chrome.storage.local.get('settings');
    if (request !== preferenceRequest) return;
    const values = { ...defaults, ...settings };
    appearance.update(values);
    for (const input of inputs) {
      const value = values[input.dataset.setting];
      if (input.type === 'checkbox') input.checked = value;
      else input.value = value;
    }
    updateRanges();
  } catch {
    notify('Could not load settings. Reload the extension and try again.', 'error');
  }
}

function updateRanges() {
  for (const input of inputs.filter(control => control.type === 'range')) {
    const width = input.dataset.setting === 'annotationWidth';
    const scale = input.dataset.setting === 'textScale';
    $(width ? '#width-value' : scale ? '#text-scale-value' : '#size-value').value = input.value + (width || scale ? '%' : ' px');
    input.setAttribute('aria-valuetext', input.value + (width || scale ? ' percent' : ' pixels'));
  }
}

for (const input of inputs) {
  input.addEventListener('input', updateRanges);
  input.addEventListener('change', async () => {
    const result = await send({ type: 'CBF_CACHE_PREF', key: input.dataset.setting,
      value: input.type === 'checkbox' ? input.checked : input.tagName === 'SELECT' ? input.value : Number(input.value) });
    notify(result.ok ? '' : result.error || 'Could not save the setting.', result.ok ? 'success' : 'error');
    if (!result.ok) await loadSettings();
    else if (input.type === 'checkbox' && !refreshButton.disabled) loadData();
  });
}

$('#reset').onclick = async event => {
  const button = event.currentTarget;
  button.disabled = true;
  const result = await send({ type: 'CBF_CACHE_RESET_PREFS' });
  button.disabled = false;
  notify(result.ok ? 'Settings reset.' : result.error || 'Could not reset the settings.', result.ok ? 'success' : 'error');
  await loadSettings();
};

$('#cache-clear').onclick = async event => {
  if (!confirm('Clear BetterCrowdmark data for all students in this browser profile?')) return;
  const button = event.currentTarget;
  button.disabled = true;
  const result = await send({ type: 'CBF_CACHE_CLEAR' });
  button.disabled = false;
  notify(result.ok ? 'Local data cleared.' : result.error || 'Could not clear local data.', result.ok ? 'success' : 'error');
  if (result.ok && route) await chrome.tabs.sendMessage(tab.id, { type: 'CBF_STUDY_CLOSE' }, { frameId: 0 }).catch(() => {});
  await Promise.all([loadSettings(), loadData()]);
};

async function openPageAction(button, message) {
  if (!tab) return;
  button.disabled = true;
  const result = await askPage(tab, message);
  if (result?.ok) window.close();
  else {
    button.disabled = false;
    notify('This action is unavailable on the current Crowdmark page.', 'error');
  }
}

toolsButton.onclick = () => {
  if (route) openPageAction(toolsButton, { type: 'CBF_STUDY_OPEN', url: route.url });
};
for (const button of pageActions) button.onclick = () => {
  if (tab) openPageAction(button, { type: 'CBF_POPUP_PAGE', url: tab.url, action: button.dataset.action });
};
$('.cbf-settings-link').onclick = event => {
  event.preventDefault();
  $('#settings').open = true;
  $('#settings summary').focus();
};

refreshButton.onclick = () => loadData(true);
chrome.runtime.onMessage.addListener((message, sender) => {
  if (sender.id !== chrome.runtime.id || sender.tab || message?.tabId !== tab?.id) return;
  if (message.type === 'CBF_SYNC_SAVING' && refreshButton.disabled) syncStatus.textContent = 'Saving visible changes locally…';
  if (message.type === 'CBF_CACHE_UPDATED' && !refreshButton.disabled) loadData();
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.settings) loadSettings();
});

loadSettings();
loadData();
