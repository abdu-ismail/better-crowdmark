<p align="center">
  <img src="assets/logo.png" alt="BetterCrowdmark logo" width="120">
</p>

<h1 align="center">BetterCrowdmark</h1>

<p align="center"><strong>Clearer feedback. Better annotations. Downloadable assignments.</strong></p>

<p align="center">
  <a href="#features">Features</a> ·
  <a href="#installation">Installation</a> ·
  <a href="#usage">Usage</a> ·
  <a href="#contributing">Contributing</a> ·
  <a href="#license">License</a>
</p>

<p align="center">
  <a href="extension/manifest.json"><img alt="Extension version 1.2.3" src="https://img.shields.io/badge/version-1.2.3-4338ca"></a>
  <a href="LICENSE"><img alt="PolyForm Noncommercial 1.0.0" src="https://img.shields.io/badge/license-PolyForm%20Noncommercial-64748b"></a>
</p>

---

BetterCrowdmark is an independent browser extension for students reviewing returned [Crowdmark](https://app.crowdmark.com/) assessments. It makes grader comments easier to read and revisit, and lets you download your submitted work as a PDF without printing the surrounding website.

## Features

| Feature | What it does |
| --- | --- |
| Assessment feedback panel | Collects comments by question and page, with a comment count, a copy-all option and links to the corresponding submission pages. |
| Saved activity | Browse cached courses and assignments, search saved feedback, and reopen saved assessments from the native Courses page. Course and assessment pages show relevant cached points and question history. |
| Extension popup | Sync the active page, open its BetterCrowdmark tools, change preferences, and manage local data. |
| Readable annotations | Displays comments in stacked cards beside the work on wide screens and beneath it on smaller screens. Switch back to the original bubbles whenever needed. |
| Clean PDF export | Downloads the submitted page images in order, without feedback or website navigation. |
| Annotated PDF export | Adds readable feedback above the relevant pages, numbered comment markers and supported SVG grading marks. |
| Correction checklists | Mark comments as addressed and track your progress; completion is saved locally. |
| Assignment bookmarks | Save returned assessments and reopen them from Saved activity on Crowdmark Courses. |
| Bulk PDF downloads | Select assessments from a course page and export available returned work as a ZIP, with an export report for skipped items. |
| Customization | Toggle individual features and adjust annotation width and text size in the extension popup. |
| Local processing | Generates PDFs in the browser, with no external PDF libraries, analytics or separate processing server. |

Mathematical comments are converted to readable text; complex equations may lose some formatting.

## Installation

BetterCrowdmark is a Manifest V3 extension for Chromium-based desktop browsers, including Chrome, Brave and Edge. Install it manually from the repository.

1. [Download the source ZIP](https://github.com/abdu-ismail/better-crowdmark/archive/refs/heads/main.zip) and extract it.
2. Open your browser's extension manager: `chrome://extensions`, `brave://extensions` or `edge://extensions`.
3. Enable **Developer mode**, select **Load unpacked**, and choose the extracted [`extension`](extension/) folder containing `manifest.json`.
4. Open or refresh a returned assessment on Crowdmark.

No build step or dependency installation is required.

## Usage

**Review feedback.** Select **Feedback** in the BetterCrowdmark row on a returned assessment to read or copy comments, jump to a submission page, or switch annotation layouts.

**Download an assignment.** Select **Download PDF** beside Crowdmark's Print button, then choose an option:

- **With feedback:** includes available comments and supported grading annotations. Keep Crowdmark's feedback display enabled.
- **Without feedback:** includes only your submitted page images.

**Track corrections.** Use the **Addressed** checkbox on each comment. Progress is saved in your browser.

**Save assignments.** Use **Bookmark** in the assessment toolbar. Open **BetterCrowdmark saved activity** on Crowdmark Courses to reopen or remove a bookmark and see how many comments you addressed.

**Download multiple PDFs.** On a course page, choose **Bulk download PDFs**, select assessments and an export mode, then download the ZIP. Keep the course tab open during export. The extension reuses one inactive tab for the batch per browser window. If Crowdmark delays rendering in that tab, BetterCrowdmark can bring it forward once while the initiating course tab is still active. An unavailable assessment is skipped and documented in the export report. Large exports are limited to 20 MB per PDF and 200 MB per batch.

**Customize.** Open **BetterCrowdmark settings** above **Help** in Crowdmark's sidebar to toggle features in place. The toolbar popup also has controls for annotation width, text size, and local data.

Downloads are reconstructed from the page images available in Crowdmark, not the original uploaded PDF file. Annotated exports may have taller pages. Compatibility with every assessment format has not been verified; if an image link expires, refresh the assessment.

## Local data

The native Courses index, course pages, and assessments sync automatically as visible content renders or updates. Visit a course page to save the published percentages displayed in its assignment rows. Those grades are available under **BetterCrowdmark course tools** without opening the assignments. Opening the popup and selecting **Sync current page** checks the active student page again, reports whether records changed, and shows the last successful account sync. Sync uses the open page and creates no tabs. Course lists can provide percentages without points, and some question labels provide earned points without totals. BetterCrowdmark preserves those distinctions.

The popup can open the current page's BetterCrowdmark disclosure. **BetterCrowdmark course tools** place cached grades and search below the course header. **BetterCrowdmark question history** appears below a graded assessment header. On graded assessments, the BetterCrowdmark action row contains Feedback, Download PDF and Bookmark alongside Crowdmark's original controls. BetterCrowdmark recognizes the signed-in account from Crowdmark’s visible account avatar or, on layouts without that avatar, a visible account email. Layouts without a recognizable account control skip synchronization and access to saved student data. Reload the Crowdmark page after switching accounts. Previously saved bookmarks and corrections under an email-derived key stay with that key.

Cached records expire after 120 days and are limited to 600 entries across accounts. BetterCrowdmark saves and shows grades as percentages. When Crowdmark provides a point total, BetterCrowdmark can convert the grade and use the total as a weight in its cached course summary. Crowdmark may apply different course weights. The local cache upgrades older saved grades in place. Each question retains up to eight observed grade changes. Percentages are unavailable for questions that show earned points alone. Feedback search returns assessment links for indexed keyword matches. Use **Settings → Clear local data** to remove the cache, bookmarks, corrections, and preferences for all students in this browser profile. Legacy bookmarks and corrections had no account identifier and are not assigned to a student automatically. Clearing local data also removes that legacy data.

## Privacy

The extension reads only information rendered in the currently open Crowdmark student page. A local extraction layer normalizes visible course/term, assessment dates and status, scores, question labels and scores, comments, rubric rows, submission page image references, and supported annotation metadata when those fields are present. It does not call Crowdmark data endpoints, inspect authentication credentials, read hidden application state, or infer fields that are not visible. Image URL query strings are removed from the normalized metadata; PDF export uses the displayed page image in the authenticated tab.

The local cache stores course and assessment metadata, visible scores, annotation layer counts and types, and an index of hashed feedback keywords in IndexedDB under an account-derived key. It also records when updates were last checked. It does not store feedback bodies, grader names, submission images, image URLs, or annotation positions. When you request a PDF, the background worker retrieves assignment images from `assets.crowdmark.com` using the image URLs available to the page. The extension does not modify grades or submissions or send assignment data to unrelated services. Preferences, account-scoped bookmarks, and hashed correction identifiers are saved in the browser's local extension storage. PDFs are generated on demand and are not retained by the extension.

## Contributing

Suggestions, fixes and compatibility reports are welcome.

- [Open an issue](https://github.com/abdu-ismail/better-crowdmark/issues/new) with your browser, extension version, steps to reproduce and expected behavior. Remove personal information from any screenshots.
- For code changes, fork the repository, make your changes and open a pull request. Only submit code or assets you have permission to contribute under the project license.
- Run `node --test tests/*.test.js` and review the [manual testing checklist](docs/TESTING.md) before submitting changes.

## License

BetterCrowdmark's original project code is **source-available for noncommercial use** under the [PolyForm Noncommercial License 1.0.0](LICENSE). You may use, modify and share it within the license's permitted scope, retaining the required attribution and license notices.

Commercial exploitation, including selling the extension or its modified versions for profit, is not authorized by the project's noncommercial licensing policy; contact the [maintainer](https://github.com/abdu-ismail) for separate written commercial permission. The license itself defines permitted uses, including specified institutional uses. It is not an OSI-approved open-source license. Third-party materials and branding are not relicensed by this project.

---

BetterCrowdmark is an independent project and is not affiliated with, sponsored by or endorsed by Crowdmark.
