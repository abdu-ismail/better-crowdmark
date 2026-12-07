const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

require('../extension/cache-model.js');
const model = globalThis.CBFCacheModel;
const route = { type: 'assessment', id: 'quiz-1' };
const student = 'a'.repeat(64);
const baseline = Date.UTC(2026, 0, 1);

function fixture(earned) {
  return {
    assessment: {
      name: 'Practice quiz', score: { earned, possible: 10, raw: 'Ignored' },
      questions: [{ id: 'q1', name: 'Question 1', score: { earned, possible: 10 } }],
      feedback: [{ text: 'Private fixture', author: 'Example TA' }],
      submissionPages: [{ image: { url: 'https://assets.crowdmark.com/fixture' } }]
    },
    feedbackKeys: ['b'.repeat(64), 'b'.repeat(64), 'invalid']
  };
}

test('projection stores only allowed fields and scopes feedback keys', () => {
  const [record] = model.records(fixture(4), route, student);
  assert.equal(record.id, 'quiz-1');
  assert.deepEqual(record.metadata.score, { earned: 4, possible: 10 });
  assert.deepEqual(record.feedbackKeys, [student + ':' + 'b'.repeat(64)]);
  assert.doesNotMatch(JSON.stringify(record), /Private fixture|Example TA|https:|Ignored/);
  assert.notEqual(model.records(fixture(4), route, 'c'.repeat(64))[0].feedbackKeys[0], record.feedbackKeys[0]);
});

test('course summaries deduplicate and preserve assessment details', () => {
  const [detail] = model.records(fixture(4), route, student);
  const original = model.merge(null, detail, baseline);
  const entries = model.records({
    course: { name: 'Practice course', term: { label: 'Fall 2026' } },
    assessments: [{ id: 'quiz-1' }, { id: 'quiz-1', name: 'Practice quiz' }, { id: 'bad/id' }]
  }, { type: 'course', id: 'course-1' }, student);
  assert.equal(entries.length, 2);
  const merged = model.merge(original, entries[1], baseline + 1);
  assert.equal(merged.courseId, 'course-1');
  assert.equal(merged.history[0].grades.length, 1);
  assert.deepEqual(merged.feedbackKeys, original.feedbackKeys);
  assert.equal(merged.metadata.score.earned, 4);
});

test('history deduplicates repeats, keeps changes, and expires or evicts old samples', () => {
  const next = points => model.records(fixture(points), route, student)[0];
  let record = model.merge(null, next(4), baseline);
  record = model.merge(record, next(4), baseline + 1);
  assert.equal(record.history[0].grades.length, 1);
  for (let i = 5; i <= 15; i++) record = model.merge(record, next(i), baseline + i);
  assert.equal(record.history[0].grades.length, 8);
  assert.equal(record.history[0].grades.at(-1).earned, 15);
  const expired = model.merge(record, next(7), baseline + model.MAX_AGE + 16);
  assert.deepEqual(expired.history[0].grades.map(grade => grade.earned), [7]);
});

test('feedback terms are normalized, deduplicated and bounded', () => {
  assert.deepEqual(model.terms('Proof proof, induction! Q2'), ['proof', 'induction']);
  assert.equal(model.terms(Array.from({ length: 180 }, (_, i) => 'term' + i).join(' ')).length, 100);
});

test('schema migrates existing records by adding the feedback index in place', () => {
  require('../extension/cache-db.js');
  const events = [];
  const records = { createIndex: (...args) => events.push(args) };
  const db = { createObjectStore: name => { events.push(name); return records; } };
  const tx = { objectStore: () => records };
  globalThis.CBFCacheDB.upgrade(db, tx, 0);
  assert.deepEqual(events, ['records', ['student', 'student'], ['updatedAt', 'updatedAt'],
    'control', ['feedback', 'feedbackKeys', { multiEntry: true }]]);
  events.length = 0;
  globalThis.CBFCacheDB.upgrade(db, tx, 1);
  assert.deepEqual(events, [['feedback', 'feedbackKeys', { multiEntry: true }]]);
});

