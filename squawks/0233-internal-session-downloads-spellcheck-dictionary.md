# Squawk 0233: The internal session downloads a spellcheck dictionary from Google at launch

**Status**: deferred
**Type**: defect
**Severity**: routine
**Reported**: 2026-12-05
**Completed**: —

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

## Verification

## Sign-Off

## Disposition

**Deferred**: This was found mid-flight in Mission 25 Flight 2, and is outside that flight's measure-only charter
(DD7). Revisit when Flight 2 lands (next squawk turnaround).

Scope note for whoever completes it:
- If the fix turns out to need a decision, escalate it. One example is whether internal pages should follow the
  spellcheck setting instead of never spellchecking.
- The opt-in path is a separate question, not this defect. Spellcheck **on** downloads from Google for web
  sessions, by design, and the Settings copy may not say so.
