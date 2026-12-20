# Update check

Goldfinch tells you when a newer **stable** release exists. It never downloads anything on its own and
never installs or runs anything: the check only remembers a version number, and you choose what happens
next - open the release page in a tab, or press **Download now** to start an ordinary download of the
installer for your computer (below).

## What is asked, and when

- One `GET` to `https://api.github.com/repos/msieurthenardier/goldfinch/releases/latest` (GitHub's
  public "latest release" answer, which excludes prereleases and drafts).
- The first check runs about 60 seconds after startup, then every 24 hours measured from the start of
  the previous check (a machine that slept simply checks late; there is no catch-up burst). A check
  never overlaps another and a request is abandoned after 15 seconds.
- Only the answer's `tag_name` is believed, and only when it is a strict stable version
  (`v` + `MAJOR.MINOR.PATCH`, no prerelease or build suffix). Nothing else from the response is shown,
  stored or opened; the release address is built by the app from the validated version.
  A body larger than 512 KiB is abandoned unread.
- A refusal, a rate limit, an error, a redirect (a renamed or moved repository answers 301, and a
  redirect is never followed) or a network failure is **silent**: nothing is shown and the previous
  state is kept. The unauthenticated GitHub API limit is 60 requests per hour per address, far above
  one a day.

## What the request carries

`GET` with `User-Agent: Goldfinch-update-check` and `Accept: application/vnd.github+json`, plus what
Chromium's network stack adds (`Accept-Encoding`, `Accept-Language`, `Sec-Fetch-*`; the last two reveal
the browser's language preference and that the request is a fetch, an accepted disclosure). It sends **no
cookies** (credentials omitted, a sign-in challenge is never answered), **no `Referer`, no `Origin`,
no `Authorization`**, is never served from or stored in a cache, and carries neither the app version
nor an `Electron/` token. It goes through the main process, not through any cookie jar or tab, and
follows the **system proxy** like the rest of the browser. GitHub sees the machine's network address,
as for any web request.

## State and bridge

`{ current, available, releaseUrl, checkEnabled, downloadName, lastCheck, canCheck }` — held in main (`src/main/update-check.js`),
pushed to every chrome and internal page as `update-state-changed`, read with `update:get-state`.
`checkEnabled` is the setting's value only. Opening the release page (`update:open-release-page`,
`internal-update-open-release-page`) takes **no argument**: main sends the address it built to the
chrome of the calling window, which opens it as an ordinary tab. `downloadName` is computed in `getState()`
from `available` and this machine (null when nothing is available or no direct installer exists), never stored.
`lastCheck` is `{ at, outcome: 'newer' | 'current' | 'failed' }` (completion time; in memory only; null until a
check ends with any outcome but an abort; kept when the setting is turned off). Every completed check emits
one push, so **a push no longer implies that `available` changed**. `canCheck` is false when the build has no
check address (an unpackaged build without the override) or after quit.

## Check now

`internal-update-check-now` (internal pages only, no argument, every argument ignored) asks main for one check
through the same request code as the daily one - the request is byte-for-byte the same. It works with automatic
checks on or off and never arms, moves or clears the daily timer. One request at a time: a press while a check
(scheduled or on demand) is in flight joins it and gets its outcome. A press within 30 seconds of the last
completed check (any outcome but an abort; wall clock; exactly 30 s is allowed) is refused with
`{ outcome: 'too-soon', retryAt }` and makes no request. Answers: `newer`, `current`, `failed` (any failure,
including a timeout or an abort), `too-soon`, `unavailable` (no check address, or after quit). A result found
while automatic checks are off stays in `available` until the next check or a restart. Turning the setting on
still checks at once; the 30-second gap binds Check now only.

## Where it shows

- **Settings -> About**: `Goldfinch <version>` always, showing the running version whenever it is well-formed (prerelease and build suffix included, e.g. `0.19.15-rc.2`; `Goldfinch` alone if it is missing or malformed); when a newer release is known, `Version <x> is available.`
  and, when this machine has a direct installer, a **Download now** button with a hint line (see *Download now*),
  plus a **View release notes** button (which opens the release page through the no-argument channel above).
  With no direct installer for the machine the hint reads "Download the installer for your system from the
  release page, then run it to update." and there is no download button.
