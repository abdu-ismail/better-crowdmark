(function (root) {
  'use strict';
  const percent = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
  const marks = new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 });
  const dateLabel = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
  const statusOrder = ['graded', 'submitted', 'pending', 'upcoming', 'not-submitted', 'missing', 'unknown'];
  const statusLabels = {
    graded: 'Graded', submitted: 'Submitted', pending: 'Awaiting grading', upcoming: 'Upcoming',
    'not-submitted': 'Not submitted', missing: 'Missing', unknown: 'Unknown'
  };
  const showPercent = value => percent.format(value) + '%';

  function grade(item, cached) {
    const nativePercentage = Number.isFinite(item.percentage) ? item.percentage : null;
    const score = item.score;
    if (Number.isFinite(score?.earned) && score.possible > 0) {
      return { percentage: nativePercentage ?? score.earned / score.possible * 100,
        earned: score.earned, maximum: score.possible, nativePercentage, nativeMarks: true };
    }
    const weight = cached?.weighting;
    const comparable = nativePercentage !== null && weight?.points > 0
      && Math.abs(nativePercentage - weight.percentage) <= 0.51;
    return { percentage: nativePercentage, nativePercentage,
      earned: comparable ? Number((weight.points * weight.percentage / 100).toFixed(8)) : null,
      maximum: comparable ? weight.points : null, nativeMarks: false };
  }

  function record(item, cached, now) {
    const due = Date.parse(item.dueAt);
    const status = item.status === 'not-submitted' && Number.isFinite(due) && due < now
      ? 'missing' : item.status;
    // Prefer due dates so the trend follows coursework order when those dates are available.
    return { ...item, ...grade(item, cached), status,
      date: item.dueAt || item.submittedAt || item.gradedAt || item.availableAt };
  }

  function matches(item, query, filter) {
    if (query && !item.name.toLocaleLowerCase().includes(query)) return false;
    if (filter === 'ungraded') return ['submitted', 'pending', 'upcoming', 'not-submitted'].includes(item.status);
    return filter === 'all' || item.status === filter;
  }

  function compare(a, b, sort) {
    if (!sort || !a || !b) return 0;
    if (sort === 'name') return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    if (sort === 'status') return statusOrder.indexOf(a.status) - statusOrder.indexOf(b.status);
    const values = sort.startsWith('date') ? [a.date, b.date] : [a.percentage, b.percentage];
    if (values.some(value => value == null)) return Number(values[0] == null) - Number(values[1] == null);
    const numbers = sort.startsWith('date') ? values.map(Date.parse) : values;
    return (numbers[0] - numbers[1]) * (sort.endsWith('asc') ? 1 : -1);
  }

  function statistics(items) {
    const graded = items.filter(item => Number.isFinite(item.percentage));
    if (!graded.length) return null;
    const values = graded.map(item => item.percentage);
    const trend = graded.filter(item => Number.isFinite(Date.parse(item.date)))
      .sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
    return { count: values.length, average: values.reduce((total, value) => total + value, 0) / values.length,
      highest: Math.max(...values), lowest: Math.min(...values), trend };
  }

  function csv(items) {
    const quote = value => {
      let cell = String(value ?? '');
      if (typeof value === 'string' && /^[\s\uFEFF]*[=+\-@\t\r\n]/.test(cell)) cell = "'" + cell;
      return '"' + cell.replace(/"/g, '""') + '"';
    };
    return [
      ['Assignment', 'Status', 'Date', 'Percentage', 'Earned marks', 'Maximum marks'],
      ...items.map(item => [item.name, statusLabels[item.status], item.date,
        item.percentage == null ? null : String(Number(item.percentage.toFixed(6))) + '%',
        item.earned, item.maximum])
    ].map(row => row.map(quote).join(',')).join('\r\n') + '\r\n';
  }

  function create({ sortRows, openBulk, saveBlob, syncGrades, calculator, bulkButton }) {
    const make = (tag, text, className) => {
      const node = document.createElement(tag);
      if (text) node.textContent = text;
      if (className) node.className = className;
      return node;
    };
    const field = (text, input, className) => {
      const label = make('label', '', className);
      label.append(make('span', text, 'cbf-course-sr-only'), input);
      return label;
    };
    const select = (text, options) => {
      const input = make('select');
      for (const [value, name] of options) input.add(new Option(name, value));
      return [field(text, input, 'cbf-course-select-field'), input];
    };
    const action = (text, click) => {
      const button = make('button', text, 'link--button cbf-course-action');
      button.type = 'button';
      button.addEventListener('click', click);
      return button;
    };
    const panel = make('section', '', 'cbf-ui cbf-course-controls');
    panel.id = 'cbf-course-controls';
    panel.setAttribute('aria-label', 'BetterCrowdmark assignment tools');
    const controls = make('div', '', 'cbf-course-fields');
    const skip = action('Skip to assignments', () => {
      let first;
      for (const item of rows) {
        if (item.row.hasAttribute('data-cbf-course-filtered')) continue;
        if (!first || (first.row.compareDocumentPosition(item.row) & Node.DOCUMENT_POSITION_PRECEDING)) first = item;
      }
      first?.link.focus();
    });
    skip.classList.add('cbf-course-skip');
    const search = make('input');
    search.type = 'search';
    search.placeholder = 'Search assignments';
    const searchLabel = field('Search assignments', search, 'cbf-course-search');
    const [sortLabel, sort] = select('Sort assignments within categories', [
      ['', 'Sort: Crowdmark order'], ['grade-desc', 'Grade (highest first)'], ['grade-asc', 'Grade (lowest first)'],
      ['date-desc', 'Date (newest first)'], ['date-asc', 'Date (oldest first)'],
      ['name', 'Assignment name (A–Z)'], ['status', 'Grading status']
    ]);
    const [filterLabel, filter] = select('Assignment status', [
      ['all', 'All statuses'], ['graded', 'Graded'], ['ungraded', 'Ungraded'], ['missing', 'Missing']
    ]);
    controls.append(searchLabel, sortLabel, filterLabel);
    const actions = make('div', '', 'cbf-course-actions');
    const links = make('div', '', 'cbf-course-links');
    const matching = make('input');
    matching.type = 'checkbox';
    const matchingLabel = make('label', '', 'cbf-course-select-all');
    matchingLabel.append(matching, document.createTextNode('Select all matching'));
    const status = make('span', '', 'cbf-course-status');
    status.setAttribute('role', 'status');
    const download = action('Download selected PDFs', () => {
      openBulk(new Set(visibleItems().filter(item => selected.has(item.url)).map(item => item.url)), download);
    });
    download.setAttribute('aria-haspopup', 'dialog');
    const exportGrades = action('Export grades', () => {
      saveBlob(new Blob(['\uFEFF', csv([...items.values()])], { type: 'text/csv;charset=utf-8' }),
        CBFCommon.safeName(course?.name || course?.id || 'course') + '-grades.csv');
    });
    exportGrades.setAttribute('aria-label', 'Export course grades as CSV');
    const sync = action('Sync all grades', () => syncGrades());
    sync.id = 'cbf-course-sync';
    const calculatorButton = action('Grade calculator', () => calculator.open());
    calculatorButton.id = 'cbf-calculator-trigger';
    calculatorButton.setAttribute('aria-haspopup', 'dialog');
    const statsBody = make('div', '', 'cbf-course-stats-body');
    statsBody.id = 'cbf-course-stats';
    statsBody.hidden = true;
    const stats = action('Course statistics', () => {
      statsBody.hidden = !statsBody.hidden;
      stats.setAttribute('aria-expanded', String(!statsBody.hidden));
    });
    stats.classList.add('cbf-course-stats-trigger');
    stats.setAttribute('aria-controls', statsBody.id);
    stats.setAttribute('aria-expanded', 'false');
    links.append(download, exportGrades, sync, stats, calculatorButton);
    actions.append(matchingLabel, links);
    panel.append(skip, make('h2', 'BetterCrowdmark assignment tools'), controls, actions, status, statsBody);
    if (bulkButton) panel.append(bulkButton);

    const selected = new Set();
    const decorations = new Map();
    let items = new Map(), course, settings = {}, rows = [], currentScope, statsSignature, markProgress = '';
    const query = () => settings.courseSearch ? search.value.trim().toLocaleLowerCase() : '';
    const activeFilter = () => settings.courseFilter ? filter.value : 'all';
    const visibleItems = () => [...items.values()].filter(item => matches(item, query(), activeFilter()));
    const itemOrder = (a, b) => compare(items.get(a), items.get(b), settings.courseSort ? sort.value : '');

    function updateStats() {
      if (!settings.courseStats) return;
      const data = statistics([...items.values()]);
      const signature = JSON.stringify(data);
      if (signature === statsSignature) return;
      statsSignature = signature;
      statsBody.replaceChildren();
      if (!data) {
        statsBody.append(make('p', 'No percentage grades are available.'));
        return;
      }
      statsBody.append(make('p', 'Each available assessment counts equally. Crowdmark’s official course grade may use different weights.'));
      const metrics = make('dl', '', 'cbf-course-metrics');
      for (const [label, value] of [['Calculated average', data.average], ['Highest', data.highest], ['Lowest', data.lowest]]) {
        const metric = make('div');
        metric.append(make('dt', label), make('dd', showPercent(value)));
        metrics.append(metric);
      }
      statsBody.append(metrics, make('p', `${data.count} graded assessment${data.count === 1 ? '' : 's'} included`));
      if (data.trend.length < 2) {
        statsBody.append(make('p', 'A performance trend needs at least two graded assessments with dates.'));
        return;
      }
      const figure = make('figure');
      const chart = make('canvas');
      chart.width = 520;
      chart.height = 78;
      chart.setAttribute('role', 'img');
      chart.setAttribute('aria-label', 'Assessment percentages in date order: '
        + data.trend.map(item => showPercent(item.percentage)).join(', '));
      const ctx = chart.getContext('2d');
      const low = Math.min(0, data.lowest), high = Math.max(100, data.highest);
      const points = data.trend.map((item, index) => [8 + 504 * index / (data.trend.length - 1),
        70 - 62 * (item.percentage - low) / (high - low)]);
      const style = getComputedStyle(panel);
      ctx.strokeStyle = style.getPropertyValue('--cbf-line').trim();
      ctx.strokeRect(0.5, 0.5, 519, 77);
      ctx.strokeStyle = ctx.fillStyle = style.getPropertyValue('--cbf-brand').trim();
      ctx.lineWidth = 2;
      ctx.beginPath();
      points.forEach(([x, y], index) => index ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
      ctx.stroke();
      for (const [x, y] of points) {
        ctx.beginPath();
        ctx.arc(x, y, 3, 0, 2 * Math.PI);
        ctx.fill();
      }
      const first = dateLabel.format(new Date(data.trend[0].date));
      const last = dateLabel.format(new Date(data.trend.at(-1).date));
      figure.append(chart, make('figcaption', `Performance by assessment date · ${first} – ${last}`));
      statsBody.append(figure);
    }

    function present() {
      const visible = visibleItems();
      const matchingURLs = new Set(visible.map(item => item.url));
      skip.hidden = !settings.focusHighlights || !visible.length;
      for (const url of selected) if (!matchingURLs.has(url)) selected.delete(url);
      for (const { row, url } of rows) {
        row.toggleAttribute('data-cbf-course-filtered', !matchingURLs.has(url));
        const decoration = decorations.get(row);
        if (decoration?.checkbox) decoration.checkbox.checked = selected.has(url);
      }
      matching.checked = visible.length > 0 && selected.size === visible.length;
      matching.indeterminate = selected.size > 0 && !matching.checked;
      matching.disabled = !visible.length;
      download.disabled = !selected.size;
      download.hidden = !settings.courseSelect || !settings.bulk || !settings.courseSelectedDownload || !selected.size;
      const messages = [];
      if (items.size && !visible.length) messages.push(activeFilter() === 'missing'
        ? 'No matching assignments are confirmed missing.' : 'No matching assignments.');
      else if (matchingURLs.size !== items.size || selected.size) {
        messages.push(`${visible.length} matching${settings.courseSelect ? ` · ${selected.size} selected` : ''}`);
      }
      if (visible.length && settings.courseSort && sort.value.startsWith('date') && !visible.some(item => item.date)) {
        messages.push('No dates available for these assignments.');
      }
      if (settings.courseManualMarks && markProgress) messages.push(markProgress);
      const message = messages.join(' ');
      if (status.textContent !== message) status.textContent = message;
    }

    function clearRow(row, decoration) {
      row.removeAttribute('data-cbf-course-filtered');
      decoration?.checkbox?.remove();
      decoration?.percentage?.remove();
      decoration?.breakdown?.remove();
      decoration?.indicator?.remove();
    }

    function updateGrade(row, link, item, decoration) {
      const cell = CBFExtract.courseScoreCell(row);
      const parent = cell || link.parentElement;
      const showPercentage = settings.courseGrades && item.percentage != null && item.nativePercentage == null;
      const tone = settings.courseColors && item.percentage != null
        ? (item.percentage >= 80 ? 'high' : item.percentage >= 60 ? 'middle' : 'low') : '';
      if (showPercentage) {
        const score = decoration.percentage ||= make('strong', '', 'cbf-course-grade cbf-course-percentage');
        const value = showPercent(item.percentage);
        if (score.textContent !== value) score.textContent = value;
        if (cell && score.parentElement !== cell) cell.prepend(score);
        if (!cell && score.parentElement !== parent) parent.append(score);
      } else decoration.percentage?.remove();

      if (settings.courseGrades && item.maximum != null && !item.nativeMarks) {
        if (!decoration.breakdown) {
          decoration.breakdown = make('span', '', 'cbf-course-grade cbf-course-breakdown');
          decoration.breakdown.append(make('span'), make('span'));
        }
        const { breakdown } = decoration;
        const earned = 'Earned ' + marks.format(item.earned);
        const maximum = 'Max ' + marks.format(item.maximum);
        if (breakdown.firstElementChild.textContent !== earned) breakdown.firstElementChild.textContent = earned;
        if (breakdown.lastElementChild.textContent !== maximum) breakdown.lastElementChild.textContent = maximum;
        if (breakdown.parentElement !== parent) parent.append(breakdown);
      } else decoration.breakdown?.remove();

      if (tone) {
        const indicator = decoration.indicator ||= make('span', '', 'cbf-course-grade cbf-course-grade-indicator');
        indicator.setAttribute('aria-hidden', 'true');
        if (indicator.dataset.tone !== tone) indicator.dataset.tone = tone;
        const target = showPercentage ? decoration.percentage : parent;
        if (indicator.parentElement !== target) target.prepend(indicator);
      } else decoration.indicator?.remove();
    }

    function updateRow({ row, link, url }) {
      const item = items.get(url);
      const decoration = decorations.get(row) || {};
      decorations.set(row, decoration);
      if (settings.courseSelect) {
        if (!decoration.checkbox) {
          const input = decoration.checkbox = make('input', '', 'cbf-course-select');
          input.type = 'checkbox';
          input.addEventListener('change', () => {
            if (input.checked) selected.add(decoration.url);
            else selected.delete(decoration.url);
            present();
          });
        }
        decoration.url = url;
        const label = 'Select ' + item.name;
        if (decoration.checkbox.getAttribute('aria-label') !== label) decoration.checkbox.setAttribute('aria-label', label);
        if (decoration.checkbox.nextElementSibling !== link) link.before(decoration.checkbox);
      } else {
        decoration.checkbox?.remove();
        delete decoration.checkbox;
      }

      updateGrade(row, link, item, decoration);
    }

    function update(snapshot, nativeRows, preferences, cached, scope) {
      settings = preferences;
      if (scope !== currentScope) {
        search.value = sort.value = '';
        filter.value = 'all';
        selected.clear();
        statsBody.hidden = true;
        stats.setAttribute('aria-expanded', 'false');
        markProgress = '';
        currentScope = scope;
      }
      course = snapshot?.course;
      calculator?.update({ scope, course: settings.courseCalculator ? snapshot?.url : null,
        source: (snapshot?.assessments || []).map(item => {
          const score = grade(item, cached.get(item.id));
          const fromPoints = score.maximum > 0 ? score.earned / score.maximum * 100 : null;
          // Keep a published grade if the known points disagree by more than rounding.
          const exact = fromPoints !== null && Math.abs(fromPoints - score.percentage) <= 0.51;
          return { id: item.id, name: item.name, percentage: exact ? fromPoints : score.percentage };
        }).filter(item => item.percentage !== null) });
      const now = Date.now();
      const captured = new Map((snapshot?.assessments || []).map(item => [item.url, item]));
      rows = nativeRows.filter(({ url }) => captured.has(url));
      items = new Map(rows.map(({ url }) => {
        const item = captured.get(url);
        return [url, record(item, cached.get(item.id), now)];
      }));
      const live = new Set(rows.map(({ row }) => row));
      for (const [row, decoration] of decorations) if (!live.has(row)) {
        clearRow(row, decoration);
        decorations.delete(row);
      }
      if (!settings.courseSelect) selected.clear();
      for (const row of rows) updateRow(row);
      const hasRows = rows.length > 0;
      const canBulk = !!bulkButton && settings.bulk && !!snapshot?.assessments?.length;
      if (bulkButton) bulkButton.hidden = !canBulk;
      searchLabel.hidden = !hasRows || !settings.courseSearch;
      sortLabel.hidden = !hasRows || !settings.courseSort;
      filterLabel.hidden = !hasRows || !settings.courseFilter;
      matchingLabel.hidden = !hasRows || !settings.courseSelect || !settings.courseSelectAll;
      exportGrades.hidden = !hasRows || !settings.courseExport;
      sync.hidden = !hasRows || !settings.courseManualMarks;
      calculatorButton.hidden = !calculator || !settings.courseCalculator;
      stats.hidden = !hasRows || !settings.courseStats;
      if (stats.hidden) {
        statsBody.hidden = true;
        stats.setAttribute('aria-expanded', 'false');
      }
      if (!settings.courseFilter) filter.value = 'all';
      const anchor = rows[0]?.row.closest('table');
      const fallback = !anchor && course && (!calculatorButton.hidden || canBulk)
        && document.querySelector('main .main-header, [role="main"] .main-header, main h1, [role="main"] h1');
      if (anchor && [settings.courseSearch, settings.courseSort, settings.courseFilter, settings.courseSelect,
        settings.courseExport, settings.courseStats, settings.courseManualMarks, settings.courseCalculator, canBulk].some(Boolean)) {
        if (panel.nextElementSibling !== anchor) anchor.before(panel);
      } else if (fallback) {
        if (fallback.nextElementSibling !== panel) fallback.after(panel);
      } else panel.remove();
      present();
      updateStats();
    }

    search.addEventListener('input', present);
    filter.addEventListener('change', present);
    sort.addEventListener('change', () => {
      sortRows();
      present();
    });
    matching.addEventListener('change', () => {
      selected.clear();
      if (matching.checked) for (const item of visibleItems()) selected.add(item.url);
      present();
    });
    return { update, itemOrder, setMarkProgress(message, running = false) {
      if (message !== undefined) markProgress = message;
      sync.disabled = running;
      present();
    } };
  }

  root.CBFCourse = { create, grade, record, matches, compare, statistics, csv };
})(globalThis);
