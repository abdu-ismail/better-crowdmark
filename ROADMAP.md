# BetterCrowdmark Development Roadmap

This roadmap began with a source audit of the repository's `main` branch on 2026-12-07. Preserve working behavior and branding through focused changes. Automated fixtures cover specific cases and should be complemented with authenticated browser checks.

## Product direction

Crowdmark's own student dashboard, sidebar, course pages, assessment pages, and navigation remain the primary experience. Every new feature should have a specific native page or control it enhances. Make each addition optional in the normal page flow, keep its BetterCrowdmark attribution visible, and omit it when the native insertion point is unavailable.

| Surface | BetterCrowdmark role |
| --- | --- |
| Native Courses page | Collapsed saved activity disclosure with bookmarks, correction counts, cached course links, assignment filters, and locally indexed feedback search. |
| Native course page | Native assignment-row grades, search, filters, in-category sorting, selection, ZIP and CSV exports, calculated statistics, a local grade calculator, and a course-scoped cached feedback disclosure. |
| Native graded assessment | A compact BetterCrowdmark toolbar beside the native actions, with clean and annotated PDFs, text exports, clipboard feedback, deduction navigation, and question bookmarks. Side annotations, correction checklists, assignment bookmarks, and optional question history remain available. |
| Native ungraded assessment | Clean PDF export above the visible submission preview when Crowdmark provides page images. |
| Native sidebar | Attributed BetterCrowdmark settings above Help, with a disclosure contained in the sidebar. |
| Extension popup | Quick actions for the current tab, feature preferences, and local data management. |

The implementation audit located the seven-section dashboard in the old popup. It found no manifest override or script replacing the Crowdmark landing page. Live inspection observed `/student` redirecting to `/student/courses`, a `main .main-header` on the Courses index and a course detail page, and `.student-sidenav > .student-sidenav__help-link` beside the navigation list. A graded assessment had `.cm-assignment__header .score-view__actions` with native Print, sharing, and feedback controls and used a sidebar-free layout. An ungraded assessment had no score toolbar. These observations establish insertion points on the inspected layouts. Additions mount beside those anchors, and the popup dashboard has been replaced by compact controls.

## Current project snapshot

BetterCrowdmark is a Manifest V3 Chromium extension with no build step, package manager, backend, or third-party runtime dependency. The extension lives in `extension/`; automated Node tests live in `tests/`; the current manual browser checklist is `docs/TESTING.md`; GitHub Actions runs Node tests and JavaScript syntax checks.

### Features already implemented

- **Assessment feedback:** the centralized `extension/extraction.js` adapter extracts visible comments, links them to question/page identifiers, normalizes grader-role labels when shown, and feeds the assessment feedback panel, copy-all, page navigation, and side cards.
- **Comment rendering:** MathJax assistive text is used when available; script/style and MathJax preview nodes are removed from the extracted clone. Original Crowdmark bubbles can be restored.
- **Correction tracking:** addressed state is stored in `chrome.storage.local` using URL-scoped hashed comment identifiers.
- **Assignment bookmarks:** assessment URL/title pairs are stored locally and displayed in Saved activity on the native Courses page.
- **PDF exports:** creates image-only PDFs locally; optional annotations include extracted comments, numbered markers, and selected freeform/box SVG marks.
- **Course bulk export:** validates links against the live course, renders up to two PDFs in parallel in labeled inactive tabs, and reports unsuccessful assessments in the ZIP. **Sync all grades** uses up to three labeled tabs to read missing detailed marks from released assessments on request.
- **Customization:** the sidebar entry provides quick toggles. The popup also provides annotation width and font size, sync, and local data management.
- **Branding and privacy posture:** existing BetterCrowdmark name, assets, and local-first processing are in place. Preserve them. The repository uses PolyForm Noncommercial 1.0.0; it is source-available under that license, not OSI-approved open source.

