'use strict';

const { defaults, assessmentURL, courseURL } = CBFCommon;
const $ = selector => document.querySelector(selector);
const inputs = [...document.querySelectorAll('[data-setting]')];
const nav = [...document.querySelectorAll('nav a')];
const actionStatus = $('#status');
const syncStatus = $('#cache-status');
const notice = $('#cache-notice');
const refreshButton = $('#cache-refresh');
const searchForm = $('#cache-search');
const searchResults = $('#cache-results');
const params = new URLSearchParams(location.search);
const workspace = params.has('workspace');
const sourceId = Number(params.get('source') || -1);
const appOrigin = 'https://app.crowdmark.com';
const sections = {
  dashboard: ['Dashboard', 'An overview of your saved Crowdmark activity.'],
  courses: ['Courses', 'Reopen courses you’ve visited or browse their saved assignments.'],
  analytics: ['Analytics', 'Review saved scores and changes to question grades.'],
  assignments: ['Assignments', 'Find assignments from the Crowdmark pages you’ve visited.'],
  feedback: ['Feedback', 'Find assessments by the feedback you received.'],
  'study-tools': ['Study Tools', 'Continue reviewing corrections on your bookmarked assignments.'],
  settings: ['Settings', 'Adjust how BetterCrowdmark works in your browser.']
};
const statusLabels = {
  graded: 'Graded', pending: 'Pending', submitted: 'Submitted',
  'not-submitted': 'Not submitted', upcoming: 'Upcoming'
};
const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
let data = null;
let pending = true;
let dataRequest = 0;
let searchRequest = 0;
let preferenceRequest = 0;
let courseById = new Map();
let assessments = [];
let scoresByCourse = new Map();

function element(tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text || '';
  if (className) node.className = className;
  return node;
}

function link(url, label, external = true) {
  if (!url) return element('span', label);
  const anchor = element('a', label);
  anchor.href = url;
  if (external) {
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
  }
  return anchor;
}

function empty(message) {
  return element('p', message, 'empty');
}

function unavailable(fallback) {
  if (pending) return 'Checking local data…';
  return data ? fallback : 'Connect a signed-in Crowdmark tab to see your saved data.';
}

function notify(message, tone = 'neutral') {
  actionStatus.dataset.tone = tone;
  actionStatus.textContent = message;
}

async function send(message) {
  try {
    return await chrome.runtime.sendMessage(message);
  } catch {
    return { ok: false, error: 'BetterCrowdmark could not connect. Reload the extension and try again.' };
  }
}

function selectSection(focus = false) {
  const hash = location.hash.slice(1);
  const section = Object.hasOwn(sections, hash) ? hash : 'dashboard';
  const [title, description] = sections[section];
  $('#page-title').textContent = title;
  $('#page-description').textContent = description;
  for (const item of nav) {
    const active = item.hash === '#' + section;
    if (active) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
    $(item.hash.replace('#', '#view-')).hidden = !active;
  }
  document.title = title + ' · BetterCrowdmark';
  if (focus) $('#page-title').focus();
}

function table(columns, rows, label) {
  const scroller = element('div', '', 'table-scroll');
  scroller.tabIndex = 0;
  scroller.setAttribute('role', 'region');
  scroller.setAttribute('aria-label', label);
  const grid = element('table');
  const header = grid.createTHead().insertRow();
  for (const column of columns) {
    const cell = element('th', column);
    cell.scope = 'col';
    header.append(cell);
  }
  const body = grid.createTBody();
  for (const values of rows) {
    const row = body.insertRow();
    values.forEach((value, index) => {
      const cell = element(index === 0 ? 'th' : 'td');
      if (index === 0) cell.scope = 'row';
      cell.append(value);
      row.append(cell);
    });
  }
  scroller.append(grid);
  return scroller;
}

function assignmentLink(item) {
  return link(assessmentURL('/student/assessments/' + item.id), item.name || item.id);
}

