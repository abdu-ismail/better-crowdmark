/* Review tools operate on the currently rendered assessment. */
(function (root) {
  'use strict';

  function feedbackReport(pages, rubric) {
    const comments = pages.flatMap(page => {
      if (!page.comments.length) return [];
      return [`${page.question} · Page ${page.number}\n`
        + page.comments.map(comment => comment.text).filter(Boolean).join('\n\n')];
    });
    return [...comments, ...rubric.filter(row => row.feedback)
      .map(row => `${row.criterion} · Rubric feedback\n${row.feedback}`)].join('\n\n');
  }

  function create({ make, button, toolbarButton, notify, saveBlob, saveQuestion }) {
    const bookIcon = 'M6 4h12v16l-6-4-6 4z';
    const action = (text, click) => {
      const control = button(text, click);
      control.className = 'cbf-button';
      return control;
    };
    const controls = make('span', '', 'cbf-review-actions');
    const exportText = toolbarButton('Export feedback', () => {
      if (report) saveBlob(new Blob([report + '\n'], { type: 'text/plain;charset=utf-8' }), fileName + '-feedback.txt');
    }, 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4');
    const copy = toolbarButton('Copy all feedback', copyFeedback, 'M8 8h12v12H8z M16 4H4v12');
    copy.id = 'cbf-review-copy';
    const review = toolbarButton('Review questions', openReview, bookIcon);
    review.setAttribute('aria-haspopup', 'dialog');
    controls.append(exportText, copy, review);

    const dialog = make('dialog', '', 'cbf-ui cbf-review-dialog');
    dialog.setAttribute('aria-labelledby', 'cbf-review-title');
    const header = make('header', '', 'cbf-review-header');
    const title = make('h2');
    title.id = 'cbf-review-title';
    const close = action('Close', () => dialog.close());
    header.append(title, close);
    const body = make('div', '', 'cbf-review-body');
    dialog.append(header, body);
    let questions = [], bookmarks = new Set(), canSave, report = '', fileName = 'assessment';
    let scope, highlighted, highlightTimer;
    let reviewSignature = '';
    const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 4 });

    async function copyFeedback() {
      if (!report) return;
      try {
        await navigator.clipboard.writeText(report);
        notify('Feedback copied.', 'success');
      } catch {
        notify('Could not copy feedback. Try exporting it instead.', 'error');
      }
    }

    function jump(question) {
      const goal = question.anchor?.isConnected ? question.anchor : question.page;
      if (!goal?.isConnected) return;
      dialog.close();
      goal.scrollIntoView({ block: 'center' });
      if (!goal.hasAttribute('tabindex') && goal.tabIndex < 0) {
        goal.setAttribute('tabindex', '-1');
        goal.addEventListener('blur', () => goal.removeAttribute('tabindex'), { once: true });
      }
      goal.focus({ preventScroll: true });
      highlighted?.classList.remove('cbf-question-highlight');
      clearTimeout(highlightTimer);
      highlighted = goal;
      goal.classList.add('cbf-question-highlight');
      highlightTimer = setTimeout(() => goal.classList.remove('cbf-question-highlight'), 1800);
    }

    function open() {
      title.textContent = 'Questions to review';
      if (!dialog.isConnected) document.body.append(dialog);
      dialog.showModal();
    }

    function reviewable(question) { return question.pointsLost > 0 || bookmarks.has(question.key); }

    function renderReview() {
      const rows = questions.filter(reviewable);
      const signature = JSON.stringify([canSave, rows.map(q => [q.key, q.pointsLost, bookmarks.has(q.key)])]);
      if (signature === reviewSignature) return;
      reviewSignature = signature;
      const currentFocus = document.activeElement?.dataset.cbfReviewFocus;
      const list = make('ul', '', 'cbf-review-list');
      for (const question of rows) {
        const row = make('li');
        const description = make('div');
        description.append(make('strong', question.name));
        if (question.pointsLost > 0) description.append(make('small',
          `${number.format(question.pointsLost)} ${question.pointsLost === 1 ? 'point' : 'points'} deducted`));
        const actions = make('div', '', 'cbf-review-row-actions');
        const go = action('Jump to question', () => jump(questions.find(item => item.key === question.key) || question));
        go.dataset.cbfReviewFocus = 'jump:' + question.key;
        go.setAttribute('aria-label', 'Jump to ' + question.name);
        actions.append(go);
        if (canSave) {
          const checked = bookmarks.has(question.key);
          const save = action(checked ? 'Remove bookmark' : 'Bookmark', async () => {
            save.disabled = true;
            const origin = scope;
            const result = await saveQuestion(question.key, !checked);
            if (origin !== scope) return;
            save.disabled = false;
            if (!result) {
              body.querySelector('[role="status"]').textContent = 'Could not save the question bookmark.';
            }
          });
          save.setAttribute('aria-label', (checked ? 'Remove bookmark for ' : 'Bookmark ') + question.name);
          save.dataset.cbfReviewFocus = 'bookmark:' + question.key;
          actions.append(save);
        }
        row.append(description, actions);
        list.append(row);
      }
      const error = make('p', '');
      error.setAttribute('role', 'status');
      body.replaceChildren(rows.length ? list : make('p', 'There are no bookmarked questions or visible deductions.'), error);
      if (currentFocus) ([...body.querySelectorAll('[data-cbf-review-focus]')]
        .find(node => node.dataset.cbfReviewFocus === currentFocus) || close).focus();
    }

    function openReview() {
      if (!questions.some(reviewable)) return;
      reviewSignature = '';
      renderReview();
      open();
    }

    function update(state) {
      if (scope !== state.scope) {
        if (dialog.open) dialog.close();
        scope = state.scope;
      }
      questions = state.questions;
      bookmarks = state.bookmarks;
      canSave = state.canSave;
      report = state.report;
      fileName = state.fileName;
      exportText.hidden = !report;
      copy.hidden = !report || typeof navigator.clipboard?.writeText !== 'function';
      review.hidden = !questions.some(reviewable);
      controls.hidden = exportText.hidden && review.hidden;
      if (dialog.open) renderReview();
    }

    return { controls, update, copyFeedback };
  }

  root.CBFAssessmentReview = { create, feedbackReport };
})(globalThis);
