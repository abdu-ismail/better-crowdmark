/* Local grade estimates. Neither official weights nor a grading scale are assumed. */
(function (root) {
  'use strict';
  const limits = { categories: 20, assessments: 250, scale: 24, scenarios: 12 };
  const validId = value => typeof value === 'string' && /^[\w.:%-]{1,180}$/.test(value);
  const label = value => (typeof value === 'string' ? value.trim().slice(0, 180) : '');
  const number = (value, max) => Number.isFinite(value) && value >= 0 && value <= max ? value : null;
  const rows = (value, limit) => Array.isArray(value) ? value.slice(0, limit) : [];
  const unique = (list, map) => [...new Map(list.filter(item => validId(item?.id))
    .map(item => [item.id, map(item)])).values()];
  const decimal = (value, max = 1000) => value == null || (typeof value === 'string' && !value.trim())
    ? null : number(Number(value), max);

  function normalize(input = {}) {
    const categories = unique(rows(input.categories, limits.categories), item => ({
      id: item.id, name: label(item.name), weight: number(item.weight, 100),
      drop: Number.isInteger(item.drop) && item.drop >= 0 && item.drop < limits.assessments ? item.drop : 0
    }));
    const categoriesById = new Set(categories.map(item => item.id));
    const assessments = unique(rows(input.assessments, limits.assessments), item => ({
      id: item.id, name: label(item.name), category: categoriesById.has(item.category) ? item.category : '',
      grade: number(item.grade, 1000), imported: item.imported === true && item.id.startsWith('cm:')
    }));
    const assessmentIds = new Set(assessments.map(item => item.id));
    return {
      categories, assessments,
      scale: unique(rows(input.scale, limits.scale), item => ({
        id: item.id, label: label(item.label), minimum: number(item.minimum, 1000)
      })),
      scenarios: unique(rows(input.scenarios, limits.scenarios), item => ({
        id: item.id, name: label(item.name),
        grades: Object.fromEntries(Object.entries(item.grades && typeof item.grades === 'object' ? item.grades : {})
          .filter(([id, value]) => assessmentIds.has(id) && number(value, 1000) !== null))
      })),
      target: number(input.target, 1000),
      final: assessmentIds.has(input.final) ? input.final : ''
    };
  }

  function importGrades(config, source) {
    const items = new Map(config.assessments.map(item => [item.id, item]));
    let added = 0, updated = 0;
    for (const entry of source) {
      const id = 'cm:' + entry.id;
      const grade = number(entry.percentage, 1000);
      if (!validId(id) || grade === null) continue;
      const name = label(entry.name);
      const previous = items.get(id);
      if (!previous && items.size === limits.assessments) continue;
      if (!previous) added++;
      else if (previous.grade !== grade || previous.name !== name) updated++;
      items.set(id, { id, name, category: previous?.category || '', grade, imported: true });
    }
    return { assessments: [...items.values()], added, updated };
  }

  function gradingLabel(scale, value) {
    if (!Number.isFinite(value)) return null;
    return scale.filter(row => row.label && row.minimum !== null && value + 1e-9 >= row.minimum)
      .sort((a, b) => b.minimum - a.minimum)[0]?.label || null;
  }

  function calculate(config, overrides = {}) {
    const categoryMap = new Map(config.categories.map(category => [category.id, { ...category, grades: [], pending: [] }]));
    const weight = config.categories.reduce((sum, category) => sum + (category.weight ?? 0), 0);
    const weightsValid = config.categories.length > 0 && config.categories.every(category => category.weight !== null)
      && Math.abs(weight - 100) <= 1e-6;
    let unassigned = 0;
    for (const item of config.assessments) {
      const group = categoryMap.get(item.category);
      if (!group) { unassigned++; continue; }
      if (!group.weight) continue;
      const score = Object.hasOwn(overrides, item.id) ? overrides[item.id] : item.grade;
      if (score == null) group.pending.push(item.id);
      else group.grades.push(score);
    }
    let weighted = 0, gradedWeight = 0;
    const active = [...categoryMap.values()].filter(group => group.weight > 0);
    const remaining = active.flatMap(group => group.pending);
    const emptyCategories = active.filter(group => !group.grades.length && !group.pending.length).length;
    for (const group of active) {
      if (!group.grades.length) continue;
      group.grades.sort((a, b) => a - b);
      const kept = group.grades.slice(Math.min(group.drop, group.grades.length - 1));
      const average = kept.reduce((sum, score) => sum + score, 0) / kept.length;
      weighted += average * group.weight;
      gradedWeight += group.weight;
    }
    return { weight, weightsValid, unassigned, remaining, emptyCategories,
      current: weightsValid && gradedWeight > 0 ? weighted / gradedWeight : null,
      projected: weightsValid && !remaining.length && !unassigned && !emptyCategories ? weighted / weight : null };
  }

  function required(config, overrides, target, variableIds) {
    if (number(target, 1000) === null || !variableIds.length) return { status: 'unavailable' };
    const ids = new Set(variableIds);
    const weighted = config.assessments.some(item => ids.has(item.id)
      && config.categories.some(category => category.id === item.category && category.weight > 0));
    if (!weighted) return { status: 'unavailable' };
    const estimate = candidate => calculate(config, { ...overrides,
      ...Object.fromEntries(variableIds.map(id => [id, candidate])) }).projected;
    const atZero = estimate(0), atMax = estimate(100);
    if (atMax === null) return { status: 'incomplete' };
    if (atZero + 1e-9 >= target) return { status: 'met', grade: 0 };
    if (atMax + 1e-9 < target) return { status: 'unreachable', maximum: atMax };
    // Search in hundredths so the displayed requirement is never rounded down.
    let low = 1, high = 10000;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (estimate(mid / 100) + 1e-9 >= target) high = mid;
      else low = mid + 1;
    }
    return { status: 'reachable', grade: low / 100 };
  }

  root.CBFGradeCalculatorModel = { limits, normalize, decimal, importGrades, gradingLabel, calculate, required };
})(globalThis);
