# Flight: Navigation and Local-PDF Hardening

**Status**: completed
**Mission**: [Maintenance](../../mission.md)

## Contributing to Criteria

- [x] A page's `beforeunload` guard can no longer silently trap the operator's navigation (finding #2)
- [x] A local-PDF token is never live while another contents shares its partition (finding #1)
- [x] No local-PDF token reaches the download record (finding #3)
- [x] `register-tab-ipc.js` no longer owns the local-PDF create branch and re-arm (finding #30)

---

## Pre-Flight

### Objective

This flight closes two navigation-path findings from the 2026-12-19 inspection, both in `register-tab-ipc.js` / `guest-wiring.js`:

- **`beforeunload` trap (#2).** Today any web page with a `beforeunload` guard silently cancels the operator's Back, Forward, Reload and address-bar navigation, and automation's. There is no feedback, and the only escape is closing the tab.
- **Local-PDF re-arm (#1).** The token can be re-armed while a second contents shares its burner partition.

Two cleanups ride in the same pass: the token never reaches a download record (#3), and the local-PDF tab code moves out of `register-tab-ipc.js` (#30).

### Open Questions

These maintenance flights skip the Pre-Flight design phase. The design calls below are settled at each leg's design review.

- [x] **`beforeunload` behaviour (leg `will-prevent-unload`):**
  - *Operator navigation.* Chrome parity is one native Leave/Stay confirmation, parented on the tab's window. The alternative is auto-proceed for operator-initiated navigations: the probe shows `preventDefault()` on `will-prevent-unload` lets `loadURL`/`goBack`/`reload` proceed. The Architect and Security Reviewer recommend the confirmation.
  - *Background tabs.* What happens while the tab is not in front.
  - *MCP navigation.* What `navigate`/`goBack`/`reload` do: raise the operator's dialog, proceed, or refuse with a reason code.
  - *Dialog text.* Main's own fixed text only, cleaned like the reveal gate's; never page-supplied text (Chromium no longer shows custom `beforeunload` messages either).
- [x] **Re-arm vs popup (leg `partition-predicate`):** refuse the re-arm (Back shows the 404 with the path, as for any suspended token), or deny the popup allow path for an opener whose tab has a non-empty `localPdfSeen`, or both.

### Design Decisions

N/A. Decided at leg design review, recorded in the flight log.

### Prerequisites

- [x] Squawk 0252 (Electron 45.8.2 and its full bump re-run list) has landed, so this flight builds and measures on the shipping binary.

### Pre-Flight Checklist

N/A: maintenance flight (status `ready`). The open questions above are leg-design calls.

---

## In-Flight

### Technical Approach

- **Finding #2: guest `will-prevent-unload` (Action Required).**
  - **Evidence:**
    - No guest registers `will-prevent-unload` (grep of `src/main`: none).
    - `tab-navigate` only logs a rejected navigation (`register-tab-ipc.js` ~1404-1406), and `-3` is not a load failure, so nothing is shown.
    - Measured by the Security Reviewer on Electron 45.6.0 (standalone probe, `WebContentsView` guest, `beforeunload` armed after one `sendInputEvent` click). With no listener or a no-op listener, main's `loadURL`, `goBack` and `reload` are cancelled silently. Every cancel fires `did-stop-loading`, and `loadURL` also fires `did-fail-load -3` and rejects. With a listener that calls `preventDefault()`, all three proceed.
  - **Fix:**
    - One `will-prevent-unload` listener per web guest (tabs and popups), wired in `guest-wiring.js`.
    - Its decision follows the leg-design ruling. Injected input already counts as user activation, so automation can arm a guard too.
    - The listener also runs `suspendLocalPdfsExceptCurrent` for a tab with a non-empty `localPdfSeen`. This is belt and braces: the existing `did-stop-loading` sweep already closes the residual (finding #71).
  - **Pins and docs:**
    - A unit test with a fake `webContents` covers proceed, stay and the automation path.
    - The `web-compat-pdf` or a new behavior spec step arms a guard and presses Back.
    - The dialog's appearance is `[by-eye]`.
    - Add "`will-prevent-unload` semantics" to the Electron-bump re-measure list.
    - Correct CLAUDE.md's "(a `beforeunload` prompt holds that open)".
  - **Shared mechanism (planning rule):** this changes how the operator's navigation verbs complete. The leg's acceptance criteria list the features that share that path and assert each is unaffected:
    - the operator-navigation mark and the PDF/download policy (DD16);
    - the local-PDF re-arm and sweep order;
    - load-failure Retry with credential restore;
    - the hang notice and kill-and-reload;
    - the reveal gate's `tabInactive` / commit aborts.
- **Finding #1: one partition predicate, enforced at re-arm (Action Required).**
  - **Evidence:**
    - `isPartitionLive` (`main.js:622`, used through `register-download-ipc.js:89` for Retry) and `isPartitionInUse` (`register-tab-ipc.js:246`, called only on the `localPdf` create branch at `:338`) are logically identical: tabViews plus popupRegistry, differing only in null-guarding.
    - `rearmLocalPdfFor` (`register-tab-ipc.js` ~1336-1365) never checks the partition.
    - The popup allow path shares the opener's session (`guest-wiring.js` ~296-327).
    - Path: the local-PDF tab navigates to page W, W opens a popup, the operator presses Back, and the token is re-armed with the popup alive in burner:N.
  - **Fix:** one predicate (`isPartitionInUse(partition, { exceptWcId })`) in a small Electron-free module, used by Retry, the create branch and the re-arm. Then the leg-design ruling (refuse the re-arm and/or deny the popup allow path).
  - **Pins:** a source scan that every contents-creation site and the re-arm use the one predicate, placed beside the `rearm(` scan in `local-pdf-wiring-invariant.test.js`; a unit test for the popup-then-Back case. Also check for a TOCTOU between the create check and handler registration.
  - **Out of scope, documented as a residual:** service and shared workers are not counted (they still need the token, and a worker fetch of a non-http scheme is very likely refused, unverified).
- **Finding #3: no token in the download record.**
  - **Evidence:** the viewer's own Save is allowed through as `save`/`not-http` (`pdf-open-policy.js` ~297, ~307). `register-download-ipc.js` ~403-421 stores the chain URL, `goldfinch-file://<token>/<name>`, in the record, which is persisted to `app.db`, broadcast to chromes and internal pages, and returned by `downloadsList`.
  - **Fix:** at record build, a `goldfinch-file:` URL is stored as the fixed string `goldfinch-file:` (or the cleaned file name), the same rule `chromeAddressFor` applies. Retry is already refused for non-http.
  - **Pins:**
    - In `pdf-open-policy.test.js`, a `goldfinch-file:` chain gives `save`/`not-http`. This is the Mission 26 debrief's squawk-sized item.
    - A test that the stored and broadcast URL carries no token.
- **Finding #30: extract `local-pdf-tab.js`.**
  - **Extraction map (MAIN):** the create branch at `register-tab-ipc.js` ~335-368, and `rearmLocalPdfFor` ~1336 with its callers ~1417-1436.
  - **When:** run it after #1 lands, so the merged predicate moves once.
  - **Pins:** the `rearm(` source-scan pin's allowed-file set changes. This needs the Flight Director's sign-off and a neuter-check.
  - **Checks:** the CLAUDE.md TDZ checklist item applies; the move is behaviour-neutral and every channel keeps its class.
- **Reviewer brief:** sweep the new and changed local-PDF and download handlers for comparisons made before confirming the value is a string. The main-process Inspector skipped that depth.

### Checkpoints

- [x] `will-prevent-unload` handling landed; the probe's three verbs are re-measured on the shipping Electron, with and without a guard.
- [x] One partition predicate; re-arm enforced; pins green and neuter-verified.
- [x] No token in download records; the `pdf-open-policy` pin added.
- [x] `local-pdf-tab.js` extracted; `register-tab-ipc.js` smaller; all invariant scans green.
- [x] `local-pdf` and `web-compat-pdf` behavior specs pass. Squawk 0247's history-skip step is optional in the same run.

### Adaptation Criteria

**Divert if**:
- Electron 45.8.x behaves differently from the 45.6.0 probe (for example, it shows a prompt by default): re-plan #2 against the measured behaviour.
- Handling `will-prevent-unload` needs a change to `guardNav`, `isSafeTabUrl` or an IPC channel's caller class.
- The partition fix needs the store's keying (partition → webContents) to change. That is a design change to the session-keyed residual, so stop and re-plan.

**Acceptable variations**:
- #3 stores the cleaned file name rather than a fixed string.
- #30 deferred to a later flight if #1 and #2 consume the flight's review budget.
- The chrome-view navigation lock (finding #5) added as an optional leg, if the CLAUDE.md wording alone (Flight 2) proves insufficient.

### Legs

> **Note:** These are tentative suggestions, not commitments. Legs are planned and created one at a time as the flight progresses. This list will evolve based on discoveries during implementation.

- [x] `will-prevent-unload`: re-measure on the shipping Electron; guest handling per the design call; pins; CLAUDE.md sentence; bump re-measure line.
- [x] `partition-predicate`: one predicate; re-arm enforcement or popup denial; pins beside the `rearm(` scan.
- [x] `download-record-token`: no token in the record; `pdf-open-policy` `goldfinch-file:` pin.
- [x] `local-pdf-tab-extraction`: move the create branch and re-arm into `local-pdf-tab.js`; update the pin's file set.
- [x] `hat-and-alignment` *(optional)*: not created as a leg. The FD ran the `beforeunload-navigation`, `local-pdf` and `web-compat-pdf` behavior specs at flight end (see the flight log). The by-eye items are listed for the operator's HAT.

---

## Post-Flight

### Completion Checklist
- [x] All legs completed
- [ ] Code merged
- [x] Tests passing
- [x] Documentation updated: CLAUDE.md (or Flight 2's `docs/local-pdf.md`) and the Electron-bump re-measure list

### Verification
- On a page with a `beforeunload` guard (armed after a click), the operator's Back, Reload and address-bar navigation either proceed or raise one visible confirmation. Automation navigation behaves as ruled. Neither cancels silently.
- After a local-PDF tab navigates to a page that opens a popup, Back does not leave the token live: `stateOf(token)` shows suspended while the popup lives (unit and live).
- A viewer Save on a local-PDF tab produces a download record with no `goldfinch-file://<token>` text (`downloadsList`).
- `npm test`, `typecheck`, `lint` and `format:check` are green; `local-pdf` and `web-compat-pdf` pass.