- **Structured student-visible extraction:** courses/terms, assessment links and dates/status, explicit overall and question marks, feedback, rubric criteria, submission page IDs/images, and supported annotation metadata are normalized in memory. The local cache persists an allowlisted projection of metadata, scores and hashed feedback keywords. Raw feedback and submission images stay out of the cache.

### Crowdmark page and extraction model

The extension currently relies on the rendered student UI rather than a documented Crowdmark API or a captured application data model:

| Crowdmark area | Current approach | Audit status |
| --- | --- | --- |
| Course pages | `CBFExtract` validates course routes, follows visible course breadcrumbs, and reads assessment links and visible card context. | Implemented with anonymized course fixture; live course variants still need manual verification. |
| Assessments and submitted pages | `CBFExtract` identifies assessment route IDs and visible submission pages using known Crowdmark markers plus semantic/data-attribute fallbacks; image URLs are restricted to Crowdmark hosts and normalized without query/fragment values. | Implemented; selector assumptions remain format-dependent and need live-page validation. |
| Questions and page numbering | Extracts visible question labels/IDs, page IDs/order, and explicit question-level marks where shown. | Implemented with fixture coverage; nested/repeated live layouts remain to validate. |
| Feedback comments | Prefers semantic comment/text/author attributes and retains current Crowdmark class fallbacks; MathJax assistive text is normalized to readable plain text. | Implemented for rendered feedback; hidden/lazy comments remain unavailable by design. |
| Math in comments | Converts available MathJax assistive text to plain text. | Partial; complex notation can lose formatting, as README notes. |
| Grades and score summaries | Extracts explicit overall/total marks and per-question marks only from visible score-labelled fields. | Partial; does not add a new grade dashboard and does not infer totals from rubric/comment marks. |
| Annotated submissions | Captures metadata for student-visible page images, page IDs, and visible supported SVG annotation types; existing export still uses the displayed image element. | Partial and format-dependent; only selected SVG mark types are handled. |

Student-data selectors and normalization are centralized in `extension/extraction.js`. Print-toolbar discovery and PDF rendering selectors remain in the feature UI because they are control/rendering concerns; continue migrating only when a focused change needs it.

## Audit findings and priorities

### Address first

1. **DOM coupling and limited regression coverage.** Core extraction, rendering, export, and course navigation are concentrated in `extension/content.js` (~20 KB) and depend on undocumented Crowdmark classes, image alt text, and toolbar markup. Existing tests cover URL rules, ZIP/PDF structure, tab retry behavior, and some background logic, but not realistic Crowdmark DOM fixtures or end-to-end rendering.
2. **Persistent correction-key collisions.** Correction keys use a 32-bit FNV-style hash of URL/question/page/comment/index. A collision can merge checklist state. The worker bounds saved data to 500 corrections and 150 bookmarks per account scope. Use a stronger deterministic identifier with a compatibility plan.
3. **Concurrent local-storage updates.** Checklist and bookmark writes pass through the worker's serialized queue. Add regression coverage for rapid updates across assessment tabs and bookmark removal from Courses.
4. **Image/export memory pressure.** Raster images are converted to base64 messages; PDF/ZIP exports are built in memory with canvases. There are size limits, but the limits are checked after some allocations and individual canvas dimensions are not capped. Reject oversized work early and report recoverable per-page failures.
5. **Bulk export lifecycle.** Tab edits and window jobs are serialized, and the worker starts inactive with a one-time activation fallback for lazy rendering. Continue authenticated browser checks for cancellation, tab closure, timeouts, and service worker suspension.

### Maintain and monitor

