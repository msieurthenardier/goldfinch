# Leg: download-record-token

**Status**: completed
**Flight**: [Navigation and Local-PDF Hardening](../flight.md)

## Objective

No local-PDF token reaches a download record, a download broadcast or `downloadsList`. A `goldfinch-file:` download address is stored and sent as the fixed string `goldfinch-file:`.

## Context

**Finding #3** (maintenance report 2026-12-19).
- The PDF viewer's own Save on a local-PDF tab is a download of the tab's own address, `goldfinch-file://<token>/<name>`.
- The policy lets it through as `save`/`not-http` (`pdf-open-policy.js` rule 7, `return result('save', 'not-http')`).
- `register-download-ipc.js` `will-download` then builds every record and payload from `const url = item.getURL();`. The token therefore lands in:
  - the register record (persisted to `app.db` by the downloads store);
  - the `download-progress` and `download-done` broadcasts (chromes and internal pages);
  - `downloadsList`.
- The token is deleted when its tab is destroyed, so a stored one is dead afterwards. It is still a secret while the tab lives, and CLAUDE.md's rule is that a token is never displayed.

**FD rulings:**
- **TR1.** Store the fixed string `goldfinch-file:`, not the file name. This is the same rule `chromeAddressFor` applies to an unseen host. The record's `filename` already carries the name.
- **TR2.** Use one pure helper, `recordUrlFor(url)`, in `src/main/downloads-payload.js`.
  - A string whose scheme is `goldfinch-file` (case-insensitive, scheme parsed up to the first `:`) → `'goldfinch-file:'`.
  - Any other string → unchanged.
  - A non-string → unchanged. The callers only ever pass `item.getURL()`.
- **TR3.** `will-download` passes `recordUrlFor(url)` to `buildRegisterRecord`, `buildProgressPayload` and `buildDonePayload`. It does not pass it to the policy decision, the pending-media key or `divertToTab`: those keep the real address, which never leaves main.
- **TR4.** Retry for such a record is already refused, because the address is not http(s) (`planRetry`). The leg adds no new refusal; a test confirms it.
- **TR5, records saved before this leg.** If the downloads store has a load-time per-record normalizer (`downloads-store.js` `validateRecord` or equivalent), it rewrites a `goldfinch-file:` URL through `recordUrlFor` and persists once. This follows the project rule: a load path whose result differs from disk persists it.
  - If no such load-time rewrite seam exists, add none.
  - Instead, record in the flight log that old records keep a dead token until the operator clears downloads. That is an accepted residual: the token died with its tab.

**Risk tier: LOW.** It is additive and single-surface (one pure helper and three call sites in one handler), within established patterns. There is no design review; the flight-end Reviewer covers it.

## Inputs

- Legs 01 and 02 landed (uncommitted). This leg does not touch their files, except possibly `register-download-ipc.js`, if leg 02 renamed the `isPartitionLive` dependency there. Read the current file.
- `register-download-ipc.js` `wireDownloadHandler`: `const url = item.getURL();` (~373) and `buildRegisterRecord(item, { url, … })` / `buildProgressPayload(item, { id, url, state })` / `buildDonePayload(item, { id, url, state })` (~409-425).
- `downloads-payload.js` builders (~44-90).
- `pdf-open-policy.js` rule 7 (~308); `test/unit/pdf-open-policy.test.js` (`expectDecision(pageFacts({ … }), 'save', 'not-http')` near ~544).

## Outputs

- **Modified:**
  - `src/main/downloads-payload.js`: `recordUrlFor`, exported;
  - `src/main/register-download-ipc.js`: three call sites;
  - `downloads-store.js`, only if TR5's seam exists;
  - tests;
  - CLAUDE.md: one clause in *Local PDFs*.

## Acceptance Criteria

- [ ] **AC1, the helper.** Unit tests:
  - `goldfinch-file://` + 48 hex + `/a.pdf` → `goldfinch-file:`;
  - upper-case `GOLDFINCH-FILE:` → `goldfinch-file:`;
  - `https://x/a.pdf`, `blob:…` and `data:…` are unchanged;
  - `goldfinch-filex:` and `xgoldfinch-file:` are unchanged (exact scheme only);
  - a non-string is returned unchanged.
- [ ] **AC2, the policy pin (Mission 26 debrief item).** `pdf-open-policy.test.js` has a case for the viewer's own Save on a local-PDF tab: chain, contents URL and URL all equal to a `goldfinch-file://<hex>/<name>.pdf` address, with the facts the wiring would give that download. It asserts `save`/`not-http`, so a later rule change that diverts or blocks it goes red.
- [ ] **AC3, no token in the record or the broadcasts.** A `register-download-ipc` test drives the REAL `will-download` handler (its existing test harness) with a fake item whose `getURL()` is a `goldfinch-file://<hex>/<name>.pdf` address. It asserts:
  - the record passed to `manager.register`, every `download-progress` / `download-done` payload broadcast, and the `downloadsList` result contain no part of the 48-hex token;
  - their `url` is exactly `goldfinch-file:`;
  - `filename` is unchanged.
- [ ] **AC4, Retry still refused.** `planRetry` on such a record refuses for a non-http address (existing reason code).
- [ ] **AC5, TR5.** Either the load-time rewrite plus a test (a stored record with a token loads as `goldfinch-file:` and is persisted once), or the residual is recorded in the flight log with the reason the seam does not exist, citing the store's load function.
- [ ] **AC6.** CLAUDE.md *Local PDFs* gains one clause: "a download of a `goldfinch-file:` address is recorded as `goldfinch-file:` (`recordUrlFor`), never the token".
- [ ] **AC7.** `npm test`, `typecheck`, `lint` and `format:check` are green on the staged tree.

## Verification Steps

- `node --test test/unit/downloads-payload*.test.js test/unit/pdf-open-policy.test.js test/unit/register-download-ipc*.test.js test/unit/download-retry*.test.js` (use whichever of these exist).
- Neuter-check: pass `url` instead of `recordUrlFor(url)` at `buildRegisterRecord` → AC3 goes red. Record this in the flight log.
- Full gates on the staged tree; do not commit.

## Implementation Guidance

1. Add `recordUrlFor` next to the builders and export it. Do not change the builders' signatures.
2. In `will-download`, compute `const recordUrl = recordUrlFor(url);` once, right after the `save` verdict. Use it in the three builders. Leave `url` and `pendingUrl` for everything else.
3. Check `downloads-store.js` for a load normalizer (TR5).
4. Tests and the CLAUDE.md clause.

## Edge Cases

- **A redirect chain whose final address is `goldfinch-file:`.** Impossible: the guard refuses navigation to the scheme. The helper still handles it.
- **The downloads page's "copy link" / source display.** It shows `goldfinch-file:`, which is fine. The page's own controller needs no change; check that it does not try to parse the address as http. If it does, record that in the flight log.

## Files Affected

- `src/main/downloads-payload.js`, `src/main/register-download-ipc.js`, and possibly `src/main/downloads-store.js`
- `test/unit/` (the payload, policy, download IPC and retry tests)
- `CLAUDE.md`

## Citation Audit

The following were checked against `main` at `50480a7` on 2026-12-19:
- `register-download-ipc.js:373` (`const url = item.getURL();`) and `:409-425` (the three builders);
- `downloads-payload.js:52,70,88`;
- `pdf-open-policy.js:308`;
- `pdf-open-policy.test.js:544-546`.

---

## Post-Completion Checklist
Completion steps — status transitions, flight-log update, checking off in the parent flight, and commit — are Flight Control protocol, driven by the execution workflow. Not repeated here.
