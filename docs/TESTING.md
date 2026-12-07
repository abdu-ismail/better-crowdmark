# Manual validation checklist

Use a returned assignment with multiple questions, multi-page work, long comments, mathematical expressions and freehand marks.

- [ ] Comments appear beside the work on a wide viewport and below work on a narrow viewport.
- [ ] Long comments do not overlap or wrap one character at a time.
- [ ] Feedback panel counts comments, groups by question/page and copies feedback.
- [ ] Jump to page works and original-bubble toggle restores comments.
- [ ] Download PDF appears beside Print even when no comments exist.
- [ ] Clean export has exactly one PDF page per submission image, in order, no web chrome.
- [ ] Annotated export displays comments above work and marker positions align with the source.
- [ ] Original grading marks remain visible in annotated export.
- [ ] Navigation between assessments updates panel and toolbar without duplicate controls.
- [ ] Course name, course code, and academic term are extracted from visible course headings/breadcrumbs when present.
- [ ] Course assessment cards extract visible names, due/release/submission dates, grading status, and explicit earned/possible marks; missing values remain unavailable.
- [ ] Assessment pages extract visible overall scores, question identifiers/scores, feedback text and visible grader roles, rubric criteria, and student-accessible page image metadata.
- [ ] Late-rendered course/assessment content updates the extraction result after navigation or DOM changes without duplicate injected controls.
- [ ] Hidden or absent grades, feedback, rubric rows, and image assets are reported as unavailable rather than guessed.
- [ ] Normalized image metadata contains no URL query strings or fragments; no authentication data or hidden application state is read.
- [ ] No unrelated network requests are made.

## v1.2 checks

- [ ] Popup switches affect existing and newly opened pages; width and text size update.
- [ ] Correction checkboxes sync between dashboard and side cards and survive reload.
- [ ] Bookmarks appear in the popup, open the correct assessment, and can be removed.
- [ ] A course page with assessment links displays Bulk download PDFs.
- [ ] Bulk export produces a ZIP with correctly named PDFs and an export report when an item fails.
- [ ] Cancellation stops after the current item and saves any successful PDFs.
- [ ] The single visible worker tab is reused for the batch and closed when export finishes or is cancelled; no unauthorized pages are exported.
- [ ] Disabled PDF, bulk, and bookmark features remove their respective controls.

## Local data

- [ ] Open a course and an assessment with the native Crowdmark account avatar visible and its menu closed. Confirm automatic synchronization and a timestamp in the popup.
- [ ] Refresh the current assessment twice with identical marks. Confirm one history entry per question.
- [ ] Search a feedback keyword. Confirm the matching assessment opens and the cache contains no image URLs or feedback bodies.
- [ ] Switch accounts and inspect the same assessment URL. Confirm the prior account’s history, bookmarks and corrections are unavailable to the new account.
- [ ] Clear all BetterCrowdmark data while course tabs are open. Confirm old visits cannot repopulate the cache and manual refresh works afterwards.

## Popup and accessibility

- [ ] Open a graded assessment and then open the extension popup. Confirm the points beside the percentage appear automatically in Assignments and Analytics when the grade renders.
- [ ] Confirm that Feedback, Download PDF and Bookmark appear in the BetterCrowdmark row directly above Print, Shareable link and Hide feedback.
- [ ] Open the extension popup from a signed-in course tab. Check the wider layout and all seven sections, and confirm the active section and focus follow navigation.
- [ ] Follow a course's saved-assignment link, filter by course and assignment name, and confirm Analytics uses only cached scores with explicit point totals.
- [ ] Bookmark an assessment and address a comment. Confirm it appears under Saved assignments and Study Tools, then remove its bookmark from the popup.
- [ ] Test loading, empty search, and failed sync states. Open the popup on a different site and confirm account-scoped data is unavailable.
- [ ] At narrow and wide widths, confirm tables scroll within their cards, controls fit, and original bubbles restore the native assessment layout.
- [ ] Tab through the assessment controls. Confirm focus returns after closing feedback, the PDF disclosure, and the bulk dialog with Escape. Verify native Print still works and assessment feedback controls stay hidden on course pages.
- [ ] Open BetterCrowdmark next to Help in the sidebar. Toggle a preference, check that the popup reflects it, and close the disclosure with Escape.
