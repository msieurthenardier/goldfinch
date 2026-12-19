# Leg: local-pdf-history-rearm

**Status**: completed
**Flight**: [Goldfinch as the System PDF Viewer](../flight.md)

## Objective

In a local-PDF tab, pressing the browser's own Back (or Forward, or Reload) to return to the PDF shows the PDF again instead of an empty page. The protection stays as it is for everything else: when the tab leaves the PDF its token stops serving at once, and only a history step or reload that the operator starts through the chrome, in that same tab, to that tab's own token address turns it back on. Nothing a page does can turn it back on.

This replaces Leg 2's "revoke on leave" with "suspend on leave, re-arm on the operator's own history step". The token still dies for good when the tab's contents is destroyed.

## Context

- **Where this comes from.** `hat-local-pdf` step 8 (Windows, packaged, 2026-12-18): the operator opened `links.pdf`, clicked a link to a local HTTP page, then pressed Back and got an empty page with the path still in the address bar. That was the designed outcome (flight log Leg 2 live check 5, `local-pdf` spec step 8: "Back ... shows the 404"). The operator chose to change it (option 2 of three offered: keep / re-arm on the operator's history step / never revoke until destroy). The Flight Director classified it as a FEATURE under the fix-vs-feature gate: it changes a security-sensitive main-side lifecycle the flight designed (DD3/DD4, the token lifecycle), so it gets a design review before implementation, and it is high-risk.
- **Why leaving revokes today.** Leg 1 row 13: a sub-resource (`img`) in the SAME session reaches the session-scoped handler; `guardNav` does not stop sub-resource loads. Once the tab navigates to a web page, that page lives in the burner partition whose handler serves the token. The token is 192 bits and never leaves the tab (step 8 today measured `Referer=None` for a click from the PDF to `http://127.0.0.1:48731/` and `http://localhost:48731/`, both `Sec-Fetch-Site: cross-site`). Revoking on leave is defence in depth for that residual, and this leg keeps it: the token is NOT servable while a web page is the tab's document, except across the short window of an operator-started history step back to it.
- **Current code.**
  - `src/main/local-pdf-store.js`: `tokens` map `token -> { path, fileName, wcId, partition }`; `resolve(token, partition)` answers the record when the partition matches; `revoke(token)` deletes; `forgetWc(wcId)` deletes every token bound to that contents (wired at `guest-wiring.js:666`, `wc.once('destroyed', ...)`).
  - `src/main/guest-wiring.js` `did-navigate` (around `:906-940`): if `entry.localPdf` and the committed address is not `isSameLocalPdfAddress(committed, entry.localPdf.address)` -> `localPdfStore.revoke(entry.localPdf.token)` (string token only), and the flag is cleared unless the commit is a `chrome-error:` document. Then the restore step: a commit whose host is in `entry.localPdfSeen` restores `entry.localPdf = { displayPath, fileName }` with NO token and NO address.
  - `src/main/register-tab-ipc.js` `tab-navigate` (`gate.owningChrome`, around `:1321-1390`): verbs `reload` / `reloadIgnoringCache` (through `reloadOrLoadEffective`), `goBack`, `goForward` call `wc.reload()` / `wc.reloadIgnoringCache()` / `wc.navigationHistory.goBack()` / `.goForward()`, each after `downloadMarkers?.markOperatorNavigation(wcId)`. This is the chrome's Back/Forward/Reload buttons and their keyboard shortcuts (guest shortcuts are forwarded to the chrome and come back here).
  - `entry.localPdf` at create (`register-tab-ipc.js:~436`): `{ ...token, address, displayPath, fileName }` and `localPdfSeen: Map([[token, displayPath]])`.
  - `isSameLocalPdfAddress(committed, tokenAddress)` in `src/main/tab-entry-url.js:160` (scheme, host, path; fragment ignored).
- **Why the trigger is the chrome's verb and not a navigation event.** Electron's `did-start-navigation` gives no "this is a history navigation" flag, and it fires BEFORE `will-navigate`'s refusal for a renderer-initiated navigation, so re-arming there would let a page that somehow held the token re-arm it with `location = ...` even though `guardNav` then refuses the navigation. Re-arming inside main's own handling of the chrome's verb, immediately before calling `goBack()` / `goForward()` / `reload()`, ties it to the operator's action and needs no timing premise about event order. A page's own `history.back()` does NOT re-arm (it still lands on the empty page; accepted).

## Design

(Revised after the design review of 2026-12-18; see "Design review" below.)

1. **Store: suspend, re-arm, ask, destroy.** `local-pdf-store.js`:
   - `suspend(token)` (replaces the leave-time `revoke`): keeps the record, marks it suspended; `resolve` answers `null` for a suspended token.
   - `rearm(token, wcId)`: un-suspends ONLY a record bound to exactly that integer `wcId`; answers `true`/`false`; never throws.
   - `isLive(token, wcId)`: `true` only when the record exists, is bound to exactly that integer `wcId`, and is not suspended. Never resolves a path.
   - `suspendAllForWc(wcId, exceptToken?)`: suspends every live token of that contents except the named one; never touches another contents' tokens.
   - `revoke(token)` and `forgetWc(wcId)` keep their meaning (delete). Every method keeps the "reject a non-string / non-integer BEFORE comparing" rule, tested with an array and an object through the real store. A small `stateOf(token)` (`'live' | 'suspended' | null`) is allowed for tests.
2. **The token is live only while the tab's document is that token's own address.** One helper (Electron-free, in `tab-entry-url.js`): `ownLocalPdfTokenFor(entry, url)` returns the lowercase host when `url` is `goldfinch-file:` and its host is a key of `entry.localPdfSeen`, else `null` (malformed input -> `null`, never throws). Then, in `guest-wiring.js`, for a tab whose `entry.localPdfSeen` is non-empty, call `localPdfStore.suspendAllForWc(wcId, ownLocalPdfTokenFor(entry, wc.getURL()) /* only if isSameLocalPdfAddress with the rebuilt address */)` at:
   - every main-frame `did-navigate` (in the ORDER: leave check -> `suspendAllForWc` -> restore; pinned by a test);
   - every main-frame `did-navigate-in-page` (a same-document history step lands on a web document's entry);
   - main-frame `did-fail-load` and `did-stop-loading` (an aborted or stopped step).
   The leave check's `revoke` becomes `suspend`.
3. **Re-arm on the chrome's verb only.** In `register-tab-ipc.js` `tab-navigate`, for `goBack`, `goForward`, `reload` and `reloadIgnoringCache`, BEFORE the call: for Reload the target is the current entry; for Back / Forward EVERY entry below / above `getActiveIndex()` is a candidate (widened after the live smoke's skipped-entry row, FD ruling), each read in its own `try` (a throw skips that entry; nothing found -> re-arm nothing, and the verb still runs as today). A re-armed token the step does not land on is suspended again by the sweep in item 2. If `ownLocalPdfTokenFor(entry, target)` names a token, the rebuilt address `goldfinch-file://${token}/${encodeURIComponent(fileName)}` matches the target by `isSameLocalPdfAddress`, and the store holds it bound to this `wcId`, call `localPdfStore.rearm(token, wcId)`. The `reloadOrLoadEffective` empty-history fallback is unaffected.
4. **Restore carries the token again.** In the `did-navigate` restore step, when `ownLocalPdfTokenFor(entry, committed)` names a token and `localPdfStore.isLive(token, wcId)`, restore `entry.localPdf = { displayPath, fileName, token, address }` (address rebuilt as at create, `register-tab-ipc.js:370`), so the next leave suspends it again. Otherwise keep today's token-less restore. The display is unchanged: `chromeAddressFor` shows the path whether or not the entry carries a token (test it).
5. **The file is re-checked at serve, not at re-arm.** The handler opens the file per request, `fstat`s a regular file and requires `%PDF-`; a deleted or swapped file still 404s (empty page, path shown).
6. **Automation is unchanged.** MCP `goBack` / `goForward` / `reload` (`automation/nav.js`) do NOT re-arm. Stated residual: the ADMIN tier can still press the chrome's Back (chrome `evaluate`) or send Alt+Left with `pressKey` into the page (a real `before-input-event` forwarded to the chrome), and that re-arms; it is the operator-trust tier.
7. **No new IPC channel, no chrome change, no new load site** (the DD8 `load-site-inventory` is unaffected: the existing `goBack`/`goForward`/`reload` sites are reused).

## Acceptance Criteria

- [ ] Store: `suspend`, `rearm`, `isLive`, `suspendAllForWc` as above; `resolve` answers `null` for a suspended token while the record still exists; `forgetWc` deletes suspended tokens too; each new method refuses a non-string token / non-integer wcId (array and object) through the real store; `suspendAllForWc` leaves other contents' tokens alone.
- [ ] Driven through the REAL registered `tab-navigate` handler (`makeTestGate` / `eventFrom`, a fake `wc.navigationHistory` with `getActiveIndex` / `getEntryAtIndex` / `goBack` / `goForward` / `length`, recorded call order): Back to the tab's own suspended PDF entry re-arms it BEFORE `goBack()`; Forward and Reload likewise; then a `did-navigate` to that address serves (`resolve` non-null), `entry.localPdf` carries `token` and `address`, and leave -> Back -> leave -> Back works repeatedly. Negatives through the same handler: a verb from a non-owning chrome re-arms nothing; `loadURL` of the token address re-arms nothing; Back at index 0 / Forward at the last index re-arms nothing; a throwing `getEntryAtIndex` re-arms nothing and `goBack()` still runs; a target that is a web address, another tab's token, a token not in `localPdfSeen`, or a different path under the same token re-arms nothing.
- [ ] A re-armed token whose step lands elsewhere is suspended again by the next main-frame `did-navigate`, `did-navigate-in-page`, `did-fail-load` or `did-stop-loading` (one test each); a reload of the live PDF (same address) does NOT suspend its own token; the leave check -> `suspendAllForWc` -> restore order is pinned.
- [ ] Source-scan pins, each neuter-verified with `assertMutated`: `rearm(` appears in `src/main/**` only in the store and the `tab-navigate` handler path; `automation/nav.js` contains no `rearm`; the leave check calls `suspend` (re-target `local-pdf-wiring-invariant.test.js:173` and its neuter `:268-270`, and `local-pdf-chrome-main-invariant.test.js:27-30, :79`); the `suspendAllForWc` call sites exist.
- [ ] Existing tests that asserted `resolve === null` after leave (`guest-wiring.test.js` ~`:2991`, `:3011-3105`) also assert the record still exists (suspended) and that `forgetWc` deletes it; `local-pdf-handler.test.js` gains a suspended-token 404 case; a `chromeAddressFor` test with a re-armed entry carrying a token shows the path.
- [ ] Comments and docs that say "revoked at leave" updated: `guest-wiring.js` (~`:177`, `:906-925`), `main.js` (~`:1378`), `local-pdf-handler.js` (~`:10`), CLAUDE.md's local-PDF paragraph ("Revocation" -> suspend on leave / re-arm on the chrome's history step / delete at destroy, with the residuals below). `tests/behavior/local-pdf.md` step 8 keeps MCP `goBack` (still the suspended empty page) and gains a step: the chrome's Back (admin chrome `evaluate` clicking `#back`, `navigation-controller.js:459`) shows the PDF again with the path in the bar; a web page's own `history.back()` does not; a token `img` probe from the web page fails.
- [ ] Gates on the staged tree: `npm test`, `npm run typecheck`, `npm run lint`, `npm run format:check`.
- [ ] Live smoke in dev mode (`npm run dev:automation` with `GOLDFINCH_AUTOMATION_DEV_MINT=1` and `GOLDFINCH_AUTOMATION_ADMIN=1`, scratch HOME/XDG and downloads, a fixture http server on a free port, `connectAutomation()` env-key scripts, NEVER the registered `goldfinch-dev` MCP server; open the local PDF the way the `local-pdf` spec does): navigate to the http fixture, click the chrome's `#back` via admin chrome `evaluate` -> the PDF renders (`document.contentType` and a screenshot); Forward then Back again; from the http page a token `img` probe fails; a page-run `history.back()` lands on the empty page; the chrome's Reload there brings the PDF back. Measurement row: a `pushState` entry made on the http page with and without user activation, then the chrome's Back — record where it lands and the token's state after (must be suspended unless the PDF is the document). Also exercise the other apparatus primitives against the new state (census, `enumerateWindows`, `captureWindow`, `evaluate`). Record everything in the flight log.

