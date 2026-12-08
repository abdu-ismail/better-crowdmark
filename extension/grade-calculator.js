/* Course-page dialog. All inputs and scenarios are saved only on this device. */
(function (root) {
  'use strict';
  function create(request) {
    const model = CBFGradeCalculatorModel;
    const format = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
    const pct = value => format.format(value) + '%';
    const make = (tag, text, cls) => {
      const node = document.createElement(tag);
      if (text) node.textContent = text;
      if (cls) node.className = cls;
      return node;
    };
    const button = (label, click) => {
      const node = make('button', label, 'cbf-button');
      node.type = 'button';
      node.addEventListener('click', click);
      return node;
    };
    const field = (name, control) => {
      const label = make('label', name);
      label.append(control);
      return label;
    };
    const options = (node, first, choices, current) => {
      node.replaceChildren(new Option(first, ''), ...choices.map(item => new Option(item.name, item.id)));
      node.value = current || '';
    };
    const input = (type, value, name, edit, max = 1000, step = 'any') => {
      const node = make('input');
      node.type = type;
      node.value = value ?? '';
      node.setAttribute('aria-label', name);
      if (type === 'number') {
        node.min = '0';
        node.max = String(max);
        node.step = step;
      } else node.maxLength = 180;
      node.addEventListener('input', () => {
        node.setAttribute('aria-invalid', String(!node.validity.valid));
        edit(type === 'number' ? model.decimal(node.value, max) : node.value);
        changed();
      });
      return node;
    };
    const section = (title, description) => {
      const node = make('section', '', 'cbf-calculator-section');
      node.append(make('h3', title));
      if (description) node.append(make('p', description));
      return node;
    };
    const dialog = make('dialog', '', 'cbf-ui cbf-calculator');
    dialog.id = 'cbf-grade-calculator';
    dialog.setAttribute('aria-labelledby', 'cbf-calculator-heading');
    const heading = make('h2', 'BetterCrowdmark grade calculator');
    heading.id = 'cbf-calculator-heading';
    const close = button('Close', () => dialog.close());
    const header = make('header', '', 'cbf-calculator-header');
    header.append(heading, close);
    const form = make('div', '', 'cbf-calculator-form');
    const status = make('p', '', 'cbf-calculator-status');
    status.setAttribute('role', 'status');
    const results = make('div', '', 'cbf-calculator-results');
    results.setAttribute('aria-label', 'Grade estimate');
    results.setAttribute('aria-live', 'polite');
    const rubric = make('details', '', 'cbf-calculator-section');
    rubric.append(make('summary', 'Custom grading scale'),
      make('p', 'Enter the lowest percentage for each label. The highest matching threshold applies.'));
    const scaleRows = make('div');
    const addScale = button('Add grade threshold', () => {
      config.scale.push({ id: crypto.randomUUID(), label: '', minimum: null });
      renderScale();
      scaleRows.lastElementChild?.querySelector('input')?.focus();
      changed();
    });
    rubric.append(scaleRows, addScale);
    const categories = section('Category weights', 'Enter weights from your syllabus. Each assessment counts equally within its category.');
    const categoryRows = make('div');
    const addCategory = button('Add category', () => {
      config.categories.push({ id: crypto.randomUUID(), name: '', weight: null, drop: 0 });
      renderCategories();
      renderAssessments();
      categoryRows.lastElementChild?.querySelector('input')?.focus();
      changed();
    });
    categories.append(categoryRows, addCategory);
    const assessments = section('Assessments');
    const assessmentRows = make('div', '', 'cbf-calculator-assessments');
    const buttons = make('div', '', 'cbf-calculator-buttons');
    const importButton = button('Import Crowdmark grades', () => {
      const imported = model.importGrades(config, source);
      config.assessments = imported.assessments;
      renderAssessments();
      if (imported.added || imported.updated) changed();
      status.textContent = imported.added || imported.updated
        ? `${imported.added} added, ${imported.updated} updated. Assign imported grades to a category.`
        : 'Available Crowdmark grades are already imported.';
    });
    const addAssessment = button('Add assessment', () => {
      config.assessments.push({ id: crypto.randomUUID(), name: '', category: '', grade: null, imported: false });
      renderAssessments();
      assessmentRows.lastElementChild?.querySelector('input')?.focus();
      changed();
    });
    buttons.append(importButton, addAssessment);
    assessments.append(buttons, assessmentRows);
    const forecast = section('Targets and what-if');
    const forecastFields = make('div', '', 'cbf-calculator-fields');
    const final = make('select');
    const scenario = make('select');
    const scenarioTools = make('div', '', 'cbf-calculator-fields');
    forecast.append(forecastFields, scenarioTools);
    const save = button('Save setup', saveSetup);
    save.classList.add('cbf-primary');
    const reload = button('Load saved setup', load);
    reload.hidden = true;
    const footer = make('footer', '', 'cbf-calculator-buttons');
    footer.append(save, reload);
    form.append(forecast, results, categories, assessments, rubric, footer);
    dialog.append(header, make('p', 'Unofficial estimates based on your settings.'), form, status);

    let course, scope, source = [], config, revision = 0, scenarioId = '', dirty = false, loaded = false;
    let editCount = 0, generation = 0, saving = false;
    const active = () => config?.scenarios.find(item => item.id === scenarioId);
    const isInvalid = () => !!form.querySelector('input:invalid');
    function changed() {
      dirty = true;
      editCount++;
      save.disabled = saving || isInvalid();
      status.textContent = 'Unsaved changes.';
      renderResults();
    }

    function renderCategories() {
      categoryRows.replaceChildren();
      for (const item of config.categories) {
        const row = make('div', '', 'cbf-calculator-category cbf-calculator-fields');
        const name = input('text', item.name, 'Category name', value => {
          item.name = value;
          for (const option of assessmentRows.querySelectorAll('option')) {
            if (option.value === item.id) option.textContent = value.trim() || 'Unnamed category';
          }
        });
        row.append(field('Category', name),
          field('Weight (%)', input('number', item.weight, 'Category weight (%)', value => { item.weight = value; }, 100)),
          field('Drop lowest', input('number', item.drop, 'Lowest assessments to drop', value => {
            item.drop = Number.isInteger(value) ? value : 0;
          }, model.limits.assessments - 1, '1')),
          button('Remove', () => {
            config.categories = config.categories.filter(row => row.id !== item.id);
            for (const entry of config.assessments) if (entry.category === item.id) entry.category = '';
            renderCategories();
            renderAssessments();
            changed();
          }));
        categoryRows.append(row);
      }
      addCategory.disabled = config.categories.length >= model.limits.categories;
    }

    function renderAssessments() {
      assessmentRows.replaceChildren();
      for (const item of config.assessments) {
        const row = make('div', '', 'cbf-calculator-assessment cbf-calculator-fields');
        const name = input('text', item.name, 'Assessment name', value => {
          item.name = value;
          const option = [...final.options].find(option => option.value === item.id);
          if (option) option.textContent = value.trim() || 'Unnamed assessment';
        });
        const category = make('select');
        options(category, 'Unassigned', config.categories.map(entry =>
          ({ ...entry, name: entry.name.trim() || 'Unnamed category' })), item.category);
        category.addEventListener('change', () => { item.category = category.value; changed(); });
        const grade = input('number', item.grade, 'Assessment grade (%)', value => { item.grade = value; });
        grade.readOnly = name.readOnly = item.imported;
        const nameField = field(item.imported ? 'Crowdmark assessment' : 'Assessment', name);
        row.append(nameField, field('Category', category), field('Grade (%)', grade));
        const selected = active();
        if (selected) row.append(field('What-if (%)', input('number', selected.grades[item.id], 'What-if grade (%)', value => {
          if (value === null) delete selected.grades[item.id];
          else selected.grades[item.id] = value;
        })));
        row.append(button('Remove', () => {
          config.assessments = config.assessments.filter(row => row.id !== item.id);
          for (const entry of config.scenarios) delete entry.grades[item.id];
          if (config.final === item.id) config.final = '';
          renderAssessments();
          changed();
        }));
        assessmentRows.append(row);
      }
      options(final, 'Choose an assessment', config.assessments.map(item =>
        ({ ...item, name: item.name.trim() || 'Unnamed assessment' })), config.final);
      addAssessment.disabled = config.assessments.length >= model.limits.assessments;
    }

    function renderScale() {
      scaleRows.replaceChildren();
      for (const entry of config.scale) {
        const row = make('div', '', 'cbf-calculator-fields');
        row.append(field('Grade label', input('text', entry.label, 'Grade label', value => { entry.label = value; })),
          field('Minimum (%)', input('number', entry.minimum, 'Minimum percentage', value => { entry.minimum = value; })),
          button('Remove', () => {
            config.scale = config.scale.filter(item => item.id !== entry.id);
            renderScale();
            changed();
          }));
        scaleRows.append(row);
      }
      addScale.disabled = config.scale.length >= model.limits.scale;
    }

    function renderScenarios() {
      const selected = active();
      options(scenario, 'Actual grades', config.scenarios.map(item => ({ ...item, name: item.name.trim() || 'Unnamed scenario' })), scenarioId);
      const add = button('Add scenario', () => {
        const item = { id: crypto.randomUUID(), name: 'Scenario ' + (config.scenarios.length + 1), grades: {} };
        config.scenarios.push(item);
        scenarioId = item.id;
        renderScenarios();
        renderAssessments();
        scenarioTools.querySelector('input')?.focus();
        changed();
      });
      add.disabled = config.scenarios.length >= model.limits.scenarios;
      scenarioTools.replaceChildren(field('Scenario', scenario), add);
      if (selected) scenarioTools.append(field('Scenario name', input('text', selected.name, 'Scenario name', value => {
        selected.name = value;
        scenario.selectedOptions[0].textContent = value.trim() || 'Unnamed scenario';
      })), button('Remove scenario', () => {
        config.scenarios = config.scenarios.filter(item => item.id !== selected.id);
        scenarioId = '';
        renderScenarios();
        renderAssessments();
        changed();
      }));
    }

    final.addEventListener('change', () => { config.final = final.value; changed(); });
    scenario.addEventListener('change', () => {
      scenarioId = scenario.value;
      renderScenarios();
      renderAssessments();
      save.disabled = !dirty || saving || isInvalid();
      renderResults();
    });

    function renderResults() {
      const setup = model.normalize(config);
      const overrides = active()?.grades || {};
      const estimates = model.calculate(setup, overrides);
      const display = value => {
        if (value === null) return 'Unavailable';
        const band = model.gradingLabel(setup.scale, value);
        return band ? `${pct(value)} (${band})` : pct(value);
      };
      const outcomes = make('dl');
      const result = (name, value) => outcomes.append(make('dt', name), make('dd', value));
      results.replaceChildren(make('h3', active() ? 'Unofficial scenario estimate' : 'Unofficial grade estimate'));
      if (isInvalid()) { results.append(make('p', 'Correct the invalid fields to see an estimate.')); return; }
      if (!estimates.weightsValid) {
        results.append(make('p', `Enter all category weights so they total 100%. Current total ${pct(estimates.weight)}.`));
        return;
      }
      result(active() ? 'Scenario grade on scored work' : 'Current grade on scored work', display(estimates.current));
      result('Projected course grade', display(estimates.projected));
      if (estimates.unassigned) results.append(make('p', `Assign ${estimates.unassigned} remaining assessments to categories.`));
      if (estimates.emptyCategories) results.append(make('p', 'Add an assessment to each weighted category for a projection.'));
      if (setup.target !== null && estimates.current !== null) {
        const gap = setup.target - estimates.current;
        result('Compared with target', Math.abs(gap) < 1e-9 ? 'At target' : `${format.format(Math.abs(gap))} points ${gap > 0 ? 'below' : 'above'} target`);
      }
      const requirement = calculation => {
        if (calculation.status === 'met' || calculation.status === 'reachable') return pct(calculation.grade);
        if (calculation.status === 'unreachable') return `Not reachable at 100% (maximum ${pct(calculation.maximum)})`;
        if (calculation.status === 'incomplete') return 'Assign categories and enter the other grades first.';
        return 'Unavailable';
      };
      if (setup.target !== null && estimates.remaining.some(id => id !== setup.final)) {
        result('Required score on each remaining assessment', requirement(model.required(setup, overrides, setup.target, estimates.remaining)));
      }
      if (setup.target !== null && setup.final) {
        result('Required final exam grade', requirement(model.required(setup, overrides, setup.target, [setup.final])));
      }
      results.append(outcomes);
    }

    function render() {
      forecastFields.replaceChildren(field('Target grade (%)', input('number', config.target, 'Target course grade (%)',
        value => { config.target = value; })), field('Final exam', final));
      renderCategories();
      renderAssessments();
      renderScenarios();
      renderScale();
      renderResults();
      importButton.disabled = !source.length;
      save.disabled = !dirty || saving;
    }

    async function load() {
      const current = ++generation;
      form.hidden = true;
      status.textContent = 'Loading saved setup…';
      const result = await request({ type: 'CBF_GRADE_CALCULATOR', course, action: 'read' });
      if (current !== generation || !dialog.open) return;
      if (!result?.ok) { status.textContent = 'Open a signed-in Crowdmark course to use the grade calculator.'; return; }
      config = model.normalize(result.config);
      revision = result.revision;
      scenarioId = '';
      dirty = false;
      loaded = true;
      reload.hidden = true;
      form.hidden = false;
      status.textContent = '';
      render();
    }

    async function saveSetup() {
      if (!loaded || saving || isInvalid()) return;
      const current = generation, before = editCount;
      saving = true;
      save.disabled = true;
      status.textContent = 'Saving…';
      const result = await request({ type: 'CBF_GRADE_CALCULATOR', course, action: 'save', revision, config: model.normalize(config) });
      if (current !== generation) return;
      saving = false;
      if (result?.ok) {
        revision = result.revision;
        dirty = editCount !== before;
        status.textContent = dirty ? 'Newer edits are unsaved.' : 'Saved on this device.';
      } else {
        status.textContent = result?.conflict ? 'This setup changed in another tab. Load the saved setup to continue.' : 'Could not save the setup.';
        reload.hidden = !result?.conflict;
      }
      save.disabled = !dirty || isInvalid();
    }

    return {
      open() {
        if (!course || dialog.open) return;
        if (!dialog.isConnected) document.body.append(dialog);
        dialog.showModal();
        if (!loaded) load();
      },
      update(next) {
        if (scope !== next.scope || course !== next.course) {
          if (dialog.open) dialog.close();
          generation++;
          loaded = saving = false;
          scope = next.scope;
        }
        course = next.course;
        source = next.source;
        importButton.disabled = !source.length;
      },
      clear() {
        generation++;
        loaded = saving = false;
        if (dialog.open) load();
      }
    };
  }
  root.CBFGradeCalculator = { create };
})(globalThis);