- **Settings -> About, Check now**: below the notice, a **Check now** button, a result line for the answer
  this page received to its own press (`Checking…`, `Found a newer version — see above.`, `You're up to date.`,
  `Couldn't check — try again later.`, `Checked moments ago — try again in a few seconds.`, or
  `Checking isn't available in this build.` with the button disabled), and a **Last checked** line
  (`Last checked at <time>` today, `Last checked <date> at <time>` otherwise, `Not checked yet` before any
  check; the clock time is not refreshed on a timer, only when state arrives). A failed check also sets it:
  it is when Goldfinch last asked. The result line is not a live region.
- **The kebab menu**: an `Update available — <x>` item at the top, present only while a newer release is
  known.
- **The kebab button**: while a newer release is known, a small accent dot sits on the corner of the ⋮ button
  in every window, its tooltip reads `More — update available`, and it is described to assistive technology
  as `Update available` (its name stays `More`). It clears whenever the notice clears, including when
  automatic checks are turned off.
- Both are drawn from one pure model (`src/shared/update-notice-model.js`) over main's state, never from
  anything the page or chrome fetched. The behavior spec is `tests/behavior/update-notice.md`; its release
  endpoint stand-in is `tests/behavior/fixtures/update-check/server.cjs`.

## Download now

Settings -> About, when a newer release is known and this machine has a direct installer. One no-argument
channel (`internal-update-download`, internal pages only) makes the main process start **one ordinary
download** of an address it builds itself: `https://github.com/msieurthenardier/goldfinch/releases/download/v<version>/<installer>`,
from the constant repository slug, the validated version and a fixed installer name - never from the check's
response, the release address or the developer override.

| This machine | Installer |
|---|---|
| Windows | `Goldfinch-Setup-<v>.exe` |
| macOS, Apple silicon | `Goldfinch-<v>-arm64.dmg` |
| Linux x64, running from an AppImage | `Goldfinch-<v>.AppImage` |
| Linux x64, otherwise | `goldfinch_<v>_amd64.deb` |
| anything else (an Intel Mac, Linux on another architecture) | none: only the release page is offered |

Emulation is not seen through: an x64 build under Rosetta reports an Intel Mac and gets no button, and
Windows on ARM gets the x64 installer.

