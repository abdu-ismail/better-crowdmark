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
| Feedback dashboard | Collects comments by question and page, with a comment count, a copy-all option and links to the corresponding submission pages. |
| Extension popup | Browse cached courses and assignments, review scores, search feedback and revisit correction checklists. |
| Readable annotations | Displays comments in stacked cards beside the work on wide screens and beneath it on smaller screens. Switch back to the original bubbles whenever needed. |
| Clean PDF export | Downloads the submitted page images in order, without feedback or website navigation. |
| Annotated PDF export | Adds readable feedback above the relevant pages, numbered comment markers and supported SVG grading marks. |
| Correction checklists | Mark comments as addressed and track your progress; completion is saved locally. |
| Assignment bookmarks | Save returned assessments and reopen them from the extension popup. |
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

**Review feedback.** Open the **Feedback** panel in the bottom-right corner to read or copy comments, jump to a submission page or switch annotation layouts.

**Download an assignment.** Select **Download PDF** beside Crowdmark's Print button, then choose an option:

- **With feedback:** includes available comments and supported grading annotations. Keep Crowdmark's feedback display enabled.
- **Without feedback:** includes only your submitted page images.

**Track corrections.** Use the **Addressed** checkbox on each comment. Progress is saved in your browser.

**Save assignments.** Use **Bookmark** in the assessment toolbar; revisit saved assignments from the extension popup.

**Download multiple PDFs.** On a course page, choose **Bulk download PDFs**, select assessments and an export mode, then download the ZIP. Keep the course tab open during export. The extension automatically opens a single visible worker tab, navigates through selected assessments and returns to the course tab when finished. Avoid switching or dragging tabs during export. Unavailable pages are skipped. ZIPs contain the successful PDFs and, when needed, an export report. Large exports are limited to 20 MB per PDF and 200 MB per batch.

**Customize.** Click the BetterCrowdmark browser toolbar icon and select **Settings** to enable or disable features and adjust annotation width and font size.

Downloads are reconstructed from the page images available in Crowdmark, not the original uploaded PDF file. Annotated exports may have taller pages. Compatibility with every assessment format has not been verified; if an image link expires, refresh the assessment.

## Local data

Open BetterCrowdmark from your browser toolbar while using a Crowdmark student tab. Manage the extension in the popup or use the quick settings beside **Help** in Crowdmark’s sidebar. **Sync current page** refreshes the local view from the active Crowdmark tab. Courses and graded assessments sync automatically when their visible data renders. On graded assessments, the BetterCrowdmark row above Crowdmark’s controls contains Feedback, Download PDF and Bookmark. BetterCrowdmark recognizes the signed-in account from Crowdmark’s visible account avatar or, on layouts without that avatar, a visible account email. Layouts without a recognizable account control skip synchronization and access to saved student data. Reload the Crowdmark page after switching accounts. If your layout now uses the avatar for identification, revisit your courses and assessments to rebuild the local cache. Previously saved bookmarks and corrections under the email-derived key are not carried over automatically.

Cached records expire after 120 days and are limited to 600 entries across accounts. Analytics reports earned points divided by available points from cached scores. Crowdmark may apply different course weights. Each question retains up to eight observed grade changes. This history starts when BetterCrowdmark first sees the grade. Feedback search returns assessment links for indexed keyword matches. Use **Settings → Clear local data** to remove the cache, bookmarks, corrections, and preferences for all students in this browser profile. Legacy bookmarks and corrections had no account identifier and are not assigned to a student automatically. Clearing local data also removes that legacy data.

## Privacy

The extension reads only information rendered in the currently open Crowdmark student page. A local extraction layer normalizes visible course/term, assessment dates and status, scores, question labels and scores, comments, rubric rows, submission page image references, and supported annotation metadata when those fields are present. It does not call Crowdmark data endpoints, inspect authentication credentials, read hidden application state, or infer fields that are not visible. Image URL query strings are removed from the normalized metadata; PDF export uses the displayed page image in the authenticated tab.

The local cache stores course and assessment metadata, numerical scores, and an index of hashed feedback keywords in IndexedDB under an account-derived key. It does not store feedback bodies, grader names, submission images, or image URLs. The background worker retrieves assignment images from `assets.crowdmark.com` using the image URLs available to the page. The extension does not modify grades or submissions or send assignment data to unrelated services. Preferences, account-scoped bookmarks, and hashed correction identifiers are saved in the browser's local extension storage. PDFs are generated on demand and are not retained by the extension.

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