- The Manifest V3 manifest uses only the `storage` permission and limits host access to `app.crowdmark.com` and `assets.crowdmark.com`; the service worker validates image host, sender origin/frame, MIME signatures, redirects, and a 25 MB image ceiling. Preserve exact-host validation and credentials-omitted asset fetches.
- Bulk messages validate the Crowdmark origin, top frame, course route supplied by the content script, and assessment target. Continue to validate every URL at the privileged boundary.
- UI text is inserted with DOM nodes and `textContent`. Keep that pattern for comments and course titles.
- ZIP output is uncompressed and PDF output rasterizes each page to JPEG. This is simple and dependency-free, but uses memory and may reduce text/search quality. Preserve the current fallback until alternatives are tested.
- Popup values merge stored settings with defaults but do not validate corrupted/out-of-range values. Validate before using values in CSS or rendering.
- Accessibility checks are incomplete: keyboard/focus behavior, reduced motion, contrast, and screen-reader labels should be covered in manual checks.
- No backend or AI functionality exists. Do not add either in the phases below.

## Development phases

### Phase 1 — Stabilize the current extension

**Checklist**

- [x] Add anonymized course and assessment fixtures covering visible course/term, dates, status, scores, a question ID, feedback author role, a rubric row, an image URL, and an SVG annotation.
- [x] Add extraction tests for course/assessment normalization, score parsing, course breadcrumbs, unavailable fields, and dynamic DOM updates.
- [ ] Expand fixtures to multi-question/multi-page layouts, hidden feedback, alternate MathJax output, and assessment-page variants.
- [ ] Add tests for checklist/bookmark concurrent changes, corrupted settings, bulk cancellation, worker-tab cleanup, and timeout/failure reporting.
- [ ] Validate/normalize settings at load and write boundaries.
- [x] Bound correction and bookmark storage without persisting raw comment text.
- [ ] Add early image/canvas/export bounds and clear per-page failure messages.
- [x] Update `docs/TESTING.md` to cover inactive-tab export, cancellation, and course navigation.

**Acceptance criteria**

- Existing exported files and feature behavior remain compatible on the documented supported assessment formats.
- Tests demonstrate extraction from fixtures and fail clearly when expected DOM elements are absent.
- Concurrent checklist and bookmark changes do not silently discard each other.
- Oversized or malformed image inputs are rejected before avoidable large allocations.
- Bulk failures and cancellation release the temporary inactive tab.

### Phase 2 — Incremental modularization

The student-data extraction adapter is now `extension/extraction.js`; future refactors should preserve its versioned normalized output and fixture coverage. Keep classic scripts and the no-build install flow unless a concrete need justifies a build system.

**Checklist**

- [x] Centralize route, course/assessment/page/question/comment/score/rubric/image extraction behind the `CBFExtract` API.
- [ ] Extract remaining feedback UI, PDF rendering, and bulk UI responsibilities into focused modules.
- [ ] Separate feedback panel/card behavior from extraction and persistence.
- [ ] Separate assessment PDF rendering/export UI from feedback collection.
- [ ] Separate course bulk selection/progress UI from background worker orchestration.
- [ ] Keep pure helpers in `common.js` or similarly small modules and expose explicit, documented interfaces.
- [ ] Preserve current manifest script order and ensure all content-script dependencies are packaged locally.

**Acceptance criteria**

- Each module has one clear responsibility and can be tested without loading the entire content script where practical.
- No visible behavior or branding changes without a separately reviewed product reason.
- All current tests and manual scenarios continue to pass.
- Installation remains a direct **Load unpacked** of `extension/` with no generated assets unless the project explicitly adopts and documents a build step.

### Phase 3 — Complete local-only student workflow

Prioritize user-facing improvements that can run entirely in the browser and do not require server access.

**Checklist**

- [ ] Improve the existing contextual cached percentages and question history by verifying grade fields and their meaning across assessment layouts. Keep unavailable or ambiguous values visibly unavailable.
- [ ] Improve feedback search/filter and question navigation using the adapter and fixture-backed extraction.
- [ ] Improve mathematical text accessibility while retaining an honest plain-text fallback for unsupported equations.
- [ ] Improve accessibility, responsive layout, and clear empty/loading/error states.
- [ ] Add local-only mistake categorization/weak-topic summaries only with explicit user controls and transparent limits; derive from feedback the student already sees.
- [ ] Add export and data-retention controls if more local history is introduced.

