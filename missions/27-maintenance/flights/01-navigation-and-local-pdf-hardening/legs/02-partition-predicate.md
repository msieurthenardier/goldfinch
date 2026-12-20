# Leg: partition-predicate

**Status**: completed
**Flight**: [Navigation and Local-PDF Hardening](../flight.md)

## Objective

One partition predicate replaces `isPartitionLive` and `isPartitionInUse`, and a local-PDF token is never re-armed or served while another tab or popup shares its burner partition.

## Context

**Finding #1** (maintenance report 2026-12-19).

- **The duplication.**
  - `main.js` `isPartitionLive` is used for Retry through `register-download-ipc.js` `isBurnerLive`.
  - `register-tab-ipc.js` `isPartitionInUse` is called only on the `localPdf` create branch.
  - Both are the same scan over `registry.records()` → `tabViews` + `popupRegistry.listForRecord`.
- **The gap.**
  - `rearmLocalPdfFor` never checks the partition.
  - A popup opened by a web page shares its opener's session (`guest-wiring.js` popup allow path), so a popup can live in the local-PDF tab's `burner:N`.
  - The path: the local-PDF tab navigates to web page W, W opens a popup, then the operator presses Back. The token is re-armed and served while the popup is alive in `burner:N`.
  - Not exploitable without the 192-bit token, but it is the premise CLAUDE.md's *session-keyed residual* rests on ("safe only because the create refuses a partition any live tab or popup already uses").

