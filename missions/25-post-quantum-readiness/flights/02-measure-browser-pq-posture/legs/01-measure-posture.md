# Leg: measure-posture

**Status**: completed
**Flight**: [Measure the Browser's Post-Quantum Posture](../flight.md)

## Objective

Measure, in the running app on Electron 45.4.1 / Chromium 156.0.8078.100, which TLS key exchange the app's web
sessions negotiate and whether certificates are verified against Chrome's Root Store with its constraints. Record the
results with evidence in the flight log, and end at the divert gate. Nothing in the repository changes except this
leg file and the flight log.

## Context

- **Flight DDs:**
  - DD1: Cloudflare trace endpoints, read from a real tab.
  - DD2: the root-store differential, host side first, with the fallback.
  - DD3: in-app dev launch, default jar plus a second jar, `--log-net-log` corroboration, freshness rules.
  - DD7: measurement only; a gap is a stop.
- **Planning probe** (flight log, *Decisions*): a bare Electron `net.fetch` already negotiates `X25519MLKEM768` (group
  4588). The net log does not reveal the root list. This leg measures the app itself.
- **Standing constraints (CLAUDE.md):**
  - Run a dev launch with `GOLDFINCH_AUTOMATION_DEV_MINT=1`, with keys captured per launch, attached through
    `connectAutomation()` env-key scripts (`scripts/lib/mcp-client.mjs`).
  - **Never** use the registered `goldfinch-dev` MCP server or any session `mcp__goldfinch*` tool.
  - **Never** use the operator's real profile. Use a scratch `XDG_CONFIG_HOME` in the session scratchpad.
  - Never launch with `--insecure-tls-fixtures`.
  - Never change or add to any certificate trust store (host, NSS or app).
  - Never press Proceed on a certificate interstitial.
- **Admin attached means the reveal gate applies.** No gated channel is used here: `internal-jars-add` and
  `internal-jars-list` return no secret. Do not call any gated channel. If a native dialog appears anyway, do not
  click it; report it.

## Inputs

- Branch `flight/02-measure-browser-pq-posture` at commit `4485c0e` (the flight plan) or later.
- `node_modules/electron` 45.4.1.
- Network access to `www.cloudflare.com` and `pq.cloudflareresearch.com`, plus public web access for Chrome Root
  Program documentation and candidate sites.

## Outputs

- A `### measure-posture` entry under *Leg Progress* in the flight log, with the results table, the methods, the
  citations and the divert-gate verdict.
- No other tracked change. Evidence (screenshots, net logs, scripts) stays in the session scratchpad and is never
  committed.

## Acceptance Criteria

- [x] **AC0: probe re-run.**
  - Re-run the planning probe (a bare Electron main script with a scratch `userData`, `--no-sandbox`, `net.fetch`
    of both trace endpoints) from the scratchpad.
  - Record its output and whether it needed anything beyond `--no-sandbox`.
- [x] **AC1: rig up.** The dev rig launches on a fresh scratch profile:
  `XDG_CONFIG_HOME=<scratch> GOLDFINCH_AUTOMATION_ADMIN=1 GOLDFINCH_AUTOMATION_DEV_MINT=1 npm run dev:automation -- --log-net-log=<scratch>/netlog.json`.
  - The keys are captured from the `AUTOMATION_DEV_MINT` line.
  - An env-key script attaches, and `enumerateWindows` / `enumerateTabs` answer.
  - **Pin the capture mode.** If the first net log lacks `key_exchange_group` on `SSL_CONNECT`, relaunch with
    `--net-log-capture-mode=Everything`, and record which mode was needed.
- [x] **AC2: second jar.**
  - Create a second container jar through admin `getChromeTarget` + `evaluate` on the chrome:
    `createTab('goldfinch://jars', null, { trusted: true })` (`docs/dev-testing.md` ~148, the same idiom).
  - Then `evaluate` on that internal tab: `goldfinchInternal.jarsAdd({ name: 'pq-probe' })`. `handleAdd`
    (`src/main/jar-registry-ipc.js:37`) needs a non-empty string `name`; `color` is optional. It returns the
    container.
  - Record the new jar id. Confirm it with `goldfinchInternal.jarsList()`.
- [x] **AC3: trace tabs.** Each trace host is opened once per jar per launch. Open:
  1. `https://www.cloudflare.com/cdn-cgi/trace` in the default jar;
  2. `https://pq.cloudflareresearch.com/cdn-cgi/trace` in the default jar;
  3. `https://www.cloudflare.com/cdn-cgi/trace` with `jarId` set to the second jar.

  For each tab, record from `readDom` (the page is plain text, rendered inside `<pre>`; regex `kex=(\S+)`) its `tls=`
  and `kex=` values, its census row (`jarId`, `security`, `loadState`), and a `captureScreenshot` kept in the
  scratchpad.
- [x] **AC4: net log.**
  - Quit normally (admin `evaluate` of `goldfinch.appQuit()` on the chrome, which reaches `app-quit`,
    `src/main/app-lifecycle.js:347`).
  - Then read the net log. Join each `SSL_CONNECT` end event to its host through the source dependency chain
    (`SOCKET` / `HTTP2_SESSION` / `URL_REQUEST`; `SSL_CONNECT` carries no hostname), and list every handshake to the
    two trace hosts with its `key_exchange_group`.
  - Record the join method in one paragraph so leg 2 can put it in the spec.
  - Expected: at least three handshakes, with the second jar's on its own socket.
- [x] **AC5: version stamp.**
  - Record the app's own Electron and Chromium versions, as the running app reports them (for example
    `navigator.userAgent` through admin `evaluate` on the chrome, and/or `process.versions` from the probe).
  - Also record the host's `ca-certificates` package version and the date.
