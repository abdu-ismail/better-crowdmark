const test = require('node:test');
const assert = require('node:assert/strict');

require('../extension/course.js');
const { grade, record, matches, compare, statistics, csv } = globalThis.CBFCourse;

test('course grades keep native percentages and only add corroborated cached marks', () => {
  assert.deepEqual(grade({ score: { earned: 4, possible: 8 } }), {
    percentage: 50, nativePercentage: null, earned: 4, maximum: 8, nativeMarks: true
  });
  assert.equal(grade({ percentage: 83 }, { weighting: { points: 12, percentage: 83.333333 } }).maximum, 12);
  assert.equal(grade({ percentage: 25 }, { weighting: { points: 12, percentage: 83.333333 } }).earned, null);
  assert.equal(grade({}, { weighting: { points: 12, percentage: 83.333333 } }).percentage, null);
  assert.equal(grade({ percentage: 0 }).percentage, 0);
});

test('missing detection uses explicit status or a visible past deadline', () => {
  const now = Date.parse('2026-10-05T00:00:00Z');
  const overdue = record({ name: 'Quiz 2', status: 'not-submitted', dueAt: '2026-10-04' }, null, now);
  const future = record({ name: 'Quiz 3', status: 'not-submitted', dueAt: '2026-10-06' }, null, now);
  const unknown = record({ name: 'Quiz 4', status: 'unknown', dueAt: '2026-10-04' }, null, now);
  assert.ok(matches(overdue, 'quiz 2', 'missing'));
  assert.ok(matches(future, 'quiz', 'ungraded'));
  assert.ok(!matches(overdue, 'quiz', 'ungraded'));
  assert.ok(!matches(unknown, '', 'missing'));
  assert.ok(!matches(unknown, '', 'ungraded'));
  assert.ok(!matches(record({ status: 'not-submitted' }, null, now), '', 'missing'));
});

test('sort and statistics handle missing values, zero grades and date order', () => {
  const items = [
    { name: 'Quiz 10', status: 'graded', percentage: 0, date: '2026-10-03' },
    { name: 'Quiz 2', status: 'submitted', percentage: null, date: null },
    { name: 'Quiz 1', status: 'graded', percentage: 75, date: '2026-10-02' }
  ];
  const names = sort => items.slice().sort((a, b) => compare(a, b, sort)).map(item => item.name);
  assert.deepEqual(names('grade-desc'), ['Quiz 1', 'Quiz 10', 'Quiz 2']);
  assert.deepEqual(names('grade-asc'), ['Quiz 10', 'Quiz 1', 'Quiz 2']);
  assert.deepEqual(names('date-desc'), ['Quiz 10', 'Quiz 1', 'Quiz 2']);
  assert.deepEqual(names('name'), ['Quiz 1', 'Quiz 2', 'Quiz 10']);
  assert.deepEqual(names('status'), ['Quiz 10', 'Quiz 1', 'Quiz 2']);
  const summary = statistics(items);
  assert.equal(summary.average, 37.5);
  assert.equal(summary.lowest, 0);
  assert.equal(summary.highest, 75);
  assert.deepEqual(summary.trend.map(item => item.name), ['Quiz 1', 'Quiz 10']);
  assert.equal(statistics([items[1]]), null);
});

test('course CSV escapes spreadsheet formulas and keeps unavailable fields empty', () => {
  const output = csv([
    { name: ' =HYPERLINK("invalid")', status: 'graded', percentage: 80, earned: 8, maximum: 10 },
    { name: 'Quiz 2', status: 'missing' }
  ]);
  assert.ok(output.includes(`"' =HYPERLINK(""invalid"")","Graded","","80%","8","10"`));
  assert.ok(output.includes('"Quiz 2","Missing","","","",""'));
});
