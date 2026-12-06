# Squawk 0233: The internal session downloads a spellcheck dictionary from Google at launch

**Status**: completed
**Type**: defect
**Severity**: routine
**Reported**: 2026-12-05
**Completed**: 2026-12-06

## Report

With spellcheck **off** (the default), every launch on a fresh profile fetches the Hunspell dictionary
`en-us-10-2.bdic` from Google (`https://redirector.gvt1.com/edgedl/chrome/dict/…`, redirected to a `*.gvt1.com`
cache host). This happens about 45 ms after the net log starts, before any tab opens, so it isn't a page. The request
discloses the operator's IP address to Google, from a browser that never asked for spellcheck. Mission 25 Flight 2 leg 1
found it in the net log (`measure-posture`).

Cause:
- Electron gives every session the spellcheck language `["en-US"]` by default, and a session with languages set
  downloads that dictionary.
- The app clears the languages for web sessions and the default session, but not for the internal `goldfinch://`
  session. `onSessionCreated` returns early on the internal branch, and `applySpellcheck` also skips it.
- So that session keeps `en-US` and downloads the dictionary.

## Evidence

- `src/main/session-runtime.js` `onSessionCreated`: the internal branch (`if (isCreatingInternalSession()) { … return; }`)
  never calls `setSpellCheckerLanguages`.
- `applySpellcheck`: `if (!session || session.__goldfinchInternal) return;`.
- Web sessions do get `applySpellcheck(session, spellcheckOn)` in `onSessionCreated`, and the default session gets
  `applySpellcheck(defaultSession, settings.get('spellcheck'))` in `app-lifecycle.js`.
- Probe, 2026-12-05, Electron 45.4.1: a bare Electron script with languages cleared on every session except an
  in-memory partition created the way the internal session is made 5 dictionary requests, and that partition's
  languages stayed `["en-US"]`. Clearing that partition too gave **0** requests.
- `setSpellCheckerEnabled(false)` alone does **not** stop the download (5 requests); only
  `setSpellCheckerLanguages([])` does.

Expected fix:
- Call `session.setSpellCheckerLanguages([])` in the internal branch of `onSessionCreated`. Internal pages never
  spellcheck, whatever the setting.
- Add a unit test that the internal branch clears the languages.
- Live check: a fresh-profile launch's net log shows no `edgedl/chrome/dict` request with spellcheck off.

## Corrective Action

- `src/main/session-runtime.js` `onSessionCreated`, internal branch: added `session.setSpellCheckerLanguages([])` after the two
  deny-all permission handlers and before the early return. `applySpellcheck` is unchanged, so web and default sessions behave as before.
- `test/unit/session-runtime.test.js`, "internal-session creation marks it and refuses every web-session wiring...": the
  internal branch's logged calls were `[]` and are now `[['languages', []]]`.

## Verification

- Test: the test above, existing and extended (it is the one that exercises the internal branch with a fake session recording `setSpellCheckerLanguages`).
- Neuter check: with the call removed the test fails (27 pass, 1 fail); restored, 28 pass.
- Gates on the staged tree: `npm test`, `npm run typecheck`, `npm run lint`, `npm run format:check` (results in the leg report).
- Live net-log check, by the Flight Director on 2026-12-06 (Electron 45.4.1): a fresh-profile `npm run dev:automation` with `--log-net-log=<scratch>/netlog.json`, booted about 15 s and stopped by exact PID. The log has **0** `edgedl/chrome/dict` requests and no `gvt1.com` host. The same launch before the fix (Flight 2 leg 1) made the dictionary request about 45 ms after start.

## Sign-Off

**Reviewer**: Reviewer agent (independent, diff-scoped batch review of the 2026-12-06 turnaround)
**Verdict**: confirmed, no issues. The call sits in the internal branch of `onSessionCreated`, after both deny-all handlers and before the early return; web and default sessions are unchanged (`applySpellcheck` and `register-settings-ipc.js` skip internal sessions). The test's expected log goes from `[]` to `[['languages', []]]`, so it fails without the fix. Gates at review: `npm test` 7,587 tests (0 fail); typecheck, lint and format:check clean on the staged tree.
**Commit**: the `squawk: turnaround 2026-12-06` commit on `squawk/turnaround-2026-12-06`

## Disposition

**Completed** in the 2026-12-06 turnaround.