function renderBookmarks() {
  const bookmarks = $('#bookmarks');
  const study = $('#study-bookmarks');
  bookmarks.replaceChildren();
  study.replaceChildren();
  for (const [url, title] of Object.entries(data?.bookmarks || {}).reverse()) {
    const canonical = assessmentURL(url);
    if (!canonical) continue;
    const name = title || 'Assignment';
    const row = element('div', '', 'item-row');
    const remove = element('button', 'Remove', 'cbf-button');
    remove.type = 'button';
    remove.setAttribute('aria-label', 'Remove bookmark for ' + name);
    remove.onclick = async () => {
      remove.disabled = true;
      const result = await send({ type: 'CBF_CACHE_SAVED', action: 'remove', url: canonical });
      if (!result.ok) {
        remove.disabled = false;
        notify(result.error || 'Could not remove this bookmark. Check your Crowdmark account and try again.', 'error');
        return;
      }
      const restoreFocus = document.activeElement === remove || document.activeElement === document.body;
      await loadData();
      if (restoreFocus) (bookmarks.querySelector('a') || $('#page-title')).focus();
      notify('Bookmark removed.', 'success');
    };
    row.append(link(canonical, name), remove);
    bookmarks.append(row);

    const review = element('div', '', 'item-row');
    const count = data.correctionCounts?.[canonical] || 0;
    review.append(link(canonical, name), element('span', count + ' addressed', 'pill'));
    study.append(review);
  }
  if (!bookmarks.childElementCount) {
    const message = unavailable('Use Bookmark in a Crowdmark assessment to save it here.');
    bookmarks.append(empty(message));
    study.append(empty(message));
  }
}

function courseName(id) {
  const course = courseById.get(id);
  return course?.code || course?.name || 'Course unavailable';
}

function renderCourses() {
  const container = $('#course-list');
  container.replaceChildren();
  const counts = new Map();
  for (const item of assessments) counts.set(item.courseId, (counts.get(item.courseId) || 0) + 1);
  for (const course of courseById.values()) {
    const card = element('article', '', 'card course-card');
    const heading = element('h2');
    heading.append(link(courseURL(appOrigin + '/student/courses/' + course.id), course.name || course.code || course.id));
    const details = [course.code !== course.name && course.code, course.term].filter(Boolean).join(' · ');
    const count = counts.get(course.id) || 0;
    const browse = link('#assignments', count === 1 ? '1 saved assignment' : count + ' saved assignments', false);
    browse.onclick = () => {
      $('#course-filter').value = course.id;
      $('#assignment-query').value = '';
      renderAssignments();
    };
    card.append(heading);
    if (details) card.append(element('p', details, 'muted'));
    card.append(count ? browse : element('p', 'No assignments saved yet.', 'muted'));
    container.append(card);
  }
  if (!container.childElementCount) container.append(empty(unavailable('Open and sync a Crowdmark course to see it here.')));
}

function renderAssignments() {
  const container = $('#assignment-list');
  const term = $('#assignment-query').value.trim().toLocaleLowerCase();
  const course = $('#course-filter').value;
  const matching = assessments.filter(item => (!course || item.courseId === course)
    && (item.name || item.id).toLocaleLowerCase().includes(term));
  container.replaceChildren();
  if (!matching.length) {
    const message = term || course ? 'No assignments match your filters.' : 'Visit a course or assessment to populate this list.';
    container.append(empty(unavailable(message)));
    return;
  }
  const rows = matching.map(item => [
    assignmentLink(item), courseName(item.courseId),
    element('span', statusLabels[item.status] || 'Unavailable', item.status === 'graded' ? 'pill pill-positive' : 'pill'),
    item.score ? number.format(item.score.earned) + ' / ' + number.format(item.score.possible) : '—',
    item.dueAt ? date.format(new Date(item.dueAt)) : '—'
  ]);
  container.append(table(['Assignment', 'Course', 'Status', 'Score', 'Due date'], rows, 'Saved assignments'));
}

function renderAnalytics() {
  const analytics = $('#analytics');
  const grades = $('#cache-grades');
  const rows = [...scoresByCourse].map(([id, score]) => [
    id ? courseName(id) : 'Unlinked scores', String(score.count),
    number.format(score.earned) + ' / ' + number.format(score.possible),
    number.format(score.earned / score.possible * 100) + '%'
  ]);
  const history = (data?.history || []).flatMap(question => question.grades.slice().reverse().map(grade => [
    question.name || 'Question', date.format(new Date(grade.at)),
    number.format(grade.earned) + ' / ' + number.format(grade.possible)
  ]));
  analytics.replaceChildren(rows.length ? table(['Course', 'Scores', 'Points', 'Percentage'], rows, 'Scores by course')
    : empty(unavailable('Visit a graded assignment to see its score here.')));
  grades.replaceChildren(history.length ? table(['Question', 'Date observed', 'Score'], history, 'Question grade history')
    : empty(unavailable('Open and sync a graded assessment to view any saved question scores.')));
}

