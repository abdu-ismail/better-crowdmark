# Better Crowdmark

An unofficial Chrome/Brave extension that makes returned Crowdmark assignments easier to review and export. It does not modify grades, submissions or server data.

## Features

- Feedback dashboard: comments grouped by question and page, copy all, jump to the submitted page.
- Readable side cards for annotations, stacked vertically so comments do not overlap; on smaller screens cards appear below the work.
- Toggle back to the original annotation bubbles in the feedback panel.
- Native-style **Download PDF** menu next to Crowdmark's Print button.
- **Without feedback:** only the submitted page images, in original order.
- **With feedback:** original images, SVG grading marks and numbered comment markers, with readable comments above the relevant page.
- MathJax comments converted to readable Unicode/plain text (complex equations may lose typesetting).
- No print dialog, external libraries, tracking, or separate server.

## Install (Chrome, Brave, Edge)

1. Download/extract this repository or release ZIP.
2. Disable old Crowdmark Tampermonkey scripts to avoid duplicate controls.
3. Open `chrome://extensions` (Brave: `brave://extensions`).
4. Enable Developer mode, choose **Load unpacked**, and select the `extension` directory (the one containing manifest.json).
5. Refresh your returned Crowdmark assessment.

## Use

Click **Feedback** at bottom right to review all comments or switch between side cards and original bubbles. In the assessment toolbar select **Download PDF** and choose an export mode. Enable Crowdmark's own feedback display for annotated downloads. The browser saves the PDF directly.

## Privacy and permissions

The content script runs on app.crowdmark.com. The background worker requests only assignment page images from assets.crowdmark.com using signed image URLs already present in the page, with credentials omitted. PDF construction happens locally. No data is sent to an unrelated service, persisted by the extension, or included in this repository.

## Development

No build or dependency installation is needed. Load the extension directory unpacked. Run `node --test tests/*.test.js` and `node --check extension/content.js` for basic checks.

### Limitations

Exports reconstruct the visible returned submission from Crowdmark's page images; they are not the originally uploaded editable PDF binary. Handwritten SVG marks are rasterized. Feedback length can increase PDF page height. The extension depends on Crowdmark's current DOM and signed image URLs. If those expire, reload the assessment. The current selectors were inspected on a returned assigned assessment; end-to-end browser installation and PDF export still need manual validation.

Not affiliated with or endorsed by Crowdmark.
