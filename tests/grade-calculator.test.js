const test = require('node:test');
const assert = require('node:assert/strict');
require('../extension/grade-calculator-model.js');
const { normalize, calculate, required, gradingLabel, importGrades, decimal } = globalThis.CBFGradeCalculatorModel;

const category = (id, weight, drop = 0) => ({ id, name: id, weight, drop });
const assessment = (id, category, grade) => ({ id, name: id, category, grade });
const setup = (categories, assessments) => normalize({ categories, assessments });

test('estimates use user-provided weights, equal marks within each category and configured drops', () => {
  const config = setup([category('Homework', 25, 1), category('Quizzes', 15), category('Exam', 60)], [
    assessment('h1', 'Homework', 60), assessment('h2', 'Homework', 80), assessment('h3', 'Homework', 100),
    assessment('q1', 'Quizzes', 0), assessment('q2', 'Quizzes', 100), assessment('exam', 'Exam', 80)
  ]);
  assert.equal(calculate(config).projected, 78);
  assert.equal(calculate(config).current, 78);
});

test('a blank or invalid weight setup never produces a grade', () => {
  for (const categories of [[], [category('A', null)], [category('A', 75)], [category('A', 90), category('B', 20)]]) {
    const result = calculate(setup(categories, [assessment('a', 'A', 90)]));
    assert.equal(result.weightsValid, false);
    assert.equal(result.current, null);
    assert.equal(result.projected, null);
  }
  assert.equal(calculate(setup([category('A', 33.33), category('B', 33.33), category('C', 33.34)], [])).weightsValid, true);
});

test('current estimates renormalize scored categories without treating unfinished or zero-weight work as zero', () => {
  const config = setup([category('Term', 30), category('Exam', 70), category('Bonus', 0)], [
    assessment('h1', 'Term', 100), assessment('h2', 'Term', 50), assessment('final', 'Exam', null),
    assessment('optional', 'Bonus', null)
  ]);
  const result = calculate(config);
  assert.equal(result.current, 75);
  assert.equal(result.projected, null);
  assert.deepEqual(result.remaining, ['final']);
  assert.equal(calculate(config, { final: 0 }).projected, 22.5);
});

test('missing categories and unassigned work prevent a full projection', () => {
  const config = setup([category('A', 30), category('B', 70)], [assessment('a1', 'A', 80), assessment('outside', '', 100)]);
  const result = calculate(config);
  assert.equal(result.current, 80);
  assert.equal(result.projected, null);
  assert.equal(result.emptyCategories, 1);
  assert.equal(result.unassigned, 1);
});

test('a drop rule retains at least one graded score and preserves zero and extra credit', () => {
  const config = setup([category('A', 100, 5)], [assessment('zero', 'A', 0), assessment('extra', 'A', 104.25)]);
  assert.equal(calculate(config).projected, 104.25);
  assert.equal(calculate(config, { extra: 0 }).projected, 0);
  assert.equal(calculate(setup([category('A', 100)], [])).current, null);
});

test('scenario overrides recalculate dropped scores without mutating actual grades', () => {
  const config = setup([category('A', 100, 1)], [assessment('a', 'A', 40), assessment('b', 'A', 60), assessment('c', 'A', 80)]);
  assert.equal(calculate(config).projected, 70);
  assert.equal(calculate(config, { a: 90 }).projected, 85);
  assert.equal(calculate(config, { b: 0 }).projected, 60);
  assert.equal(config.assessments[0].grade, 40);
});

test('required final is rounded up to a score that actually reaches the goal', () => {
  const config = setup([category('Term', 30), category('Exam', 70)], [
    assessment('work', 'Term', 75), assessment('final', 'Exam', null)
  ]);
  const result = required(config, {}, 80, ['final']);
  assert.deepEqual(result, { status: 'reachable', grade: 82.15 });
  assert.ok(calculate(config, { final: 82.14 }).projected < 80);
  assert.ok(calculate(config, { final: 82.15 }).projected >= 80);
  assert.deepEqual(required(config, {}, 22.5, ['final']), { status: 'met', grade: 0 });
  assert.deepEqual(required(config, {}, 95, ['final']), { status: 'unreachable', maximum: 92.5 });
});

test('forecasting several incomplete assessments includes the drop rule and supports scenario inputs', () => {
  const config = setup([category('Quizzes', 60, 1), category('Term', 40)], [
    assessment('q1', 'Quizzes', 40), assessment('q2', 'Quizzes', 90), assessment('q3', 'Quizzes', null),
    assessment('term', 'Term', null)
  ]);
  assert.deepEqual(required(config, {}, 80, ['q3']), { status: 'incomplete' });
  assert.deepEqual(required(config, { term: 80 }, 80, ['q3']), { status: 'reachable', grade: 70 });
  assert.deepEqual(required(config, {}, 80, ['q3', 'term']), { status: 'reachable', grade: 75.72 });
  assert.deepEqual(required(config, {}, null, ['q3']), { status: 'unavailable' });
  assert.deepEqual(required(config, {}, 80, ['missing']), { status: 'unavailable' });
});

test('the custom scale applies the highest threshold and has no defaults', () => {
  const scale = normalize({ scale: [
    { id: 'pass', label: 'Pass', minimum: 60 },
    { id: 'honours', label: 'Honours', minimum: 87.5 },
    { id: 'invalid', label: 'Invalid', minimum: null }
  ] }).scale;
  assert.equal(gradingLabel(scale, 87.5), 'Honours');
  assert.equal(gradingLabel(scale, 87.49), 'Pass');
  assert.equal(gradingLabel(scale, 59.999), null);
  assert.equal(gradingLabel([], 100), null);
});

test('imports preserve category assignment, update native grades and skip missing values without duplicates', () => {
  const config = normalize({ categories: [category('A', 100)], assessments: [
    { ...assessment('cm:quiz', 'A', 80), imported: true }, assessment('m1', 'A', 90)
  ] });
  const rows = [{ id: 'quiz', name: 'Quiz', percentage: 81 }, { id: 'zero', name: 'Zero', percentage: 0 },
    { id: 'hidden', name: 'Unavailable', percentage: null }];
  const result = importGrades(config, rows);
  assert.equal(result.added, 1);
  assert.equal(result.updated, 1);
  assert.equal(result.assessments[0].category, 'A');
  assert.equal(result.assessments[0].grade, 81);
  assert.equal(result.assessments[2].grade, 0);
  assert.deepEqual(importGrades({ ...config, assessments: result.assessments }, rows), {
    assessments: result.assessments, added: 0, updated: 0
  });
});

test('stored inputs are bounded and stale categories, scenario scores and finals are removed', () => {
  const config = normalize({ categories: [category('A', -10, -1)], assessments: [
    assessment('a', 'missing', Infinity), assessment('|invalid', 'A', 65)
  ], scenarios: [{ id: 's', name: 'Scenario', grades: { a: 0, missing: 100 } }], final: 'missing', target: '80' });
  assert.deepEqual(config.categories, [category('A', null, 0)]);
  assert.equal(config.assessments.length, 1);
  assert.deepEqual(config.assessments[0], { ...assessment('a', '', null), imported: false });
  assert.deepEqual(config.scenarios[0].grades, { a: 0 });
  assert.equal(config.final, '');
  assert.equal(config.target, null);
  assert.equal(decimal('0'), 0);
  assert.equal(decimal(' '), null);
});