function render() {
  const records = data?.overview || [];
  const courses = records.filter(item => item.kind === 'course')
    .sort((a, b) => (a.name || a.code || a.id).localeCompare(b.name || b.code || b.id));
  courseById = new Map(courses.map(course => [course.id, course]));
  assessments = records.filter(item => item.kind === 'assessment')
    .sort((a, b) => (b.dueAt || '').localeCompare(a.dueAt || '') || (a.name || a.id).localeCompare(b.name || b.id));
  scoresByCourse = new Map();
  let graded = 0;
  for (const item of assessments) {
    if (item.status === 'graded' || item.score) graded++;
    if (!item.score) continue;
    const id = courseById.has(item.courseId) ? item.courseId : null;
    const score = scoresByCourse.get(id) || { count: 0, earned: 0, possible: 0 };
    score.count++;
    score.earned += item.score.earned;
    score.possible += item.score.possible;
    scoresByCourse.set(id, score);
  }
  $('#course-count').textContent = data ? courses.length : '—';
  $('#assignment-count').textContent = data ? assessments.length : '—';
  $('#graded-count').textContent = data ? graded : '—';
  const filter = $('#course-filter');
  const selected = filter.value;
  filter.replaceChildren(new Option('All courses', ''), ...courses.map(course =>
    new Option(course.name || course.code || course.id, course.id)));
  if (courseById.has(selected)) filter.value = selected;
  renderBookmarks();
  renderCourses();
  renderAssignments();
  renderAnalytics();
}

function syncMessage(message, tone = 'neutral', loading = false) {
  notice.dataset.tone = tone;
  syncStatus.textContent = message;
  $('#cache-spinner').hidden = !loading;
  refreshButton.disabled = loading;
  searchForm.querySelector('button').disabled = loading;
}

function clearSearch() {
  searchRequest++;
  searchResults.hidden = true;
  searchResults.replaceChildren();
  searchResults.removeAttribute('aria-busy');
}

async function loadData(type = 'CBF_CACHE_STATUS', clear = false) {
  const request = ++dataRequest;
  clearSearch();
  pending = true;
  if (clear) {
    data = null;
    render();
  }
  syncMessage(type === 'CBF_CACHE_REFRESH' ? 'Syncing the current Crowdmark page…' : 'Checking local data…', 'neutral', true);
  const result = await send({ type, overview: true });
  const fallback = !result.ok && type === 'CBF_CACHE_REFRESH'
    ? await send({ type: 'CBF_CACHE_STATUS', overview: true }) : null;
  if (request !== dataRequest) return;
  pending = false;
  data = result.ok ? result : fallback?.ok ? fallback : null;
  if (!result.ok) {
    syncMessage(result.error || 'Could not access local data.', 'error');
  } else if (result.lastSync) {
    const time = new Date(result.lastSync).toLocaleString();
    syncMessage((type === 'CBF_CACHE_REFRESH' ? 'Page synced · ' : 'Last synced ') + time, 'success');
  } else {
    syncMessage('No pages synced yet. Visit a course or assessment, then sync it here.');
  }
  render();
}

async function loadSettings() {
  const request = ++preferenceRequest;
  try {
    const { settings } = await chrome.storage.local.get('settings');
    if (request !== preferenceRequest) return;
    const values = { ...defaults, ...settings };
    for (const input of inputs) {
      const value = values[input.dataset.setting];
      if (input.type === 'checkbox') input.checked = value;
      else input.value = value;
    }
    updateRanges();
  } catch {
    notify('Could not load settings. Reload the extension and try again.', 'error');
  }
}

function updateRanges() {
  for (const input of inputs.filter(control => control.type === 'range')) {
    const width = input.dataset.setting === 'annotationWidth';
    const value = input.value + (width ? '%' : ' px');
    $(width ? '#width-value' : '#size-value').value = value;
    input.setAttribute('aria-valuetext', input.value + (width ? ' percent' : ' pixels'));
  }
}

