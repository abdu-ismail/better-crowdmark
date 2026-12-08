# Manual validation checklist

Use a returned assignment with multiple questions, multi-page work, long comments, mathematical expressions and freehand marks.
Open `tests/export-browser.html` in Chromium to exercise clean PDF export on a synthetic ungraded submission.
Open `tests/assessment-review-browser.html` to verify the graded toolbar on a mixed-score, multi-page fixture.

- [ ] Comments appear beside the work on a wide viewport and below work on a narrow viewport.
- [ ] Long comments do not overlap or wrap one character at a time.
- [ ] Feedback panel counts comments, groups by question/page and copies feedback.
- [ ] Jump to page works and original-bubble toggle restores comments.
- [ ] Download PDF appears beside Print even when no comments exist.
- [ ] Download PDF appears above the submitted-page previews on an ungraded assignment and in the popup. Confirm the PDF includes the previews in the displayed order. A page with no submission has no PDF button.
- [ ] Clean export has exactly one PDF page per submission image, in order, no web chrome.
- [ ] Annotated export displays comments above work and marker positions align with the source.
- [ ] Original grading marks remain visible in annotated export.
- [ ] Navigation between assessments updates panel and toolbar without duplicate controls.
- [ ] Print, Shareable Link, and Hide Feedback retain their native order and parent. With feedback hidden, BetterCrowdmark shows only the actions supported by the information still visible.
- [ ] On a partially graded assessment, **Review questions** includes explicit deductions. Check jump focus on a multi-page question, persist and remove a bookmark, and confirm earned-only or ungraded questions are excluded.
- [ ] Export and copy visible written feedback, including rubric feedback. On a page with SVG marks and no comments, the annotated PDF remains available while text actions are hidden.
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
- [ ] Bulk export includes a submitted, ungraded assignment alongside a graded assignment. **With feedback when released** exports the ungraded submission as a clean PDF.
- [ ] Stop an export while an assignment is rendering. The extension closes the inactive worker tab and saves completed PDFs. A stalled or unavailable submission is skipped and the following assignment still exports.
- [ ] Bulk export uses up to two inactive browser tabs labeled **Exporting PDFs**. Confirm they are reused and closed on completion, cancellation, or timeout. Switch to one while it loads and verify the assignment still exports.
- [ ] Start batches from two course pages and verify that each course sees only its own submissions. Navigate away from either course and confirm its work stops.
- [ ] Disabled PDF, bulk, and bookmark features remove their respective controls.

## Native course assignment tools

Open `tests/course-browser.html` for the course controls and `tests/course-background-browser.html` for manual marks and bulk downloads on a synthetic Crowdmark course.

- [ ] Native course categories, table headers, links, and navigation remain in place. Bookmarks stay first in their own category. Selecting **Crowdmark order** restores the original order within each bookmark group.
- [ ] A native percentage remains visible. A points-only grade gains a percentage. A percentage-only grade shows earned and maximum marks when same-account cached points agree with the visible score.
- [ ] Compare rows with whole and decimal marks at wide and narrow widths. The earned and maximum marks start on their own line beneath the percentage.
- [ ] Search titles and combine search with each status filter. A future or undated unsubmitted assignment stays out of **Missing**. An explicit missing status or a past visible deadline with an unsubmitted status appears there.
- [ ] Check grades, names, dates, and grading status sorting. Rows with no grades or dates sort last for those fields. Confirm newly rendered rows receive controls.
- [ ] Select all matching rows and deselect an individual row. Confirm the selected PDF dialog contains only the selected rows. Confirm the original bulk action and synchronization still see all native assignments with a filter active.
- [ ] Export the CSV with a filter active. Inspect all native rows and check that grades are percentages, missing fields are blank, and assignment titles with quotes or formula characters are safe in a spreadsheet.
- [ ] Open **Course statistics** and verify labels and arithmetic against the assignment rows. Check the trend when two or more graded rows have dates, and check the empty state for a course without grades.
- [ ] Toggle each course preference in the popup. Check keyboard operation, mobile-width reflow, and cleanup after navigating to another course or assignment.
- [ ] Open **Grade calculator** from the course toolbar. Check that no weights or scale are assumed, importing twice does not duplicate rows, and manual assessments can be added. Save and reopen the setup, then verify another course and another signed-in account show separate setups.
- [ ] Check a weighted setup with a dropped assessment, a custom grade threshold, an unfinished final, and a named what-if scenario. Verify that estimates are labeled unofficial and that changing a scenario never changes the imported grade.

