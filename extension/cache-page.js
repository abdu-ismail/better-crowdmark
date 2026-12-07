/* Bridge from the currently rendered student page to extension storage. */
(function (root) {
  'use strict';

  function visibleIdentity(doc) {
    // Use only a current-account control. Never search assessment content for email addresses.
    const candidates = doc.querySelectorAll(
      'header [data-current-user-email], nav [data-current-user-email], ' +
      'header [data-testid="account-email"], nav [data-testid="account-email"], ' +
      '[role="menu"][aria-label="Account" i] [data-testid="account-email"], ' +
      'header [aria-label="Account" i] a[href^="mailto:"], nav [aria-label="Account" i] a[href^="mailto:"], ' +
      'header [aria-label^="Signed in as " i], nav [aria-label^="Signed in as " i]'
    );
    const emails = new Set();
    for (const node of candidates) {
      if (!node.getClientRects().length || node.closest('[hidden], [aria-hidden="true"]')
          || getComputedStyle(node).visibility !== 'visible') continue;
      const values = [node.innerText, node.getAttribute('aria-label')]
        .map(value => (value || '').trim().replace(/^signed in as\s+/i, '').toLowerCase())
        .filter(value => value.length <= 254 && /^[^\s@<>]+@[^\s@<>.]+(?:\.[^\s@<>.]+)+$/.test(value));
      for (const value of values) emails.add(value);
    }
    return emails.size === 1 ? [...emails][0] : null;
  }

  let documentAccount = null;
  let accountChanged = false;
  function identity(doc = root.document) {
    const current = visibleIdentity(doc);
    if (current && documentAccount && current !== documentAccount) accountChanged = true;
    if (current && !documentAccount) documentAccount = current;
    // Account changes can arrive before the assessment DOM is replaced. Require a fresh document.
    return accountChanged ? null : current;
  }

  let routeKey, visitAt;
  function visit() {
    const route = CBFExtract.route(location.href);
    if (routeKey !== route.url) {
      routeKey = route.url;
      visitAt = Date.now();
    }
    return { route, visitAt };
  }
  visit();

  async function capture(snapshot, manual = false) {
    const current = visit();
    const email = identity();
    if (!email || !['course', 'assessment'].includes(current.route.type)) return null;
    const capturedAt = Date.now();
    const data = snapshot || CBFExtract.extract(document, location.href);
    if (data.url !== current.route.url) return null;
    const student = await CBFCacheModel.digest('better-crowdmark-account:' + email);
    const assessment = data.assessment;
    if (assessment && !assessment.submissionPages.length && !assessment.score
        && assessment.status === 'unknown' && assessment.name === current.route.id) return null;
    const feedback = assessment?.feedback.map(comment => comment.text.slice(0, 1500)).slice(0, 100).join(' ');
    const feedbackKeys = await Promise.all(CBFCacheModel.terms(feedback)
      .map(term => CBFCacheModel.digest(student + ':' + term)));
    if (identity() !== email || visit().route.url !== current.route.url) return null;
    // Whitelist even before messaging. Images, annotation coordinates and comment bodies stay here.
    const pickAssessment = item => ({
      id: item.id, name: item.name, score: item.score, status: item.status, dueAt: item.dueAt,
      availableAt: item.availableAt, gradedAt: item.gradedAt, submittedAt: item.submittedAt
    });
    return {
      student, url: data.url, capturedAt, visitAt: manual ? capturedAt : current.visitAt,
      snapshot: {
        schemaVersion: data.schemaVersion, course: data.course,
        assessments: data.assessments.slice(0, 250).map(pickAssessment),
        assessment: assessment ? { ...pickAssessment(assessment), questions: assessment.questions.slice(0, 60)
          .map(({ id, name, score }) => ({ id, name, score })) } : null,
        feedbackKeys
      }
    };
  }

  async function account() {
    const email = identity();
    if (!email) return null;
    const scope = await CBFCacheModel.digest('better-crowdmark-account:' + email);
    return identity() === email ? scope : null;
  }

  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (sender.id !== chrome.runtime.id || message?.type !== 'CBF_CACHE_COLLECT') return;
    (async () => ({ student: await account(), url: CBFExtract.route(location.href).url,
      data: message.refresh ? await capture(null, true) : null }))()
      .then(reply, () => reply(null));
    return true;
  });

  function sync(snapshot) {
    capture(snapshot).then(data => {
      if (data) return chrome.runtime.sendMessage({ type: 'CBF_CACHE_SAVE', data });
    }).catch(() => {}); // Manual refresh surfaces errors without interrupting Crowdmark.
  }

  root.CBFCachePage = { sync, identity, account };
})(globalThis);