## Stated residuals (for CLAUDE.md and the flight log)

- Between the chrome's Back and the PDF's commit the token is live while the departing web page is still the document (a `beforeunload` prompt holds this window open); the page needs the 192-bit token to use it, and none was ever sent (Referer measured `None`, HAT step 8).
- The admin automation tier can trigger the chrome's Back/Reload, and so re-arm.
- A page's own `history.back()` / `forward()` / `location.reload()` and automation's history ops still land on the empty page.

## Design review (2026-12-18, Developer crew, Sonnet)

Approve with changes. Adopted: `isLive` and the address rebuild (medium); suspend also at `did-navigate-in-page` / `did-fail-load` / `did-stop-loading` so a step that lands on a same-document entry (Chromium's back/forward skips entries made without user activation, so `getActiveIndex() - 1` can differ from where `goBack()` lands) cannot leave a live token (medium); ACs driven through the real `tab-navigate` handler with call-order assertions and negatives (medium); the full list of pins/tests/comments to re-target (medium); reload target from `getEntryAtIndex(getActiveIndex())` (low); the order pin and the reload-of-live-PDF case (low); the admin-tier residual named (low); the `pushState` measurement row (low). Not adopted: the alternative "keep the token live and serve only top-frame navigations by `Sec-Fetch-Dest`/`Sec-Fetch-Mode`" — it rests on two unmeasured premises (that `Sec-Fetch-*` reach a custom-scheme handler, and how the viewer's own range requests are labelled) and would change the serving boundary rather than the lifecycle; recorded as a possible later simplification. No second design-review pass: every change adopts the reviewer's own fix, and the implementation gets an independent code review before commit.