**FD design rulings** (the flight's open question "refuse the re-arm, or deny the popup allow path, or both"):

- **PR1: refuse at re-arm AND at serve, never deny the popup.**
  - **Re-arm.** `rearmLocalPdfFor` skips the re-arm while `isPartitionInUse(partition, { exceptWcId: wcId })`. Back then lands on the suspended address: a 404 with the path still shown. This is the existing, accepted suspended-token state.
  - **Serve.** The handler (`local-pdf-handler.js`) also answers 404 while `isPartitionInUse(partition, { exceptWcId: <the tab's wcId> })`. That covers a popup opened while the token is already live, for example from a link in the PDF itself.
  - **Popups stay allowed.** Denying the popup allow path would break ordinary pages, such as OAuth popups, in a tab that once showed a local PDF. Serve-time refusal already makes the token useless while a popup lives.
- **PR2: one Electron-free module.**
  - `src/main/partition-in-use.js` exports `createPartitionInUse({ registry, popupRegistry })`, which returns `isPartitionInUse(partition, { exceptWcId } = {})`.
  - **No match.** A non-string or empty `partition` → `false`. Callers pass only validated strings; this is the existing behaviour of both copies for an absent partition.
  - **`exceptWcId`.** When it is an integer, the tab or popup entry with that webContents id is skipped. Read the entry's id from where `tabViews` keys it (the map key) and from the popup entry's own field. Verify the field name in `popup-registry`'s code; do not guess.
  - **Fail-safe.** A throwing read inside the scan answers `true` (in use). That is fail-safe for create, re-arm and serve, and harmless for Retry: a `downloadURL` in a session with no tab.
- **PR3, one construction in `main.js`.** Thread it to:
  - `registerDownloadIpc`, replacing `isPartitionLive` (same dependency name, or rename and update its tests);
  - `registerTabIpc` (the create branch and `rearmLocalPdfFor`);
  - `makeLocalPdfHandler`, so the handler can ask.

  The local `isPartitionInUse` in `register-tab-ipc.js` and `isPartitionLive` in `main.js` are deleted.
- **PR4, worker residual documented.** Service and shared workers are not counted. They still need the token, and a worker fetch of a custom non-http scheme is very likely refused (unverified). Write this in CLAUDE.md's *session-keyed residual* sentence.

## Inputs

- Leg 01 landed (uncommitted on the branch). This leg touches `register-tab-ipc.js` again, near `rearmLocalPdfFor`, which leg 01 may have moved into or near `runNavigateVerb`. Read the CURRENT file.
- `main.js` `isPartitionLive` (`function isPartitionLive(partition)`, ~622) and its dependency line `isPartitionLive: (partition) => isPartitionLive(partition)` (~1433).
- `register-download-ipc.js` `isPartitionLive` dependency (~36) and `isBurnerLive` (~89).
- `register-tab-ipc.js` `function isPartitionInUse(partition)` (~246), the create branch `if (isPartitionInUse(partition)) return null;` (~338), the handler install `session.protocol.handle('goldfinch-file', makeLocalPdfHandler(partition))` (~357), and `rearmLocalPdfFor`.
- `local-pdf-handler.js` `createLocalPdfHandler({ fs, store, partition })` (~140) and `store.resolve(token, partition)` (~158). Find where `makeLocalPdfHandler` is built in `main.js`.
- `test/unit/local-pdf-wiring-invariant.test.js`, which holds the `rearm(` source scan.

## Outputs

- **New:** `src/main/partition-in-use.js` and `test/unit/partition-in-use.test.js`.
- **Modified:**
  - `main.js`: construct the predicate, delete `isPartitionLive`, thread the predicate;
  - `register-tab-ipc.js`: delete the local copy; create branch and re-arm use the injected predicate;
  - `register-download-ipc.js`: dependency rename if any;
  - `local-pdf-handler.js`: serve-time check with `exceptWcId`;
  - the tests of each;
  - `local-pdf-wiring-invariant.test.js`: new pins;
  - CLAUDE.md: the *session-keyed residual* sentence.

## Acceptance Criteria

- [ ] **AC1, one predicate.** `partition-in-use.test.js` covers:
  - a tab match, a popup match, no match;
  - `exceptWcId` skipping a tab and skipping a popup, but not other entries;
  - non-string/empty partition → false;
  - an array or object `exceptWcId` is ignored (treated as absent) and never compared loosely;
  - a throwing registry or popup read → true;
  - multiple windows.
- [ ] **AC2, single source (source scan, beside the `rearm(` scan in `local-pdf-wiring-invariant.test.js`).**
  - No `function isPartitionLive` and no `function isPartitionInUse` exist in `src/main/**`.
  - `partition-in-use.js` is the only file that defines the scan.
  - These sites name the injected predicate: the `tab-create` local-PDF branch, `rearmLocalPdfFor`, the handler, and the Retry path's `isBurnerLive`.
  - Neuter-verified: delete the call in `rearmLocalPdfFor` → red.
- [ ] **AC3, the popup-then-Back scenario from its own trigger.** A unit test drives the REAL `tab-navigate` handler (`test/helpers/ipc-gate-fixture.js`, verb `goBack`) on a tab whose `localPdfSeen` names a suspended token. A popup entry in the same `burner:N` sits in the popup registry fake. Assertions:
  - the store's `stateOf(token)` stays suspended and `rearm` is not called;
  - with the popup removed, the same Back re-arms;
  - the operator-navigation mark and the verb still run in both cases.

  If leg 01's unload guard sits in that path, the test supplies no guard or a no-op guard.
- [ ] **AC4, serve-time refusal.** A handler unit test (existing `local-pdf-handler` test file):
  - with a live token and another contents in the partition → 404 with no body, and the file is not opened;
  - with only the bound tab in the partition → served as before.
- [ ] **AC5, create and Retry unchanged in behaviour.** The existing tests for the local-PDF create refusal and for Retry (`planRetry` / `isBurnerLive`) pass after their dependency is swapped to the one predicate.
- [ ] **AC6, TOCTOU check.** The Developer confirms in the flight log, citing lines, whether any `await` sits between the create branch's in-use check and the `protocol.handle` install. If one does, the check is repeated immediately before the install.
- [ ] **AC7, docs.** CLAUDE.md's *session-keyed residual* sentence states:
  - the create, the re-arm and the serve all refuse while another tab or popup shares the partition (one predicate, `partition-in-use.js`);
  - workers are not counted (PR4).

  Keep it short; Flight 2 moves this text to `docs/`.
- [ ] **AC8.** `npm test`, `typecheck`, `lint` and `format:check` are green on the staged tree.

## Design Review Amendments (binding; they supersede any conflicting text above)

These come from the design review of 2026-12-19, "approve with changes". Every item was adopted.

- **B1, entry shapes.**
  - Popup entries are `{ popupWcId, openerWcId, openerRecord, partition, win, pageOpened? }` (`popup-registry.js`). The id is `popupWcId`.
  - `tabViews` is a `Map<wcId, entry>`, so the tab id is the map KEY. Iterate `.entries()`.
  - `exceptWcId` is in practice always the bound TAB's id.
- **B2, handler dependencies.**
  - `createLocalPdfHandler({ fs, store, partition, wcId, isPartitionInUse })`: `wcId` and `isPartitionInUse` are OPTIONAL in the factory, so the existing `local-pdf-handler.test.js` constructions stay valid. When `isPartitionInUse` is absent there is no serve-time check.
  - Because absent means unchecked, **production wiring is pinned**. A `local-pdf-wiring-invariant.test.js` source scan asserts that `main.js`'s `makeLocalPdfHandler` passes both `wcId` and `isPartitionInUse`, and that `register-tab-ipc.js` calls `makeLocalPdfHandler(partition, view.webContents.id)` or an equivalent with the new view's id. The scan is neuter-verified.
  - `main.js` constructs the predicate ONCE, after `registry` and `popupRegistry` are declared and BEFORE `makeLocalPdfHandler` (~791). Watch the CLAUDE.md TDZ checklist item.
- **B3, serve-time check order.** It is synchronous, inside the handler's existing outer `try`. It runs AFTER the token-shape check and `store.resolve(token, partition)` succeed, and BEFORE the file-name check and any `fs` call. An unknown or wrong-shape token therefore never costs a registry scan, and a probe cannot learn whether the partition is crowded. A throw or `true` → 404 with no body. The predicate validates its own `partition` (non-empty string) and `exceptWcId` (integer, else ignored) before comparing.
- **B4, Retry keeps its dependency name.** `registerDownloadIpc` still takes `isPartitionLive`. `main.js` passes `isPartitionLive: (p) => isPartitionInUse(p)`, so the four test sites in `register-download-ipc.test.js` are untouched. AC2's scan targets function DECLARATIONS (`function isPartitionLive`, `function isPartitionInUse`) and does not trip on the `isPartitionLive:` dependency key. Also check `register-tab-ipc.test.js` ~3201 (`isPartitionLive: () => false` passed to the tab registrar). Delete it if it is a dead leftover; keep it if it is used.
- **B5, accepted: Retry's fail-safe flips.** A throwing registry read now answers "in use", so Retry proceeds (`session.fromPartition(partition).downloadURL`) where it previously threw. The scan reads only Maps, so this is hypothetical. A Retry is the operator's own action, and the worst case downloads into an empty burner session. The FD accepts it; record it in the flight log.
- **B6, the create site passes NO `exceptWcId`.** The new view is not yet in `tabViews` there, and any existing user of the partition must refuse the create. There is no `await` between the check and `protocol.handle` (`register-tab-ipc.js` create branch); AC6 cites it.
- **B7, placement in `rearmLocalPdfFor`.** The check goes AFTER the `localPdfSeen` early return (no scan for ordinary tabs) and before the index scan. It uses `entry.partition` and `exceptWcId: wcId`, and the call is literal in that function so the neuter test can remove it.
- **B8, AC3 uses the real popup registry.** The existing `register-tab-ipc.test.js` fixture builds a real `createPopupRegistry` (~3152). Register the popup with `openerRecord` identical to the tab's record.
- **B9, docs.** The CLAUDE.md sentence also states, as accepted behaviour, that while a popup shares the burner, the live PDF's own range requests 404 too: the viewer stops loading mid-view.

## Verification Steps

- `node --test test/unit/partition-in-use.test.js test/unit/local-pdf-*.test.js` plus the `tab-navigate` and download tests touched.
- Neuter-check the AC2 pin and record it in the flight log.
- Run the full gates on the staged tree (`git add`, then the gates; do not commit).

## Implementation Guidance

1. Read `popup-registry` (find it via `popupRegistry` in `main.js`) for the popup entry's webContents id field.
2. Write `partition-in-use.js` and its test first.
3. Construct it once in `main.js`. Replace `isPartitionLive`'s body and uses. Pass the predicate into `registerTabIpc` and into the `makeLocalPdfHandler` factory, along with the tab's wcId. The handler is built in `tab-create`, where `view.webContents.id` is known, so change `makeLocalPdfHandler(partition)` to take `(partition, wcId)` and update its typedef and tests.
4. In `rearmLocalPdfFor`, check the predicate once, before the index scan, with the entry's partition (`entry.partition`) and `exceptWcId: wcId`. If in use, return without re-arming; the verb still runs.
5. Update the pins and CLAUDE.md.

## Edge Cases

- **The tab itself was moved to another window.** It is still found by the scan; `exceptWcId` skips it.
- **A popup closes while the PDF is displayed.** The next request serves again, which is fine: nothing else is in the partition.
- **Retry for a burner whose only remaining contents is a popup.** Still retryable (unchanged).
- **The local-PDF tab's own PDF viewer guest** (Electron's mime-handler contents). It is not in `tabViews` or the popup registry, so it is not counted. Confirm this by reading, and say so in the flight log.

## Files Affected

- `src/main/partition-in-use.js` (new)
- `src/main/main.js`
- `src/main/register-tab-ipc.js`
- `src/main/register-download-ipc.js`
- `src/main/local-pdf-handler.js`
- `test/unit/partition-in-use.test.js` (new), `test/unit/local-pdf-wiring-invariant.test.js`, the handler, `tab-navigate` and download tests
- `CLAUDE.md`

## Citation Audit

The following were checked against `main` at `50480a7` on 2026-12-19:
- `main.js:622` `isPartitionLive`, `:1433` its dependency line;
- `register-download-ipc.js:36,89`;
- `register-tab-ipc.js:246` `isPartitionInUse`, `:338` the create check, `:357` the handler install;
- `local-pdf-handler.js:140,158`;
- `local-pdf-store.js` `resolve` `:142`, `rearm` `:167`.

Leg 01 edits `register-tab-ipc.js` first, so the line numbers there will drift; use the symbols.

---

## Post-Completion Checklist
Completion steps — status transitions, flight-log update, checking off in the parent flight, and commit — are Flight Control protocol, driven by the execution workflow. Not repeated here.
