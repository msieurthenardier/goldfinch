# PDF / download policy

Reference for the PDF and download policy (Mission 26 Flight 1; `src/main/pdf-open-policy.js` pure, `download-markers.js` store; wired in `register-download-ipc.js` `will-download`, `session-runtime.js` `onHeadersReceived`, `guest-wiring.js`). CLAUDE.md keeps the invariants and links here.

## Overview

**PDF / download policy (Mission 26 F1, `src/main/pdf-open-policy.js` pure + `download-markers.js` store; wired in `register-download-ipc.js` `will-download`, `session-runtime.js` `onHeadersReceived`, `guest-wiring.js`).** A PDF opens in the tab; a page cannot start a download on its own.

## Header rewrite

**Header rewrite** (in the one `onHeadersReceived`, main frame + GET + 2xx + web guest only): `attachment` -> `inline` keeping its parameters, a generic binary/empty type -> `application/pdf`; a non-GET main-frame or subframe PDF-like response is marked left-as-download, never rewritten.

## The decision rules

**`decideDownload` rules in order**: 1 pending media-panel record -> save; 2 not a web guest (internal, Retry, update installer, unknown) -> save; 5 gesture rule — unknown gesture -> save; with no gesture: 5a a non-empty initiator -> block, 5b empty initiator on an uncommitted contents (`''`/`about:blank`) -> stamp unclicked -> block (clicked stamp -> continue), 5c empty initiator on a committed contents continues only with an operator-navigation mark or the viewer's own Save (`contentsUrl === url === chain[0]` and PDF-like), else block; 6 left-as-download marker -> save; 7 non-http(s)/unsafe -> save; 8 not PDF-like -> save; 9 already showing that URL -> save; 10 initiator differs from the tab's origin -> save; 11 loop guard (this URL already diverted for this tab) -> save; 12 divert.

## Exemptions

**Exemptions sit before the gesture rule** so Retry, the installer and media-panel downloads never meet it.

## Divert

**Divert** loads the chain's first URL in the SAME tab (`isSafeTabUrl` re-checked after a `setImmediate`, referrer = the tab's URL) so it travels in the page's own jar session.

## A block is silent

**A block is silent** (operator ruling; a toast over a guest is invisible): `preventDefault`, no record, no UI; `GOLDFINCH_DOWNLOAD_TRACE=1` prints `[download] decision=<v> reason=<r>` (`docs/dev-testing.md`).

## Marker store

**Marker store** (30 s TTL, age-checked at read, integer ids, URLs normalized through `new URL().href`): left-as-download, diverted, page-open FIFO, activation witness (`mouseDown`, or `keyDown`/`rawKeyDown` without `isautorepeat`; injected input counts; 5 s window), operator-navigation mark.

## Page-open stamp

**Page-open stamp (DD14)**: a script-opened tab/popup is stamped clicked/unclicked at open (popup registry entry, or `tabViews` entry via the chrome-carried `scriptOpened: true` on `tab-create`, matched FIFO by URL; trusted creates refuse it) because a new contents never reports the opener's gesture.

## Operator-navigation mark

**Operator-navigation mark (DD16, built after measurement)**: `history.back()` from a page reaches `will-download` with an EMPTY initiator on a committed tab (a reload carries a non-empty one), which 5c would wave through, so address-bar/`tab-navigate` loadURL/reload/back/forward/kill-reload and MCP `navigate`/`goBack`/`goForward`/`reload` mark the tab and `did-navigate` clears it. The cert-override Proceed `loadURL` marks too (`register-overlay-ipc.js`, after its four guards). Accepted residual: a mark from a navigation that ends in neither a commit nor a download (fail/abort) stays alive up to its 30 s TTL.

## Fail-closed wiring

**Fail-closed wiring**: the policy needs `isWebGuestWcId` AND `downloadMarkers` together; either absent -> every download saves (today's behavior); `test/unit/download-policy-wiring-invariant.test.js` pins the production wiring, every `open-tab` sender's FIFO push and `markOperatorNavigation` at both `createEngine` sites. No new IPC channel. The viewer's own Save click is `[by-eye]` (OOPIF).


## Downloads reference (moved from CLAUDE.md)

Carried over verbatim from CLAUDE.md's *Downloads* section (Mission 27 Flight 2): partition records, Retry, `sanitizeFilename`, the one open function and the confirmation ruling. The policy bullet itself is the sections above.

**Records carry their partition** (a string, absent for the browser's own session): taken in `will-download` from a session→partition `WeakMap` that tab creation writes (`tab-create`, web branch — a burner session has no storage path) and Retry writes, falling back to `partitionFromStoragePath` for persistent jars. It rides the register record, the manager's builders, the store's `validateRecord` field list and the typedef together; a record saved before the field has none and is not retryable. A popup shares its opener's session, so it records the opener's partition.

**Retry goes through the owning jar**: `session.fromPartition(record.partition).downloadURL(url)` — never a chrome view or last-focused accessor. `planRetry` (pure) refuses with a reason code — no partition, jar deleted, burner with no live tab or popup (`isPartitionLive`), non-http(s) URL — and the page's list rows carry the main-derived `retryable` / `retryReason` / `retryNote` (the popup is untouched). A retried download takes Chromium's own name and the default folder; the original's suggested name and chosen folder are not carried over.

**`sanitizeFilename`** replaces control, Unicode format (bidi, zero-width, BOM, soft hyphen), line/paragraph separator and lone-surrogate characters with `_` FIRST (as Chromium does in names it derives; losing a zero-width joiner in an emoji or Persian/Indic name is accepted), tests the trimmed first dot-segment for reserved device names, and truncates in UTF-8 bytes keeping a final 1-16 character extension.

**Retry and reusable jar ids**: jar ids are reusable, so a Retry for a record whose jar was deleted and re-created under the same id goes to the NEW jar of that id. A pending media-download record (`register-download-ipc.js`) is dropped after 60 s if no download started.

**One open function**: `shell.openPath` is called from exactly one function in `src/main/**` (`openDownload`: known record, state `completed`, recorded path; source-scan pinned). The chrome's `open-downloaded-file` and the downloads page's `open` both go through it.

**Confirmation before running a downloaded program is the operating system's, by operator decision, except while the reveal gate applies** (Mission 23 DD9, narrowed 2026-11-14; Mission 24 F2 ruling 2026-11-18: with an admin automation session attached or the sender's document scripted, `openDownload` asks through the gate first; a plain open is unchanged): no in-app executable-class list, confirmation, extension forcing or name-display change. Whether downloads carry the internet-origin mark on Windows/macOS is a HAT check; writing the mark becomes the fix if it is missing. Live runs save into the operator's REAL downloads folder (`app.getPath('downloads')`): use a run-unique prefix and delete by exact name.
