const { defaults, assessmentURL } = CBFCommon;
const $ = selector => document.querySelector(selector);
const inputs = [...document.querySelectorAll('[data-setting]')];
const status = $('#status');
const cacheStatus = $('#cache-status');
const results = $('#cache-results');
const send = message => chrome.runtime.sendMessage(message).catch(() => null);

function link(url, name) {
  const a = document.createElement('a');
  a.href = url;
  a.textContent = name;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}

async function refresh() {
  const { settings } = await chrome.storage.local.get('settings');
  const values = { ...defaults, ...settings };
  for (const input of inputs) {
    const value = values[input.dataset.setting];
    if (input.type === 'checkbox') input.checked = value;
    else input.value = value;
  }
  $('#width-value').value = values.annotationWidth + '%';
  $('#size-value').value = values.fontSize + ' px';
  const saved = await send({ type: 'CBF_CACHE_SAVED', action: 'read' });
  const box = $('#bookmarks');
  box.replaceChildren();
  for (const [url, title] of Object.entries(saved?.bookmarks || {})) {
    const canonical = assessmentURL(url);
    if (!canonical) continue;
    const row = document.createElement('div');
    row.className = 'bookmark';
    const button = document.createElement('button');
    button.textContent = 'Remove';
    button.onclick = async () => {
      await send({ type: 'CBF_CACHE_SAVED', action: 'remove', url: canonical });
      await refresh();
    };
    row.append(link(canonical, title), button);
    box.append(row);
  }
  if (!box.childElementCount) box.textContent = saved?.ok
    ? 'No saved assignments yet.' : 'Open Crowdmark with your account email visible to view bookmarks.';
}

for (const input of inputs) input.addEventListener('change', async () => {
  const result = await send({ type: 'CBF_CACHE_PREF', key: input.dataset.setting,
    value: input.type === 'checkbox' ? input.checked : Number(input.value) });
  status.textContent = result?.ok ? 'Saved' : 'Could not save setting.';
  await refresh();
});

$('#reset').onclick = async () => {
  const result = await send({ type: 'CBF_CACHE_RESET_PREFS' });
  status.textContent = result?.ok ? 'Settings reset' : 'Could not reset settings.';
  await refresh();
};

async function cacheAction(type, query = '') {
  const buttons = document.querySelectorAll('#cache-refresh, #cache-search button, #cache-clear');
  buttons.forEach(button => { button.disabled = true; });
  results.replaceChildren();
  results.hidden = true;
  $('#cache-history').hidden = true;
  $('#cache-grades').replaceChildren();
  let result;
  try {
    result = await send({ type, query });
    if (!result?.ok) {
      cacheStatus.textContent = result?.error || 'Could not access local data.';
      return;
    }
    if (type === 'CBF_CACHE_CLEAR') {
      $('#cache-query').value = '';
      cacheStatus.textContent = 'BetterCrowdmark data cleared.';
      await refresh();
      return;
    }
    cacheStatus.textContent = result.lastSync
      ? 'Last synchronized ' + new Date(result.lastSync).toLocaleString() : 'No local synchronization yet.';
    for (const question of result.history) {
      const item = document.createElement('li');
      item.textContent = (question.name || 'Question') + ' · ' + question.grades
        .map(grade => new Date(grade.at).toLocaleDateString() + ' ' + grade.earned + '/' + grade.possible).join(' → ');
      $('#cache-grades').append(item);
    }
    $('#cache-history').hidden = result.history.length === 0;
    if (!query) return;
    results.hidden = false;
    for (const match of result.matches) {
      const canonical = assessmentURL('/student/assessments/' + match.id);
      if (!canonical) continue;
      const item = document.createElement('li');
      item.append(link(canonical, match.name));
      results.append(item);
    }
    if (!results.childElementCount) {
      const item = document.createElement('li');
      item.textContent = 'No matching assignments.';
      results.append(item);
    }
  } finally {
    buttons.forEach(button => { button.disabled = false; });
  }
}

$('#cache-refresh').onclick = () => cacheAction('CBF_CACHE_REFRESH');
$('#cache-search').onsubmit = event => {
  event.preventDefault();
  cacheAction('CBF_CACHE_STATUS', $('#cache-query').value.trim());
};
$('#cache-clear').onclick = () => {
  if (confirm('Clear cached grades, feedback keywords, bookmarks, corrections, and preferences for all students on this device?')) {
    cacheAction('CBF_CACHE_CLEAR');
  }
};
refresh().catch(() => { status.textContent = 'Could not load settings.'; });
cacheAction('CBF_CACHE_STATUS');
