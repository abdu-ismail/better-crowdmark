const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const origin = 'https://app.crowdmark.com';
const course = origin + '/student/courses/fixture';
const target = name => origin + '/student/assessments/' + name;
const student = 'a'.repeat(64);
const load = name => fs.readFileSync(path.join(__dirname, '../extension', name), 'utf8');

function fixture({ stalled, unavailable, wrongAccount, transient, overlap } = {}) {
  const tabs = new Map([[1, { id: 1, url: course, active: true, windowId: 7 }]]);
  const stored = {};
  const created = [], removed = [], updated = [], saved = [];
  let listener, onRemoved, onUpdated, nextID = 2;
  let firstPage, inflight = 0, maxInflight = 0;
  const bothRendering = new Promise(resolve => { firstPage = resolve; });
  let startRender;
  const rendering = new Promise(resolve => { startRender = resolve; });
  const chrome = {
    runtime: { id: 'fixture', getURL: file => 'chrome-extension://fixture/' + file,
      onMessage: { addListener: fn => { listener = fn; } } },
    storage: { session: { get: async key => ({ [key]: stored[key] }), set: async pairs => Object.assign(stored, pairs),
      remove: async key => { delete stored[key]; } } },
    tabs: {
      onRemoved: { addListener: fn => { onRemoved = fn; } },
      onUpdated: { addListener: fn => { onUpdated = fn; } },
      get: async id => {
        if (!tabs.has(id)) throw Error('Missing tab');
        const tab = tabs.get(id);
        if (transient && id !== 1 && tab.url === target('first')) {
          tab.checks = (tab.checks || 0) + 1;
          if (tab.checks === 1) return { ...tab, url: 'about:blank', status: 'loading' };
          if (tab.checks === 2) return { ...tab, active: true };
        }
        return { ...tab };
      },
      create: async input => {
        created.push(input);
        const tab = { id: nextID++, status: 'complete', ...input };
        tabs.set(tab.id, tab);
        return tab;
      },
      update: async (id, input) => { updated.push([id, input]); Object.assign(tabs.get(id), input); },
      remove: async id => { removed.push(id); tabs.delete(id); onRemoved(id); },
      sendMessage: async (id, message) => {
        if (message.type === 'CBF_COURSE_TARGET') {
          assert.equal(id, 1);
          return { ok: message.target !== target('unlisted'), student, visitAt: 100,
            ...(message.mode === 'marks' ? { startedAt: 125 } : {}) };
        }
        assert.equal(message.target, tabs.get(id)?.url);
        assert.equal(tabs.get(id)?.active, false);
        if (message.type === 'CBF_COURSE_PROBE') {
          if (message.target === wrongAccount) return { error: 'The Crowdmark account changed.' };
          return { ready: message.target !== unavailable };
        }
        assert.equal(message.type, 'CBF_COURSE_READ');
        startRender();
        if (overlap) {
          inflight++;
          maxInflight = Math.max(maxInflight, inflight);
          if (inflight === 2) firstPage();
          await bothRendering;
          inflight--;
        }
        if (message.target === stalled) return new Promise(() => {});
        return message.mode === 'marks' ? { marks: { score: { earned: 5, possible: 8 } } } : { data: 'pdf' };
      }
    }
  };
  const browser = vm.createContext({ chrome, URL, AbortController, clearTimeout,
    setTimeout: (fn, ms) => ms <= 750 ? queueMicrotask(fn) : setTimeout(fn, ms === 75000 ? 40 : 1000),
    CBFSaveCourseMarks: async input => { saved.push(input); return true; } });
  for (const script of ['common.js', 'bulk-worker.js']) vm.runInContext(load(script), browser);
  const sender = { id: 'fixture', origin, frameId: 0, tab: { id: 1 } };
  const send = (message, source = sender) => new Promise(resolve => listener({ course, lane: 0, ...message }, source, resolve));
  const run = (name, mode = 'pdf', lane = 0) => send({ type: 'CBF_COURSE_ONCE', target: target(name), mode, token: name, lane });
  const close = () => send({ type: 'CBF_COURSE_RELEASE' });
  return { run, close, send, created, updated, removed, saved, rendering, tab: tabs.get(1), onUpdated, maxInflight: () => maxInflight };
}

test('bulk PDFs reuse a labeled inactive tab and tolerate the loading URL gap', async () => {
  const browser = fixture({ transient: true });
  assert.equal((await browser.run('unlisted')).ok, false);
  assert.equal(browser.created.length, 0);
  assert.equal((await browser.run('first')).data, 'pdf');
  assert.equal((await browser.run('second')).data, 'pdf');
  assert.equal((await browser.run('third')).data, 'pdf');
  assert.equal(browser.created.length, 1);
  assert.equal(browser.created[0].active, false);
  assert.match(browser.created[0].url, /export-worker\.html$/);
  assert.deepEqual(browser.updated.map(([, options]) => options.url), [target('first'), target('second'), target('third')]);
  assert.ok(browser.updated.every(([, options]) => !Object.hasOwn(options, 'active')));
  assert.equal((await browser.close()).ok, true);
  assert.deepEqual(browser.removed, [2]);
  assert.equal(browser.tab.active, true);
});

test('separate lanes render concurrently and marks use their own label and manual start time', async () => {
  const browser = fixture({ overlap: true });
  const results = await Promise.all([browser.run('first', 'marks'), browser.run('second', 'marks', 1)]);
  assert.ok(results.every(item => item.ok));
  assert.equal(browser.maxInflight(), 2);
  assert.ok(browser.created.every(tab => !tab.active && tab.url.endsWith('/sync-worker.html')));
  assert.ok(browser.saved.every(item => item.student === student && item.visitAt === 125 && item.marks.score.earned === 5));
  assert.equal((await browser.run('not-allowed', 'pdf', 2)).ok, false);
  assert.equal((await browser.close()).ok, true);
  assert.equal(browser.removed.length, 2);
});

test('stalled renders and missing submissions do not prevent later exports', async () => {
  const browser = fixture({ stalled: target('stalled'), unavailable: target('missing') });
  assert.match((await browser.run('stalled')).error, /did not respond/);
  assert.match((await browser.run('missing')).error, /No submission pages/);
  assert.equal((await browser.run('next')).data, 'pdf');
  assert.equal((await browser.close()).ok, true);
  assert.equal(browser.removed.length, 3);
});

test('only the current request can stop a render; navigation also removes the worker', async () => {
  const browser = fixture({ stalled: target('first') });
  const job = browser.run('first');
  await browser.rendering;
  await browser.send({ type: 'CBF_COURSE_CANCEL', token: 'other' });
  assert.equal(browser.removed.length, 0);
  await browser.send({ type: 'CBF_COURSE_CANCEL', token: 'first' });
  assert.match((await job).error, /stopped/);
  assert.equal((await browser.run('second')).data, 'pdf');
  browser.tab.url = origin + '/student/courses';
  browser.onUpdated(1, { url: browser.tab.url }, browser.tab);
  await browser.close();
  assert.deepEqual(browser.removed, [2, 3]);
});

test('background points from a different account never reach the cache', async () => {
  const browser = fixture({ wrongAccount: target('different-account') });
  assert.match((await browser.run('different-account', 'marks')).error, /account changed/);
  assert.equal(browser.saved.length, 0);
  assert.deepEqual(browser.removed, [2]);
});
