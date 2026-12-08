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
  assert.equal(record.metadata.percentage, 40);
  assert.deepEqual(record.metadata.weighting, { points: 10, percentage: 40 });
  assert.equal(Object.hasOwn(record.metadata, 'score'), false);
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
  assert.equal(merged.metadata.percentage, 40);
});

test('history deduplicates repeats, keeps changes, and expires or evicts old samples', () => {
  const next = points => model.records(fixture(points), route, student)[0];
  let record = model.merge(null, next(4), baseline);
  record = model.merge(record, next(4), baseline + 1);
  assert.equal(record.history[0].grades.length, 1);
  for (let i = 5; i <= 15; i++) record = model.merge(record, next(i), baseline + i);
  assert.equal(record.history[0].grades.length, 8);
  assert.equal(record.history[0].grades.at(-1).percentage, 150);
  const expired = model.merge(record, next(7), baseline + model.MAX_AGE + 16);
  assert.deepEqual(expired.history[0].grades.map(grade => grade.percentage), [70]);
});

test('feedback terms are normalized, deduplicated and bounded', () => {
  assert.deepEqual(model.terms('Proof proof, induction! Q2'), ['proof', 'induction']);
  assert.equal(model.terms(Array.from({ length: 180 }, (_, i) => 'term' + i).join(' ')).length, 100);
});

test('schema migrates existing records by adding the feedback index in place', () => {
  require('../extension/cache-db.js');
  const events = [];
  const records = { createIndex: (...args) => events.push(args), openCursor: () => ({ result: null }) };
  const db = { createObjectStore: name => { events.push(name); return records; } };
  const tx = { objectStore: () => records };
  globalThis.CBFCacheDB.upgrade(db, tx, 0);
  assert.deepEqual(events, ['records', ['student', 'student'], ['updatedAt', 'updatedAt'],
    'control', ['feedback', 'feedbackKeys', { multiEntry: true }]]);
  events.length = 0;
  globalThis.CBFCacheDB.upgrade(db, tx, 1);
  assert.deepEqual(events, [['feedback', 'feedbackKeys', { multiEntry: true }]]);
});

test('version three converts existing grades in place while preserving history and account scope', () => {
  require('../extension/cache-db.js');
  const course = { student, kind: 'course', id: 'course-1', metadata: { name: 'Practice course' } };
  const previous = { student, kind: 'assessment', id: 'quiz-1', courseId: course.id, updatedAt: baseline,
    metadata: { name: 'Practice quiz', percentage: 63, score: { earned: 7.5, possible: 12 } },
    feedbackKeys: [student + ':' + 'b'.repeat(64)], history: [{ key: 'q1', name: 'Question 1', grades: [
      { earned: 2, possible: 8, at: baseline - 2 }, { earned: 4, possible: null, at: baseline - 1 }
    ] }] };
  const receipt = { student: 'd'.repeat(64), kind: 'assessment', id: previous.id,
    metadata: { name: 'Another account', percentage: 25, score: null }, history: [] };
  const request = {};
  const updated = [];
  let visited = 0;
  globalThis.CBFCacheDB.upgrade({}, { objectStore: () => ({ openCursor: () => request }) }, 2);
  for (const value of [course, previous, receipt]) {
    request.result = { value, update: record => updated.push(record), continue: () => { visited++; } };
    request.onsuccess();
  }
  request.result = null;
  request.onsuccess();
  assert.equal(visited, 3);
  assert.equal(updated.length, 2);
  assert.deepEqual(updated[0], {
    ...previous, metadata: { name: 'Practice quiz', percentage: 63, weighting: { points: 12, percentage: 62.5 } },
    history: [{ key: 'q1', name: 'Question 1', grades: [
      { percentage: 25, at: baseline - 2 }, { percentage: null, pointsEarned: 4, at: baseline - 1 }
    ] }]
  });
  assert.deepEqual(updated[1], { ...receipt, metadata: { name: 'Another account', percentage: 25, weighting: null } });
  assert.deepEqual(model.migrateGrades(updated[0]), updated[0]);
});

