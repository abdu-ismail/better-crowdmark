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
- [ ] Correction checkboxes sync between the feedback panel and side cards and survive reload.
- [ ] Bookmarks appear in Saved activity on the native Courses page, open the correct assessment, and can be removed.
- [ ] Bookmark assignments in different course categories. Confirm each row moves to the top of its own category and has a bookmark icon before its title. Remove a bookmark and confirm the row returns to its original order.
- [ ] A course page with assessment links displays Bulk download PDFs.
- [ ] Bulk export produces a ZIP with correctly named PDFs and an export report when an item fails.
- [ ] Cancellation stops after the current item and saves any successful PDFs.
- [ ] One inactive worker tab is reused for a batch and closed after completion or cancellation. Verify that it only comes forward when lazy rendering needs it and the initiating course is still active.
- [ ] Start batches from two course tabs in the same window. Confirm the second gets a clear busy error. Switch to an unrelated tab, close or navigate the owner, and confirm no tab steals focus and the leased worker is cleaned up.
- [ ] Disabled PDF, bulk, and bookmark features remove their respective controls.

## Local data

- [ ] Open native Courses, a course, and an assessment with the account avatar visible and its menu closed. Confirm automatic sync, manual sync progress, and a last-synced timestamp in the popup. Verify sync alone creates no browser tabs.
- [ ] Let a course list or assessment update after navigation. Confirm a newly graded row syncs its percentage. Confirm assignments and question history show percentages and that questions with earned-only marks show an unavailable percentage.
- [ ] Upgrade from a version with cached point scores. Confirm the same assignments and question history dates are available with percentage grades and the course summary keeps its point-based weighting.
- [ ] Visit a course with published percentages and open BetterCrowdmark course tools without visiting its assignments. Confirm the Cached assignments and grades table shows the percentages from the native rows, including percentages in `strong.u-success-text`.
- [ ] Confirm multi-page questions increment page numbers, nested feedback appears once, and the history disclosure reports available annotation layer counts without storing coordinates or links.
- [ ] Refresh the current assessment twice with identical marks. Confirm one history entry per question.
- [ ] Search a feedback keyword. Confirm the matching assessment opens and the cache contains no image URLs or feedback bodies.
- [ ] Switch accounts and inspect the same assessment URL. Confirm the prior account’s history, bookmarks and corrections are unavailable to the new account.
- [ ] Clear all BetterCrowdmark data while course tabs are open. Confirm old visits cannot repopulate the cache and manual refresh works afterwards.

## Native integration, popup, and accessibility

Open `tests/study-browser.html` in Chromium for the synthetic disclosure and navigation checks before running the live checklist below.

- [ ] On native Courses, a course detail, an ungraded assignment, and a graded assessment, verify the original header, lists, sidebar (where present), and navigation still work. Confirm the BetterCrowdmark disclosure starts closed and appears only beside the matching page header.
- [ ] Open a graded assessment and expand BetterCrowdmark question history. Confirm only that assessment's question grades appear and no history disclosure appears on an ungraded page without the native score toolbar.
- [ ] Confirm that Feedback, Download PDF and Bookmark appear in the BetterCrowdmark row directly above Print, Shareable link and Hide feedback.
- [ ] Compare the BetterCrowdmark actions with native Print at wide and narrow widths. Confirm matching link color, 15px text at weight 510, 24px line height and 8px icon spacing. Check that the Bookmark icon fills when saved and the course's Bulk download PDFs action uses the same link-button styling.
- [ ] Check the shared color palette in the popup, feedback cards, PDF menu, bulk dialog and sidebar settings. Confirm keyboard focus, addressed feedback, and error states remain easy to distinguish.
- [ ] Open the popup on Courses, a course, a graded assessment, an ungraded assignment, and an unrelated tab. Verify the detected page name, connection and sync states, and that only available actions are shown. Bulk download should open the native course's BetterCrowdmark dialog. On a graded assessment, check Feedback, PDF, and Bookmark against their on-page controls.
- [ ] Check the version against the manifest, open Settings from the header, adjust appearance, and verify the GitHub and issue links. Check that controls stay readable at 500px and at narrow widths.
- [ ] Filter cached assignments by course and name from native Courses. On a course detail page, confirm assignment and feedback searches stay within that course, and the weighted percentage summary uses only grades with explicit point totals.
- [ ] Bookmark an assessment and address a comment. Confirm its addressed count appears in the native Courses disclosure, then remove the bookmark there and verify focus moves to the next available control.
- [ ] Test loading, empty search, and failed sync states. Open the popup on a different site and confirm account-scoped data is unavailable.
- [ ] At narrow and wide widths, confirm tables scroll within their cards, controls fit, and original bubbles restore the native assessment layout.
- [ ] Tab through the assessment controls. Confirm focus returns after closing feedback, the PDF disclosure, and the bulk dialog with Escape. Verify native Print still works and assessment feedback controls stay hidden on course pages.
- [ ] Find BetterCrowdmark settings directly above Help. Check that the cog, text size and alignment match Help. Open settings on a wide page and a short viewport and confirm the menu fits inside the Courses sidebar and scrolls if needed.
- [ ] Compare the sidebar settings switches with Crowdmark's switches. Check the light off track, blue on track, white sliding thumb, and visible keyboard focus. Toggle a setting and confirm that the popup reflects it. Close the disclosure with Escape to restore focus, then reopen it and click outside to dismiss it.
