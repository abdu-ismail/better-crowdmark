# BetterCrowdmark Agent Instructions

## Project scope

BetterCrowdmark is an independent Manifest V3 browser extension that improves the Crowdmark student review experience. Preserve existing features and branding. Prefer a small, reviewable fix over a rewrite.

Read `README.md`, `ROADMAP.md`, and `docs/TESTING.md` before making changes that affect architecture, user data, exports, or Crowdmark DOM extraction. The extension currently has no build step, package manager, backend, AI service, or third-party runtime dependency.

## Product direction

- Treat Crowdmark's student dashboard, sidebar, course pages, assessment pages, and navigation as the primary experience. Keep their structure, routes, links, and native actions available. Never redirect a native page into a replacement dashboard or take over native navigation.
- Place each feature in the matching Crowdmark context. Use compact, attributed BetterCrowdmark actions and disclosures. Course-wide tools belong on the course page, assessment-aware tools belong on the assessment page, and cross-course saved activity belongs in an optional disclosure on the native Courses page.
- Keep the browser popup focused on quick actions, feature toggles, and local data management. Place the BetterCrowdmark settings entry next to the native sidebar Settings or Help control where the sidebar exists.
- Inspect the actual rendered Crowdmark DOM before choosing an insertion point. Leave features unmounted when a supported anchor is absent, and verify navigation and layout with the extension active. Keep the independent BetterCrowdmark attribution visible alongside compatible styles.

## Repository layout

- `extension/manifest.json`: Manifest V3 entry point, permissions, content scripts, popup, and service worker declaration.
- `extension/content.js`: current Crowdmark-page integration and UI. It is large; split responsibilities incrementally only when behavior is covered by tests.
- `extension/extraction.js`: centralized, read-only extraction and normalization for student-visible Crowdmark course and assessment data.
- `extension/common.js`: shared URL, image validation, naming, retry, and identifier helpers.
- `extension/background.js`: privileged image retrieval with course and assessment validation.
- `extension/bulk-worker.js`: validated inactive assessment tabs for exact marks and bulk PDFs.
- `extension/pdf.js`, `extension/zip.js`: local PDF and ZIP encoders.
- `extension/study.js`: optional, route-scoped saved activity, search, and score disclosures on native student pages.
- `extension/popup.*`: quick actions, preferences, and local data management.
- `tests/`: Node built-in tests.
- `docs/TESTING.md`: manual browser validation checklist.
- `assets/`, `extension/icons/`: project branding and extension icons.

## Development conventions

- Keep the extension installable by loading the `extension/` directory directly. Do not add a bundler, transpiler, package manager, or runtime dependency unless a concrete requirement is documented and the install/release flow is updated.
- Use plain JavaScript compatible with the supported Chromium versions and the existing Node 22 CI checks. Keep shared utilities small and side-effect free where practical.
- Use the existing `CBF`/BetterCrowdmark namespace for new shared names. Prefix injected DOM IDs/classes with `cbf-` or `cbf-` class names to avoid collisions with Crowdmark.
- Keep browser-specific code in the extension layer. Put pure transformations and validation in helpers that can be unit tested.
- Add or update tests for behavior changes. Run `node --test tests/*.test.js` and `node --check extension/<changed-file>.js` for JavaScript changes. Update the manual checklist for browser-only behavior; Node tests do not prove compatibility with Crowdmark's live DOM.
- Preserve accessible labels, keyboard operation, responsive behavior, and clear empty/error states.
- Keep names, colors, icons, and presentation consistent with existing BetterCrowdmark branding unless the task asks for a brand change.

## Crowdmark DOM and data handling

- Crowdmark's rendered UI is the current source for courses, assessment links, submitted page images, questions, comments, and supported annotations. No stable official data API is assumed.
- Treat class names, alt text, and toolbar structure as unstable selectors. Use `CBFExtract` in `extension/extraction.js` for student-visible data; add new selectors there with fixture coverage rather than scattering them across modules.
- Do not infer grades from comments or SVG marks. Extract a grade only from a clearly identified visible grade field and document its meaning.
- Handle missing, hidden, delayed, and malformed DOM elements without breaking Crowdmark's own interface. Extract only visible information available in the current authenticated page; never query undocumented endpoints, inspect credentials, access hidden application state, or modify grades/submissions.
- Keep normalized values in memory unless a separate user-facing feature has an explicit storage need. Strip image URL query strings/fragments from extraction output and never log student work.
- Treat all Crowdmark page text, URLs, image bytes, and stored values as untrusted input. Normalize and validate at the boundary.

## Security and privacy requirements

- Keep host permissions limited to the exact Crowdmark hosts needed by a feature. Avoid broad host patterns, unrelated network requests, telemetry, and remote executable code.
- Validate message type, sender origin, top-frame status, route, and URL at the privileged service-worker boundary. Never trust a content-script message solely because it came from a Crowdmark page.
- For Crowdmark image fetches, retain exact-host validation, omit credentials, reject redirects, validate raster signatures, and enforce size limits.
- Build UI from DOM nodes and `textContent`. Do not insert Crowdmark comments, course titles, URLs, or other page data through `innerHTML`.
- Keep assignment processing local by default. Do not add a backend, account system, analytics, AI provider, payment code, or upload of assignment data unless separately requested and its consent/privacy design is explicit.
- Do not persist raw comment text. Keep locally stored identifiers/settings minimal and bounded; document changes to stored data and migration behavior.
- Do not add secrets, tokens, real student work, grades, or personally identifying assessment data to source, tests, fixtures, screenshots, or logs.
- Preserve the project's PolyForm Noncommercial 1.0.0 license and required notices. Do not describe it as OSI-approved open source or change license text without explicit direction.

## Change discipline

- Inspect current behavior before changing it; use `ROADMAP.md` as the audit baseline and mark findings as resolved only when evidence supports the change.
- Avoid unrelated cleanup or wholesale rewrites. Keep each change focused and preserve current user-facing behavior unless the requested feature requires a deliberate change.
- Update `README.md` when installation, permissions, privacy, feature behavior, limits, or supported browsers change.
- Do not claim tests, browser checks, or Crowdmark compatibility that were not actually performed.