**Acceptance criteria**

- All analysis runs locally, with no network request beyond Crowdmark resources already required for the active page.
- Features clearly distinguish extracted facts from inferred categories and never claim a grade when the UI does not expose one.
- Users can inspect, clear, or disable any newly stored derived data.
- Existing PDF downloads, bookmarks, checklists, and side-card behavior remain available and independently configurable.

### Phase 4 — Optional premium AI/backend design (planning only)

This phase is intentionally **not implementation authorization**. Do not add backend, accounts, payment, telemetry, or AI calls as part of this roadmap's current work. Revisit only after local features and privacy requirements are settled.

**Checklist**

- [ ] Specify opt-in data selection, consent, retention, deletion, and data-minimization rules for any future AI analysis.
- [ ] Define a versioned, minimal analysis input/output contract independent from Crowdmark DOM parsing and UI.
- [ ] Keep the local analysis interface usable without credentials or a network connection.
- [ ] Evaluate provider costs, abuse controls, authentication, and server-side secrets before selecting an implementation.
- [ ] Update privacy disclosures and licensing/product messaging before any remote feature is released.

**Acceptance criteria**

- The extension remains useful with all network access to a future service disabled.
- No API key or privileged secret is shipped in extension files.
- Nothing is uploaded without a clear user action and informed consent.
- The backend/AI work is reviewed and authorized as a separate project phase.

### Phase 5 — Release readiness

**Checklist**

- [ ] Run automated tests, syntax checks, and the complete manual checklist against supported Chromium browsers.
- [ ] Verify a clean install/update, storage migration, permissions, and package contents.
- [ ] Review privacy disclosure, license notices, attribution, and Crowdmark non-affiliation branding.
- [ ] Document known unsupported assessment formats and recovery steps.
- [ ] Review bundle size, memory behavior, and bulk export limits on large assessments.

**Acceptance criteria**

- CI passes on the proposed release commit.
- Manual scenarios pass for Chrome and at least one additional Chromium browser, or the release notes state the verified browser scope.
- Release notes list user-visible changes, known limits, and any required storage migration.
- The shipped package contains only required extension files and no secrets, debug data, or remote executable code.

## Technical dependencies

| Area | Current dependency | Roadmap policy |
| --- | --- | --- |
| Browser APIs | Chrome Extension Manifest V3: runtime messaging, tabs, local/session storage | Keep permissions minimal; validate privileged message inputs. |
| Crowdmark UI | Rendered DOM on `app.crowdmark.com` and raster assets on `assets.crowdmark.com` | Treat markup as unstable; isolate selectors and fixture-test changes. |
| PDF | Browser Canvas, Blob, TextEncoder, local `pdf.js` encoder | No remote PDF library; document rasterization and memory limits. |
| ZIP | Local uncompressed ZIP/CRC implementation in `zip.js` | Keep dependency-free unless measurements justify an alternative. |
| Tests/CI | Node.js built-in test runner (CI currently uses Node 22) | Extend fixtures and browser/manual validation; do not claim DOM compatibility from syntax tests alone. |
| Backend/AI | None | Out of scope until separately approved after Phase 3. |

## Definition of done for any phase

- The feature's DOM assumptions, data stored, permissions, and failure behavior are documented.
- The feature improves a named existing Crowdmark workflow. The native dashboard, sidebar, pages, and navigation remain available with BetterCrowdmark enabled, disabled, and on unsupported layouts.
- Tests cover changed pure logic and representative fixtures; manual checks cover browser-only behavior.
- Existing working features and BetterCrowdmark branding remain intact.
- No unrelated rewrite, new runtime dependency, backend, or AI integration is included without a specific documented reason.
