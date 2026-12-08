/* Bridge from the currently rendered student page to extension storage. */
(function (root) {
  'use strict';

  function isVisible(node) {
    return node.getClientRects().length > 0 && !node.closest('[hidden], [aria-hidden="true"]')
      && getComputedStyle(node).visibility === 'visible';
  }

  function visibleAvatars(doc) {
    const hashes = new Set();
    // Crowdmark's signed-in account control has a Gravatar even when it shows only a name.
    // Use the rendered URL locally without fetching the image or storing the raw identifier.
    for (const node of doc.querySelectorAll('.account-menu__trigger img[alt="My user icon"]')) {
      if (!isVisible(node)) continue;
      const match = node.getAttribute('src')?.match(
        /^https:\/\/www\.gravatar\.com\/avatar\.php\/([a-f0-9]{32}|[a-f0-9]{64})(?:\?[^#]*)?$/i
      );
      if (match) hashes.add(match[1].toLowerCase());
    }
    return hashes;
  }

  function visibleEmail(doc) {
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
      if (!isVisible(node)) continue;
      const values = [node.innerText, node.getAttribute('aria-label')]
        .map(value => (value || '').trim().replace(/^signed in as\s+/i, '').toLowerCase())
        .filter(value => value.length <= 254 && /^[^\s@<>]+@[^\s@<>.]+(?:\.[^\s@<>.]+)+$/.test(value));
      for (const value of values) emails.add(value);
    }
    return emails.size === 1 ? [...emails][0] : null;
  }

  let documentAccount = null;
  let accountChanged = false;
  function visibleIdentity(doc) {
    const avatars = visibleAvatars(doc);
    return avatars.size
      ? (avatars.size === 1 ? 'avatar:' + [...avatars][0] : null)
      : visibleEmail(doc);
  }
  function identity(doc = root.document) {
    const current = visibleIdentity(doc);
    if (current && documentAccount && current !== documentAccount) accountChanged = true;
    if (current && !documentAccount) documentAccount = current;
    // Account changes can arrive before the assessment DOM is replaced. Require a fresh document.
    return accountChanged ? null : current;
  }

  let routeKey, visitAt, lastSaved, pending, sending, observedVisit;
  let syncState = null;
  function visit() {
    const route = CBFExtract.route(location.href);
    if (routeKey !== route.url) {
      routeKey = route.url;
      visitAt = Date.now();
      lastSaved = null;
      syncState = null;
    }
    return { route, visitAt };
  }
  visit();

  function prepare(snapshot) {
    const current = visit();
    const accountId = identity();
    if (!accountId || !['index', 'course', 'assessment'].includes(current.route.type)) return null;
    const capturedAt = Date.now();
    const data = snapshot || CBFExtract.extract(document, location.href);
    if (data.url !== current.route.url) return null;
    const assessment = data.assessment;
    if (current.route.type === 'index' && !data.courses?.length) return null;
    if (current.route.type === 'course' && !data.course?.name && !data.assessments?.length) return null;
    if (assessment && !assessment.submissionPages.length && !assessment.score
        && assessment.percentage == null && assessment.status === 'unknown'
        && [current.route.id, 'Crowdmark'].includes(assessment.name)) return null;
    const feedback = assessment ? [...assessment.feedback.map(comment => comment.text),
      ...assessment.rubric.map(row => row.feedback)].filter(Boolean) : [];
    const terms = feedback.length ? CBFCacheModel.terms(feedback.slice(0, 100).map(value => value.slice(0, 1500)).join(' ')).sort() : null;
    const pages = assessment?.submissionPages || [];
    const annotations = pages.length ? {
      pages: pages.length,
      layers: pages.reduce((total, page) => total + page.annotations.count, 0),
      types: [...new Set(pages.flatMap(page => page.annotations.types))].sort()
    } : null;
    // Academic text, positions and asset references stay on the student page.
    const pickAssessment = item => ({
      id: item.id, name: item.name, score: item.score, percentage: item.percentage, status: item.status, dueAt: item.dueAt,
      availableAt: item.availableAt, gradedAt: item.gradedAt, submittedAt: item.submittedAt
    });
    const projected = {
      schemaVersion: data.schemaVersion, course: data.course, courses: data.courses?.slice(0, 250),
      assessments: data.assessments.slice(0, 250).map(pickAssessment),
      assessment: assessment ? { ...pickAssessment(assessment), annotations, questions: assessment.questions.slice(0, 60)
        .map(({ id, name, score }) => ({ id, name, score })) } : null
    };
    return { current, accountId, capturedAt, terms, projected };
  }

  function stillCurrent(capture) {
    const { route, visitAt } = visit();
    return identity() === capture.accountId && route.url === capture.current.route.url && visitAt === capture.current.visitAt;
  }

  async function materialize(capture, manual = false) {
    const { current, accountId, capturedAt, projected, terms } = capture;
    const student = await accountScope(accountId);
    const feedbackKeys = terms && await Promise.all(terms.map(term => CBFCacheModel.digest(student + ':' + term)));
    if (!stillCurrent(capture)) return null;
    return {
      student, url: current.route.url, capturedAt, visitAt: manual ? capturedAt : current.visitAt,
      snapshot: { ...projected, ...(feedbackKeys ? { feedbackKeys } : {}) }
    };
  }

  let scopedIdentity, scopePromise;
  async function accountScope(accountId) {
    if (scopedIdentity !== accountId) {
      scopedIdentity = accountId;
      scopePromise = CBFCacheModel.digest('better-crowdmark-account:' + accountId).catch(error => {
        if (scopedIdentity === accountId) scopedIdentity = null;
        throw error;
      });
    }
    return scopePromise;
  }

  async function account() {
    const accountId = identity();
    if (!accountId) return null;
    const scope = await accountScope(accountId);
    return identity() === accountId ? scope : null;
  }

  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (sender.id !== chrome.runtime.id || message?.type !== 'CBF_CACHE_COLLECT') return;
    (async () => {
      const student = await account();
      const current = visit();
      const captured = message.refresh && observedVisit === current.visitAt ? prepare() : null;
      return { student, url: current.route.url, syncState,
        data: captured ? await materialize(captured, true) : null };
    })()
      .then(reply, () => reply(null));
    return true;
  });

  async function flush() {
    let result;
    while (pending) {
      const snapshot = pending;
      pending = null;
      const captured = prepare(snapshot);
      if (!captured) continue;
      const fingerprint = JSON.stringify([captured.projected, captured.terms]);
      if (lastSaved?.fingerprint === fingerprint && Date.now() - lastSaved.at < 300000) continue;
      syncState = { phase: 'reading' };
      try {
        const data = await materialize(captured);
        if (!data) continue;
        syncState = { phase: 'saving' };
        result = await chrome.runtime.sendMessage({ type: 'CBF_CACHE_SAVE', data });
        if (!stillCurrent(captured)) continue;
        if (result?.ok) {
          lastSaved = { fingerprint, at: Date.now() };
          syncState = { phase: 'complete' };
        } else syncState = { phase: 'error', error: result?.error };
      } catch {
        if (stillCurrent(captured)) syncState = { phase: 'error', error: 'Could not reach BetterCrowdmark. Reload the page and try again.' };
      }
    }
    return result;
  }

  function sync(snapshot) {
    const current = visit();
    if (snapshot.url !== current.route.url) return Promise.resolve();
    observedVisit = current.visitAt;
    pending = snapshot;
    if (!sending) sending = Promise.resolve().then(flush).catch(() => {
      syncState = { phase: 'error', error: 'Could not read the current Crowdmark page.' };
    }).finally(() => {
      sending = null;
      if (pending) sync(pending);
    });
    return sending;
  }

  root.CBFCachePage = { sync, identity, account, visitAt: () => visit().visitAt };
})(globalThis);