- **It is an ordinary download**: through the browser's own default session (which holds no site cookies), into
  the downloads folder, under the name Chromium derives (normally the asset's own name), shown in the
  toolbar indicator and on `goldfinch://downloads`. No native dialog is raised. Because the record has no
  identity (jar), the downloads page offers no Retry for it - press **Download now** again. A second press
  while this download is still in progress starts nothing. "This download" is a record at exactly that
  address, or one with no identity whose saved file name is the expected installer name (also with the
  ` (n)` suffix added before the extension), because GitHub redirects the request and the stored address
  is probably the redirect target. The operator saw a real download from this button on Windows on a release
  candidate (`v0.19.15-rc.3`, 2026-11-17; Flight 3 flight log, leg 11). It has not been seen on macOS or Linux,
  and the walk record does not say what address the finished record held.
- **The app never opens, runs or verifies the file.** Opening it from Downloads goes through the existing
  single open function, and the operating system then asks before running it. To check the file, use the
  digest and attestation commands in the README.
- **A developer build still builds the github.com address** (the override only moves the check). The
  behavior spec runs with a dead proxy for exactly that reason.
- A failure to connect leaves an `interrupted` record (shown as Failed) and no file in the downloads folder.

## Turning it off

The **Check for new versions** checkbox in Settings -> About sets it.

Setting `updateCheckEnabled` (default `true`, changeable over the settings bridge). Switching it off
clears the state, aborts a request in flight and stops the schedule; switching it on checks at once.

## Developer variables (unpackaged builds only)

- `GOLDFINCH_UPDATE_CHECK_URL` — an `http://127.0.0.1:<port>/…` or `http://localhost:<port>/…` address
  to check instead of GitHub (first check after 1 second). A packaged build ignores it, and an
  unpackaged build without a loopback value makes **no request at all**.
- `GOLDFINCH_UPDATE_TRACE=1` — prints `[update-check] outcome=<code>`, one of `newer`, `current`,
  `disabled`, `http-<status>`, `redirect`, `too-large`, `bad-json`, `bad-tag`, `network`, `aborted`,
  `timeout`. (Measured: a `407` answered by a non-proxy origin surfaces as `network`, because Chromium
  treats an unexpected proxy-auth answer as a transport failure.)

## Implementation reference (moved from CLAUDE.md)

The *Update check* section of CLAUDE.md carried this text before Mission 27 Flight 2; it is kept here verbatim (split at its bold markers). Where it repeats a section above, the section above is the shorter statement; nothing was dropped.

Daily check that never downloads automatically (Mission 23 F3; `docs/updates.md`); the operator can ask for the installer (leg `update-download`, below). **Module split**: pure `update-version.js` (`parseStableTag`, `isNewer`, `releaseUrlFor`, `readLatestTag`; drift-guarded against `package.json` and the release workflow's semver rule), Electron-free injected `createUpdateChecker` (+ `decideUpdateCheck`), a registrar. **Only `tag_name` is believed, and only as strict stable semver**; the release address is app-built, nothing from the body is shown or opened. The request is one `net.fetch` with `credentials:'omit'`, `redirect:'error'`, `cache:'no-store'`, fixed `User-Agent: Goldfinch-update-check` (all measured honoured on Electron 45.3.3), 15 s limit, 512 KiB streamed cap. **Constructed at `main.js` top level, started from `app-lifecycle.js`'s ready chain** (`startUpdateCheck`, after the settings store loads), stopped in `before-quit`. **The dev override `GOLDFINCH_UPDATE_CHECK_URL` is unpackaged-and-loopback-only**; unpackaged without it the checker is inert and never fetches. **State source of truth is main** (`getState()`); rebuilt on setting change (`updateCheckEnabled` -> `applyUpdateCheckEnabled`) and on each check outcome, pushed via `broadcastToChromeAndInternal('update-state-changed')`; a failure never changes it, so it can be stale until the next success (by design). **Open channels ignore every argument** and route to the SENDER's window through `queueChromeSend` (`false` for no release / paused chrome); neither calls the reveal gate. A 401/403/redirect/network failure is silent. **Where it shows (leg `update-notice`)**: ONE pure model, `src/shared/update-notice-model.js` (`updateNoticeModel(state)`; re-validates `available` through `parseStableTag('v' + …)` and needs `releaseUrl`, so no unexpected text reaches either surface; the version line shows the RUNNING version whenever `isWellFormedVersion` accepts it — prerelease and build suffix included — and `Goldfinch` alone otherwise), feeds Settings -> About (`createAboutController` in `src/renderer/pages/settings-about-controller.js`, extracted from `settings.js` in sortie 09 with injected deps `{ document, window, bridge, updateNoticeModel, downloadResultHint, checkNowView, now?, format? }` and no import of its own — own flat route on the settings host, `eslint.config.mjs` module-list entry, unit-tested against a fake DOM in `settings-about-controller.test.js`; a missing bridge or core element is a no-op; patched in place; routes for the model AND `update-version.js` on the settings host) and a kebab item that exists only while a newer release is known. 

**Frozen ids** (behavior spec): `about-version`, `about-update-status`, `about-update-open`, `update-check-enabled`, `update-check-note`, kebab item `update`; Check now adds `about-check-now`, `about-check-result` (no `role`, no `aria-live`, hidden until a press), `about-last-checked`, and the kebab button's `kebab-update-note`. 

**Kebab state lives in `overlay-menus.js`** (`setKebabUpdateState` / `resetKebabUpdateState`, fed by `createChromePageActions`' boot wiring: subscribe, then one read that a later push beats); `buildKebabModel()` stays parameterless and `renderer.js` gains no line (it is at its budget). The kebab item's appearance and click are `[by-eye]` (the sheet is unobservable), walked in the acceptance leg; a keyboard open lands on the update row while a notice exists (accepted). The fixture is `tests/behavior/fixtures/update-check/server.cjs`. 

**Check now (leg `check-now-main-side`)**: `checkNow()` on the checker answers `{ outcome: 'newer'|'current'|'failed'|'too-soon'|'unavailable', retryAt? }` through the SAME request path (`runCheck()` now returns its outcome promise, stored on the in-flight record before the first `await`; a call while one runs — timer-started included — joins it; the on/off test moved to its two callers, so it works with automatic checks off and never touches the daily timer); a press within `MIN_CHECK_GAP_MS` (30 s) of the last completed (non-aborted) check is `too-soon`. State gains `lastCheck` (`{ at, outcome }`, in memory) and `canCheck` (`!inert && !stopped`); **every completed check emits once, so a push no longer implies `available` changed**. Channel `internal-update-check-now` (`internal`, no arguments, no reveal gate: no secret, at most one request per 30 s), bridge `updateCheckNow()` (internal preload only). 

**Download now (leg `update-download`)**: state gains `downloadName`, COMPUTED in `getState()` from `available` and injected `platform`/`arch`/`appImage` (`installerNameFor` in `update-version.js`: win32 -> `Goldfinch-Setup-<v>.exe`, darwin+arm64 -> `-arm64.dmg`, linux+x64 -> `.AppImage` when `APPIMAGE` is set else `_amd64.deb`, else `null` = no button; drift-guarded against the README's five names). `internal-update-download` (`internal` class, no arguments, no reveal gate: one fixed app-chosen file) builds the address with `installerUrlFor(name, version)` — constant slug + re-validated version + fixed name, **never `releaseUrl`, a response or `GOLDFINCH_UPDATE_CHECK_URL`** (an unpackaged dev build still builds a github.com address: the dead proxy in the smoke recipe is the only fence) — and starts it through the injected `startUpdateDownload(url)` wired in `main.js` to `session.defaultSession.downloadURL` (the one `.downloadURL(` outside `register-download-ipc.js`, whose source-scan pin is untouched). The default session carries the `will-download` handler (the internal session deliberately has none, so a Settings tab's own contents are never used); the record has no partition and no Retry (the existing note reads oddly for it). 

"In progress" = a record with no end time and state `progressing` that is EITHER at exactly the built address OR has no partition (app-started, browser's own session) and a saved file name equal to the expected installer name or that name with `uniquePath`'s ` (n)` suffix before the extension (a GitHub asset request redirects and Chromium reports the LAST address, so the stored `url` probably differs from the built one; a real redirecting download has NOT been observed — the operator's next candidate is the first) (an `interrupted` record with no end time — what a download that cannot connect leaves — does NOT block), or a 10 s start latch until a matching record started after the click appears; the real two-click path is unit-tested only. The file name is Chromium's (not forced). The app never verifies, opens or runs the file. Ids `about-update-download` / `about-update-hint`; the pure model also owns the hint strings (`downloadResultHint`). 

**Check now row and kebab dot (sortie 09 leg `about-controller-and-dot`)**: the pure `checkNowView(state, pressing, lastAnswer, now, fmt)` (beside `updateNoticeModel`, which is unchanged) returns the button's disabled state (pressing, or `canCheck !== true`), the result line (`Checking…` / `Found a newer version — see above.` only while the validated `available` is a stable version / `You're up to date.` / `Couldn't check — try again later.` / `Checked moments ago — try again in a few seconds.` / `Checking isn't available in this build.`) and `Last checked at <time>` (today, local calendar day) or `Last checked <date> at <time>` / `Not checked yet`; the controller holds an in-flight flag (never two concurrent calls from one page), ignores `retryAt`, and re-renders Last checked from every push. 

**The kebab dot lives in `overlay-menus.js`** (`applyKebabDot(window, state)`, called from the two `createChromePageActions` closures only — push and boot read — never from `setKebabUpdateState`; `renderer.js` is at its budget and stays byte-identical): class `update-waiting` on `#kebab`, `title` `More — update available`, `aria-describedby` -> `#kebab-update-note` (a `.sr-only` SIBLING span, never a child, so the button's name and text are unchanged), `aria-label` stays `More`; the dot is `#kebab.update-waiting::after` in `styles.css` (class-qualified, `position: relative` + an absolute `var(--accent)` circle, no outline rule so `toolbar-focus-ring-pin.test.js` stays green; the button stays 32 x 32). It clears whenever the notice clears, including when automatic checks are turned off.
