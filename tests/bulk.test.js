'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const app = 'https://app.crowdmark.com';
const course = app + '/student/courses/practice';
const otherCourse = app + '/student/courses/other';
const assessment = name => app + '/student/assessments/' + name;
const directory = path.join(__dirname, '../extension');
const source = name => fs.readFileSync(path.join(directory, name), 'utf8');

function fixture({ visibleOnly = false, lock = false } = {}) {
  const listeners = [];
  const state = new Map();
  const removed = [], edits = [];
  const tabs = new Map([
    [1, { id: 1, windowId: 7, url: course, active: true, status: 'complete' }],
    [3, { id: 3, windowId: 7, url: otherCourse, active: false, status: 'complete' }],
    [9, { id: 9, windowId: 7, url: 'https://example.com/', active: false, status: 'complete' }]
  ]);
  let onRemoved, onUpdated, nextId = 10;
  let attempts = 0, created = 0;
  function activate(id) { for (const tab of tabs.values()) tab.active = tab.id === id; }
  const chrome = {
    runtime: { id: 'fixture', onMessage: { addListener: listener => listeners.push(listener) } },
    storage: { session: {
      get: async key => ({ [key]: state.get(key) }),
      set: async fields => { for (const [key, value] of Object.entries(fields)) state.set(key, { ...value }); },
      remove: async key => { state.delete(key); }
    } },
    tabs: {
      onRemoved: { addListener: fn => { onRemoved = fn; } },
      onUpdated: { addListener: fn => { onUpdated = fn; } },
      create: async options => {
        attempts++;
        if (lock && attempts === 1) throw Error('Tabs cannot be edited right now');
        assert.equal(options.active, false);
        created++;
        const tab = { ...options, id: nextId++, status: 'complete' };
        tabs.set(tab.id, tab);
        return { ...tab };
      },
      get: async id => {
        if (!tabs.has(id)) throw Error('Missing tab');
        return { ...tabs.get(id) };
      },
      update: async (id, changes) => {
        edits.push([id, { ...changes }]);
        if (changes.active) activate(id);
        Object.assign(tabs.get(id), changes);
        return { ...tabs.get(id) };
      },
      remove: async id => {
        removed.push(id);
        tabs.delete(id);
        onRemoved(id, { windowId: 7 });
      },
      sendMessage: async (id, message) => {
        const tab = tabs.get(id);
        if (message.type === 'CBF_BULK_CHECK') return { ok: message.course === tab.url && message.url !== assessment('unlisted') };
        assert.equal(message.type, 'CBF_BULK_RENDER');
        assert.equal(tab.url, message.url);
        return visibleOnly && !tab.active ? { pending: true } : { data: 'pdf' };
      }
    }
  };
  const context = vm.createContext({ chrome, URL, setTimeout: fn => { fn(); }, console });
  context.importScripts = name => vm.runInContext(source(name), context);
  vm.runInContext(source('background.js'), context);
  function send(type, target, id = 1) {
    const owner = tabs.get(id);
    return new Promise(resolve => listeners.forEach(listener => listener({
      type, url: target, courseURL: owner.url
    }, { id: chrome.runtime.id, origin: app, frameId: 0, tab: owner }, resolve)));
  }
  function navigateOwner(url) {
    tabs.get(1).url = url;
    onUpdated(1, { url }, { ...tabs.get(1) });
  }
  return { send, activate, navigateOwner, edits, removed, tabs, state, counts: () => ({ attempts, created }) };
}

test('bulk reuses one inactive tab, retries tab locks and leaves the course focused', async () => {
  const browser = fixture({ lock: true });
  assert.equal((await browser.send('CBF_BULK_ONE', assessment('unlisted'))).error,
    'The assessment is no longer listed on this course page.');
  for (const name of ['one', 'two']) assert.equal((await browser.send('CBF_BULK_ONE', assessment(name))).data, 'pdf');
  assert.deepEqual(browser.counts(), { attempts: 2, created: 1 });
  assert.deepEqual(browser.edits, [[10, { url: assessment('two') }]]);
  assert.equal((await browser.send('CBF_BULK_FINISH')).ok, true);
  assert.deepEqual(browser.removed, [10]);
  assert.equal(browser.tabs.get(1).active, true);
});

test('concurrent course requests share the window lease and cleanup waits for rendering', async () => {
  const browser = fixture();
  const first = browser.send('CBF_BULK_ONE', assessment('one'));
  const second = browser.send('CBF_BULK_ONE', assessment('two'), 3);
  const cleanup = browser.send('CBF_BULK_FINISH');
  assert.equal((await first).data, 'pdf');
  assert.match((await second).error, /already running/);
  assert.equal((await cleanup).ok, true);
  assert.deepEqual(browser.removed, [10]);
  assert.equal((await browser.send('CBF_BULK_ONE', assessment('two'), 3)).data, 'pdf');
  assert.equal(browser.counts().created, 2);
});

test('foreground fallback activates only once and preserves a later user tab choice', async () => {
  const browser = fixture({ visibleOnly: true });
  assert.equal((await browser.send('CBF_BULK_ONE', assessment('lazy'))).data, 'pdf');
  assert.deepEqual(browser.edits, [[10, { active: true }]]);
  browser.activate(9);
  assert.equal((await browser.send('CBF_BULK_FINISH')).ok, true);
  assert.equal(browser.tabs.get(9).active, true);
  assert.deepEqual(browser.edits, [[10, { active: true }]]);
});

test('navigating the owner away cleans up the leased worker', async () => {
  const browser = fixture();
  assert.equal((await browser.send('CBF_BULK_ONE', assessment('one'))).data, 'pdf');
  browser.navigateOwner(app + '/student/courses');
  await new Promise(setImmediate);
  assert.deepEqual(browser.removed, [10]);
  assert.equal(browser.state.size, 0);
});
