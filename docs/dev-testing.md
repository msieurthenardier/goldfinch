# Dev testing — launch states, keys, and driving the running app

Operational recipes for live verification (human or agent): how to launch the app in each
state, capture automation keys, attach a consumer, and run the a11y audit. The full MCP
consumer contract (endpoint, auth model, tool reference, refusal semantics) lives in
`mcp-automation.md` — this page is the "what do I actually type" companion.

## Launch states

| Command | Profile | Automation surface | Keys |
| --- | --- | --- | --- |
| `npm start` | production `userData` | binds only on the `automationEnabled` toggle on the Automation page (human-only) | Automation page (⋯ menu → Automation) → Keys |
| `npm run dev:automation` | dev (`…/goldfinch-dev`, isolated) | force-bound (`--automation-dev`, `!app.isPackaged`-gated) | none minted — every request is rejected unless a previously minted dev key is supplied; admin-tier ops refused without an admin key |
| `GOLDFINCH_AUTOMATION_ADMIN=1 GOLDFINCH_AUTOMATION_DEV_MINT=1 npm run dev:automation` | dev | force-bound | jar + admin keys minted at startup, printed once — **replaces** the prior jar/admin hash, so any config or env var still holding an older key starts 401ing |

The last row is the **canonical dev/test launch** — always use it unless you specifically
want a keyless run. It is dev-only and profile-isolated; there is no downside to minting a
*first* key. But minting is rotation, not addition (one hash per jar, one admin hash — see
`mcp-automation.md`'s rotation warning), so if you already have a working key stored in a
client config, prefer relaunching without `DEV_MINT` (row above) over re-minting.

**Single instance per profile.** Goldfinch takes Electron's single-instance lock keyed on
`userData`, so a second `node scripts/dev-launch.mjs <https URL>` (or `npm run dev:automation`)
on the SAME dev profile does not start a second app: it hands its `http(s)` URL args to the
running instance (which opens them as tabs in the default jar and raises the window) and
exits 0 — the loser mints no `DEV_MINT` key and touches no store. Relaunch recipes (stop then
start) must therefore wait for the OLD PID to be fully gone before relaunching, or the new
launch hands off to the dying instance and exits.

`scripts/dev-launch.mjs` (behind `npm run dev:automation`) also decides the ozone platform:
it passes `--ozone-platform=wayland` when a Wayland socket is reachable (X11 under WSLg
swallows the first cross-window click-to-activate; decision logic in
`src/main/ozone-platform.js` — it lives in the launcher because Electron resolves ozone
before `main.js` runs). A caller-provided `--ozone-platform*` flag wins; non-WSLg X
desktops are untouched.

## Key capture

Startup prints exactly one parseable stdout line:

```
AUTOMATION_DEV_MINT {"key":"<jarKey>","adminKey":"<adminKey|null>"}
```

- `key` — a fresh key for the resolved **default jar**; `null` (with a parseable stderr
  notice) when the default is Burner.
- `adminKey` — minted only when `GOLDFINCH_AUTOMATION_ADMIN=1`; otherwise `null`.
- Only key *hashes* persist — the plaintext on this line is shown once and never
  re-derivable. Every mint is therefore a **new** key: a static `.mcp.json` entry goes
  stale at the next mint, so agents attach via env-var + script (below), not static MCP
  client config (which also can't be re-registered mid-session).
- After any `DEV_MINT` re-mint plus a `.mcp.json` update, a **live MCP client keeps its
  session-start token** — it never re-reads the config mid-session, so a config edit alone
  changes nothing and the client keeps 401ing ("requires re-authorization"). Reconnect the
  server in the client session (`/mcp` in Claude Code) to pick up the new key.

Export what the consumer needs:

```bash
export GOLDFINCH_MCP_ADMIN_KEY=<adminKey>   # admin/chrome work (a11y chrome sweep, enumerateWindows, getChromeTarget)
export GOLDFINCH_MCP_KEY=<jarKey>           # jar-scoped guest work
```

Every `GOLDFINCH_*` variable read by `src/`/`scripts/` has a placeholder entry in
`.env.example` at the repo root — copy it to `.env` (gitignored) and fill in real values as a
starting point.

## Attaching a consumer

Attach model: the app is launched out-of-band; the script connects to the already-running
loopback server (default `http://127.0.0.1:49707/mcp`) — it never spawns the app.

- **`scripts/lib/mcp-client.mjs` → `connectAutomation()`** — the reusable seam; reads
  `GOLDFINCH_MCP_ADMIN_KEY` (preferred) / `GOLDFINCH_MCP_KEY` from env and attaches the
  `Authorization: Bearer` header. Exemplar consumer: `scripts/a11y-audit.mjs`.
- **`scripts/mcp-example-client.mjs`** — runnable end-to-end reference (connect → list
  tools → open tab → navigate → screenshot → read DOM).
- **Raw `curl`** — fine for a one-shot poke, but the Streamable-HTTP handshake
  (initialize → `mcp-session-id` header on every subsequent call,
  `Accept: application/json, text/event-stream`) makes the lib the right choice for
  anything multi-step.

Tiers: a jar key drives only its own jar's tabs; the admin key adds chrome/window
targeting and the app-level tools. Admin-tier scope and the still-refused-even-for-admin
list: `mcp-automation.md` → *Dogfooding / dev key acquisition* and *Tool reference*.

## Packaged build on a dev host

A packaged build (`npm run pack` -> `dist/linux-unpacked/goldfinch`) is run only against a scratch profile.
Measured recipe (flight 03):

- **Redirect BOTH `HOME` and `XDG_CONFIG_HOME`** to scratch directories, and refuse to start unless both are
  set. The profile lands in `$XDG_CONFIG_HOME/goldfinch` (a dev launch uses `goldfinch-dev`); `XDG_CONFIG_HOME`
  alone is honoured, `HOME` is belt and braces. A launch without them opens the operator's real profile.
- Switches: `--no-sandbox` (the unpacked build has no setuid sandbox helper), `--ozone-platform=wayland` when
  `src/main/ozone-platform.js` `decideOzonePlatform` says so (plus its `WAYLAND_DISPLAY`), and
  `--proxy-server=http://127.0.0.1:9` so a restored outside tab cannot reach a real host (loopback bypasses it).
- **Driving it over MCP** (jar and admin tier work; packaged binds on the persisted setting only,
  `GOLDFINCH_MCP_PORT` is ignored): (1) in a dev launch under the same kind of scratch dirs, with
  `GOLDFINCH_AUTOMATION_ADMIN=1 GOLDFINCH_AUTOMATION_DEV_MINT=1`, capture the `AUTOMATION_DEV_MINT` line, stop it;
  (2) copy `<dev xdg>/goldfinch-dev/app.db` **with `app.db-wal` and `app.db-shm`** to `<packaged xdg>/goldfinch/`;
  (3) in the copy, set the `settings` document's `automationEnabled: true` and `automationPort: <free port>`
  (`node:sqlite`, then `pragma wal_checkpoint(truncate)`); (4) launch the packaged build with
  `GOLDFINCH_AUTOMATION_ADMIN=1` for the admin tier and `connectAutomation({ port, key })`.
- **Launch switches** (flight 03 leg `launch-switches`; lists in `docs/RELEASING.md` *Launch switches*): a packaged
  build strips or refuses the switches that turn off its protections, so a packaged launch with
  `--remote-debugging-port`, `--ignore-certificate-errors` and the like does NOT behave as a dev launch does. A
  refused launch exits 64 before the lock, a store or a window; `--no-sandbox` and `--proxy-server` are honoured.
  Observe a switch's effect from outside the app (the port answering, a fixture receiving a request), against
  an unpackaged dev launch as the positive control. To compare "no store, no lock", run a copy of the build whose
  `main.js` exits at its first statement once and list the scratch `HOME` and `XDG_CONFIG_HOME` after it.
  A mapped `.test` host behind the dead proxy needs `--proxy-bypass-list=<that host>` to reach a loopback fixture.
- A second launch with a URL hands it to the first instance and exits; the Shields restart-to-apply relaunch
  keeps the same keys working. Stop by recorded pid; leave no process or port.

## Opening a local PDF (OS intake)

Mission 26 Flight 2. A `.pdf` the OS hands a RUNNING Goldfinch opens in its own tab (a fresh burner, the viewer on the
`goldfinch-file:` scheme; spec `tests/behavior/local-pdf.md`). In dev the OS is stood in for by a second launch:

1. Generate fixtures outside the repo: `node tests/behavior/fixtures/local-pdf/make-fixtures.mjs <scratch>/fx`
   (`real.pdf`, `with space.pdf`, `naïve-ü.pdf`, `fake.pdf`, `report.txt`, `folder.pdf/`, `link.pdf`, `dangling.pdf`).
2. Launch the first instance in the isolated profile (scratch `HOME` / `XDG_CONFIG_HOME` / `XDG_DATA_HOME` and a scratch
   `user-dirs.dirs` for the downloads folder) with `GOLDFINCH_AUTOMATION_ADMIN=1 GOLDFINCH_AUTOMATION_DEV_MINT=1`.
3. Hand it a file with the SAME environment: `node scripts/dev-launch.mjs <absolute path>` (more than one path in one
   call opens one tab each, all but the last in the background). It arrives as `second-instance` argv and exits at once;
   a path given on the FIRST launch is the cold-argv case. Paths must be absolute (the dev argv carries `.`); a relative
   path, a directory, a dangling link, a non-`.pdf` name and a `.pdf`-named non-PDF (checked by its first five bytes)
   are refused with no tab and no message.
4. Read the tab with `enumerateTabs` (`url` is the PATH, `jarId` a `burner-…` id, `security` `none`); the token address
   is only visible to an admin `evaluate` of `location.href` in the PDF tab. Enter on the unchanged path is driven by
   `pressKey` on the chrome wcId after focusing `#address`; a changed value there is the positive control.
5. **Never use the registered MCP servers**; leave no process (`appQuit` through a chrome `evaluate`, then stop only the
   pids you started). The viewer's Save click is `[by-eye]`.
6. **Dropping a PDF onto the tab strip / toolbar cannot be driven here.** WSLg completes no cross-application drag (a
   Linux and a Windows Chrome control failed the same way; Leg 1 of the flight), so a real OS drop is verified only on
   Windows (the flight's HAT). What IS checkable live: a chrome `evaluate` that dispatches a synthetic `dragover` + `drop`
   with a script-built `File` onto `#tabs` opens nothing (a script-built `File` has no path, so this proves only the
   empty-path refusal, not that the listener ran); the real-path handling is unit-tested with an injected
   `getPathForFile` and a real gate.

## Web-compat triage

A site "doesn't work in Goldfinch" (blank embed, "browser isn't supported", login loop).
Work this order; do not skip to a UA/engine theory.

1. **Reproduce** in a signed-in dev profile (`npm run dev:automation`) on the branch build.
2. **Pause Shields on the site.** If that fixes it, bisect by toggling each strategy one
   at a time: block, strip, isolate (restart-to-apply; use Restart now), farble.
3. **Capture the failing subframe's evidence**: Cookie sent, Set-Cookie received,
   content-type, status, plus console output. The `--enable-logging` launch log's
   CONSOLE lines include subframes; admin MCP `evaluate` reaches only the top frame.
4. **Only then** consider UA, fingerprint or engine causes.

**Rule:** a fix claiming to resolve a user-visible symptom needs a before/after check on
the real failing site before the squawk/flight closes.

Case: sortie 02 (claude.ai artifacts). Squawk 0119 shipped a UA fix for the "isn't
supported" page; the real cause was Shields cookie isolation, visible at step 2.

## Internal-page dev loop

Two facts that bite every iteration on internal `goldfinch://` page code (e.g.
`src/renderer/pages/vault.js`):

- **Plain reload serves stale modules.** After editing an internal page's JS/CSS, both
  `location.reload()` and the chrome Reload button re-serve the old module from the
  renderer's memory cache (transferSize 0). **Close the tab and reopen it** — a fresh
  renderer process refetches from disk. No app relaunch is needed for page-side changes.
- **`openTab` refuses `goldfinch://` URLs by design** — the automation route passes no
  trusted flag, so it returns `null` (a normal result, not an error; mechanism in
  `mcp-automation.md`). To (re)open an internal page from automation, drive the chrome
  target instead: `evaluate` the dogfooding seam on the chrome wcId (`getChromeTarget`,
  admin tier) — `createTab('goldfinch://vault', null, { trusted: true })`, the same idiom
  the chrome itself uses to open `goldfinch://settings` (or `goldfinch://automation`).

## Making the vault fill icon appear under automation

The fill icon (`[data-goldfinch-vault-lock]`) is injected on `focusin` of a login / card /
identity field, and **no `focusin` fires unless the guest holds OS focus** — an MCP `click` alone
leaves the focus with the chrome view, so the icon never appears and a positive case cannot run.
Recipe (admin key; vault set up, locked or unlocked — a raised unlock sheet counts as "the sheet
rose"; never type a master password):

1. `openTab` on the page with an explicit persistent `jarId` (the dev profile restores earlier
   tabs; take the wcId from the return value). The icon exists only for a persistent jar.
2. On the chrome target (`getChromeTarget`) `evaluate` `window.goldfinch.focusActiveGuest()`
   (the chrome's own guest-focus call). If the page needs the preload's IPC object (the
   `vault-gesture-trust` fixture does; on Electron 45.3.2 the known probe does not obtain it, so the
   spec records the reach and the page-sent steps read NOT EXERCISED), also `window.goldfinch.rescanMedia({ wcId })` once.
3. MCP `click` on the field, then `evaluate` `document.hasFocus()` on the tab as the **positive
   control** — it must be `true`. After any tab switch or sheet close, repeat step 2 first.
4. Read the icon's box with `getBoundingClientRect()` (viewport CSS pixels) and click its centre.
   At zoom `z` the **driver coordinates are the CSS coordinates times `z`** (main sees
   `clientX x zoomFactor`; measured identical at 1, 1.5 and 0.67). Zoom is per origin and
   persists across tabs: reset it (`setZoom` factor 1) before computing coordinates after a
   zoom-chord run.

**An automation click does NOT raise the picker** (Mission 23 Flight 2 `automation-input`): main
ignores input automation injects into a tab when it feeds the click witness, at every tier, so
the click above ends in `[vault-gesture] refused reason=no-real-input` and `sheetVisible` stays
`false` - that refusal is the unattended result. The accept path (a real click raises the
sheet, exactly one `[vault-gesture] accepted`) needs a physical click and is `[by-eye]`. Use
this recipe to make the icon appear and to read its box, not to open the picker.

The icon is removed when the field loses focus but its listeners stay on the kept element;
`GOLDFINCH_IPC_TRACE=1` prints the gesture decisions (`[vault-gesture] accepted` / `refused
reason=...`, `[vault-icon-menu] ...`, `[vault-gesture] context-refused reason=...`; decisions
only). A right-button click on the icon opens a **native menu nothing can dismiss** — restart the
app after that check. Fixture: `tests/behavior/fixtures/page-containment-probe/pages/gesture.html`
(`node tests/behavior/fixtures/page-containment-probe/server.cjs 8231`).

## a11y audit (`npm run a11y`)

axe-core audit (`scripts/a11y-audit.mjs`) against the RUNNING app over the MCP surface
(zero CDP). Verify-only — NOT part of headless CI (needs the live GUI).

- **Attach**: canonical admin launch (above), then `export GOLDFINCH_MCP_ADMIN_KEY=<adminKey>`
  (chrome mode) or `GOLDFINCH_MCP_KEY=<jarKey>` + `--target=<url-substring>` (guest mode).
- **Coverage**: the chrome states only. The menu-overlay SHEET states are **skipped by
  ruling** (squawk 0045) — `evaluate`/`injectScript` are refused on any sheet wcId,
  unconditionally, at every tier (`src/main/automation/resolve.js`'s `isSheetContents`
  guard; see *MCP automation* → "READABLE BUT NOT SCRIPTABLE since M15 F3"), so axe can
  never be injected into a sheet state. `scripts/a11y-audit.mjs`'s `SHEET_STATES` array
  stays as the record of what is not covered; the script prints a notice listing the
  skipped labels and runs the chrome states to completion instead of treating the
  refusal as an apparatus failure.
- **Chrome states audited, in order**: `base-chrome`, `media-panel`, `privacy-panel`,
  `lightbox`, `devtools-button`, `downloads-button`, `load-failure`, `cert-blocked`
  (opt-in, see below), `crashed`, `hung`. The last two (Mission 20 F3 Leg 2/4) stamp a
  synthetic crash/hang record on the active tab via the `showCrashPanelForAudit()` /
  `showHangNoticeForAudit()` evaluate-seam hooks — no real process signal needed — and
  audit the load-failure panel's crash branch and the `#hang-notice` bar respectively.
- **Restart-to-apply states (`--restart-states`, sortie 02 leg 2)**: opt-in, runs LAST. With
  isolation in force (`shieldsIsolationState().isolateEffective === true`; otherwise skipped with a
  message) it sets `isolate:false`, opens the privacy panel and audits
  `privacy-panel-restart-pending`, then activates `#shields-restart` once and audits
  `privacy-panel-restart-confirm` (the script never performs the second, relaunching activation).
  A `finally` restores `isolate:true` and closes the panel. The default sweep is unchanged.
  Invocation: `npm run a11y -- --restart-states` (add `--tags=wcag2a,wcag2aa,wcag21a,wcag21aa`
  for the conformance-only view).
- **Gate**: violations are diffed against the curated `ACCEPTED` allowlist baked into the
  script — only NEW `(rule id, node-selector)` findings fail. Tag convention:
  `--tags=wcag2a,wcag2aa,wcag21a,wcag21aa` (axe's full default set adds non-conformance
  advisories like `region`, the documented app-shell exception); `nested-interactive` is
  always disabled (the tab/close-button pattern is accepted APG).
- **Fixture**: serve `tests/behavior/fixtures/a11y-media/` via `python3 -m http.server` at
  `http://127.0.0.1:8000/`.
- **`cert-blocked` state (`--tls-url=<https url>`, Mission 20 F2 L4, DD15)**: opt-in — needs
  a SECOND process, a TLS fixture the app was launched **WITHOUT**
  `--insecure-tls-fixtures` against, e.g.:
  ```
  node tests/behavior/fixtures/web-compat/serve-tls.mjs --port <T>
  npm run a11y -- --tls-url=https://127.0.0.1:<T>/
  ```
  This audits the load-failure panel's MORE SPECIFIC cert-blocked classification
  (`#load-failure-view-cert`/`-advanced` included) right after the generic
  `load-failure` state. Absent `--tls-url=`, the audit prints a skip notice and exits
  on the chrome states' own result — never an apparatus failure for simply omitting it.
- **Exclusions**: `goldfinch://settings` and `goldfinch://automation` can be audited via
  `--target=goldfinch://settings` / `--target=goldfinch://automation` only under the ADMIN key (admin `evaluate` reaches internal guests; a jar key never sees the
  internal session); the find overlay is not audited here (its
  a11y rests on the verbatim attribute carry-over + HAT keyboard pass).
- **Exit codes** (squawk 0031): `0` clean (no new violations), `1` NEW violations found,
  `2` apparatus/setup failure (couldn't attach, target not found, missing key, etc. — the
  audit did not run to completion) — distinct from `1` so a caller can tell "not run" from
  "red".

## Debug flags

### `GOLDFINCH_VAULT_TRACE`

Opt-in trace of the vault capture → hold → unlock → finalize lifecycle
(`src/main/register-browser-ipc.js`). That sequence spans three processes, so a failure
anywhere in it otherwise presents to the operator as "no prompt appeared" with nothing to go
on. OFF by default and therefore silent in every normal run.

```bash
GOLDFINCH_VAULT_TRACE=1 npm run dev:automation
```

Logs each step (tagged `[vault-capture]`) to the main process's console via `logger.info`.
What it prints is bounded **by construction** to non-secrets — the opaque main-minted
`captureId`, the tab's `wcId`, the disposition mode, and the finalize outcome — **never** a
password, a username, or an origin.

### `GOLDFINCH_IPC_TRACE`

Opt-in trace of IPC-gate refusals (`src/main/ipc-gate.js`, Mission 23 Flight 1). OFF by default.

```bash
GOLDFINCH_IPC_TRACE=1 npm run dev:automation
```

Prints ONE line per refused call to the main process's console:
`[ipc-gate] refused channel=<channel> required=<class> sender=<kind>` — the class the channel
requires (`chrome`, `owning-chrome`, `tab-guest`, `sheet`, `find`, `save-prompt`, …) and the
sender KIND (`chrome` / `tab` / `overlay` / `other`). Never an argument, URL or title. A refused
**invoke** additionally makes Electron print its own `Error occurred in handler for '<channel>'`
block (channel name and source path, no arguments) whether or not the trace is on; that is not a
trace line.

The same switch also prints the vault fill-icon decisions (`src/main/vault/gesture-witness.js`,
leg `vault-fill-trust`): one line per gesture message — `[vault-gesture] accepted`,
`[vault-gesture] refused reason=<origin|no-real-input|bad-box|outside-box|rate>`,
`[vault-icon-menu] accepted|refused reason=...` — and one per refused picker context at the three
chrome-facing vault channels, `[vault-gesture] context-refused reason=<missing|stale|origin>`. A
decision only: no URL, title, coordinate or item data. Recipe: *Making the vault fill icon appear
under automation*.

`GOLDFINCH_IPC_TRACE=1` also prints the vault power-lock listener's lines (leg `vault-lifecycle`):
`[vault-power-lock] registered events=6` once after `app.ready`, then `[vault-power-lock] event=<name>
lock` (or `deferred=key-surfacing`) when a power event reaches an unlocked vault. `suspend` cannot be
raised on WSL; Linux has no screen-lock event.

### `GOLDFINCH_DOWNLOAD_TRACE`

Opt-in trace of the download policy (`src/main/pdf-open-policy.js`, wired in `register-download-ipc.js`; Mission 26 F1 leg `pdf-links-open`). OFF by default; dev diagnostics only.

```bash
GOLDFINCH_DOWNLOAD_TRACE=1 npm run dev:automation
```

Prints ONE stdout line per download: `[download] decision=<save|block|divert> reason=<code>` (reasons: `pending-media`, `not-web-guest`, `gesture-unknown`, `no-click-page`, `no-click-opened-tab`, `no-click-unmarked-load`, `left-as-download`, `not-http`, `not-pdf`, `already-showing`, `cross-origin-frame`, `loop-guard`, `pdf-link`). Never a URL, file name or argument. A blocked download is otherwise silent by operator ruling, so this line is the only observable of a block (behavior spec `web-compat-pdf` step 9).

### `GOLDFINCH_UNLOAD_TRACE`

Opt-in trace of the unload guard (`src/main/unload-guard.js`; Mission 27 F1 leg `will-prevent-unload`). OFF by default; dev diagnostics only.

```bash
GOLDFINCH_UNLOAD_TRACE=1 npm run dev:automation
```

Prints ONE stdout line per `will-prevent-unload` decision: `[unload-guard] decision=<proceed-automation|proceed-bypass|asked|busy|none>`, and for `asked` a second-stage `outcome=<leave|stay|timeout|aborted>` when the dialog settles. Never a URL, host or title. `none` is a navigation nobody noted (a page's own `location.href`): it stays cancelled. A live run with the operator's verb raises a REAL native Leave/Stay dialog for up to 60 s (behavior spec `beforeunload-navigation`).

### `GOLDFINCH_FOCUS_TRACE`

Opt-in trace of the main-side keyboard reclaim (`src/main/reclaim-chrome-focus.js`, sortie 11 leg
`hat-and-alignment`). OFF by default; dev diagnostics only.

```bash
GOLDFINCH_FOCUS_TRACE=1 npm run dev:automation
```

Prints ONE stderr line per decision on a taken-over (load-failed or crashed) active tab:
`[focus-reclaim] trigger=<did-fail-load|crash|did-navigate|guest-focus|sheet-hidden> decision=<reclaimed|refused> reason=<was-nobody|was-tab|held-by-chrome|held-by-sheet|held-by-find|held-by-save-prompt|window-not-focused|chrome-gone|error>`.
Silent for a tab that is not the active tab or not taken over. Never a URL, title or page content. Use it
with a real keyboard: a failed typed navigation whose Tab does nothing prints which trigger fired and why.

### `GOLDFINCH_REVEAL_GATE_TRACE`

Opt-in trace of the reveal gate's decisions (`src/main/reveal-gate.js`, Mission 23 Flight 2, leg
`admin-reach`). OFF by default.

```bash
GOLDFINCH_REVEAL_GATE_TRACE=1 GOLDFINCH_AUTOMATION_DEV_MINT=1 GOLDFINCH_AUTOMATION_ADMIN=1 npm run dev:automation
```

Prints ONE line per decision **other than** `not-applicable`:
`[reveal-gate] channel=<channel> decision=<decision> reason=<admin-attached|touched>` where the
decision is `confirmed`, `denied`, `timeout`, `busy`, `gone` or `refused-frame` and the reason says
which condition applied (an admin session made a request in the last ten minutes / script was evaluated in the calling
document). Never an item name, cookie name, path, id or value.

What it means for a live run: while an admin client is active (a request in the last ten minutes), a gated bridge call
(`vaultReveal`, `vaultTotpCode`, `jarsCookiesValue`, `vaultExport*`, `automationJarKeyMint`,
`automationAdminKeyMint`) raises a **real native dialog on the operator's screen** that no automation
tier can answer, so it stays pending for up to 60 s and then resolves with the refusal shape
(`{ refused: 'not-confirmed' }` etc. — `docs/mcp-automation.md`). Give the `callTool` request a
timeout above 60 s (`c.callTool(params, undefined, { timeout: 150000 })`; the SDK default is 60 s),
**do not click the dialog** from a script, and make sure none is left open (each aborts itself).
A second gated call on the same window while one dialog is up resolves `busy` at once. Live specs
that mint, reveal or export through an admin key (`settings-automation`, `vault-copy-item`,
`admin-reach-refusal`) are written around this.

## Crash records and dumps

Mission 20 Flight 3 ("Crash and Hang Resilience") adds a local-only crash
record and Chromium's own minidumps — both live under the profile directory
(the dev profile, `~/.config/goldfinch-dev`, under a dev launch), never
uploaded anywhere.

- **`crash-log.jsonl`** (`userData/crash-log.jsonl`, `src/main/crash-log.js`):
  one JSON line appended per crash/hang-recovery event (a guest crash, a
  kill-and-reload, a chrome-view crash/reload/pause, a popup crash, a
  GPU/utility/other child-process crash). The field set is CLOSED and
  source-scan pinned — exactly `ts`, `kind`, `reason`, `exitCode`, `origin`,
  `jarKind`, `windowId`, `recovery`. **The redaction rule**: `origin` is
  scheme + host + non-default port ONLY — never a path, query, fragment, or
  userinfo (`https://user:pass@host:8443/secret?x=1` → `https://host:8443`);
  a `goldfinch://` internal tab's origin is reconstructed by hand
  (`goldfinch://settings`) since Node's `URL.origin` returns the literal
  string `'null'` for the custom scheme; a BURNER tab's origin is always
  `null`, unconditionally. No title, jar name, cookie, header, referrer, or
  page content ever reaches this file — the writer's input type has none of
  those fields. The file rotates at 200 lines (keeps the newest 100).
- **Minidumps** (`app.getPath('crashDumps')`): Chromium's own crash dumps,
  started via `crashReporter.start({ uploadToServer: false, … })` with **no
  `submitURL` key at all** — there is no upload path to configure, let alone
  disable. `app.getPath('crashDumps')` **is the Crashpad database directory
  itself** on Linux/Windows (confirmed against a live dev profile) — its
  `pending`, `completed`, and `new` subdirectories sit directly under that
  path, never nested under a second `Crashpad/` segment (`~/.config/
  goldfinch-dev/Crashpad/pending/*.dmp`, not `.../Crashpad/Crashpad/
  pending/*.dmp`). A minidump is a memory image of the crashed process and
  **is exactly as sensitive as the rest of the profile directory it lives
  in** (it may contain page content) — treat it accordingly: local-only,
  deleted with the profile, never attach one to a bug report without
  reviewing its contents first. Pruned to the newest 20 dumps (each `.dmp`
  and its `.meta` sibling removed together) across `pending`/`completed`/
  `new` at every `app.ready` (`crash-log.js`'s `pruneDumps`); there is no
  in-app viewer or "clear dumps" control — delete the `crashDumps`
  directory (or the whole profile) to remove them. Pruning is not
  synchronised with Crashpad's own dump writer — a prune racing a live
  write is a theoretical, accepted race, never observed causing corruption.
- **Triggering a crash for testing**: read the target renderer's OS pid from
  the admin census (`enumerateTabs`' `pid` field for a guest, or
  `enumerateWindows`' `chromePid` for a window's chrome), then signal it from
  the shell — `kill -SEGV <pid>` (→ `reason: 'crashed'`, the crash panel /
  chrome reload), `kill -KILL <pid>` (→ `reason: 'killed'`), `kill -STOP
  <pid>` then one `click` op on that tab (→ Chromium's hang monitor fires
  `unresponsive`; a `SIGSTOP`ped renderer's kernel-frozen threads cannot
  service `forcefullyCrashRenderer()`'s IPC, so the hang bar's
  Kill-and-reload row needs a REAL hang — e.g.
  `tests/behavior/fixtures/crash/busy.html`'s busy-loop button — not a
  `SIGSTOP` proxy), `kill -CONT <pid>` to recover a stopped renderer. A
  chrome view recovers in place (reload-and-reconcile, capped at 3 reloads
  per 60 seconds per window, then paused for that window's lifetime — the
  window title says so).

## Test layers

- `npm test` — offline unit suite (`node --test` over `test/unit/**`); pure helpers, no app.
- `tests/behavior/` — behavior specs, driven against the running app over the MCP surface.
- `npm run a11y` — the audit above; live GUI required.
- `npm run lint` / `npm run typecheck` / `npm run format:check` (or `npm run format` to fix) round out the local gate set that CI also runs.

## Writing an ES-module Electron main script

A top-level `await app.whenReady()` in an `.mjs` main script hangs and never resolves, so the script never reaches `ready`. Use `app.whenReady().then(() => { … })` instead, as `scripts/tls-posture-probe.mjs` does. Measured on Electron 45.4.1 (`.then` reaches ready; the top-level await timed out at 20 s); re-check at the next Electron bump.

## Command reference carried over from CLAUDE.md

Verbatim from CLAUDE.md's *Commands* section (Mission 27 Flight 2).

`npm run dev:automation` — canonical dev launch (`scripts/dev-launch.mjs`, WSL/headless friendly); dev-only, profile-isolated. Add `GOLDFINCH_AUTOMATION_ADMIN=1` when admin-tier MCP ops are needed. **Two consumer models, don't conflate**: script harnesses that re-capture the printed key each run add `GOLDFINCH_AUTOMATION_DEV_MINT=1` per launch (prints one parseable `AUTOMATION_DEV_MINT {"key":"<jarKey>","adminKey":"<adminKey>"}` line, both keys shown once) and attach via env-key scripts (`scripts/lib/mcp-client.mjs`); MCP clients holding a standing token in a static config (e.g. a `.mcp.json` entry — a legitimate, documented attach path) mint ONCE, then relaunch WITHOUT `DEV_MINT` — every re-mint **replaces** the stored per-jar/admin key hash, so a stale static config starts 401ing. Launch states, key capture, attach recipes, ozone/WSLg notes, web-compat triage order: `docs/dev-testing.md`; full MCP reference (incl. `.mcp.json` registration): `docs/mcp-automation.md`. **Operator standing preference**: behavior tests and live smokes run in Goldfinch dev mode (`dev:automation` + `GOLDFINCH_AUTOMATION_DEV_MINT=1`, key captured per launch, `connectAutomation()` env-key scripts) — never the registered `goldfinch-dev` MCP server.

`git config blame.ignoreRevsFile .git-blame-ignore-revs` — one-time local setup so `git blame` skips mechanical reformat commits (currently just the Leg 1 Prettier reformat, `339e808`)

`npm run tls-posture` — seconds-long Electron probe of the negotiated TLS key exchange (one `host tls kex http` line per Cloudflare trace endpoint, then `electron=… chrome=…`); exit 0 all ML-KEM hybrid, 1 a classical group, 2 a fetch failed. Needs network; NOT part of `npm test`. See `docs/post-quantum.md`.

`npm run a11y` — axe-core audit (`scripts/a11y-audit.mjs`) against the RUNNING app over the MCP surface (zero CDP). Verify-only — NOT part of headless CI (needs the live GUI). Violations diff against the curated `ACCEPTED` allowlist baked into the script — only NEW `(rule id, node-selector)` findings fail. Run recipe (attach, audited states, gate tags, fixture, exclusions): `docs/dev-testing.md` → *a11y audit*.

`npm run format:check` — `prettier --check .`; the CI gate (`.github/workflows/ci.yml`'s "Format check" step, which runs on every pull request and push to `main`) — fails the build on drift
