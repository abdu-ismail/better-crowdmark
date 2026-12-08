/* Optional saved-data tools beside Crowdmark's native student content. */
(function (root) {
  'use strict';

  const { assessmentURL, courseURL, studyRoute } = CBFCommon;
  const coursesURL = 'https://app.crowdmark.com/student/courses';
  const labels = {
    index: 'BetterCrowdmark saved activity',
    course: 'BetterCrowdmark course tools',
    assessment: 'BetterCrowdmark question history'
  };
  const statuses = { graded: 'Graded', pending: 'Pending', submitted: 'Submitted',
    'not-submitted': 'Not submitted', missing: 'Missing', upcoming: 'Upcoming' };
  const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
  const gradeText = value => Number.isFinite(value) ? number.format(value) + '%' : 'Unavailable';
  const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
  const make = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const details = make('details', '', 'cbf-ui cbf-study');
  details.id = 'cbf-study';
  const summary = make('summary');
  const body = make('div', '', 'cbf-study-body');
  details.append(summary, body);
  let route, identity, revision = 0;

  function link(url, label) {
    const node = make(url ? 'a' : 'span', label);
    if (url) node.href = url;
    return node;
  }

  function assignmentLink(item) {
    return link(assessmentURL('/student/assessments/' + item.id), item.name || item.id);
  }

  function table(label, headings, rows) {
    const wrapper = make('div', '', 'cbf-study-table');
    wrapper.tabIndex = 0;
    wrapper.setAttribute('role', 'region');
    wrapper.setAttribute('aria-label', label);
    const grid = make('table');
    const head = grid.createTHead().insertRow();
    for (const heading of headings) {
      const cell = make('th', heading);
      cell.scope = 'col';
      head.append(cell);
    }
    const content = grid.createTBody();
    for (const values of rows) {
      const row = content.insertRow();
      values.forEach((value, index) => {
        const cell = make(index ? 'td' : 'th');
        if (!index) cell.scope = 'row';
        cell.append(value);
        row.append(cell);
      });
    }
    wrapper.append(grid);
    return wrapper;
  }

  function request(action, fields) {
    return chrome.runtime.sendMessage({ type: 'CBF_CACHE_STUDY', action, url: route.url, ...fields })
      .catch(() => ({ ok: false, error: 'BetterCrowdmark could not access saved data.' }));
  }

  function current(version) {
    return version === revision && details.open && details.isConnected
      && studyRoute(location.href)?.url === route?.url && CBFCachePage.identity() === identity;
  }

  function savedLinks(data, courses) {
    const group = make('section');
    const list = make('ul');
    group.append(make('h3', 'Saved assignments'), list);
    for (const [url, name] of Object.entries(data.bookmarks || {}).reverse()) {
      const canonical = assessmentURL(url);
      if (!canonical) continue;
      const row = make('li');
      const remove = make('button', 'Remove', 'cbf-button');
      remove.type = 'button';
      remove.setAttribute('aria-label', 'Remove bookmark for ' + name);
      remove.addEventListener('click', async () => {
        const version = revision;
        remove.disabled = true;
        const result = await request('remove', { assessmentURL: canonical });
        if (!current(version)) return;
        if (result?.ok) {
          const next = row.nextElementSibling || row.previousElementSibling;
          row.remove();
          (next?.querySelector('a') || summary).focus();
          if (!list.children.length) list.append(make('li', 'Bookmark a returned assessment to save it here.'));
        } else {
          remove.disabled = false;
          const notice = make('span', result?.error || 'Could not remove the bookmark.');
          notice.setAttribute('role', 'status');
          row.append(notice);
        }
      });
      row.append(link(canonical, name || 'Assignment'), ' · ' + (data.correctionCounts?.[canonical] || 0) + ' addressed ', remove);
      list.append(row);
    }
    if (!list.children.length) list.append(make('li', 'Bookmark a returned assessment to save it here.'));
    if (courses.size) {
      const courseList = make('ul');
      for (const course of courses.values()) {
        const row = make('li');
        row.append(link(courseURL(coursesURL + '/' + course.id), course.name || course.code || course.id));
        if (course.term) row.append(' · ' + course.term);
        courseList.append(row);
      }
      group.append(make('h3', 'Cached courses'), courseList);
    }
    return group;
  }

  function scoreSummary(assessments, courses) {
    const scores = new Map();
    for (const { courseId, weighting } of assessments) {
      if (!weighting) continue;
      const total = scores.get(courseId) || { weightedSum: 0, weight: 0, count: 0 };
      total.weightedSum += weighting.percentage * weighting.points;
      total.weight += weighting.points;
      total.count++;
      scores.set(courseId, total);
    }
    const section = make('section');
    section.append(make('h3', 'Cached grade summary'));
    const rows = [...scores].map(([id, total]) => [courses.get(id)?.name || (id ? 'Course' : 'Unlinked scores'),
      String(total.count), gradeText(total.weightedSum / total.weight)]);
    if (rows.length) {
      section.append(make('p', 'Weighted by available point totals. Crowdmark may use different course weights.'),
        table('Cached grades by course', ['Course', 'Grades', 'Percentage'], rows));
    } else section.append(make('p', assessments.some(item => item.percentage != null)
      ? 'Course-list percentages are shown under Cached assignments and grades.'
      : 'Grades appear here after Crowdmark publishes them on the course page.'));
    return section;
  }

  function assignments(assessments, courses) {
    const section = make('details');
    const controls = make('div', '', 'cbf-study-filters');
    const query = make('input');
    query.type = 'search';
    const queryLabel = make('label', 'Assignment name');
    queryLabel.append(query);
    const coursesFilter = make('select');
    coursesFilter.append(new Option('All courses', ''), ...Array.from(courses.values(), course =>
      new Option(course.name || course.code || course.id, course.id)));
    controls.append(queryLabel);
    if (route.type === 'index') {
      const courseLabel = make('label', 'Course');
      courseLabel.append(coursesFilter);
      controls.append(courseLabel);
    }
    const results = make('div');
    function render() {
      const term = query.value.trim().toLocaleLowerCase();
      const rows = assessments.filter(item => (!coursesFilter.value || item.courseId === coursesFilter.value)
        && (item.name || item.id).toLocaleLowerCase().includes(term)).map(item => [
        assignmentLink(item), courses.get(item.courseId)?.code || courses.get(item.courseId)?.name || '—',
        Object.hasOwn(statuses, item.status) ? statuses[item.status] : '—',
        gradeText(item.percentage),
        item.dueAt ? date.format(new Date(item.dueAt)) : '—'
      ]);
      results.replaceChildren(rows.length ? table('Cached assignments', ['Assignment', 'Course', 'Status', 'Grade', 'Due date'], rows)
        : make('p', 'No cached assignments match.'));
    }
    query.addEventListener('input', render);
    coursesFilter.addEventListener('change', render);
    section.addEventListener('toggle', () => { if (section.open) render(); });
    section.append(make('summary', 'Cached assignments and grades'), controls, results);
    if (route.type === 'course' && assessments.some(item => item.percentage != null)) section.open = true;
    return section;
  }

  function feedbackSearch() {
    const form = make('form', '', 'cbf-study-filters');
    form.setAttribute('role', 'search');
    form.setAttribute('aria-label', 'Saved feedback');
    const label = make('label', 'Feedback keywords');
    const query = make('input');
    query.type = 'search'; query.required = true; query.maxLength = 180;
    label.append(query);
    const submit = make('button', 'Search', 'cbf-button');
    submit.type = 'submit';
    const status = make('p');
    status.setAttribute('role', 'status');
    const results = make('ul');
    form.append(label, submit);
    let search = 0;
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const version = revision, sequence = ++search;
      results.replaceChildren();
      const term = query.value.trim();
      if (!/[\p{L}\p{N}]{3}/u.test(term)) {
        status.textContent = 'Enter a word with at least three letters or numbers.';
        return;
      }
      status.textContent = 'Searching saved feedback…';
      const result = await request('search', { query: term });
      if (!current(version) || sequence !== search) return;
      if (!result?.ok) {
        status.textContent = result?.error || 'Could not search feedback.';
        return;
      }
      status.textContent = result.matches.length ? 'Matching assessments' : 'No assessments matched those keywords.';
      for (const match of result.matches) {
        const item = make('li');
        item.append(assignmentLink(match));
        results.append(item);
      }
    });
    const group = make('section');
    group.append(make('h3', 'Search saved feedback'), form, status, results);
    return group;
  }

  async function load() {
    const version = ++revision;
    const status = make('p', 'Loading saved activity…');
    status.setAttribute('role', 'status');
    body.replaceChildren(status);
    const data = await request('read');
    if (!current(version)) return;
    if (!data?.ok) {
      status.textContent = data?.error || 'Saved activity is unavailable.';
      return;
    }
    body.replaceChildren();
    if (route.type === 'assessment') {
      const rows = data.history.flatMap(question => question.grades.slice().reverse().map(grade => [
        question.name || 'Question', date.format(new Date(grade.at)),
        gradeText(grade.percentage)
      ]));
      body.append(rows.length ? table('Question grade history', ['Question', 'Date observed', 'Grade'], rows)
        : make('p', 'No question scores have been saved for this assessment.'));
      if (data.history.some(question => question.grades.some(grade => grade.percentage == null))) {
        body.append(make('p', 'Question percentages need both earned and available points.'));
      }
      if (data.annotations) {
        const types = data.annotations.types.filter(type => type !== 'unknown').join(', ');
        body.append(make('p', `${data.annotations.layers} annotation layers across ${data.annotations.pages} submission pages${types ? ' (' + types + ')' : ''}.`));
      }
    } else {
      const records = data.overview || [];
      const courses = new Map(records.filter(item => item.kind === 'course').map(course => [course.id, course]));
      const grades = records.filter(item => item.kind === 'assessment')
        .sort((a, b) => (b.dueAt || '').localeCompare(a.dueAt || '') || (a.name || a.id).localeCompare(b.name || b.id));
      if (route.type === 'index') body.append(savedLinks(data, courses));
      body.append(scoreSummary(grades, courses), assignments(grades, courses), feedbackSearch());
    }
    if (route.type !== 'index') body.append(link(coursesURL, 'Saved activity on Crowdmark Courses'));
  }

  function anchorFor(scope) {
    if (scope?.type === 'assessment') return document.querySelector('main .cm-assignment__header:has(.score-view__actions)');
    return scope ? document.querySelector('main .main-header') : null;
  }

  function close() {
    revision++;
    details.open = false;
    body.replaceChildren();
  }

  function mount() {
    const scope = studyRoute(location.href);
    const anchor = anchorFor(scope);
    const student = anchor ? CBFCachePage.identity() : null;
    if (route?.url !== scope?.url || identity !== student) close();
    route = scope; identity = student;
    if (!anchor || !identity) details.remove();
    else if (anchor.nextElementSibling !== details) {
      summary.textContent = labels[route.type];
      anchor.after(details);
    }
  }

  details.addEventListener('toggle', () => { if (details.open) load(); else close(); });
  details.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !details.open) return;
    close();
    summary.focus();
    event.preventDefault();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && details.open) load();
  });
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (!['CBF_STUDY_OPEN', 'CBF_STUDY_CLOSE', 'CBF_STUDY_READY'].includes(message?.type) || sender.id !== chrome.runtime.id
        || sender.tab || sender.url !== chrome.runtime.getURL('popup.html')) return;
    if (message.type === 'CBF_STUDY_CLOSE') { close(); respond({ ok: true }); return; }
    if (message.type === 'CBF_STUDY_READY') {
      const scope = studyRoute(location.href);
      respond({ ok: scope?.url === message.url && !!anchorFor(scope) && !!CBFCachePage.identity() });
      return;
    }
    mount();
    if (!details.isConnected || route.url !== message.url) { respond({ ok: false }); return; }
    details.open = true;
    summary.focus();
    respond({ ok: true });
  });

  root.CBFStudy = {
    mount,
    needsMount() {
      const anchor = anchorFor(studyRoute(location.href));
      return anchor ? anchor.nextElementSibling !== details : details.isConnected;
    },
    refreshHistory(url) {
      if (route?.type === 'assessment' && route.url === url && current(revision)) load();
    }
  };
})(globalThis);
