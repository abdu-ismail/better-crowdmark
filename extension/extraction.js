/* Local, read-only extraction from the Crowdmark UI already rendered for this student.
 * No endpoints, cookies, tokens, or hidden application state are read.
 */
(function (root) {
  'use strict';

  /**
   * @typedef {{earned:number, possible:number|null, raw:string}} CBFScore
   * @typedef {{season:string, year:number, label:string}} CBFTerm
   * @typedef {{id:string|null, url:string, name:string, status:string, dueAt:string|null, availableAt:string|null, submittedAt:string|null, gradedAt:string|null, score:CBFScore|null, percentage:number|null, source:string}} CBFAssessmentSummary
   * @typedef {{id:string|null, name:string|null, code:string|null, term:CBFTerm|null, url:string|null}} CBFCourse
   * @typedef {{id:string|null, name:string, score:CBFScore|null, pageNumbers:number[]}} CBFQuestion
   * @typedef {{id:string|null, questionId:string|null, question:string, pageNumber:number, text:string, author:string|null, authorRole:'ta'|'instructor'|'unknown', x:number, y:number, source:string}} CBFComment
   * @typedef {{id:string, name:string, url:string, status:'unknown'|'pending'|'graded'|'submitted'|'not-submitted'|'upcoming', dueAt:string|null, availableAt:string|null, submittedAt:string|null, gradedAt:string|null, score:CBFScore|null, questions:CBFQuestion[], questionScores:object[], feedback:CBFComment[], rubric:CBFRubricCriterion[], submissionPages:CBFSubmissionPage[]}} CBFAssessment
   * @typedef {{id:string|null, criterion:string, score:CBFScore|null, feedback:string|null}} CBFRubricCriterion
   * @typedef {{id:string|null, questionId:string|null, question:string, pageNumber:number, image:{url:string|null, alt:string|null, width:number|null, height:number|null}|null, annotations:{count:number,types:string[]}}} CBFSubmissionPage
   * @typedef {{schemaVersion:1, pageType:'index'|'course'|'assessment'|'unknown', url:string|null, extractedAt:string, course:CBFCourse|null, courses:CBFCourse[], term:CBFTerm|null, assessments:CBFAssessmentSummary[], assessment:CBFAssessment|null, availability:{courses:boolean, assessments:boolean, scores:boolean, questionScores:boolean, feedback:boolean, rubric:boolean, annotatedSubmissionImages:boolean}, warnings:string[]}} CBFExtraction
   */

  const COURSE_PATH = /^\/student\/courses\/([^/]+)\/?$/;
  const ASSESSMENT_PATH = /^\/student\/assessments\/([^/]+)\/?$/;
  const clean = value => String(value || '').replace(/\s+/g, ' ').trim();
  const text = node => clean(node?.innerText ?? node?.textContent ?? '');
  const safeQuery = (node, selector) => {
    try { return node?.querySelectorAll ? Array.from(node.querySelectorAll(selector)) : []; }
    catch { return []; }
  };
  const first = (node, selectors) => {
    for (const selector of selectors) {
      const found = safeQuery(node, selector).find(visible);
      if (found) return found;
    }
    return null;
  };
  function visible(node) {
    if (!node || node.hidden || node.getAttribute?.('aria-hidden') === 'true') return false;
    if (node.closest?.('[hidden], [aria-hidden="true"], #cbf-study, .cbf-course-grade')) return false;
    if (typeof node.getClientRects === 'function' && node.getClientRects().length === 0) return false;
    if (root.getComputedStyle && ['hidden', 'collapse'].includes(root.getComputedStyle(node).visibility)) return false;
    return true;
  }
  // Suspend only BetterCrowdmark's presentation filter during synchronous reads.
  function withNativeCourseRows(doc, read) {
    const html = doc?.documentElement;
    if (!html?.hasAttribute?.('data-cbf-course-filter')) return read();
    html.removeAttribute('data-cbf-course-filter');
    try { return read(); }
    finally { html.setAttribute('data-cbf-course-filter', ''); }
  }
  function fieldText(node) {
    if (!visible(node)) return '';
    if (!node.childNodes) return text(node);
    return clean(Array.from(node.childNodes, child => child.nodeType === 3 ? child.nodeValue
      : child.nodeType === 1 ? fieldText(child) : '').join(' '));
  }
  function route(input) {
    try {
      const url = new URL(input, 'https://app.crowdmark.com');
      if (url.origin !== 'https://app.crowdmark.com') return { type: 'unknown', url: null };
      const assessment = url.pathname.match(ASSESSMENT_PATH);
      if (assessment) return { type: 'assessment', url: url.origin + url.pathname.replace(/\/$/, ''), id: assessment[1] };
      const course = url.pathname.match(COURSE_PATH);
      if (course) return { type: 'course', url: url.origin + url.pathname.replace(/\/$/, ''), id: course[1] };
      if (/^\/student(?:\/courses)?\/?$/.test(url.pathname)) return { type: 'index', url: url.origin + url.pathname.replace(/\/$/, '') };
      return { type: 'unknown', url: url.href };
    } catch { return { type: 'unknown', url: null }; }
  }
  function idFrom(node, names) {
    for (const name of names) {
      const value = node?.getAttribute?.(name);
      if (value && /^[\w:-]{1,160}$/.test(value)) return value;
    }
    return null;
  }
  function termFrom(value) {
    const valueText = clean(value);
    const match = valueText.match(/\b(Fall|Autumn|Winter|Spring|Summer)\s+(20\d{2})\b/i)
      || valueText.match(/\b(20\d{2})\s+(Fall|Autumn|Winter|Spring|Summer)\b/i);
    if (!match) return null;
    const season = /^20/.test(match[1]) ? match[2] : match[1];
    const year = /^20/.test(match[1]) ? match[1] : match[2];
    return { season: season[0].toUpperCase() + season.slice(1).toLowerCase(), year: Number(year), label: season + ' ' + year };
  }
  function parseScore(value) {
    const raw = clean(value).replace(/^\(\s*(.*?)\s*\)$/, '$1');
    if (!raw || raw.length > 180) return null;
    const match = raw.match(/(?:score|grade|marks?|points?)\s*[:=]?\s*(-?\d+(?:\.\d+)?)\s*(?:\/|of)\s*(-?\d+(?:\.\d+)?)/i)
      || raw.match(/^\s*(-?\d+(?:\.\d+)?)\s*\/\s*(-?\d+(?:\.\d+)?)\s*(?:points?|pts?|marks?)?\s*$/i);
    if (!match) return null;
    const earned = Number(match[1]), possible = Number(match[2]);
    if (!Number.isFinite(earned) || !Number.isFinite(possible) || possible <= 0) return null;
    return { earned, possible, raw };
  }
  function scoreIn(node) {
    const candidates = [
      '[data-testid*="score" i]', '[data-testid*="grade" i]',
      '[aria-label*="score" i]', '[aria-label*="grade" i]',
      '.score-value', '.question-score', '.total-score__total-points'
    ];
    for (const candidate of safeQuery(node, candidates.join(','))) {
      if (!visible(candidate)) continue;
      const value = fieldText(candidate);
      const parsed = parseScore(value);
      if (parsed && /score|grade|mark|point|\//i.test(value)) return parsed;
    }
    return null;
  }
  function percentageIn(node) {
    if (!visible(node)) return null;
    const match = fieldText(node).match(/^(-?\d+(?:\.\d+)?)\s*%$/);
    return match && Number.isFinite(Number(match[1])) ? Number(match[1]) : null;
  }
  function nativePercentage(node) {
    const values = new Set(safeQuery(node, 'strong.u-success-text').map(percentageIn).filter(value => value !== null));
    return values.size === 1 ? values.values().next().value : null;
  }
  function labelledCell(row, title) {
    const table = row.closest?.('table');
    const heads = safeQuery(table, 'thead th');
    const column = heads.findIndex(head => title.test(text(head)));
    const cell = column >= 0 ? row.children[column] : null;
    return visible(cell) ? cell : null;
  }
  function courseGrade(cell) {
    const raw = fieldText(cell);
    const percentages = Array.from(raw.matchAll(/(-?\d+(?:\.\d+)?)\s*%/g), match => Number(match[1]));
    const points = raw.replace(/\(?-?\d+(?:\.\d+)?\s*%\)?/g, '').replace(/^[\s·|,]+|[\s·|,]+$/g, '');
    const score = parseScore(points);
    const percentage = percentages.length === 1 && Number.isFinite(percentages[0]) && (!points || score)
      ? percentages[0] : nativePercentage(cell);
    return { score, percentage };
  }
  function dateValue(node) {
    const value = node?.getAttribute?.('datetime') || node?.getAttribute?.('data-date');
    if (!value) return null;
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
  }
  function dateFields(node) {
    const result = { dueAt: null, availableAt: null, submittedAt: null, gradedAt: null };
    for (const item of safeQuery(node, 'time[datetime], [data-date][datetime], [data-date]')) {
      if (!visible(item)) continue;
      const iso = dateValue(item);
      if (!iso) continue;
      const label = (item.getAttribute?.('aria-label') || item.getAttribute?.('title') || text(item.parentElement) || text(item)).toLowerCase();
      if (!result.dueAt && /due|deadline/.test(label)) result.dueAt = iso;
      else if (!result.submittedAt && /submitted|submission/.test(label)) result.submittedAt = iso;
      else if (!result.gradedAt && /graded|returned|marked/.test(label)) result.gradedAt = iso;
      else if (!result.availableAt && /available|opens|released/.test(label)) result.availableAt = iso;
    }
    if (node?.matches?.('tr')) for (const [key, heading] of [
      ['dueAt', /^(?:due|deadline)(?: date)?$/i],
      ['submittedAt', /^submitted(?: at| on| date)?$/i],
      ['gradedAt', /^(?:graded|returned)(?: at| on| date)?$/i],
      ['availableAt', /^(?:available|released)(?: at| on| date)?$/i]
    ]) {
      if (result[key]) continue;
      const cell = labelledCell(node, heading);
      result[key] = dateValue(first(cell, ['time[datetime], [data-date]'])) || dateValue(cell);
    }
    return result;
  }
  function gradingStatus(value) {
    const s = clean(value).toLowerCase();
    if (/^(?:missing|overdue)$|missing submission/.test(s)) return 'missing';
    if (/not submitted|not yet submitted/.test(s)) return 'not-submitted';
    if (/not (?:yet )?(?:graded|marked)|awaiting (?:grading|feedback)|pending (?:grade|review)|ungraded/.test(s)) return 'pending';
    if (/graded|marked|returned|feedback available|score released/.test(s)) return 'graded';
    if (/submitted|submission received/.test(s)) return 'submitted';
    if (/upcoming|not open|opens on/.test(s)) return 'upcoming';
    return 'unknown';
  }
  function contextFor(node, max = 5) {
    let current = node;
    for (let i = 0; current && i < max; i++, current = current.parentElement) {
      const marker = ((current.tagName || '') + ' ' + (current.getAttribute?.('class') || '') + ' ' + (current.getAttribute?.('data-testid') || '')).toLowerCase();
      if (/article|assessment|assignment|course|card|list-item|row|rubric/.test(marker) || /^(LI|TR|ARTICLE)$/.test(current.tagName || '')) return current;
    }
    return node?.parentElement || node;
  }
  function assessmentLinks(doc) {
    const found = new Map();
    for (const anchor of safeQuery(doc, 'a[href]')) {
      if (!visible(anchor)) continue;
      const parsed = route(anchor.href || anchor.getAttribute?.('href'));
      if (parsed.type !== 'assessment') continue;
      const container = anchor.closest?.('tr') || contextFor(anchor);
      const name = text(anchor) || text(first(container, ['h1,h2,h3,h4,[role="heading"]'])) || parsed.id;
      const fields = dateFields(container);
      const nativeStatus = first(container, ['.assessment-status']);
      const statusNode = nativeStatus || first(container, ['[data-testid*="status" i]']);
      const status = nativeStatus?.matches?.('.is-graded') ? 'graded'
        : gradingStatus(text(statusNode || labelledCell(container, /^status$/i)) || text(container));
      const grade = courseGrade(courseScoreCell(container));
      const score = grade.score || scoreIn(container);
      // Crowdmark shows the score as a percentage beside its graded status in this row.
      const percentage = grade.percentage
        ?? (nativeStatus && status === 'graded' && container.matches?.('tr') ? nativePercentage(container) : null);
      const item = {
        id: parsed.id,
        url: parsed.url,
        name: name.slice(0, 240),
        status: score || percentage !== null ? 'graded' : status,
        ...fields,
        score, percentage,
        source: 'rendered-ui'
      };
      const previous = found.get(parsed.url);
      if (!previous || score || percentage !== null || (previous.status === 'unknown' && status !== 'unknown')) {
        found.set(parsed.url, item);
      }
    }
    return Array.from(found.values());
  }
  function courseScoreCell(row) {
    return labelledCell(row, /^(score|grade|marks?)$/i);
  }
  function courseData(parsed, title) {
    return {
      id: parsed.id,
      name: title || null,
      code: title.match(/\b[A-Z]{2,8}\s*[- ]?\s*\d{2,4}[A-Z]?\b/)?.[0] || null,
      term: termFrom(title),
      url: parsed.url
    };
  }
  function courseLinks(node) {
    const courses = new Map();
    for (const anchor of safeQuery(node, 'a[href]').filter(visible)) {
      const parsed = route(anchor.href || anchor.getAttribute?.('href'));
      if (parsed.type === 'course' && text(anchor) && !courses.has(parsed.id)) {
        courses.set(parsed.id, courseData(parsed, text(anchor)));
      }
    }
    return Array.from(courses.values());
  }
  function feedbackText(node) {
    let clone;
    try { clone = node?.cloneNode?.(true); } catch { clone = null; }
    if (!clone) return text(node);
    const originalNodes = safeQuery(node, '*'), clonedNodes = safeQuery(clone, '*');
    originalNodes.forEach((original, index) => { if (!visible(original)) clonedNodes[index]?.remove?.(); });
    for (const math of safeQuery(clone, '.MathJax')) {
      const accessible = first(math, ['.MJX_Assistive_MathML']);
      if (accessible && root.document?.createTextNode) math.replaceWith(root.document.createTextNode(text(accessible)));
    }
    for (const hidden of safeQuery(clone, 'script, style, .MathJax_Preview, mjx-assistive-mml')) hidden.remove?.();
    return text(clone);
  }
  function feedbackFor(page, questionId, question, pageNumber) {
    const candidates = new Set(safeQuery(page, '.cm-comment, [data-comment-id], [data-testid*="comment" i], [class*="comment" i][role="article"]')
      .filter(visible));
    return [...candidates].filter(node => {
      for (let parent = node.parentElement; parent && parent !== page; parent = parent.parentElement) {
        if (candidates.has(parent)) return false;
      }
      return true;
    }).map((node, index) => {
        const content = first(node, [
          '[data-testid*="comment-text" i]', '.comment__preview-container .processed-text',
          '.comment__preview-container', '[class*="comment-body" i]',
          '[class*="feedback-text" i]'
        ]) || node;
        const authorNode = first(node, [
          '[data-testid*="author" i]', '[class*="author" i]',
          '[class*="grader" i]', '[class*="instructor" i]'
        ]);
        const author = text(authorNode) || node.getAttribute?.('aria-label') || node.getAttribute?.('title') || null;
        const roleText = (author || '').toLowerCase();
        const role = /\bta\b|teaching assistant/.test(roleText) ? 'ta'
          : /instructor|professor|teacher/.test(roleText) ? 'instructor' : 'unknown';
        const rawText = feedbackText(content);
        return {
          id: idFrom(node, ['data-comment-id', 'data-id', 'id']) || null,
          questionId, question, pageNumber,
          text: rawText.slice(0, 10000),
          author: author ? clean(author).slice(0, 160) : null,
          authorRole: role,
          x: parseFloat(node.style?.left) || 0,
          y: parseFloat(node.style?.top) || 0,
          source: 'rendered-ui',
          _element: node,
          _index: index
        };
      }).filter(item => item.text);
  }
  function submissionImage(page) {
    return first(page, ['img[alt="Page of student work"]', 'img.cm-aspect-img',
      'img[alt^="Page "][alt$=" of student work"]', 'img']);
  }
  function pageImage(page) {
    const image = submissionImage(page);
    if (!image) return null;
    let url = image.currentSrc || image.src || image.getAttribute?.('src')
      || image.getAttribute?.('data-src') || image.getAttribute?.('data-lazy-src')
      || image.getAttribute?.('data-original-src') || null;
    if (url) {
      try {
        const parsed = new URL(url, 'https://app.crowdmark.com');
        if ((parsed.origin !== 'https://app.crowdmark.com' && parsed.origin !== 'https://assets.crowdmark.com')
          || parsed.username || parsed.password) url = null;
        else { parsed.search = ''; parsed.hash = ''; url = parsed.href; }
      } catch { url = null; }
    }
    return { url, alt: clean(image.alt || image.getAttribute?.('alt')) || null,
      width: Number(image.naturalWidth || image.width) || null,
      height: Number(image.naturalHeight || image.height) || null };
  }
  const questionSelector = '.page__question-anchor, [data-question-id], .question-label, [class*="question-title" i]';
  const reviewPage = '.assigned-submit__submission-review .submitted-page--image';
  const pageSelector = '[data-submission-page], .score-view__page, [class*="submission-page" i], ' + reviewPage;
  const questionKey = question => question.id || question.name;
  function questionPoints(node) {
    const value = fieldText(node).match(/^(?:(?:maximum|max|possible)\s*:?\s*)?(\d+(?:\.\d+)?)\s*(?:points?|pts?)?$/i);
    return value && Number.isFinite(Number(value[1])) ? Number(value[1]) : null;
  }

  function questionData(node) {
    const native = node.matches?.('.page__question-anchor');
    const label = first(node, [native ? '.cm-label' : '.question-label, [class*="question-title" i], h2, h3, h4']);
    const name = native ? text(label) : text(label || node);
    if (!name || name.length > 240) return null;
    const points = fieldText(first(node, [native ? '.cm-points' : '[data-testid="question-score"], .question-score']));
    const earned = /^-?\d+(?:\.\d+)?$/.test(points) ? Number(points) : NaN;
    const maximum = questionPoints(first(node, ['[data-testid="question-maximum"], .question-maximum, .cm-possible-points']));
    return { id: idFrom(node, ['data-question-id', 'data-id', 'id']), name,
      score: parseScore(points) || scoreIn(node) || (Number.isFinite(earned)
        ? { earned, possible: maximum > 0 ? maximum : null, raw: points } : null),
      _anchor: node };
  }

  function reviewQuestions(doc, pages = collectPages(doc)) {
    const found = new Map();
    const add = (item, page) => {
      const anchor = item._anchor;
      if (anchor.matches?.('.question-label') && anchor.parentElement?.closest?.('[data-question-id]')) return;
      const label = item.name.toLowerCase().replaceAll('%', '%25').replaceAll('|', '%7C').slice(0, 240);
      const key = item.id && !/^ember\d+$/i.test(item.id) ? 'id:' + item.id : 'label:' + label;
      const explicit = fieldText(first(anchor, ['[data-testid="question-deduction"], .question-deduction']));
      const deduction = explicit.match(/^(?:lost\s+|deducted\s*:?\s*|[-−]\s*)?(\d+(?:\.\d+)?)\s*(?:points?|pts?)?(?:\s+(?:deducted|lost))?$/i);
      const scored = item.score?.possible > 0 && item.score.earned < item.score.possible;
      const explicitLoss = deduction && Number(deduction[1]);
      const pointsLost = scored ? item.score.possible - item.score.earned : Number.isFinite(explicitLoss) ? explicitLoss : 0;
      const previous = found.get(key);
      if (!previous) found.set(key, { key, name: item.name, anchor, page: page || null, pointsLost });
      else {
        previous.page ||= page || null;
        previous.pointsLost = Math.max(previous.pointsLost, pointsLost);
      }
    };
    for (const node of safeQuery(doc, questionSelector).filter(visible)) {
      const item = questionData(node);
      if (item) add(item, null);
    }
    for (const page of pages) for (const item of page._questions) add(item, page._page);
    return [...found.values()];
  }

  function annotationLayers(page) {
    return safeQuery(page, 'svg.freeform-annotations, svg.box-annotations').filter(layer => visible(layer)
      && safeQuery(layer, 'path, rect, circle, ellipse, line, polyline, polygon, text')
        .some(mark => !mark.closest?.('defs, clipPath, mask, pattern') && visible(mark)));
  }

  function collectPages(doc) {
    const pageNodes = safeQuery(doc, pageSelector).filter(visible);
    const counters = new Map();
    let previousQuestions = [];
    return pageNodes.filter(page => !safeQuery(page, pageSelector).some(visible)).flatMap(page => {
      const image = pageImage(page);
      if (!image) return [];
      const container = page.closest?.('.score-view__page-container, .assigned-submit__question') || contextFor(page, 3);
      const questions = safeQuery(container, questionSelector).filter(visible).map(questionData).filter(Boolean);
      if (!questions.length) {
        const ancestorQuestion = container.closest?.('[data-question-id]');
        const fallback = ancestorQuestion && questionData(ancestorQuestion);
        if (fallback) questions.push(fallback);
      }
      if (questions.length) {
        if (questions.length === 1 && !questions[0].score) questions[0].score = scoreIn(container);
        previousQuestions = questions;
      }
      const primary = previousQuestions[0] || { name: 'Feedback', id: null };
      const { name: question, id: questionId } = primary;
      const key = questionKey(primary);
      const pageNumber = (counters.get(key) || 0) + 1;
      counters.set(key, pageNumber);
      const annotations = [...new Set([...annotationLayers(page), ...safeQuery(page, '[data-annotation-type]').filter(visible)])];
      const comments = feedbackFor(page, questionId, question || 'Feedback', pageNumber);
      return [{
        id: idFrom(page, ['data-page-id', 'data-submission-page-id', 'data-id']) || null,
        questionId, question: question || 'Feedback', pageNumber,
        image, annotations: { count: annotations.length, types: Array.from(new Set(annotations.map(n =>
          n.getAttribute?.('data-annotation-type') || (n.matches?.('svg.freeform-annotations') ? 'freeform' : n.matches?.('svg.box-annotations') ? 'box' : 'unknown')
        ))) },
        feedback: comments, _questions: previousQuestions, _page: page, _container: container
      }];
    });
  }
  function rubricRows(doc) {
    const roots = safeQuery(doc, '[data-testid*="rubric" i], [class*="rubric" i], [aria-label*="rubric" i]').filter(visible);
    const rows = [];
    for (const rubric of roots) {
      const candidates = safeQuery(rubric, 'tr, [role="row"], [data-criterion-id], [class*="criterion" i]');
      for (const row of candidates) {
        if (!visible(row)) continue;
        const cells = safeQuery(row, 'th,td,[role="cell"],[role="columnheader"]').map(text).filter(Boolean);
        const criterion = text(first(row, ['[data-testid*="criterion" i]', '[class*="criterion" i]', 'th'])) || cells[0] || null;
        if (!criterion) continue;
        const score = scoreIn(row) || parseScore(cells.join(' '));
        const feedback = text(first(row, ['[data-testid*="feedback" i]', '[class*="feedback" i]', '[class*="comment" i]'])) || null;
        rows.push({
          id: idFrom(row, ['data-criterion-id', 'data-rubric-item-id', 'data-id']) || null,
          criterion: criterion.slice(0, 300), score, feedback: feedback?.slice(0, 10000) || null
        });
      }
    }
    return rows.filter((row, i) => rows.findIndex(other => other.id && row.id ? row.id === other.id : other.criterion === row.criterion) === i);
  }
  function totalScore(doc) {
    const points = first(doc, ['.total-score__score-breakdown .total-score__total-points']);
    const pointsScore = parseScore(fieldText(points));
    if (pointsScore) return pointsScore;
    const explicit = first(doc, [
      '[data-testid="overall-score"]', '[data-testid*="total-score" i]',
      '[class*="overall-score" i]', '[class*="total-score" i]',
      '[aria-label*="overall score" i]', '[aria-label*="total score" i]'
    ]);
    const explicitScore = explicit ? scoreIn(explicit) || parseScore(fieldText(explicit)) : null;
    if (explicitScore) return explicitScore;
    for (const node of safeQuery(doc, 'dt, th, [aria-label*="overall score" i], [aria-label*="total score" i]')) {
      if (!visible(node) || !/^(overall|total) (score|grade|marks?)\s*:?$/i.test(text(node) || node.getAttribute?.('aria-label') || '')) continue;
      const next = node.nextElementSibling;
      const score = parseScore(fieldText(next));
      if (score) return score;
    }
    return null;
  }
  function extract(doc = root.document, inputURL = root.location?.href || '') {
    const parsed = route(inputURL);
    const warnings = [];
    if (!doc || parsed.type === 'unknown') {
      return { schemaVersion: 1, pageType: parsed.type, url: parsed.url, extractedAt: new Date().toISOString(),
        course: null, courses: [], term: null, assessments: [], assessment: null, availability: {}, warnings: ['unsupported-page'] };
    }
    const main = first(doc, ['main', '[role="main"]']) || doc;
    const links = parsed.type === 'course' ? withNativeCourseRows(doc, () => assessmentLinks(main)) : [];
    const courses = parsed.type === 'index' ? courseLinks(main) : [];
    const course = parsed.type === 'course' ? courseData(parsed, text(first(main, ['h1', '[role="heading"]'])))
      : parsed.type === 'assessment' ? courseLinks(main)[0] || null : null;
    const pages = parsed.type === 'assessment' ? collectPages(main) : [];
    const name = parsed.type === 'assessment'
      ? (text(first(doc, ['main h1', '[role="main"] h1', 'h1', '[role="heading"]'])) || clean(doc.title) || parsed.id)
      : null;
    const rubric = parsed.type === 'assessment' ? rubricRows(doc) : [];
    const feedback = pages.flatMap(page => page.feedback).map(({ _element, _index, ...item }) => item);
    const questions = new Map();
    function addQuestion(question, pageNumber) {
      const key = questionKey(question);
      const current = questions.get(key) || { id: question.id, name: question.name, score: question.score, pageNumbers: [] };
      if (!current.score) current.score = question.score;
      if (pageNumber && !current.pageNumbers.includes(pageNumber)) current.pageNumbers.push(pageNumber);
      questions.set(key, current);
    }
    if (parsed.type === 'assessment') {
      for (const node of safeQuery(main, questionSelector).filter(visible)) {
        const question = questionData(node);
        if (question) addQuestion(question);
      }
      for (const page of pages) for (const question of page._questions) addQuestion(question, page.pageNumber);
    }
    const overallScore = parsed.type === 'assessment' ? totalScore(doc) : null;
    const assessment = parsed.type === 'assessment' ? {
      id: idFrom(doc, ['data-assessment-id']) || parsed.id,
      name: name.slice(0, 240), url: parsed.url,
      status: overallScore || percentageIn(first(main, ['.total-score__score-percentage'])) !== null ? 'graded'
        : gradingStatus(text(first(main, ['.assessment-status', '[data-testid="assessment-status"]']))),
      ...dateFields(doc),
      score: overallScore,
      percentage: percentageIn(first(main, ['.total-score__score-percentage'])),
      questions: [...questions.values()],
      questionScores: [...questions.values()].filter(question => question.score).map(question => ({ questionId: question.id,
        question: question.name, pageNumber: question.pageNumbers[0] || null, ...question.score })),
      feedback,
      rubric,
      submissionPages: pages.map(({ _page, _container, _questions, feedback: _feedback, ...page }) => page)
    } : null;
    const term = course?.term || termFrom(text(doc).slice(0, 10000));
    if (parsed.type === 'course' && !links.length) warnings.push('no-assessment-links-found');
    if (parsed.type === 'assessment' && !pages.length) warnings.push('no-submission-pages-found');
    if (parsed.type === 'assessment' && !assessment.score) warnings.push('overall-score-unavailable');
    if (parsed.type === 'assessment' && !feedback.length) warnings.push('visible-feedback-unavailable');
    if (parsed.type === 'assessment' && !rubric.length) warnings.push('visible-rubric-unavailable');
    return {
      schemaVersion: 1, pageType: parsed.type, url: parsed.url, extractedAt: new Date().toISOString(),
      course, courses, term, assessments: links,
      assessment, availability: {
        courses: !!course || !!courses.length, assessments: parsed.type === 'course' ? !!links.length : !!assessment,
        scores: !!assessment?.score || assessment?.percentage != null || links.some(item => item.score || item.percentage !== null),
        questionScores: !!assessment?.questions.some(item => item.score),
        feedback: !!feedback.length, rubric: !!rubric.length,
        annotatedSubmissionImages: !!pages.some(page => page.image?.url)
      }, warnings
    };
  }
  function observe(onUpdate, options = {}) {
    const doc = options.document || root.document;
    if (!doc?.body || typeof root.MutationObserver !== 'function' || typeof onUpdate !== 'function') return () => {};
    let timer = 0, lastURL = '', lastSignature = '', checkedURL = '', recheck = false, lastView;
    const run = () => {
      timer = 0;
      const current = root.location?.href || '';
      checkedURL = current;
      const currentRoute = route(current);
      const heading = first(doc, ['main h1', '[role="main"] h1', 'h1']);
      const marker = first(doc, ['.score-view__page', 'main tr', 'main a[href*="/student/courses/"]']);
      const reference = marker?.matches?.('.score-view__page') ? pageImage(marker)?.url
        : (marker?.matches?.('a[href]') ? marker : first(marker, ['a[href]']))?.getAttribute('href');
      const view = { url: currentRoute.url, heading, label: text(heading), marker, reference };
      if (lastView?.heading && currentRoute.type !== 'unknown' && lastView.url !== view.url
          && lastView.heading === heading && lastView.label === view.label && lastView.marker === marker
          && lastView.reference === reference) return;
      lastView = view;
      const result = extract(doc, current);
      const signature = JSON.stringify({ ...result, extractedAt: null, context: options.contextKey?.() }, (key, value) => key.startsWith('_') ? undefined : value);
      const forced = recheck;
      recheck = false;
      if (forced || current !== lastURL || signature !== lastSignature) {
        lastURL = current; lastSignature = signature;
        try { onUpdate(result); } catch { /* consumer errors must not break Crowdmark */ }
      }
    };
    const schedule = records => {
      if (options.ignoreMutation && records?.length && records.every(mutation => {
        try { return options.ignoreMutation(mutation); } catch { return false; }
      })) return;
      if (!timer) timer = setTimeout(run, options.debounceMs || 180);
    };
    const observer = new root.MutationObserver(schedule);
    const onNavigation = () => schedule();
    const onReturn = () => { if (!doc.hidden) { recheck = true; schedule(); } };
    root.addEventListener?.('popstate', onNavigation);
    root.addEventListener?.('hashchange', onNavigation);
    root.addEventListener?.('pageshow', onReturn);
    root.navigation?.addEventListener?.('currententrychange', onNavigation);
    doc.addEventListener?.('visibilitychange', onReturn);
    doc.addEventListener?.('load', onNavigation, true);
    const routeCheck = root.setInterval?.(() => {
      if (!doc.hidden && checkedURL !== root.location?.href) onNavigation();
    }, 1000);
    observer.observe(doc.body, { subtree: true, childList: true, characterData: true, attributes: true,
      attributeFilter: ['href', 'src', 'srcset', 'datetime', 'data-date', 'aria-label', 'data-current-user-email', 'hidden', 'aria-hidden', 'class', 'style', 'data-question-id', 'data-annotation-type', 'open'] });
    run();
    return () => {
      observer.disconnect(); clearTimeout(timer);
      root.clearInterval?.(routeCheck);
      root.removeEventListener?.('popstate', onNavigation);
      root.removeEventListener?.('hashchange', onNavigation);
      root.removeEventListener?.('pageshow', onReturn);
      root.navigation?.removeEventListener?.('currententrychange', onNavigation);
      doc.removeEventListener?.('visibilitychange', onReturn);
      doc.removeEventListener?.('load', onNavigation, true);
    };
  }

  root.CBFExtract = { extract, collectPages, route, termFrom, parseScore, gradingStatus, observe,
    courseScoreCell, withNativeCourseRows, submissionImage, totalScore, reviewQuestions, annotationLayers, rubricRows };
})(globalThis);