for (const input of inputs) {
  input.addEventListener('input', updateRanges);
  input.addEventListener('change', async () => {
    const result = await send({ type: 'CBF_CACHE_PREF', key: input.dataset.setting,
      value: input.type === 'checkbox' ? input.checked : Number(input.value) });
    notify(result.ok ? 'Setting saved.' : result.error || 'Could not save the setting.', result.ok ? 'success' : 'error');
    if (!result.ok) await loadSettings();
  });
}

$('#reset').onclick = async event => {
  const button = event.currentTarget;
  button.disabled = true;
  const result = await send({ type: 'CBF_CACHE_RESET_PREFS' });
  button.disabled = false;
  notify(result.ok ? 'Settings reset.' : result.error || 'Could not reset settings.', result.ok ? 'success' : 'error');
  await loadSettings();
};

$('#cache-clear').onclick = async event => {
  if (!confirm('Clear BetterCrowdmark data for all students in this browser profile?')) return;
  const button = event.currentTarget;
  button.disabled = true;
  const result = await send({ type: 'CBF_CACHE_CLEAR' });
  button.disabled = false;
  notify(result.ok ? 'Local data cleared.' : result.error || 'Could not clear local data.', result.ok ? 'success' : 'error');
  await Promise.all([loadSettings(), loadData('CBF_CACHE_STATUS', true)]);
};

$('#assignment-query').oninput = renderAssignments;
$('#course-filter').onchange = renderAssignments;
$('.skip-link').onclick = event => {
  event.preventDefault();
  $('#main').focus();
};
refreshButton.onclick = () => loadData('CBF_CACHE_REFRESH');
searchForm.onsubmit = async event => {
  event.preventDefault();
  const request = ++searchRequest;
  const query = $('#cache-query').value.trim();
  searchResults.hidden = false;
  if (!/[\p{L}\p{N}]{3}/u.test(query)) {
    searchResults.removeAttribute('aria-busy');
    searchResults.replaceChildren(empty('Enter a word with at least three letters or numbers.'));
    return;
  }
  searchResults.setAttribute('aria-busy', 'true');
  searchResults.replaceChildren(empty('Searching saved feedback…'));
  const result = await send({ type: 'CBF_CACHE_STATUS', query });
  if (request !== searchRequest) return;
  searchResults.removeAttribute('aria-busy');
  if (!result.ok || !result.matches?.length) {
    const message = result.ok ? 'No assessments matched those keywords.' : result.error || 'Unable to search feedback.';
    searchResults.replaceChildren(empty(message));
    notify(message, result.ok ? 'neutral' : 'error');
    return;
  }
  const list = element('ul', '', 'result-list');
  for (const match of result.matches) {
    const item = element('li');
    item.append(assignmentLink(match));
    list.append(item);
  }
  searchResults.replaceChildren(list);
  notify(result.matches.length + (result.matches.length === 1 ? ' assessment found.' : ' assessments found.'));
};

document.body.classList.toggle('is-workspace', workspace);
const workspaceLink = $('#workspace-link');
workspaceLink.hidden = workspace;
if (!workspace) {
  workspaceLink.onclick = async event => {
    event.preventDefault();
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
    const url = new URL(chrome.runtime.getURL('popup.html'));
    url.searchParams.set('workspace', '');
    if (tab?.url?.startsWith(appOrigin + '/')) url.searchParams.set('source', tab.id);
    url.hash = location.hash || 'dashboard';
    await chrome.tabs.create({ url: url.href }).catch(() => notify('Could not open the full dashboard.', 'error'));
  };
} else {
  const recheck = () => {
    if (document.visibilityState === 'visible') loadData('CBF_CACHE_STATUS', true);
  };
  window.addEventListener('focus', recheck);
  chrome.runtime.onMessage.addListener((message, sender) => {
    if (sender.id === chrome.runtime.id && !sender.tab
        && message?.type === 'CBF_CACHE_UPDATED' && message.tabId === sourceId) recheck();
  });
  chrome.tabs.onRemoved.addListener(id => { if (id === sourceId) recheck(); });
  chrome.tabs.onUpdated.addListener((id, change) => {
    if (id === sourceId && (change.url || change.status === 'complete')) recheck();
  });
}
window.addEventListener('hashchange', () => {
  notify('');
  selectSection(true);
});
selectSection();
loadSettings();
loadData();
