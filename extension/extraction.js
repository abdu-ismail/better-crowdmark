/* Local, read-only extraction from the Crowdmark UI already rendered for this student.
 * No endpoints, cookies, tokens, or hidden application state are read.
 */
(function (root) {
  'use strict';

  /**
   * @typedef {{earned:number, possible:number, raw:string}} CBFScore
   * @typedef {{season:string, year:number, label:string}} CBFTerm
   * @typedef {{id:string|null, url:string, name:string, status:string, dueAt:string|null, availableAt:string|null, submittedAt:string|null, gradedAt:string|null, score:CBFScore|null, source:string}} CBFAssessmentSummary
   * @typedef {{id:string|null, name:string|null, code:string|null, term:CBFTerm|null, url:string|null}} CBFCourse
   * @typedef {{id:string|null, name:string, score:CBFScore|null, pageNumbers:number[]}} CBFQuestion
   * @typedef {{id:string|null, questionId:string|null, question:string, pageNumber:number, text:string, author:string|null, authorRole:'ta'|'instructor'|'unknown', x:number, y:number, source:string}} CBFComment
   * @typedef {{id:string, name:string, url:string, status:'unknown'|'pending'|'graded'|'submitted'|'not-submitted'|'upcoming', dueAt:string|null, availableAt:string|null, submittedAt:string|null, gradedAt:string|null, score:CBFScore|null, questions:CBFQuestion[], questionScores:object[], feedback:CBFComment[], rubric:CBFRubricCriterion[], submissionPages:CBFSubmissionPage[]}} CBFAssessment
   * @typedef {{id:string|null, criterion:string, score:CBFScore|null, feedback:string|null}} CBFRubricCriterion
   * @typedef {{id:string|null, questionId:string|null, question:string, pageNumber:number, image:{url:string|null, alt:string|null, width:number|null, height:number|null}|null, annotations:{count:number,types:string[]}}} CBFSubmissionPage
   * @typedef {{schemaVersion:1, pageType:'course'|'assessment'|'unknown', url:string|null, extractedAt:string, course:CBFCourse|null, term:CBFTerm|null, assessments:CBFAssessmentSummary[], assessment:CBFAssessment|null, availability:{courses:boolean, assessments:boolean, scores:boolean, questionScores:boolean, feedback:boolean, rubric:boolean, annotatedSubmissionImages:boolean}, warnings:string[]}} CBFExtraction
   */

  const COURSE_PATH = /^\/student\/courses\/([^/]+)\/?$/;
  const ASSESSMENT_PATH = /^\/student\/assessments\/([^/]+)\/?$/;
  const clean = value => String(value || '').replace(/\s+/g, ' ').trim();
  const text = node => clean(node?.innerText || node?.textContent || '');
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
    if (typeof node.getClientRects === 'function' && node.getClientRects().length === 0) return false;
    return true;
  }
  function route(input) {
    try {
      const url = new URL(input, 'https://app.crowdmark.com');
      if (url.origin !== 'https://app.crowdmark.com') return { type: 'unknown', url: null };
      const assessment = url.pathname.match(ASSESSMENT_PATH);
      if (assessment) return { type: 'assessment', url: url.origin + url.pathname.replace(/\/$/, ''), id: assessment[1] };
      const course = url.pathname.match(COURSE_PATH);
      if (course) return { type: 'course', url: url.origin + url.pathname.replace(/\/$/, ''), id: course[1] };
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
    const raw = clean(value);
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
      '[class*="score" i]', '[class*="grade" i]',
      'dt', 'th', 'strong', 'b'
    ];
    for (const candidate of safeQuery(node, candidates.join(','))) {
      if (!visible(candidate)) continue;
      const value = text(candidate);
      const parsed = parseScore(value);
      if (parsed && /score|grade|mark|point|\//i.test(value)) return parsed;
    }
    const direct = parseScore(text(node));
    if (direct && /score|grade|mark|point/i.test(text(node))) return direct;
    return null;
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
    return result;
  }
  function gradingStatus(value) {
    const s = clean(value).toLowerCase();
    if (/not submitted|not yet submitted|missing submission/.test(s)) return 'not-submitted';
    if (/not yet (?:graded|marked)|awaiting (?:grading|feedback)|pending (?:grade|review)|ungraded/.test(s)) return 'pending';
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
      const container = contextFor(anchor);
      const name = text(anchor) || text(first(container, ['h1,h2,h3,h4,[role="heading"]'])) || parsed.id;
      const fields = dateFields(container);
      const fullText = text(container);
      found.set(parsed.url, {
        id: parsed.id,
        url: parsed.url,
        name: name.slice(0, 240),
        status: gradingStatus(fullText),
        ...fields,
        score: scoreIn(container),
        source: 'rendered-ui'
      });
    }
    return Array.from(found.values());
  }
  function courseData(doc, parsed, isCoursePage = false) {
    const courseLink = isCoursePage ? null : safeQuery(doc, 'a[href]')
      .find(anchor => visible(anchor) && route(anchor.href || anchor.getAttribute?.('href')).type === 'course');
    const heading = isCoursePage
      ? first(doc, ['main h1', '[role="main"] h1', 'h1', 'main [role="heading"]', '[role="main"] [role="heading"]'])
      : courseLink;
    const title = text(heading) || (isCoursePage ? clean(doc?.title).replace(/\s*[|·—-]\s*Crowdmark.*$/i, '') : null) || null;
    const visibleText = text(doc);
    const term = termFrom(title + ' ' + visibleText.slice(0, 10000));
    return {
      id: idFrom(doc, ['data-course-id']) || parsed.id || null,
      name: title,
      code: (title + ' ' + visibleText.slice(0, 3000)).match(/\b[A-Z]{2,8}\s*[- ]?\s*\d{2,4}[A-Z]?\b/)?.[0] || null,
      term,
      url: parsed.url
    };
  }
  function questionLabel(container, fallback) {
    const node = first(container, [
      '[data-testid*="question" i]', '[data-question-id]',
      '.question-label', '[class*="question-title" i]',
      'h2,h3,h4,[role="heading"]'
    ]);
    const label = text(node);
    return label && label.length < 300 ? label : fallback;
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
    return safeQuery(page, '[data-testid*="comment" i], .cm-comment, [class*="comment" i][role="article"]')
      .filter(visible).map((node, index) => {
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
  function pageImage(page) {
    const image = first(page, ['img[alt="Page of student work"]', 'img.cm-aspect-img', 'img']);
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
  function collectPages(doc, url) {
    const pageNodes = safeQuery(doc, '[data-submission-page], .score-view__page, [class*="submission-page" i]');
    let question = null, questionId = null, pageNumber = 0;
    return pageNodes.filter(visible).map(page => {
      const container = contextFor(page, 3);
      const labelNode = first(container, ['[data-question-id]', '.question-label', '[class*="question-title" i]', '[data-testid*="question" i]']);
      const label = text(labelNode);
      if (label) { question = label; questionId = idFrom(labelNode, ['data-question-id', 'data-id', 'id']); pageNumber = 0; }
      pageNumber++;
      const image = pageImage(page);
      const annotations = safeQuery(page, 'svg.freeform-annotations, svg.box-annotations, [data-annotation-type]').filter(visible);
      const comments = feedbackFor(page, questionId, question || 'Feedback', pageNumber);
      return {
        id: idFrom(page, ['data-page-id', 'data-submission-page-id', 'data-id']) || null,
        questionId, question: question || 'Feedback', pageNumber,
        image, annotations: { count: annotations.length, types: Array.from(new Set(annotations.map(n =>
          n.getAttribute?.('data-annotation-type') || (n.matches?.('svg.freeform-annotations') ? 'freeform' : n.matches?.('svg.box-annotations') ? 'box' : 'unknown')
        ))) },
        score: scoreIn(container), feedback: comments,
        _page: page, _container: container
      };
    }).filter(item => item.image);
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
    const fraction = text(points).match(/^\(\s*(-?\d+(?:\.\d+)?\s*\/\s*-?\d+(?:\.\d+)?)\s*\)$/);
    const pointsScore = fraction && parseScore(fraction[1]);
    if (pointsScore) return pointsScore;
    const explicit = first(doc, [
      '[data-testid="overall-score"]', '[data-testid*="total-score" i]',
      '[class*="overall-score" i]', '[class*="total-score" i]',
      '[aria-label*="overall score" i]', '[aria-label*="total score" i]'
    ]);
    const explicitScore = explicit ? scoreIn(explicit) || parseScore(text(explicit)) : null;
    if (explicitScore) return explicitScore;
    for (const node of safeQuery(doc, 'dt, th, [aria-label*="overall score" i], [aria-label*="total score" i]')) {
      if (!visible(node) || !/^(overall|total) (score|grade|marks?)\s*:?$/i.test(text(node) || node.getAttribute?.('aria-label') || '')) continue;
      const next = node.nextElementSibling;
      const score = parseScore(text(next)) || parseScore(text(node.parentElement));
      if (score) return score;
    }
    return null;
  }
  function extract(doc = root.document, inputURL = root.location?.href || '') {
    const parsed = route(inputURL);
    const warnings = [];
    if (!doc || parsed.type === 'unknown') {
      return { schemaVersion: 1, pageType: parsed.type, url: parsed.url, extractedAt: new Date().toISOString(),
        course: null, term: null, assessments: [], assessment: null, availability: {}, warnings: ['unsupported-page'] };
    }
    const links = assessmentLinks(doc);
    const courseRoute = parsed.type === 'course' ? parsed : safeQuery(doc, 'a[href]')
      .map(anchor => route(anchor.href || anchor.getAttribute?.('href'))).find(item => item.type === 'course') || null;
    const course = courseRoute ? courseData(doc, courseRoute, parsed.type === 'course') : null;
    const pages = parsed.type === 'assessment' ? collectPages(doc, parsed.url) : [];
    const name = parsed.type === 'assessment'
      ? (text(first(doc, ['main h1', '[role="main"] h1', 'h1', '[role="heading"]'])) || clean(doc.title) || parsed.id)
      : null;
    const rubric = parsed.type === 'assessment' ? rubricRows(doc) : [];
    const feedback = pages.flatMap(page => page.feedback).map(({ _element, _index, ...item }) => item);
    const pageScores = pages.filter(page => page.score).map(page => ({ questionId: page.questionId, question: page.question,
      pageNumber: page.pageNumber, ...page.score }));
    const overallScore = parsed.type === 'assessment' ? totalScore(doc) : null;
    const assessment = parsed.type === 'assessment' ? {
      id: idFrom(doc, ['data-assessment-id']) || parsed.id,
      name: name.slice(0, 240), url: parsed.url,
      status: overallScore ? 'graded' : gradingStatus(text(doc)),
      ...dateFields(doc),
      score: overallScore,
      questions: Array.from(new Map(pages.map(page => [page.questionId || page.question, {
        id: page.questionId, name: page.question,
        score: pages.find(other => (other.questionId || other.question) === (page.questionId || page.question) && other.score)?.score || null,
        pageNumbers: pages.filter(other => (other.questionId || other.question) === (page.questionId || page.question)).map(other => other.pageNumber)
      }])).values()),
      questionScores: pageScores,
      feedback,
      rubric,
      submissionPages: pages.map(({ _page, _container, feedback: _feedback, score: _score, ...page }) => page)
    } : null;
    const term = course?.term || termFrom(text(doc).slice(0, 10000));
    if (parsed.type === 'course' && !links.length) warnings.push('no-assessment-links-found');
    if (parsed.type === 'assessment' && !pages.length) warnings.push('no-submission-pages-found');
    if (parsed.type === 'assessment' && !assessment.score) warnings.push('overall-score-unavailable');
    if (parsed.type === 'assessment' && !feedback.length) warnings.push('visible-feedback-unavailable');
    if (parsed.type === 'assessment' && !rubric.length) warnings.push('visible-rubric-unavailable');
    return {
      schemaVersion: 1, pageType: parsed.type, url: parsed.url, extractedAt: new Date().toISOString(),
      course, term, assessments: parsed.type === 'course' ? links : [],
      assessment, availability: {
        courses: !!course, assessments: parsed.type === 'course' ? !!links.length : !!assessment,
        scores: !!(assessment?.score || links.some(item => item.score)),
        questionScores: !!assessment?.questions.some(item => item.score),
        feedback: !!feedback.length, rubric: !!rubric.length,
        annotatedSubmissionImages: !!pages.some(page => page.image?.url)
      }, warnings
    };
  }
  function observe(onUpdate, options = {}) {
    const doc = options.document || root.document;
    if (!doc?.body || typeof root.MutationObserver !== 'function' || typeof onUpdate !== 'function') return () => {};
    let timer = 0, lastURL = '', lastSignature = '';
    const run = () => {
      timer = 0;
      const current = root.location?.href || '';
      const result = extract(doc, current);
      const signature = JSON.stringify({ ...result, extractedAt: null, context: options.contextKey?.() }, (key, value) => key.startsWith('_') ? undefined : value);
      if (current !== lastURL || signature !== lastSignature) {
        lastURL = current; lastSignature = signature;
        try { onUpdate(result); } catch { /* consumer errors must not break Crowdmark */ }
      }
    };
    const schedule = records => {
      if (options.ignoreMutation && records?.length && records.every(mutation => {
        try { return options.ignoreMutation(mutation); } catch { return false; }
      })) return;
      clearTimeout(timer); timer = setTimeout(run, options.debounceMs || 180);
    };
    const observer = new root.MutationObserver(schedule);
    const onNavigation = () => schedule();
    root.addEventListener?.('popstate', onNavigation);
    root.addEventListener?.('hashchange', onNavigation);
    observer.observe(doc.body, { subtree: true, childList: true, characterData: true, attributes: true,
      attributeFilter: ['href', 'src', 'srcset', 'datetime', 'data-date', 'aria-label', 'data-current-user-email', 'hidden', 'aria-hidden', 'class'] });
    run();
    return () => {
      observer.disconnect(); clearTimeout(timer);
      root.removeEventListener?.('popstate', onNavigation);
      root.removeEventListener?.('hashchange', onNavigation);
    };
  }

  root.CBFExtract = { extract, collectPages, route, termFrom, parseScore, gradingStatus, observe };
})(globalThis);
