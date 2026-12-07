/* The worker serializes mutations and validates the tab before using its scope. */
(function () {
  'use strict';

  const APP = 'https://app.crowdmark.com';
  const POPUP = chrome.runtime.getURL?.('popup.html');
  const studentKey = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
  let queue = Promise.resolve();
  let clearedAt = 0;

  function pageRoute(url) {
    const assessment = CBFCommon.assessmentURL(url);
    const course = CBFCommon.courseURL(url);
    const canonical = assessment || course;
    return canonical ? { url: canonical, type: assessment ? 'assessment' : 'course',
      id: canonical.split('/').at(-1) } : null;
  }

  async function save(data, route) {
    const now = Date.now();
    if (!data || !studentKey(data.student) || data.url !== route.url || data.snapshot?.schemaVersion !== 1
        || !Number.isSafeInteger(data.visitAt) || !Number.isSafeInteger(data.capturedAt)
        || data.visitAt > data.capturedAt || data.capturedAt > now || data.visitAt <= clearedAt
        || data.capturedAt < now - 60000) return false;
    const entries = CBFCacheModel.records(data.snapshot, route, data.student)
      .map(record => ({ ...record, capturedAt: data.capturedAt }));
    return CBFCacheDB.save(entries, data.visitAt, now);
  }

  async function activeAccount(refresh, source, windowId) {
    const [tab] = Number.isInteger(source)
      ? [await chrome.tabs.get(source).catch(() => null)]
      : await chrome.tabs.query({ active: true, currentWindow: true });
    if (!Number.isInteger(tab?.id)) return null;
    if (source !== undefined && tab.windowId !== windowId) return null;
    let origin;
    try { origin = new URL(tab.url).origin; } catch { return null; }
    if (origin !== APP) return null;
    const page = await chrome.tabs.sendMessage(tab.id, { type: 'CBF_CACHE_COLLECT', refresh }, { frameId: 0 })
      .catch(() => null);
    const currentTab = await chrome.tabs.get(tab.id);
    if ((source === undefined && !currentTab.active) || currentTab.url !== tab.url
        || currentTab.windowId !== tab.windowId || !studentKey(page?.student)) return null;
    const route = pageRoute(tab.url);
    if (route && route.url !== page.url) return null;
    return { student: page.student, route, data: page.data };
  }

  async function handle(message, sender) {
    const viewUrl = POPUP && sender.id === chrome.runtime.id && sender.url?.split(/[?#]/, 1)[0] === POPUP
      ? new URL(sender.url) : null;
    const popup = viewUrl && !viewUrl.search && !sender.tab;
    const workspace = viewUrl?.searchParams.has('workspace') && sender.frameId === 0 && sender.tab;
    const extensionView = popup || workspace;
    const getAccount = refresh => activeAccount(refresh,
      workspace ? Number(viewUrl.searchParams.get('source') || -1) : undefined, sender.tab?.windowId);
    if (message.type === 'CBF_CACHE_SAVE') {
      if (sender.origin !== APP || sender.frameId !== 0 || !Number.isInteger(sender.tab?.id)) return { ok: false };
      const tab = await chrome.tabs.get(sender.tab.id);
      const route = pageRoute(tab.url);
      const ok = !!route && await save(message.data, route);
      if (ok) chrome.runtime.sendMessage?.({ type: 'CBF_CACHE_UPDATED', tabId: tab.id }).catch(() => {});
      return { ok };
    }
    if (message.type === 'CBF_CACHE_PREF') {
      if (!extensionView && (sender.origin !== APP || sender.frameId !== 0 || !sender.tab)) return { ok: false };
      if (!Object.hasOwn(CBFCommon.defaults, message.key)) return { ok: false };
      const value = message.value;
      if (typeof CBFCommon.defaults[message.key] === 'boolean' ? typeof value !== 'boolean'
        : !Number.isInteger(value) || (message.key === 'fontSize' ? value < 12 || value > 20 : value < 25 || value > 45)) {
        return { ok: false };
      }
      const { settings } = await chrome.storage.local.get('settings');
      await chrome.storage.local.set({ settings: { ...settings, [message.key]: value } });
      return { ok: true };
    }
    if (message.type === 'CBF_CACHE_SAVED') {
      let student, route;
      if (extensionView) {
        const account = await getAccount(false);
        student = account?.student;
      } else if (sender.origin === APP && sender.frameId === 0 && Number.isInteger(sender.tab?.id)) {
        const tab = await chrome.tabs.get(sender.tab.id);
        route = pageRoute(tab.url);
        if (route?.url !== message.url || route?.type !== 'assessment') return { ok: false };
        student = message.student;
      }
      if (!studentKey(student)) return { ok: false };
      const key = 'saved:' + student;
      const state = (await chrome.storage.local.get(key))[key] || { bookmarks: {}, corrections: {} };
      if (message.action === 'read') return { ok: true, ...state };
      const url = extensionView ? CBFCommon.assessmentURL(message.url) : route.url;
      if (!url) return { ok: false };
      if (message.action === 'bookmark' && !extensionView) {
        if (Object.hasOwn(state.bookmarks, url)) delete state.bookmarks[url];
        else state.bookmarks[url] = typeof message.name === 'string' ? message.name.slice(0, 180) : route.id;
      } else if (message.action === 'remove' && extensionView) {
        delete state.bookmarks[url];
      } else if (message.action === 'correction' && !extensionView) {
        if (!/^[a-f0-9]{1,8}$/.test(message.hash) || typeof message.checked !== 'boolean') return { ok: false };
        const correction = url + '|' + message.hash;
        if (message.checked) state.corrections[correction] = true;
        else delete state.corrections[correction];
      } else return { ok: false };
      state.bookmarks = Object.fromEntries(Object.entries(state.bookmarks).slice(-150));
      state.corrections = Object.fromEntries(Object.entries(state.corrections).slice(-500));
      await chrome.storage.local.set({ [key]: state });
      return { ok: true };
    }
    if (!extensionView) return { ok: false };
    if (message.type === 'CBF_CACHE_CLEAR') {
      clearedAt = Date.now();
      await CBFCacheDB.clear(clearedAt);
      await chrome.storage.local.clear();
      return { ok: true };
    }
    if (message.type === 'CBF_CACHE_RESET_PREFS') {
      await chrome.storage.local.remove('settings');
      return { ok: true };
    }
    const refresh = message.type === 'CBF_CACHE_REFRESH';
    const account = await getAccount(refresh);
    if (!account) return { ok: false, error: 'Open a signed-in Crowdmark student tab to access saved data.' };
    if (refresh && (!account.route || account.data?.student !== account.student
        || !await save(account.data, account.route))) {
      return { ok: false, error: 'Open a loaded Crowdmark course or assessment and try again.' };
    }
    const keywords = CBFCacheModel.terms(message.query).slice(0, 8);
    const hashes = await Promise.all(keywords.map(term => CBFCacheModel.digest(account.student + ':' + term)));
    const result = await CBFCacheDB.status(account.student, hashes, Date.now(),
      account.route?.type === 'assessment' ? account.route.id : null, message.overview === true);
    if (message.overview) {
      const key = 'saved:' + account.student;
      const saved = (await chrome.storage.local.get(key))[key];
      result.bookmarks = saved?.bookmarks || {};
      result.correctionCounts = {};
      for (const correction of Object.keys(saved?.corrections || {})) {
        const url = CBFCommon.assessmentURL(correction.split('|', 1)[0]);
        if (url) result.correctionCounts[url] = (result.correctionCounts[url] || 0) + 1;
      }
    }
    return { ok: true, ...result };
  }

  const types = new Set(['CBF_CACHE_SAVE', 'CBF_CACHE_STATUS', 'CBF_CACHE_REFRESH', 'CBF_CACHE_CLEAR',
    'CBF_CACHE_PREF', 'CBF_CACHE_SAVED', 'CBF_CACHE_RESET_PREFS']);
  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (!types.has(message?.type)) return;
    const operation = queue.then(() => handle(message, sender));
    queue = operation.catch(() => {});
    operation.then(reply, error => reply({ ok: false, error: error?.name === 'QuotaExceededError'
      ? 'Local storage is full. Clear BetterCrowdmark data and try again.'
      : 'BetterCrowdmark could not access local data. Please try again.' }));
    return true;
  });
})();