## Appearance and keyboard navigation

- [ ] Switch between Light, Dark, and System in the popup. Change the system theme with an open Crowdmark tab and confirm System follows it. Reload to verify preferences persist.
- [ ] On the course list in Dark, verify that the assessment count on each course card and the Archived courses link and icon are readable. Tab to the link to check its focused state.
- [ ] In Dark, open My Account from a course. Check the headings, panels, text and password fields, time zone menu, and keyboard focus. Switch to Light, then navigate back to the course.
- [ ] Check a course with no released test results or no assigned work. Both empty-state notices should have readable text and a dark surface in Dark mode.
- [ ] Open Cached grade summary on Courses and on a course with cached marks. Verify dark table headings and rows in Dark and the original colors in Light.
- [ ] On a course and a graded assignment, toggle higher contrast, compact lists, interface text size, and reduced motion independently. Verify larger text wraps and controls have clear focus indicators.
- [ ] Compare original handwritten work, transparent diagrams, MathJax notation, and instructor annotation layers in light and dark. Their rendering should match. Check an unrelated tab for style leakage.
- [ ] Tab to **Skip to assignments** on a course and confirm it focuses the first matching link. Open a graded PDF menu with Arrow Down, navigate with arrows or Home/End, and restore focus with Escape.
- [ ] Reveal the feedback tooltip with pointer hover and keyboard focus, move the pointer onto it, then dismiss with Escape while focus remains on the toggle.

## Local data

- [ ] Open native Courses, a course, and an assessment with the account avatar visible and its menu closed. Confirm automatic sync, manual sync progress, and a last-synced timestamp in the popup. Verify sync alone creates no browser tabs.
- [ ] Let a course list or assessment update after navigation. Confirm a newly graded row syncs its percentage. Confirm assignments and question history show percentages and that questions with earned-only marks show an unavailable percentage.
- [ ] Upgrade from a version with cached point scores. Confirm the same assignments and question history dates are available with percentage grades and the course summary keeps its point-based weighting.
- [ ] Visit a course with published percentages and open BetterCrowdmark course tools without visiting its assignments. Confirm the Cached assignments and grades table shows the percentages from the native rows, including percentages in `strong.u-success-text`.
- [ ] Visit a course with missing detailed marks and confirm no worker opens before **Sync all grades** is pressed. Verify up to three inactive tabs labeled **Syncing grades**, exact earned and maximum marks, and that a repeat sync skips cached marks.
- [ ] Confirm multi-page questions increment page numbers, nested feedback appears once, and the history disclosure reports available annotation layer counts without storing coordinates or links.
- [ ] Refresh the current assessment twice with identical marks. Confirm one history entry per question.
- [ ] Search a feedback keyword. Confirm the matching assessment opens and the cache contains no image URLs or feedback bodies.
- [ ] Switch accounts and inspect the same assessment URL. Confirm the prior account’s history, bookmarks and corrections are unavailable to the new account.
- [ ] Clear all BetterCrowdmark data while course tabs are open. Confirm old visits cannot repopulate the cache and manual refresh works afterwards.

## Native integration, popup, and accessibility

Open `tests/study-browser.html` in Chromium for the synthetic disclosure and navigation checks before running the live checklist below.

- [ ] On native Courses, a course detail, an ungraded assignment, and a graded assessment, verify the original header, lists, sidebar (where present), and navigation still work. Confirm the BetterCrowdmark disclosure starts closed and appears only beside the matching page header.
- [ ] Open a graded assessment and expand BetterCrowdmark question history. Confirm only that assessment's question grades appear and no history disclosure appears on an ungraded page without the native score toolbar.
- [ ] Confirm that the BetterCrowdmark row is adjacent to Print, Shareable link and Hide feedback and leaves their native section intact.
- [ ] Compare the BetterCrowdmark assessment actions with native Print at wide and narrow widths. Confirm matching link color, 15px text at weight 510, 24px line height and 8px icon spacing. On course pages, confirm Bulk download PDFs uses the same filled button style as Performance report.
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
