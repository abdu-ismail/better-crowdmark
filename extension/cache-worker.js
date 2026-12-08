/* The worker serializes mutations and validates the tab before using its scope. */
(function () {
  'use strict';

  const APP = 'https://app.crowdmark.com';
  const POPUP = chrome.runtime.getURL?.('popup.html');
  const studentKey = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
  let queue = Promise.resolve();
  let clearedAt = 0;

  function pageRoute(url) {
    return CBFCommon.studyRoute(url);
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

  async function accountInTab(tab, refresh, requireActive = true, documentId) {
    if (!Number.isInteger(tab?.id) || (requireActive && !tab.active)) return null;
    let origin;
    try { origin = new URL(tab.url).origin; } catch { return null; }
    if (origin !== APP) return null;
    const page = await chrome.tabs.sendMessage(tab.id, { type: 'CBF_CACHE_COLLECT', refresh },
      documentId ? { documentId } : { frameId: 0 })
      .catch(() => null);
    const currentTab = await chrome.tabs.get(tab.id);
    if ((requireActive && !currentTab.active) || currentTab.url !== tab.url
        || currentTab.windowId !== tab.windowId || !studentKey(page?.student)) return null;
    const route = pageRoute(tab.url);
    if (route && route.url !== CBFCommon.studyRoute(page.url)?.url) return null;
    return { student: page.student, route, data: page.data, pageURL: page.url, syncState: page.syncState, tabId: tab.id };
  }

  async function activeAccount(refresh) {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return accountInTab(tab, refresh);
  }

  const savedKey = student => 'saved:' + student;
  async function savedState(student) {
    const key = savedKey(student);
    return { bookmarks: {}, corrections: {}, questionBookmarks: {}, ...(await chrome.storage.local.get(key))[key] };
  }

  async function removeBookmark(student, url) {
    const state = await savedState(student);
    delete state.bookmarks[url];
    await chrome.storage.local.set({ [savedKey(student)]: state });
    return { ok: true };
  }

  async function withBookmarks(result, student) {
    const saved = await savedState(student);
    result.bookmarks = saved.bookmarks;
    result.correctionCounts = {};
    for (const correction of Object.keys(saved.corrections)) {
      const url = CBFCommon.assessmentURL(correction.split('|', 1)[0]);
      if (url) result.correctionCounts[url] = (result.correctionCounts[url] || 0) + 1;
    }
  }

  async function keywordHashes(student, query) {
    return Promise.all(CBFCacheModel.terms(query).slice(0, 8)
      .map(term => CBFCacheModel.digest(student + ':' + term)));
  }

  async function study(message, sender) {
    if (sender.id !== chrome.runtime.id || sender.origin !== APP || sender.frameId !== 0
        || !Number.isInteger(sender.tab?.id)) return { ok: false };
    const tab = await chrome.tabs.get(sender.tab.id);
    const route = CBFCommon.studyRoute(tab.url);
    if (!route || route.url !== message.url) return { ok: false };
    const account = await accountInTab(tab, false);
    if (!account || CBFCommon.studyRoute(account.pageURL)?.url !== route.url) {
      return { ok: false, error: 'Open a signed-in Crowdmark student page to access saved data.' };
    }
    if (message.action === 'course-bookmarks' && route.type === 'course') {
      const saved = await savedState(account.student);
      return { ok: true, urls: Object.keys(saved.bookmarks).map(url => CBFCommon.assessmentURL(url)).filter(Boolean) };
    }
    if (message.action === 'remove') {
      const url = CBFCommon.assessmentURL(message.assessmentURL);
      return route.type === 'index' && url ? removeBookmark(account.student, url) : { ok: false };
    }
    if (message.action === 'search' && route.type !== 'assessment') {
      const hashes = await keywordHashes(account.student, message.query);
      if (!hashes.length) return { ok: true, matches: [] };
      const result = await CBFCacheDB.status(account.student, hashes, Date.now(), null, false,
        route.type === 'course' ? route.id : null);
      return { ok: true, matches: result.matches };
    }
    if (message.action !== 'read') return { ok: false };
    if (route.type === 'assessment') {
      const result = await CBFCacheDB.status(account.student, [], Date.now(), route.id);
      return { ok: true, history: result.history, annotations: result.annotations };
    }
    const result = await CBFCacheDB.status(account.student, [], Date.now(), null, true,
      route.type === 'course' ? route.id : null);
    if (route.type === 'index') await withBookmarks(result, account.student);
    return { ok: true, ...result };
  }

  function saveCourseMarks({ courseURL, targetURL, student, visitAt, marks }) {
    const course = pageRoute(courseURL), target = pageRoute(targetURL);
    if (course?.type !== 'course' || target?.type !== 'assessment' || !marks?.score) return Promise.resolve(false);
    const operation = queue.then(() => save({ student, url: target.url, capturedAt: Date.now(), visitAt,
      snapshot: { schemaVersion: 1, course: { id: course.id }, assessment: marks } }, target));
    queue = operation.catch(() => {});
    return operation;
  }
  globalThis.CBFSaveCourseMarks = saveCourseMarks;

  async function handle(message, sender) {
    const extensionView = POPUP && sender.id === chrome.runtime.id && !sender.tab
      && sender.url?.split('#', 1)[0] === POPUP;
    if (message.type === 'CBF_CACHE_STUDY') return study(message, sender);
    if (message.type === 'CBF_GRADE_CALCULATOR') {
      if (sender.id !== chrome.runtime.id || sender.origin !== APP || sender.frameId !== 0
          || !Number.isInteger(sender.tab?.id)) return { ok: false };
      const tab = await chrome.tabs.get(sender.tab.id);
      const route = pageRoute(tab.url);
      if (route?.type !== 'course' || route.url !== message.course) return { ok: false };
      const account = await accountInTab(tab, false, false, sender.documentId);
      if (!account || account.route?.url !== route.url) return { ok: false };
      const key = 'calculator:' + account.student + ':' + route.id;
      const { [key]: previous } = await chrome.storage.local.get(key);
      const revision = previous?.revision || 0;
      if (message.action === 'read') return { ok: true, config: previous?.config, revision };
      if (message.action !== 'save' || !message.config || typeof message.config !== 'object'
          || Array.isArray(message.config)) return { ok: false };
      if (message.revision !== revision) return { ok: false, conflict: true };
      const config = CBFGradeCalculatorModel.normalize(message.config);
      await chrome.storage.local.set({ [key]: { config, revision: revision + 1 } });
      return { ok: true, revision: revision + 1 };
    }
    if (message.type === 'CBF_CACHE_SAVE') {
      if (sender.id !== chrome.runtime.id || sender.origin !== APP || sender.frameId !== 0
          || !Number.isInteger(sender.tab?.id)) return { ok: false };
      const tab = await chrome.tabs.get(sender.tab.id);
      if (pageRoute(tab.url)?.url !== message.data?.url) return { ok: false, error: 'Crowdmark navigated before the page could sync.' };
      const account = await accountInTab(tab, false, false, sender.documentId);
      if (!account?.route || account.student !== message.data?.student) {
        return { ok: false, error: 'Crowdmark changed accounts or pages before sync finished.' };
      }
      const result = await save(message.data, account.route);
      if (result) chrome.runtime.sendMessage?.({ type: 'CBF_CACHE_UPDATED', tabId: tab.id }).catch(() => {});
      return { ok: !!result, ...(result || {}), ...(!result && { error: 'This page snapshot is out of date. Sync the current page to refresh it.' }) };
    }
    if (message.type === 'CBF_CACHE_PREF') {
      if (!extensionView && (sender.origin !== APP || sender.frameId !== 0 || !sender.tab)) return { ok: false };
      const value = message.value;
      if (!CBFCommon.validPreference(message.key, value)) {
        return { ok: false };
      }
      const { settings } = await chrome.storage.local.get('settings');
      await chrome.storage.local.set({ settings: { ...settings, [message.key]: value } });
      return { ok: true };
    }
    if (message.type === 'CBF_CACHE_SAVED') {
      let student, route;
      if (extensionView) {
        const account = await activeAccount(false);
        student = account?.student;
      } else if (sender.origin === APP && sender.frameId === 0 && Number.isInteger(sender.tab?.id)) {
        if (sender.id !== chrome.runtime.id) return { ok: false };
        const tab = await chrome.tabs.get(sender.tab.id);
        route = pageRoute(tab.url);
        if (route?.url !== message.url || route?.type !== 'assessment') return { ok: false };
        const account = await accountInTab(tab, false, false, sender.documentId);
        if (account?.student !== message.student || !account?.route) return { ok: false };
        student = account.student;
      }
      if (!studentKey(student)) return { ok: false };
      if (message.action === 'remove' && extensionView) {
        const url = CBFCommon.assessmentURL(message.url);
        return url ? removeBookmark(student, url) : { ok: false };
      }
      const key = savedKey(student);
      const state = await savedState(student);
      if (message.action === 'read') return { ok: true, ...state };
      const url = extensionView ? CBFCommon.assessmentURL(message.url) : route.url;
      if (!url) return { ok: false };
      if (message.action === 'bookmark' && !extensionView) {
        if (Object.hasOwn(state.bookmarks, url)) delete state.bookmarks[url];
        else state.bookmarks[url] = typeof message.name === 'string' ? message.name.slice(0, 180) : route.id;
      } else if (message.action === 'correction' && !extensionView) {
        if (!/^[a-f0-9]{1,8}$/.test(message.hash) || typeof message.checked !== 'boolean') return { ok: false };
        const correction = url + '|' + message.hash;
        if (message.checked) state.corrections[correction] = true;
        else delete state.corrections[correction];
      } else if (message.action === 'question-bookmark' && !extensionView) {
        if (typeof message.question !== 'string' || !/^(?:id|label):[^|\u0000-\u001f]{1,240}$/.test(message.question)
            || typeof message.checked !== 'boolean') return { ok: false };
        const question = url + '|' + message.question;
        if (message.checked) state.questionBookmarks[question] = true;
        else delete state.questionBookmarks[question];
      } else return { ok: false };
      state.bookmarks = Object.fromEntries(Object.entries(state.bookmarks).slice(-150));
      state.corrections = Object.fromEntries(Object.entries(state.corrections).slice(-500));
      state.questionBookmarks = Object.fromEntries(Object.entries(state.questionBookmarks).slice(-250));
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
    const account = await activeAccount(refresh);
    if (!account) return { ok: false, error: 'Open a signed-in Crowdmark student tab to access saved data.' };
    let saved;
    if (refresh) {
      if (!account.route || account.data?.student !== account.student) {
        return { ok: false, error: 'Crowdmark has not rendered any student data on this page yet.' };
      }
      chrome.runtime.sendMessage?.({ type: 'CBF_SYNC_SAVING', tabId: account.tabId }).catch(() => {});
      saved = await save(account.data, account.route);
      if (!saved) return { ok: false, error: 'The page changed before synchronization could finish. Try again.' };
    }
    const hashes = await keywordHashes(account.student, message.query);
    const result = await CBFCacheDB.status(account.student, hashes, Date.now(),
      account.route?.type === 'assessment' ? account.route.id : null, message.overview === true);
    if (message.overview) await withBookmarks(result, account.student);
    return { ok: true, ...result, syncState: refresh ? { phase: 'complete' } : account.syncState,
      ...(saved ? { updated: saved.updated, checked: saved.checked } : {}) };
  }

  const types = new Set(['CBF_CACHE_SAVE', 'CBF_CACHE_STATUS', 'CBF_CACHE_REFRESH', 'CBF_CACHE_CLEAR',
    'CBF_CACHE_PREF', 'CBF_CACHE_SAVED', 'CBF_CACHE_RESET_PREFS', 'CBF_CACHE_STUDY', 'CBF_GRADE_CALCULATOR']);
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
