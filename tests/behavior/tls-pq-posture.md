# Behavior Test: TLS Post-Quantum Posture

**Slug**: `tls-pq-posture`
**Status**: draft
**Created**: 2026-12-05
**Last Run**: never

## Intent

Verifies, on the Electron version under test, the two halves of Goldfinch's post-quantum posture (Mission 25 Flight
2):

- **Key exchange:** the app's real web sessions negotiate a post-quantum hybrid TLS key exchange.
- **Certificate trust:** certificates are verified against Chrome's Root Store with Chrome's constraints, not only
  the operating system's list. This decides whether Chrome's future P-256 CA distrust can ever reach Goldfinch.

Neither half has an Electron API or a unit-testable seam. The negotiated group is visible only to the far end (a
diagnostic endpoint) or to Chromium's net log, and the root list only through what the app refuses. So this is a
live-app test with network. It is re-run at every Electron upgrade (CLAUDE.md, App database section).

## Preconditions

- Network access to `www.cloudflare.com`, `pq.cloudflareresearch.com` and the root-store differential site (step 6).
- `npm run tls-posture` ran on this host in the same session, and its output is kept for step 7.
- **The dev rig is up on a fresh scratch profile:**
  `XDG_CONFIG_HOME=<scratch> GOLDFINCH_AUTOMATION_ADMIN=1 GOLDFINCH_AUTOMATION_DEV_MINT=1 npm run dev:automation -- --log-net-log=<scratch>/netlog.json`
  - Add `--net-log-capture-mode=Everything` if leg 1 found the default mode lacks `key_exchange_group`.
  - Capture the keys from the `AUTOMATION_DEV_MINT` line, and re-capture them after every relaunch, because each
    relaunch re-mints.
  - Attach only through `connectAutomation()` env-key scripts (`scripts/lib/mcp-client.mjs`), never through the
    registered `goldfinch-dev` MCP server.
  - Do not launch with `--insecure-tls-fixtures`, which suppresses every certificate error.
- **A second container jar exists before step 3.**
  - Create it with admin `getChromeTarget` and `evaluate` on the chrome: `createTab('goldfinch://jars', null,
    { trusted: true })`.
  - Then `evaluate` on that internal tab: `goldfinchInternal.jarsAdd(<payload>)`. The payload shape is pinned by
    Mission 25 Flight 2 leg 1.
  - Read the new jar id back with `goldfinchInternal.jarsList()`.
- Each trace host is opened **once per jar per launch** (no TLS resumption or connection reuse hides a handshake).

## Observables Required

- **browser**, through Goldfinch MCP automation from an env-key script:
  - `openTab`, `readDom`, `captureScreenshot`, `enumerateWindows`, `enumerateTabs`, `captureWindow`;
  - `getChromeTarget` and `evaluate` for setup and quit.
- **shell**, through Bash:
  - `curl` or `openssl s_client` against the host CA bundle;
  - the `ca-certificates` package version;
  - `npm run tls-posture` output.
- **filesystem**: the net log, filtered with `node -e`. `SSL_CONNECT` events are joined to hosts through their source
  dependency chain.

## Steps

| # | Actions | Expected Results |
|---|---------|------------------|
| 1 | `enumerateWindows`, `enumerateTabs`. In the default jar, `openTab` `https://www.cloudflare.com/cdn-cgi/trace`; wait for load; `readDom` the tab; `captureScreenshot` it. | The census lists the tab in the default jar, with `security: 'secure'`. The `<pre>` body in `readDom`'s HTML contains `tls=TLSv1.3` and a `kex=` value (regex `kex=(\S+)`) containing `MLKEM` (expected `X25519MLKEM768`). The screenshot shows the same lines. |
| 2 | In the default jar, `openTab` `https://pq.cloudflareresearch.com/cdn-cgi/trace`; `readDom` and `captureScreenshot` it. | `tls=TLSv1.3`, and the `kex=` value contains `MLKEM`. |
| 3 | `openTab` `https://www.cloudflare.com/cdn-cgi/trace` with `jarId` set to the second jar; `readDom` and `captureScreenshot` it. | The census lists the tab in the second jar. `tls=TLSv1.3`, and the `kex=` value contains `MLKEM`. |
| 4 | Quit normally: `evaluate` `goldfinch.appQuit()` on the chrome target. Read the net log. Join each `SSL_CONNECT` end event to its host, and list every handshake to the two trace hosts with its `key_exchange_group`. | There are at least three such handshakes: two to `www.cloudflare.com` (one per jar, on separate sockets) and one to `pq.cloudflareresearch.com`. Each has `key_exchange_group` 4588 (`X25519MLKEM768`), or another ML-KEM hybrid code named in the run log. None shows a classical group (29 X25519, 23 P-256, 24 P-384). |
| 5 | _(Site and constraint filled in by leg 1.)_ From the shell, record the `ca-certificates` version, then run `curl -sv https://<site>/ -o /dev/null` against the host CA bundle. | The host **accepts** the site (handshake completes, no verify error). If it refuses, the site is stale for this test: stop and report, not fail. |
| 6 | Relaunch the rig on the same profile, without a net log, and re-capture the keys. In the default jar, `openTab` `https://<site>/`. Wait for load. `enumerateTabs`, then `captureWindow`. Never press Proceed. | **Goldfinch refuses the site**, as Chrome's Root Store constraint `<constraint>` predicts: the census shows `loadState: 'cert-blocked'`, `loadError.name` `<expected error>` and `security: 'none'`, and the window shows the certificate interstitial. With step 5, the two verdicts differ in the direction that shows Chrome's Root Store is applied. |
| 7 | Compare the Electron and Chromium versions printed by `npm run tls-posture` with the versions recorded in `docs/post-quantum.md`. | The script exited 0, both its `kex=` values contain `MLKEM`, and its versions equal the document's "measured on" versions. A mismatch means the document needs re-recording, and the step fails until it is updated. |

## Out of Scope

- **Burner tabs and the packaged build.** Automation can't reach either. The operator confirms them in the Mission
  25 Flight 2 HAT leg.
- **The certificate interstitial's own behaviour** (proceed, viewer, keyboard). Covered by `tls-trust-surface`.
- **Whether Chrome's P-256 distrust is active.** It begins at a later Chrome version than this one. This test shows
  only that the mechanism which will deliver it, Chrome's Root Store constraints, is in force.
- **Sites' own server-side post-quantum support.** Only the client's offer is measured, and its negotiation with a
  hybrid-capable server.

## Variants

- After an Electron upgrade: run unchanged, then update `docs/post-quantum.md`'s versions and results.
