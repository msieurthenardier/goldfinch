# Behavior Test: TLS Post-Quantum Posture

**Slug**: `tls-pq-posture`
**Status**: active
**Created**: 2026-12-05
**Last Run**: 2026-12-19-17-27-57 — partial (6 pass, steps 6 and 8 inconclusive as **stale**: www.google.com no longer serves a P-256 CA; step 7 skipped) on Electron 45.8.2 / Chromium 156.0.8078.159, the 45.6.0 → 45.8.2 bump's re-measure (squawk 0252). All key-exchange rows and step 9 passed. Run log `tls-pq-posture/runs/2026-12-19-17-27-57.md`. Previous: 2026-12-06-03-28-05 on 45.6.0 (pass).

## Intent

Verifies, on the Electron version under test, the two halves of Goldfinch's post-quantum posture (Mission 25 Flight
2):

- **Key exchange:** the app's real web sessions negotiate a post-quantum hybrid TLS key exchange.
- **Certificate trust:** whether Chrome's P-256 CA distrust (Chrome 164 and later) reaches Goldfinch. On a build below
  164 the trust steps record a baseline only; at 164 or later the P-256 step is the differential that shows Chrome's
  Root Store constraints are applied (`docs/post-quantum.md` *Certificate trust*).

Neither half has an Electron API or a unit-testable seam. The negotiated group is visible only to the far end (a
diagnostic endpoint) or to Chromium's net log, and trust only through what the app refuses. So this is a live-app test
with network. It is re-run at every Electron upgrade (CLAUDE.md, App database section).

## Preconditions

- Network access to `www.cloudflare.com`, `pq.cloudflareresearch.com`, `example.com` and `www.google.com`.
- `npm run tls-posture` ran on this host in the same session, and its output is kept for step 9.
- **The dev rig is up on a fresh scratch profile:**
  `XDG_CONFIG_HOME=<scratch> GOLDFINCH_AUTOMATION_ADMIN=1 GOLDFINCH_AUTOMATION_DEV_MINT=1 npm run dev:automation -- --log-net-log=<scratch>/netlog.json`
  - The default net-log capture mode is enough (`key_exchange_group` is on `SSL_CONNECT` end events and the QUIC
    ServerHello bytes are recorded); no `--net-log-capture-mode` flag.
  - Capture the keys from the `AUTOMATION_DEV_MINT` line, and re-capture them after every relaunch, because each
    relaunch re-mints.
  - Attach only through `connectAutomation()` env-key scripts (`scripts/lib/mcp-client.mjs`), never through the
    registered `goldfinch-dev` MCP server.
  - Do not launch with `--insecure-tls-fixtures`, which suppresses every certificate error.
- **A second container jar exists before step 3.**
  - Create it with admin `getChromeTarget` and `evaluate` on the chrome: `createTab('goldfinch://jars', null,
    { trusted: true })`.
  - Then `evaluate` on that internal tab: `goldfinchInternal.jarsAdd({ name: '<jar name>' })` (returns `{ id,
    partition, ... }`; leg 1 used `pq-probe`).
  - Read the new jar id back with `goldfinchInternal.jarsList()`.
- Prove the default jar: `evaluate` `goldfinchInternal.jarsGetDefault()` on the internal jars tab and save it. Step
  1's "default jar" is checked against it. (Added after the 2026-12-06 run.)
- **Apparatus notes (from the 2026-12-06 run):**
  - `openTab` returns a bare wcId number, not an object.
  - `goldfinch.appQuit()` evaluates to `fetch failed`, because the automation server exits mid-call. Confirm the quit
    by polling the recorded main PID.
  - A relaunch on the same profile restores the earlier tabs, with renumbered wcIds. Always locate a tab by URL and
    wcId, never by position.
  - Census titles can still read "New tab" seconds after `loadState ok`. Don't assert on titles.
  - The launch logs hold the minted keys: redact them after the run. The trace pages and the net log hold the host's
    public IP: never quote it, and redact the evidence before sharing it.
  - After the run, the trace pages, screenshots and net log still hold the host's public IP. Delete or redact the
    evidence directory before sharing anything from it.
  - `readDom` returns JSON whose `html` field is escaped (`\n` literal), so unescape it before applying `kex=(\S+)`.
  - After a relaunch, confirm the new main PID by its listener (`ss -ltnp "sport = :{port}"`) before relying on it or
    quitting it.
  - `www.cloudflare.com` usually answers over HTTP/3, so steps 1 and 3 prove the QUIC handshake. The TCP proof is
    step 2 (`http/2`) and step 4.
- Each trace host is opened **once per jar per launch** (no TLS resumption or connection reuse hides a handshake).

## Observables Required

- **browser**, through Goldfinch MCP automation from an env-key script:
  - `openTab`, `readDom`, `captureScreenshot`, `enumerateWindows`, `enumerateTabs`, `captureWindow`;
  - `getChromeTarget` and `evaluate` for setup and quit.
- **shell**, through Bash:
  - `openssl s_client` and `openssl x509`;
  - `npm run tls-posture` output.
- **filesystem**: the net log, filtered with `node -e`. `SSL_CONNECT` events are joined to hosts through their source
  dependency chain.

## Steps