test('course filtering applies to cache overview and feedback matches before limiting results', async () => {
  const term = 'fixture-term';
  const records = Array.from({ length: 25 }, (_, index) => ({
    id: 'other-' + index, kind: 'assessment', courseId: 'other', updatedAt: 100 + index,
    metadata: { name: 'Other course assessment' }
  }));
  records.push({ id: 'practice', kind: 'assessment', courseId: 'current', updatedAt: 50,
    metadata: { name: 'Current course assessment' } });
  function request(result) {
    const operation = { result };
    queueMicrotask(() => operation.onsuccess());
    return operation;
  }
  const db = { transaction: () => {
    const transaction = { objectStore: () => ({ index: name => ({ getAll: key => {
      assert.equal(key, name === 'student' ? student : student + ':' + term);
      return request(records);
    } }) }) };
    setImmediate(() => transaction.oncomplete());
    return transaction;
  } };
  const context = vm.createContext({ indexedDB: { open: () => request(db) }, CBFCacheModel: model });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../extension/cache-db.js'), 'utf8'), context);
  const result = await context.CBFCacheDB.status(student, [term], 150, null, true, 'current');
  assert.deepEqual(Array.from(result.overview, row => row.id), ['practice']);
  assert.deepEqual(Array.from(result.matches, row => row.id), ['practice']);
  assert.equal(result.lastSync, 50);
});

test('incremental writes update the last check without rewriting unchanged records or allowing delayed grades', async () => {
  const data = new Map(), control = new Map();
  let writes = 0;
  const request = result => {
    const operation = { result };
    queueMicrotask(() => operation.onsuccess());
    return operation;
  };
  const records = {
    get: key => request(data.get(JSON.stringify(key))),
    put: row => { writes++; data.set(JSON.stringify([row.student, row.kind, row.id]), row); },
    count: () => request(data.size),
    index: () => ({ getAllKeys: () => request([]), getAll: student => request([...data.values()].filter(row => row.student === student)) })
  };
  const db = { transaction: () => {
    const transaction = { objectStore: name => name === 'records' ? records : {
      get: key => request(control.get(key)), put: (value, key) => control.set(key, value)
    } };
    setImmediate(() => transaction.oncomplete());
    return transaction;
  } };
  const context = vm.createContext({ indexedDB: { open: () => request(db) },
    IDBKeyRange: { upperBound: value => value }, CBFCacheModel: model });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../extension/cache-db.js'), 'utf8'), context);
  const cache = context.CBFCacheDB;
  const entries = (earned, time) => model.records(fixture(earned), route, student).map(row => ({ ...row, capturedAt: time }));
  assert.equal((await cache.save(entries(4, baseline), baseline, baseline)).updated, 1);
  assert.equal((await cache.save(entries(4, baseline + 30), baseline, baseline + 30)).updated, 0);
  assert.equal(writes, 1);
  assert.equal(await cache.save(entries(2, baseline + 20), baseline, baseline + 35), false);
  const status = await cache.status(student, [], baseline + 35, route.id);
  assert.equal(status.lastSync, baseline + 30);
  assert.deepEqual(Array.from(status.history[0].grades, grade => grade.percentage), [40]);
});

test('earned-only question marks and annotation summaries retain privacy and preserve hidden feedback terms', () => {
  const snapshot = fixture(4);
  snapshot.assessment.questions[0].score = { earned: 4, possible: null };
  snapshot.assessment.annotations = { pages: 2, layers: 3, types: ['freeform', 'private fixture text'] };
  const [original] = model.records(snapshot, route, student);
  delete snapshot.feedbackKeys;
  const [later] = model.records(snapshot, route, student);
  const merged = model.merge(model.merge(null, original, baseline), later, baseline + 1);
  assert.deepEqual(merged.history[0].grades[0], { percentage: null, pointsEarned: 4, at: baseline });
  assert.deepEqual(merged.annotations, { pages: 2, layers: 3, types: ['freeform'] });
  assert.deepEqual(merged.feedbackKeys, original.feedbackKeys);
});

