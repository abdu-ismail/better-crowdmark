/* Temporary inactive assessment tabs for course exports and exact grade sync. */
(() => {
  'use strict';
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const jobs = new Map(), running = new Map();
  let edits = Promise.resolve();
  const lanes = Array.from({ length: Math.max(...Object.values(CBFCommon.courseParallelism)) }, (_, index) => index);
  const key = slot => 'cbf-course-worker-' + slot;
  const read = async id => (await chrome.storage.session.get(key(id)))[key(id)];
  const write = (id, lease) => chrome.storage.session.set({ [key(id)]: lease });
  const getTab = id => chrome.tabs.get(id).catch(() => null);
  const bootstrap = mode => chrome.runtime.getURL(mode === 'marks' ? 'sync-worker.html' : 'export-worker.html');
  const course = tab => CBFCommon.courseURL(tab?.pendingUrl || tab?.url || '');
  function edit(operation) {
    const result = edits.then(() => CBFCommon.retryTabEdit(operation, wait));
    edits = result.catch(() => {});
    return result;
  }

  function enqueue(id, operation) {
    const result = (jobs.get(id) || Promise.resolve()).then(operation);
    const tail = result.catch(() => {});
    jobs.set(id, tail);
    tail.then(() => { if (jobs.get(id) === tail) jobs.delete(id); });
    return result;
  }

  function ownedWorker(tab, lease) {
    if (!tab || !lease || tab.windowId !== lease.windowId) return false;
    const url = tab.pendingUrl || tab.url;
    const target = CBFCommon.assessmentURL(url);
    return url === bootstrap(lease.mode) || (!!target && [lease.target, lease.previous].includes(target));
  }
  const uncommitted = (tab, lease) => tab?.windowId === lease.windowId
    && (!tab.pendingUrl || tab.pendingUrl === 'about:blank') && (!tab.url || tab.url === 'about:blank');

  async function release(id, lease) {
    if (!lease) return;
    await edit(async () => {
      const tab = await getTab(lease.worker);
      if (!ownedWorker(tab, lease) && !uncommitted(tab, lease)) return;
      if (tab.active) {
        await ask(tab.id, { type: 'CBF_COURSE_UNLABEL' }, 1000).catch(() => {});
      } else await chrome.tabs.remove(tab.id);
    });
    await chrome.storage.session.remove(key(id));
  }

  async function open(slot, owner, lease, target, mode, signal) {
    const previous = lease && await getTab(lease.worker);
    if (lease?.course === course(owner) && lease.mode === mode && ownedWorker(previous, lease)) {
      if (lease.target === target && CBFCommon.assessmentURL(previous.url) === target) return lease;
      const next = { ...lease, target, previous: lease.target };
      await write(slot, next);
      await edit(async () => {
        signal.throwIfAborted();
        const current = await getTab(previous.id);
        if (!ownedWorker(current, lease)) throw Error('The temporary assessment tab was closed or navigated away.');
        await chrome.tabs.update(previous.id, { url: target });
      });
      return next;
    }
    if (lease) await release(slot, lease);
    const tab = await edit(() => {
      signal.throwIfAborted();
      return chrome.tabs.create({ url: bootstrap(mode), active: false, windowId: owner.windowId });
    });
    const next = { worker: tab.id, windowId: owner.windowId, course: course(owner), target, mode };
    try {
      await write(slot, next);
      await edit(() => {
        signal.throwIfAborted();
        return chrome.tabs.update(tab.id, { url: target });
      });
    }
    catch (error) {
      await edit(async () => {
        if (!(await getTab(tab.id))?.active) await chrome.tabs.remove(tab.id);
      }).catch(() => {});
      throw error;
    }
    return next;
  }

  function ask(id, message, ms, signal, documentId) {
    return CBFCommon.withTimeout(chrome.tabs.sendMessage(id, message,
      documentId ? { documentId } : { frameId: 0 }), ms, 'The Crowdmark page did not respond.', signal);
  }

  const isStudent = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

  async function verifyOwner(owner, message, signal, documentId) {
    if (course(await getTab(owner.id)) !== message.course) throw Error('The course page closed or changed.');
    const page = await ask(owner.id, { type: 'CBF_COURSE_TARGET', course: message.course, target: message.target, mode: message.mode },
      3500, signal, documentId);
    if (!page?.ok || !isStudent(page.student)) throw Error('The assessment is no longer listed in this signed-in course.');
    if (message.mode === 'marks' && (!Number.isSafeInteger(page.startedAt) || page.startedAt <= 0 || page.startedAt > Date.now())) {
      throw Error('Start grade sync from the course page.');
    }
    return page;
  }

  async function process(lease, message, account, signal) {
    const request = { target: lease.target, student: account.student, mode: message.mode };
    const deadline = Date.now() + (message.mode === 'marks' ? 12000 : 18000);
    for (let attempt = 0; attempt < 64 && Date.now() < deadline; attempt++) {
      signal.throwIfAborted();
      const tab = await getTab(lease.worker);
      if (!tab || tab.windowId !== lease.windowId
          || (!ownedWorker(tab, lease) && !uncommitted(tab, lease) && tab.status !== 'loading')) {
        throw Error('The temporary assessment tab was closed or navigated away.');
      }
      if (CBFCommon.assessmentURL(tab.url) === lease.target && ownedWorker(tab, lease)) {
        const probe = await ask(tab.id, { type: 'CBF_COURSE_PROBE', ...request }, 1500, signal).catch(() => null);
        signal.throwIfAborted();
        if (probe?.error) throw Error(probe.error);
        if (probe?.ready) {
          const result = await ask(tab.id, { type: 'CBF_COURSE_READ', ...request, feedback: !!message.feedback },
            message.mode === 'marks' ? 5000 : 75000, signal);
          if (result?.error) throw Error(result.error);
          if (result && !result.pending) return result;
        }
      }
      await wait(attempt < 4 ? 125 : 300);
    }
    throw Error(message.mode === 'marks' ? 'No detailed marks became available in the background.'
      : 'No submission pages became available in the background.');
  }

  async function handle(message, sender) {
    const id = sender.tab?.id;
    if (sender.id !== chrome.runtime.id || sender.origin !== 'https://app.crowdmark.com'
        || sender.frameId !== 0 || !Number.isInteger(id) || !message.course
        || CBFCommon.courseURL(message.course) !== message.course) {
      return { ok: false, error: 'Invalid course request.' };
    }
    if (message.type === 'CBF_COURSE_RELEASE') {
      await Promise.all(lanes.map(lane => {
        const slot = `${id}-${lane}`;
        return enqueue(slot, async () => {
          const lease = await read(slot);
          if (lease?.course === message.course) await release(slot, lease);
        });
      }));
      return { ok: true };
    }
    if (!lanes.includes(message.lane)) return { ok: false, error: 'Invalid course worker.' };
    const slot = `${id}-${message.lane}`;
    if (message.type === 'CBF_COURSE_CANCEL') {
      const active = running.get(slot);
      if (active?.token === message.token && active.course === message.course) {
        active.controller.abort(Error('The course operation was stopped.'));
      }
      return { ok: true };
    }
    return enqueue(slot, async () => {
      if (!CBFCommon.assessmentURL(message.target) || !Object.hasOwn(CBFCommon.courseParallelism, message.mode)
          || message.lane >= CBFCommon.courseParallelism[message.mode]
          || typeof message.token !== 'string' || message.token.length > 80) return { ok: false };
      const lease = await read(slot);
      const owner = await getTab(id);
      if (!owner || course(owner) !== message.course) throw Error('The course page closed or changed.');
      const controller = new AbortController();
      const { signal } = controller;
      running.set(slot, { token: message.token, controller, course: message.course });
      try {
        const account = await verifyOwner(owner, message, signal, sender.documentId);
        const currentLease = await open(slot, owner, lease, CBFCommon.assessmentURL(message.target), message.mode, signal);
        const result = await process(currentLease, message, account, signal);
        const current = await verifyOwner(owner, message, signal, sender.documentId);
        if (current.student !== account.student || current.visitAt !== account.visitAt || current.startedAt !== account.startedAt) {
          throw Error('The Crowdmark account or course changed.');
        }
        signal.throwIfAborted();
        if (message.mode === 'marks') {
          const saved = await CBFSaveCourseMarks({ courseURL: message.course, targetURL: currentLease.target,
            student: account.student, visitAt: account.startedAt, marks: result.marks });
          return { ok: !!saved };
        }
        return { data: result.data };
      } catch (error) {
        await release(slot, await read(slot)).catch(() => {});
        throw error;
      } finally { running.delete(slot); }
    });
  }

  function abandoned(id, currentCourse) {
    for (const lane of lanes) {
      const slot = `${id}-${lane}`;
      const active = running.get(slot);
      if (active && active.course !== currentCourse) active.controller.abort(Error('The course page closed or changed.'));
      enqueue(slot, async () => {
        const lease = await read(slot);
        if (lease && lease.course !== currentCourse) await release(slot, lease);
      }).catch(() => {});
    }
  }

  chrome.tabs.onRemoved.addListener(id => abandoned(id, null));
  chrome.tabs.onUpdated.addListener((id, change, tab) => {
    if (change.url || change.status === 'loading') abandoned(id, change.status === 'loading' ? null : course(tab));
  });
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (!['CBF_COURSE_ONCE', 'CBF_COURSE_CANCEL', 'CBF_COURSE_RELEASE'].includes(message?.type)) return;
    handle(message, sender).then(respond, error => respond({ ok: false, error: error.message }));
    return true;
  });
})();
