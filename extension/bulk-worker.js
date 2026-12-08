/* A course export owns one worker tab. Synchronization uses the visited page instead. */
(function () {
  'use strict';

  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const jobs = new Map();
  let tabEdits = Promise.resolve();

  function edit(operation) {
    const result = tabEdits.then(() => CBFCommon.retryTabEdit(operation, wait));
    tabEdits = result.catch(() => {});
    return result;
  }

  function schedule(windowId, operation) {
    const result = (jobs.get(windowId) || Promise.resolve()).then(operation);
    const tail = result.catch(() => {});
    jobs.set(windowId, tail);
    tail.then(() => { if (jobs.get(windowId) === tail) jobs.delete(windowId); });
    return result;
  }

  const key = windowId => 'cbf-bulk-' + windowId;
  const read = async windowId => (await chrome.storage.session.get(key(windowId)))[key(windowId)];
  const write = (windowId, lease) => chrome.storage.session.set({ [key(windowId)]: lease });
  const getTab = id => chrome.tabs.get(id).catch(() => null);
  function workerMatches(tab, lease, windowId) {
    if (tab?.windowId !== windowId) return false;
    const route = CBFCommon.assessmentURL(tab.pendingUrl || tab.url);
    return !!route && (route === lease.target || route === lease.previousTarget);
  }
  const ownerMatches = (tab, lease, windowId) => tab?.windowId === windowId
    && CBFCommon.courseURL(tab.pendingUrl || tab.url || '') === lease.course;

  async function finish(windowId, lease, restore = false) {
    await edit(async () => {
      const tab = await getTab(lease.worker);
      if (!workerMatches(tab, lease, windowId)) return;
      if (tab.active && restore) {
        const owner = await getTab(lease.owner);
        if (ownerMatches(owner, lease, windowId) && (await getTab(tab.id))?.active) {
          await chrome.tabs.update(owner.id, { active: true });
        }
      }
      if (workerMatches(await getTab(tab.id), lease, windowId)) await chrome.tabs.remove(tab.id);
    });
    await chrome.storage.session.remove(key(windowId));
  }

  async function openWorker(owner, course, target, lease) {
    const { windowId } = owner;
    const previous = lease && await getTab(lease.worker);
    if (workerMatches(previous, lease, windowId)) {
      if (lease.target !== target) {
        lease.previousTarget = lease.target;
        lease.target = target;
        await write(windowId, lease);
        await edit(async () => {
          if (!workerMatches(await getTab(previous.id), lease, windowId)) throw Error('The export tab navigated away.');
          await chrome.tabs.update(previous.id, { url: target });
        });
        delete lease.previousTarget;
        await write(windowId, lease);
      }
      return lease;
    }
    const worker = await edit(() => chrome.tabs.create({ url: target, active: false, windowId }));
    const next = { owner: owner.id, course, worker: worker.id, target, promoted: false };
    try { await write(windowId, next); }
    catch (error) {
      await edit(() => chrome.tabs.remove(worker.id)).catch(() => {});
      throw error;
    }
    return next;
  }

  async function render(owner, lease, message, student) {
    const { windowId } = owner;
    const deadline = Date.now() + 45000;
    for (let attempt = 0; attempt < 60 && Date.now() < deadline; attempt++) {
      await wait(750);
      const currentOwner = await getTab(owner.id);
      if (!ownerMatches(currentOwner, lease, windowId)) {
        await finish(windowId, lease);
        throw Error('The course page closed or navigated during export.');
      }
      const tab = await getTab(lease.worker);
      if (!workerMatches(tab, lease, windowId)) {
        await finish(windowId, lease);
        throw Error('The export tab closed or navigated away.');
      }
      if (tab.status === 'complete' && CBFCommon.assessmentURL(tab.url) === lease.target) {
        const result = await chrome.tabs.sendMessage(tab.id,
          { type: 'CBF_BULK_RENDER', url: lease.target, feedback: !!message.feedback, student }, { frameId: 0 })
          .catch(() => null);
        if (result && !result.pending) return result;
      }
      // Crowdmark can defer some submissions while a tab is inactive. Only bring
      // the worker forward once, and only while the initiating course is active.
      if (attempt >= 7 && !tab.active && !lease.promoted && currentOwner.active) {
        const activated = await edit(async () => {
          const current = await getTab(owner.id);
          if (!ownerMatches(current, lease, windowId) || !current.active
              || !workerMatches(await getTab(tab.id), lease, windowId)) return false;
          await chrome.tabs.update(tab.id, { active: true });
          return true;
        });
        if (activated) {
          lease.promoted = true;
          await write(windowId, lease);
        }
      }
    }
    throw Error('The assessment did not finish rendering.');
  }

  async function handle(message, sender) {
    if (sender.id !== chrome.runtime.id || sender.origin !== 'https://app.crowdmark.com'
        || sender.frameId !== 0 || !Number.isInteger(sender.tab?.id) || !Number.isInteger(sender.tab.windowId)) {
      throw Error('Invalid course export request.');
    }
    const course = CBFCommon.courseURL(message.courseURL);
    const windowId = sender.tab.windowId;
    return schedule(windowId, async () => {
      let lease = await read(windowId);
      if (message.type === 'CBF_BULK_FINISH') {
        if (lease?.owner === sender.tab.id && lease.course === course) await finish(windowId, lease, true);
        return { ok: true };
      }
      const owner = await getTab(sender.tab.id);
      const target = CBFCommon.assessmentURL(message.url);
      if (!course || !target || !ownerMatches(owner, { course }, windowId)) throw Error('Open the course before exporting.');
      if (lease && !ownerMatches(await getTab(lease.owner), lease, windowId)) {
        await finish(windowId, lease);
        lease = null;
      }
      if (lease && (lease.owner !== owner.id || lease.course !== course)) {
        throw Error('Another course export is already running in this window.');
      }
      const check = await chrome.tabs.sendMessage(owner.id,
        { type: 'CBF_BULK_CHECK', course, url: target }, sender.documentId ? { documentId: sender.documentId } : { frameId: 0 })
        .catch(() => null);
      if (!check?.ok || !ownerMatches(await getTab(owner.id), { course }, windowId)) {
        throw Error('The assessment is no longer listed on this course page.');
      }
      return render(owner, await openWorker(owner, course, target, lease), message, check.student);
    });
  }

  chrome.tabs.onRemoved.addListener((tabId, { windowId }) => {
    schedule(windowId, async () => {
      const lease = await read(windowId);
      if (lease?.owner === tabId) await finish(windowId, lease);
      else if (lease?.worker === tabId) await chrome.storage.session.remove(key(windowId));
    }).catch(() => {});
  });
  chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
    if (!change.url && change.status !== 'loading') return;
    schedule(tab.windowId, async () => {
      const lease = await read(tab.windowId);
      if (lease?.owner === tabId && (change.status === 'loading' || !ownerMatches(tab, lease, tab.windowId))) {
        await finish(tab.windowId, lease);
      }
    }).catch(() => {});
  });
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (!['CBF_BULK_ONE', 'CBF_BULK_FINISH'].includes(message?.type)) return;
    handle(message, sender).then(respond, error => respond({ error: error.message }));
    return true;
  });
})();