test('worker serializes clear and rejects automatic writes from an older visit', async () => {
  let listener;
  const extensionUrl = 'chrome-extension://fixture/popup.html';
  const courseUrl = 'https://app.crowdmark.com/student/courses/course-1';
  const events = [];
  const storage = { clear: async () => events.push('preferences cleared') };
  const chrome = {
    runtime: { id: 'fixture', getURL: () => extensionUrl, onMessage: { addListener: fn => { listener = fn; } } },
    storage: { local: storage }, tabs: { get: async () => ({ id: 3, url: courseUrl }),
      sendMessage: async () => ({ url: courseUrl, student }) }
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
  const page = { id: 'fixture', origin: 'https://app.crowdmark.com', frameId: 0, tab: { id: 3 } };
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
  assert.equal((await send({ ...message, data: { ...message.data, student: 'd'.repeat(64) } }, page)).ok, false);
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

test('manual sync from native Courses reports changed records and a timestamp', async () => {
  let listener;
  const url = 'https://app.crowdmark.com/student/courses';
  const active = { id: 5, url, active: true, windowId: 1 };
  const popup = { id: 'fixture', url: 'chrome-extension://fixture/popup.html' };
  const progress = [];
  require('../extension/common.js');
  const context = vm.createContext({
    URL, CBFCommon, CBFCacheModel: model, Date: { now: () => baseline + 10 },
    CBFCacheDB: {
      save: async entries => {
        assert.equal(entries.length, 1);
        assert.equal(entries[0].id, 'course-1');
        assert.equal(entries[0].student, student);
        return { updated: 1, checked: 1, lastSync: baseline + 10 };
      },
      status: async () => ({ lastSync: baseline + 10 })
    },
    chrome: {
      runtime: { id: popup.id, getURL: () => popup.url, onMessage: { addListener: fn => { listener = fn; } },
        sendMessage: async message => { progress.push(message.type); } },
      tabs: { query: async () => [active], get: async () => active,
        sendMessage: async (id, message) => {
          assert.equal(message.refresh, true);
          return { student, url, data: { student, url, visitAt: baseline, capturedAt: baseline,
            snapshot: { schemaVersion: 1, courses: [{ id: 'course-1', name: 'Synthetic course' }] } } };
        } }
    }
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../extension/cache-worker.js'), 'utf8'), context);
  const result = await new Promise(resolve => listener({ type: 'CBF_CACHE_REFRESH' }, popup, resolve));
  assert.equal(result.ok, true);
  assert.equal(result.checked, 1);
  assert.equal(result.updated, 1);
  assert.equal(result.lastSync, baseline + 10);
  assert.deepEqual(progress, ['CBF_SYNC_SAVING']);
});

test('study tools derive account and scope from the live tab', async () => {
  let listener;
  const origin = 'https://app.crowdmark.com';
  const index = origin + '/student/courses';
  const course = index + '/practice';
  const assessment = origin + '/student/assessments/quiz';
  const tab = { id: 4, windowId: 7, active: true, url: course };
  let pageURL;
  let saved = { bookmarks: { [assessment]: 'Practice quiz' }, corrections: { [assessment + '|abc']: true } };
  const calls = [];
  require('../extension/common.js');
  const context = vm.createContext({
    URL, CBFCommon, CBFCacheModel: model,
    CBFCacheDB: { status: async (account, keys, now, assessmentId, overview, courseId) => {
      calls.push({ account, keys, assessmentId, overview, courseId });
      return { overview: [], history: [], matches: [] };
    } },
    chrome: {
      runtime: { id: 'fixture', getURL: () => 'chrome-extension://fixture/popup.html',
        onMessage: { addListener: fn => { listener = fn; } } },
      storage: { local: { get: async key => ({ [key]: saved }), set: async changes => { saved = Object.values(changes)[0]; } } },
      tabs: { get: async () => tab, sendMessage: async () => ({ url: pageURL || tab.url, student }) }
    }
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../extension/cache-worker.js'), 'utf8'), context);
  const sender = { id: 'fixture', origin, frameId: 0, tab: { id: tab.id } };
  const request = (fields, source = sender) => new Promise(resolve => listener({
    type: 'CBF_CACHE_STUDY', action: 'read', url: tab.url, ...fields
  }, source, resolve));

  assert.equal((await request({ url: assessment })).ok, false);
  assert.equal((await request({}, { ...sender, frameId: 1 })).ok, false);
  assert.equal((await request({}, { ...sender, id: 'other' })).ok, false);
  tab.active = false;
  assert.equal((await request()).ok, false);
  tab.active = true;
  pageURL = index;
  assert.equal((await request()).ok, false);
  pageURL = null;
  assert.equal(calls.length, 0);

  const courseResult = await request({ student: 'f'.repeat(64) });
  assert.equal(courseResult.ok, true);
  assert.equal(courseResult.bookmarks, undefined);
  assert.equal(calls.at(-1).account, student);
  assert.equal(calls.at(-1).courseId, 'practice');
  assert.equal((await request({ action: 'search', query: 'example' })).ok, true);
  assert.equal(calls.at(-1).keys.length, 1);
  assert.equal(calls.at(-1).courseId, 'practice');
  assert.equal((await request({ action: 'remove', assessmentURL: assessment })).ok, false);

  tab.url = assessment;
  const history = await request();
  assert.equal(history.ok, true);
  assert.equal(history.overview, undefined);
  assert.equal(calls.at(-1).assessmentId, 'quiz');
  assert.equal((await request({ action: 'search', query: 'example' })).ok, false);
  const saveQuestion = overrides => request({ type: 'CBF_CACHE_SAVED', action: 'question-bookmark',
    student, question: 'id:q1', checked: true, ...overrides });
  assert.equal((await saveQuestion({ student: 'f'.repeat(64) })).ok, false);
  assert.equal((await saveQuestion({ question: 'id:q1|invalid' })).ok, false);
  assert.equal((await saveQuestion()).ok, true);
  assert.equal(saved.questionBookmarks[assessment + '|id:q1'], true);
  assert.equal(saved.bookmarks[assessment], 'Practice quiz');
  assert.equal((await saveQuestion({ checked: false })).ok, true);
  assert.equal(saved.questionBookmarks[assessment + '|id:q1'], undefined);

  tab.url = index;
  const activity = await request();
  assert.equal(activity.bookmarks[assessment], 'Practice quiz');
  assert.equal(activity.correctionCounts[assessment], 1);
  assert.equal((await request({ action: 'remove', assessmentURL: assessment })).ok, true);
  assert.equal(Object.hasOwn(saved.bookmarks, assessment), false);
  assert.equal(Object.hasOwn(saved.corrections, assessment + '|abc'), true);
});

test('appearance choices save independently and invalid values do not replace them', async () => {
  require('../extension/common.js');
  const popupURL = 'chrome-extension://fixture/popup.html';
  const storage = {};
  let listener;
  const context = vm.createContext({
    CBFCommon,
    chrome: {
      runtime: { id: 'fixture', getURL: () => popupURL, onMessage: { addListener: fn => { listener = fn; } } },
      storage: { local: {
        get: async key => ({ [key]: storage[key] }),
        set: async fields => Object.assign(storage, fields),
        remove: async key => { delete storage[key]; }
      } }
    }
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../extension/cache-worker.js'), 'utf8'), context);
  const sender = { id: 'fixture', url: popupURL };
  const update = (key, value, type = 'CBF_CACHE_PREF') =>
    new Promise(resolve => listener({ type, key, value }, sender, resolve));
  assert.equal((await update('appearance', 'dark')).ok, true);
  assert.equal((await update('compactAssignments', true)).ok, true);
  assert.equal((await update('textScale', 125)).ok, true);
  assert.equal((await update('appearance', 'night')).ok, false);
  assert.equal((await update('textScale', 1250)).ok, false);
  assert.equal((await update('compactAssignments', false)).ok, true);
  assert.deepEqual({ ...storage.settings }, { appearance: 'dark', compactAssignments: false, textScale: 125 });
  assert.equal((await update(null, null, 'CBF_CACHE_RESET_PREFS')).ok, true);
  assert.equal(storage.settings, undefined);
});

test('grade calculator setups are scoped to the live course and account and reject stale saves', async () => {
  require('../extension/common.js');
  require('../extension/grade-calculator-model.js');
  const origin = 'https://app.crowdmark.com';
  const course = origin + '/student/courses/practice';
  const alternate = origin + '/student/courses/alternate';
  const tab = { id: 4, windowId: 7, active: true, url: course };
  const stored = {};
  let listener, account = student;
  const context = vm.createContext({
    URL, CBFCommon, CBFGradeCalculatorModel, CBFCacheModel: model,
    chrome: {
      runtime: { id: 'fixture', onMessage: { addListener: fn => { listener = fn; } } },
      storage: { local: { get: async key => ({ [key]: stored[key] }), set: async fields => Object.assign(stored, fields) } },
      tabs: { get: async () => ({ ...tab }), sendMessage: async () => ({ url: tab.url, student: account }) }
    }
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../extension/cache-worker.js'), 'utf8'), context);
  const sender = { id: 'fixture', origin, frameId: 0, tab: { id: tab.id } };
  const send = (fields, from = sender) => new Promise(resolve => listener({
    type: 'CBF_GRADE_CALCULATOR', action: 'read', course: tab.url, ...fields
  }, from, resolve));
  assert.equal((await send({ course: alternate })).ok, false);
  assert.equal((await send({}, { ...sender, frameId: 1 })).ok, false);
  assert.equal((await send()).revision, 0);
  const config = { categories: [{ id: 'term', name: 'Term work', weight: 100, drop: 1 }], secretField: 'discard' };
  assert.equal((await send({ action: 'save', revision: 0, config })).revision, 1);
  assert.equal((await send({ action: 'save', revision: 0, config })).conflict, true);
  const read = await send();
  assert.equal(read.config.categories[0].drop, 1);
  assert.equal(read.config.secretField, undefined);
  tab.url = alternate;
  assert.equal((await send()).config, undefined);
  tab.url = course;
  account = 'f'.repeat(64);
  assert.equal((await send()).config, undefined);
  account = student;
  assert.equal((await send()).revision, 1);
});

test('verified course marks save exact weighting under the course and account', async () => {
  require('../extension/common.js');
  const origin = 'https://app.crowdmark.com';
  const course = origin + '/student/courses/practice';
  const target = origin + '/student/assessments/quiz';
  const captured = [];
  const context = vm.createContext({
    URL, CBFCommon, CBFCacheModel: model,
    CBFCacheDB: { save: async entries => { captured.push(...entries); return { updated: 1 }; } },
    chrome: { runtime: { id: 'fixture', onMessage: { addListener() {} } } }
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../extension/cache-worker.js'), 'utf8'), context);
  const request = { courseURL: course, targetURL: target, student, visitAt: Date.now() - 1000,
    marks: { status: 'graded', percentage: 63, score: { earned: 5, possible: 8 } } };
  assert.equal(await context.CBFSaveCourseMarks({ ...request, targetURL: 'https://example.com/student/assessments/quiz' }), false);
  assert.equal(await context.CBFSaveCourseMarks({ ...request, student: 'wrong' }), false);
  assert.ok(await context.CBFSaveCourseMarks(request));
  const exact = captured.find(entry => entry.kind === 'assessment');
  assert.equal(exact.courseId, 'practice');
  assert.equal(exact.metadata.percentage, 63);
  assert.equal(exact.metadata.weighting.points, 8);
  assert.equal(exact.metadata.weighting.percentage, 62.5);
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
    chrome: { runtime: { onMessage: { addListener() {} }, sendMessage: async message => { messages.push(message); return { ok: true }; } } }
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../extension/cache-page.js'), 'utf8'), context);
  const page = context.CBFCachePage;
  const scope = await page.account();
  assert.match(scope, /^[a-f0-9]{64}$/);
  const snapshot = { schemaVersion: 1, url, course: { id: 'test-course', name: 'Practice course' }, assessments: [], assessment: null };
  await page.sync(snapshot);
  assert.equal(messages[0].data.student, scope);
  assert.doesNotMatch(JSON.stringify(messages), new RegExp(hash));
  await page.sync(snapshot);
  assert.equal(messages.length, 1);
  await page.sync({ ...snapshot, assessments: [{ id: 'quiz', status: 'graded', percentage: 75 }] });
  assert.equal(messages.length, 2);
  assert.equal(messages[1].data.snapshot.assessments[0].percentage, 75);

  avatars = [];
  assert.equal(await page.account(), null);
  avatars = [avatar('https://www.gravatar.com/avatar.php/' + 'cd'.repeat(16))];
  assert.equal(await page.account(), null);
  page.sync(snapshot);
  await new Promise(setImmediate);
  assert.equal(messages.length, 2);
});