test('worker serializes clear and rejects automatic writes from an older visit', async () => {
  let listener;
  const extensionUrl = 'chrome-extension://fixture/popup.html';
  const courseUrl = 'https://app.crowdmark.com/student/courses/course-1';
  const events = [];
  const storage = { clear: async () => events.push('preferences cleared') };
  const chrome = {
    runtime: { id: 'fixture', getURL: () => extensionUrl, onMessage: { addListener: fn => { listener = fn; } } },
    storage: { local: storage }, tabs: { get: async () => ({ url: courseUrl }) }
  };
  require('../extension/common.js');
  let now = 100;
  const context = vm.createContext({
    chrome, Date: { now: () => now }, URL, CBFCommon, CBFCacheModel: model,
    CBFCacheDB: { clear: async () => events.push('cache cleared'), save: async () => { events.push('saved'); return true; } }
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../extension/cache-worker.js'), 'utf8'), context);
  const send = (message, sender) => new Promise(resolve => listener(message, sender, resolve));
  const popup = { url: extensionUrl + '#settings', id: 'fixture' };
  const page = { origin: 'https://app.crowdmark.com', frameId: 0, tab: { id: 3 } };
  const message = {
    type: 'CBF_CACHE_SAVE',
    data: { student, url: courseUrl, capturedAt: 99, visitAt: 99, snapshot: { schemaVersion: 1,
      course: { id: 'course-1', name: 'Practice course' } } }
  };
  assert.equal((await send({ type: 'CBF_CACHE_CLEAR' }, page)).ok, false);
  assert.equal((await send({ type: 'CBF_CACHE_CLEAR' }, popup)).ok, true);
  assert.equal((await send(message, page)).ok, false);
  assert.deepEqual(events, ['cache cleared', 'preferences cleared']);
  now = 102;
  message.data.capturedAt = 101;
  message.data.visitAt = 101;
  assert.equal((await send(message, { ...page, frameId: 1 })).ok, false);
  assert.equal((await send(message, page)).ok, true);
  assert.equal(events.at(-1), 'saved');
});

test('popup reads cached data only through an active Crowdmark tab', async () => {
  let listener;
  const popupUrl = 'chrome-extension://fixture/popup.html';
  const sourceUrl = 'https://app.crowdmark.com/student/courses/course-1';
  const source = { id: 4, url: sourceUrl, windowId: 7, active: true };
  const assessmentUrl = 'https://app.crowdmark.com/student/assessments/quiz-1';
  require('../extension/common.js');
  const context = vm.createContext({
    URL, CBFCommon: globalThis.CBFCommon, CBFCacheModel: model,
    CBFCacheDB: { status: async (scope, keys, now, assessmentId, overview) => {
      assert.equal(scope, student);
      assert.equal(keys.length, 0);
      assert.equal(assessmentId, null);
      assert.equal(overview, true);
      return { overview: [{ id: 'course-1', kind: 'course', name: 'Practice course' }] };
    } },
    chrome: {
      runtime: { id: 'fixture', getURL: () => popupUrl, onMessage: { addListener: fn => { listener = fn; } } },
      storage: { local: { get: async key => ({ [key]: {
        bookmarks: { [assessmentUrl]: 'Practice quiz' },
        corrections: { [assessmentUrl + '|a123']: true }
      } }) } },
      tabs: {
        query: async options => {
          assert.equal(options.active && options.currentWindow, true);
          return [source];
        },
        get: async id => id === source.id ? source : Promise.reject(new Error('Tab missing')),
        sendMessage: async id => {
          assert.equal(id, source.id);
          return { url: sourceUrl, student };
        }
      }
    }
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../extension/cache-worker.js'), 'utf8'), context);
  const popup = { id: 'fixture', frameId: 0, url: popupUrl + '#assignments' };
  const read = sender => new Promise(resolve => listener({ type: 'CBF_CACHE_STATUS', overview: true }, sender, resolve));
  const result = await read(popup);
  assert.equal(result.ok, true);
  assert.equal(result.overview[0].name, 'Practice course');
  assert.equal(result.bookmarks[assessmentUrl], 'Practice quiz');
  assert.equal(result.correctionCounts[assessmentUrl], 1);
  assert.equal((await read({ ...popup, tab: { id: 6, windowId: 8 } })).ok, false);
  assert.equal((await read({ ...popup, url: popupUrl + '?workspace=&source=99' })).ok, false);
  assert.equal((await read({ ...popup, url: sourceUrl + '?workspace=&source=4' })).ok, false);
  source.active = false;
  assert.equal((await read(popup)).ok, false);
  source.active = true;
  source.url = 'https://example.com/';
  assert.equal((await read(popup)).ok, false);
});

test('native Crowdmark avatar scopes sync without an email and rejects an in-page account switch', async () => {
  const url = 'https://app.crowdmark.com/student/courses/test-course';
  const hash = 'ab'.repeat(16);
  const avatar = (src, visible = true) => ({
    getClientRects: () => visible ? [{}] : [],
    closest: () => null,
    getAttribute: name => name === 'src' ? src : null
  });
  let avatars = [
    avatar('https://www.gravatar.com/avatar.php/' + hash + '?d=identicon'),
    avatar('https://www.gravatar.com/avatar.php/' + 'cd'.repeat(16), false),
    avatar('https://example.org/avatar.php/' + 'ef'.repeat(16))
  ];
  const messages = [];
  const context = vm.createContext({
    location: { href: url },
    document: { querySelectorAll: selector => selector.startsWith('.account-menu') ? avatars : [] },
    getComputedStyle: () => ({ visibility: 'visible' }),
    CBFExtract: { route: () => ({ type: 'course', url, id: 'test-course' }) },
    CBFCacheModel: { ...model, digest: async input => require('node:crypto').createHash('sha256').update(input).digest('hex') },
    chrome: { runtime: { onMessage: { addListener() {} }, sendMessage: async message => messages.push(message) } }
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../extension/cache-page.js'), 'utf8'), context);
  const page = context.CBFCachePage;
  const scope = await page.account();
  assert.match(scope, /^[a-f0-9]{64}$/);
  const snapshot = { schemaVersion: 1, url, course: { id: 'test-course' }, assessments: [], assessment: null };
  page.sync(snapshot);
  await new Promise(setImmediate);
  assert.equal(messages[0].data.student, scope);
  assert.doesNotMatch(JSON.stringify(messages), new RegExp(hash));

  avatars = [];
  assert.equal(await page.account(), null);
  avatars = [avatar('https://www.gravatar.com/avatar.php/' + 'cd'.repeat(16))];
  assert.equal(await page.account(), null);
  page.sync(snapshot);
  await new Promise(setImmediate);
  assert.equal(messages.length, 1);
});