| # | Actions | Expected Results |
|---|---------|------------------|
| 1 | `enumerateWindows`, `enumerateTabs`. In the default jar, `openTab` `https://www.cloudflare.com/cdn-cgi/trace`; wait for load; `readDom` the tab; `captureScreenshot` it. Record the `http=` value. | The census lists the tab in the default jar, with `security: 'secure'`. The `<pre>` body in `readDom`'s HTML contains `tls=TLSv1.3` and a `kex=` value (regex `kex=(\S+)`) containing `MLKEM` (expected `X25519MLKEM768`). **This host usually answers `http=http/3`, so this `kex=` is the QUIC handshake**, not the TCP one; the screenshot shows the same lines. |
| 2 | In the default jar, `openTab` `https://pq.cloudflareresearch.com/cdn-cgi/trace`; `readDom` and `captureScreenshot` it. | `tls=TLSv1.3`, and the `kex=` value contains `MLKEM`. (Usually `http/2`, so TCP.) |
| 3 | `openTab` `https://www.cloudflare.com/cdn-cgi/trace` with `jarId` set to the second jar; `readDom` and `captureScreenshot` it. | The census lists the tab in the second jar. `tls=TLSv1.3`, and the `kex=` value contains `MLKEM`. |
| 4 | Quit normally: `evaluate` `goldfinch.appQuit()` on the chrome target. Read the net log (default capture mode). **Join method:** an `SSL_CONNECT` end event sits on a `SOCKET` source and carries no host. Take that socket's `SOCKET_ALIVE` begin event, whose `params.source_dependency.id` names the `SSL_CONNECT_JOB`; that job's `SOCKET_POOL_CONNECT_JOB_CREATED` event has `params.group_id` (for example `https://www.cloudflare.com`; a `pm/` prefix means privacy mode). `group_id` is the reliable key, because a raced, unused socket has no stream job. Jars are told apart by socket id and order (the `group_id` does not name the partition). Scope the check to the two trace hosts: other hosts' handshakes (for example a Google cache host's) are out of scope. | At least three TCP `SSL_CONNECT` ends with a trace-host `group_id`: two to `www.cloudflare.com` (one per jar, separate sockets) and one to `pq.cloudflareresearch.com`, each with `key_exchange_group` 4588 (`X25519MLKEM768`) or another ML-KEM hybrid code named in the run log. None shows a classical group (29 X25519, 23 P-256, 24 P-384). QUIC is corroborated by the page text of steps 1 and 3 (the `QUIC_SESSION` begin carries the host; the group is in the ServerHello `key_share`, type 0x0033), not required from the log. |
| 5 | Relaunch the rig on the same profile, without a net log, and re-capture the keys. In the default jar, `openTab` `https://example.com/` (the control). Wait for load. `enumerateTabs`. | **Control:** a site both stores accept: `loadState: 'ok'`, `security: 'secure'`. (If this fails, the network or the rig is at fault: stop and report.) |
| 6 | **P-256 step.** From the shell, confirm the site's chain is unchanged: `openssl s_client -connect www.google.com:443 -servername www.google.com -showcerts </dev/null`, then `openssl x509 -noout -subject -issuer -text` on each certificate. The recorded chain (2026-12-05): leaf `www.google.com` (P-256), issuer `Google Trust Services WE2` (CA, **ECDSA P-256 `prime256v1`**, pathlen 0), issuer `GTS Root R4` (P-384, cross-signed by `GlobalSign Root CA`). In the default jar, `openTab` `https://www.google.com/`; wait; `enumerateTabs`; then `captureWindow`. **Never press Proceed.** | **Stale check first:** if the chain no longer has a P-256-keyed CA certificate, the step is **stale**: stop and report, not fail. Otherwise: **Chromium below 164** (the version in `npm run tls-posture`'s output), **or a run date before 2027-03-15 00:00 UTC** (the announced start; a Chromium 164 build may carry the constraint with that date in it, so it would still accept the chain): `loadState: 'ok'`, `security: 'secure'`: a baseline, not the test (the distrust is not yet in force). **Chromium 164 or later and a run date on or after 2027-03-15 UTC:** `loadState: 'cert-blocked'`, `security: 'none'` and the `captureWindow` shows the certificate interstitial. A secure result there is a **fail**: Electron does not apply Chrome's Root Store constraints. |
| 7 | _(At Chromium 164 or later and on or after 2027-03-15 UTC only, the same gate as step 6. The version source is the trace page's `uag` line or the `npm run tls-posture` output. Below 164, record the step as skipped.)_ Re-check steps 1-3's trace hosts: their chains also pass through a P-256 intermediate (`Google Trust Services WE1`), so they may now be blocked. | If blocked, record it and pick another trace host for the key-exchange steps; this is expected, not a fail. |
| 8 | Run `openssl x509 -noout -text` on the P-256 CA of step 6 and record the key type, `ca-certificates` version (`dpkg -s ca-certificates`; on a non-Debian host, the OS's own package record for its CA bundle) and date in the run log. | The key type is `prime256v1`. |
| 9 | **After an Electron bump, first re-record `docs/post-quantum.md` from this run** (stamp, session rows, the static Electron check at the new tag; rows only the operator can read, the burner tab and the packaged build, keep their old stamp with a "not re-read" note). Then compare the Electron and Chromium versions printed by `npm run tls-posture` with the versions in the stamp of `docs/post-quantum.md`. | The script exited 0, both its `kex=` values contain `MLKEM`, and its versions equal the document's "Measured on" versions. A mismatch means the document needs re-recording, and the step fails until it is updated. |

## Out of Scope

- **Burner tabs and the packaged build.** Automation can't reach either. The operator confirms them in the Mission
  25 Flight 2 HAT leg.
- **The certificate interstitial's own behaviour** (proceed, viewer, keyboard). Covered by `tls-trust-surface`.
- **A live root-store differential on a build below Chromium 164.** None was found (`docs/post-quantum.md`); step 6
  is the standing answer from 164 on.
- **Sites' own server-side post-quantum support.** Only the client's offer is measured, and its negotiation with a
  hybrid-capable server.

## Variants

- After an Electron upgrade: run unchanged, then update `docs/post-quantum.md`'s versions and results.
