<p align="center">
  <img src="assets/logo.png" alt="BetterCrowdmark logo" width="120">
</p>

<h1 align="center">BetterCrowdmark</h1>

<p align="center">An independent Chromium extension for reviewing returned Crowdmark assignments.</p>

<p align="center">
  <a href="#features">Features</a> ·
  <a href="#installation">Installation</a> ·
  <a href="#usage">Usage</a> ·
  <a href="#privacy-and-local-data">Privacy</a> ·
  <a href="#contributing">Contributing</a>
</p>

## Features

- **Feedback:** Read comments by question and page, copy them, or jump to your work.
- **Annotations:** Use side cards or switch back to Crowdmark’s original comment bubbles.
- **Correction checklists:** Mark feedback as addressed and save your progress locally.
- **Bookmarks:** Pin saved assignments within their course category and revisit them from **Saved activity**.
- **Question review:** Jump to visible deductions and bookmark questions to revisit when you reopen the assessment.
- **Exports:** Download clean or annotated PDFs. Export several assignments from a course as a ZIP.
- **Course tools:** Search, filter, sort, and select assignments in the native list. View percentages, available marks, and calculated statistics, or export grades as CSV.
- **Toolbar popup:** Check your sync status, open page tools, and change feature and appearance settings.

## Installation

1. [Download the source ZIP](https://github.com/abdu-ismail/better-crowdmark/archive/refs/heads/main.zip) and extract it.
2. Open the extension manager in Chrome, Brave, or Edge at `chrome://extensions`, `brave://extensions`, or `edge://extensions`.
3. Enable **Developer mode**, select **Load unpacked**, and choose the extracted [extension folder](extension/).
4. Open or refresh a Crowdmark course or returned assignment.

No build step or dependency installation is required.

## Usage

### Review an assignment

- Select **Feedback** beside the native assessment controls. Math is converted to readable text, and some formatting may be lost.
- Select **Bookmark** to save the assignment. Manage bookmarks under **BetterCrowdmark saved activity** on Crowdmark Courses.
- Download an **Original submission** PDF from the page images, or a **Graded submission** PDF when annotations are visible.
- Use **Export feedback** for a text file or **Copy all feedback** for the clipboard. Both include visible comments and rubric feedback.
- Open **Review questions** to jump to questions with explicit deductions or bookmark them. An earned-only mark gives no indication of how many points were deducted.

### Download from a course

- Select **Bulk download PDFs**, choose the assignments and format, then download the ZIP.
- To download a subset, check assignments individually or use **Select all matching**, then choose **Download selected PDFs**.
- Keep the course tab open. BetterCrowdmark exports up to two PDFs at a time in tabs labeled **Exporting PDFs** and closes the inactive worker tabs after the batch. Unavailable submissions are listed in the ZIP report. **Stop export** saves completed PDFs.
- Bulk limits are **20 MB per PDF** and **200 MB per batch**.

### Sync and customize

- Visible records sync automatically as Crowdmark renders them. Use **Sync current page** in the popup to refresh manually and see the last sync time.
- Select **Sync all grades** on the course page or in the popup to fill in missing earned and maximum marks for released assessments. The sync skips cached marks and reads up to three assignments at a time in tabs labeled **Syncing grades**. Visiting a course only syncs what’s visible there and opens no tabs.
- Open **BetterCrowdmark course tools** for cached assignment grades and feedback search. Question history is available on graded assignments.
- Open **Course statistics** above the assignment list for an equally weighted average, high and low scores, and a trend when dates are available. Crowdmark’s official course grade may use different weights.
- Open **Grade calculator** on a course to enter your own category weights and grading scale. Import Crowdmark grades, using exact marks when available, or add assessments manually. Save what-if scenarios and check the exam score you need. All results are unofficial estimates.
- **Export grades** downloads a CSV of every assignment in the native list, including rows hidden by search or filters. Missing marks stay blank.
- Configure the course controls individually under **Settings → Course assignment tools** in the popup. Grade colors are off by default.
- Use **Appearance** in the popup for Light, Dark, or System theme, higher contrast, reduced motion, compact assignment lists, and text sizing. The dark theme covers My Account, course pages, and assignment controls. Submissions and grading marks keep their native colors. System reduced motion is always respected.
- Keyboard enhancements add focus outlines, a shortcut to the assignment list, and arrow-key navigation in the PDF menu. The popup stores each preference locally.

## Privacy and local data

- BetterCrowdmark reads student-visible content from the open Crowdmark page. Data and PDF processing stay in your browser.
- The local cache stores course and assignment details, percentage grades, annotation summaries, hashed feedback keywords, and sync timestamps. Raw feedback, grader names, submission images, and image URLs stay out of the cache.
- Question bookmarks store up to **250** question identifiers per account. Existing assignment bookmarks and corrections keep their current format.
- Grade calculator setups, imported and manual grades, and what-if scenarios are stored locally per course and signed-in account when you select **Save setup**.
- Local data is scoped to the visible signed-in account. Reload the Crowdmark page after switching accounts.
- The cache keeps up to **600 records** across accounts for **120 days** and up to **eight grade observations** per question. The cached course summary uses available point totals as weights. Crowdmark may apply different weights.
- **Clear local data** in the popup removes saved BetterCrowdmark data and preferences for all accounts in this browser profile.

## Contributing

- [Report an issue](https://github.com/abdu-ismail/better-crowdmark/issues/new) with your browser, extension version, and steps to reproduce. Remove personal information from screenshots.
- For code changes, fork the repository and open a pull request. Run `node --test tests/*.test.js` and check the [manual testing checklist](docs/TESTING.md).

## License

- BetterCrowdmark is source-available under the [PolyForm Noncommercial License 1.0.0](LICENSE). Keep the required attribution and license notices when sharing it.
- Commercial use requires separate permission from the [maintainer](https://github.com/abdu-ismail). Third-party materials and branding retain their own terms.

BetterCrowdmark is independent of Crowdmark.