Widened after the live smoke's skipped-entry row, FD ruling: Back/Forward scan all earlier/later entries, not only `-1`/`+1`.

## Edge Cases

- Several local PDFs in one tab's history? Not possible today (each local PDF gets its own burner tab; the address bar cannot load `goldfinch-file:`), but the design keys everything on `localPdfSeen` and the `wcId`, so it holds if it ever is.
- Move to new window keeps the webContents, so its tokens and `localPdfSeen` survive (unchanged).
- A `chrome-error:` commit on the PDF (file deleted between leave and Back): the handler 404s with an empty body (not a `chrome-error`), so the restore keeps the token-less flag only if the token is not live; with a re-armed live token and a 404, the flag carries the token, and the next leave suspends it. Either way no token is displayed.
- `goBack` at index 0 / `goForward` at the end: no target entry, nothing re-armed.

## Files Affected

- `src/main/local-pdf-store.js`, `src/main/guest-wiring.js`, `src/main/register-tab-ipc.js`, `src/main/tab-entry-url.js` (helper, if placed there)
- `test/unit/local-pdf-store.test.js`, `test/unit/guest-wiring.test.js`, `test/unit/register-tab-ipc*.test.js` (whichever covers `tab-navigate`), `test/unit/local-pdf-chrome-main-invariant.test.js` / `local-pdf-wiring-invariant.test.js` (pins)
- `CLAUDE.md`, `tests/behavior/local-pdf.md`, the flight log

## Citation Audit

Citations checked against `flight/02-local-pdf-viewer` at `77d142d` plus the uncommitted HAT fix 1 (2026-12-18): `local-pdf-store.js` `resolve`/`revoke`/`forgetWc` (read in full); `guest-wiring.js:666` (`forgetWc` at `destroyed`), `:906-940` (leave check and restore); `register-tab-ipc.js:1309-1387` (`reloadOrLoadEffective`, `tab-navigate` verbs), `:436` (`localPdf` / `localPdfSeen` at create); `tab-entry-url.js:160` (`isSameLocalPdfAddress`); `automation/nav.js:78-99` (`goBack`/`goForward`).