- [x] **AC6: root-store differential (DD2).** _Met as the Partial outcome: sources cited and candidates recorded; no clean differential site found, and the app-side step ran as the control only (see the flight log)._
  1. **Cite primary sources.** From the Chrome Root Program's own pages:
     - the P-256 CA distrust (Chrome version and date; the mission has Chrome 164, 2027-03-15 secondhand);
     - at least one constraint usable as a differential, with its scope.
  2. **Choose a site; host side first.** Find a live site whose chain Chrome's Root Store refuses while the host
     bundle accepts it, and confirm the host accepts it (`curl -sv` / `openssl s_client -verify_return_error`).
     Candidate strategies, in any order:
     - **(a)** A root present in the host bundle (`/etc/ssl/certs`) but absent from the Chrome Root Store shipped
       with Chromium 156 (`net/data/ssl/chrome_root_store/` in Chromium source at that version), plus a live site
       chaining to it (crt.sh or similar).
     - **(b)** A CA distrusted by a dated Chrome constraint (Chunghwa Telecom and Netlock: certificates whose
       earliest SCT is after 2025-07-31; Entrust: after 2024-11-11), plus a still-valid certificate issued after
       the cutoff.
     - **(c)** Any other documented Chrome-only refusal of a root the host trusts.

     Record each candidate tried, and why it was kept or dropped.
  3. **App side, on a fresh launch with no net log.**
     - Re-capture the keys, `openTab` the site in the default jar, read `enumerateTabs` (`loadState`,
       `loadError.name`, `security`), and take a `captureWindow`. The interstitial is a chrome panel; a
       `captureScreenshot` shows the hidden guest.
     - Also run one control: a site both stores accept should read `security: 'secure'`.
  4. **Conclusion.** One of:
     - **Chrome Root Store applied:** the app refuses and the host accepts, matching the constraint.
     - **Not applied:** the app accepts what Chrome refuses.
     - **Partial:** no clean differential, with the evidence gathered (DD2 fallback).
- [x] **AC7: divert gate.** The flight-log entry ends with:
  - a results table (session or check → result → evidence), stamped with versions and date;
  - the verdict **continue** only when every measured session reports an ML-KEM hybrid **and** AC6 concludes
    "Chrome Root Store applied". Anything else is **divert**, with a one-paragraph summary for the operator.
- [x] **AC8: cleanup and hygiene.**
  - The app has quit, and no Goldfinch or Electron process from this leg is still running. Check by process list
    before and after. Do **not** use `pkill -f` patterns that can match your own shell.
  - Key files and launch logs in the scratchpad are deleted, or the keys redacted.
  - No key-shaped string appears in the flight log.
  - Committed text uses `<scratch>` / `<repo>`, never real home or temp paths (`path-hygiene.test.js`).
  - `git status` shows only this leg file and the flight log changed.

## Verification Steps

- **AC0-AC6:** the flight-log entry quotes each measured value with its source (readDom excerpt, census row,
  net-log event, curl/openssl line, URL of each cited Chrome page).
- **AC7:** the table is present and the verdict follows the stated rule.
- **AC8:**
  - `git status --short` lists only the two artifact files.
  - `grep -E "(gfk|GFADMIN|[A-Za-z0-9_-]{40,})" <flight log>` finds no key.
  - `node --test test/unit/path-hygiene.test.js` passes after `git add -A`.

## Citation Audit (2026-12-05)

Checked against `4485c0e`:

- `jar-registry-ipc.js:37` `handleAdd`;
- `internal-preload.js:347` `jarsList` and `:355` `jarsAdd`;
- `app-lifecycle.js:347` `app-quit`;
- `docs/dev-testing.md:148` (the trusted `createTab` idiom);
- `docs/mcp-automation.md` ~525-548 (the census `loadState` enum includes `cert-blocked`);
- `launch-switches.js` refuses `log-net-log` in packaged builds only (Architect, flight review).

All present.
