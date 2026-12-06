# Flight Log: Measure the Browser's Post-Quantum Posture

**Flight**: [Measure the Browser's Post-Quantum Posture](flight.md)

## Summary

Planning (2026-12-05). No legs have flown yet.

---

## Leg Progress

### measure-posture

**Status**: landed
**Started**: 2026-12-05
**Completed**: 2026-12-05
**Changes Made**: none to tracked source (this leg file and this log only; evidence stays in `<scratch>`)

**Verdict: DIVERT.** Key exchange is an ML-KEM hybrid in every measured session (AC7 first condition met). The
root-store half is **Partial**, not "Chrome Root Store applied" (second condition not met), so the rule gives divert.

#### Results (Electron 45.4.1, Chromium 156.0.8078.100, dev launch, 2026-12-05, host `ca-certificates` 20261130ubuntu0.24.04.1)

| Session or check | Result | Evidence |
|---|---|---|
| AC0 probe, main-process `net.fetch`, `www.cloudflare.com` trace | `tls=TLSv1.3 kex=X25519MLKEM768` | probe stdout; only `--no-sandbox` needed |
| AC0 probe, `pq.cloudflareresearch.com` trace | `tls=TLSv1.3 kex=X25519MLKEM768` | same run; 3 `SSL_CONNECT` ends, all `key_exchange_group` 4588 |
| App, default jar (`personal`), `www.cloudflare.com` trace, wcId 3 | `tls=TLSv1.3 kex=X25519MLKEM768`, `http=http/3`; census `loadState ok`, `security secure` | `readDom`, census row, screenshot (scratch) |
| App, default jar, `pq.cloudflareresearch.com` trace, wcId 4 | `tls=TLSv1.3 kex=X25519MLKEM768`, `http=http/2`; `ok`, `secure` | same |
| App, second jar `pq-probe`, `www.cloudflare.com` trace, wcId 5 | `tls=TLSv1.3 kex=X25519MLKEM768`, `http=http/3`; `jarId pq-probe`, `ok`, `secure` | same |
| Net log, TCP handshakes to the trace hosts | 3 of 3 `key_exchange_group` 4588 (0x11EC): `www.cloudflare.com` twice (one per jar, separate sockets), `pq.cloudflareresearch.com` once | `SSL_CONNECT` end events, joined below |
| Net log, QUIC sessions to `www.cloudflare.com` (the h3 path the pages actually used) | both sessions' ServerHello `key_share` group 0x11EC | decoded from `QUIC_SESSION_CRYPTO_FRAME_RECEIVED` bytes |
| Net log, other handshake (a Google `gvt1.com` cache host, not a measured session) | `key_exchange_group` 29 (X25519), TLS 1.3 | listed so the table is not selective; a non-trace host, server-side choice |
| Root store: control, fresh launch, no net log | `https://www.cloudflare.com/` and `https://www.aueb.gr/` both `loadState ok`, `security secure` | census rows |
| Root store: differential site | **none found** (Partial) | candidate list below |

#### Methods

- **AC0.** Bare Electron main script, scratch `userData`, `--no-sandbox`, `net.fetch` of both endpoints, `netLog` at
  `everything`. It needed nothing beyond `--no-sandbox`. Exit 0.
- **AC1.** `npm run dev:automation -- --log-net-log=<scratch>/netlog1.json` with `XDG_CONFIG_HOME=<scratch>`,
  admin and dev mint on. Keys came from the `AUTOMATION_DEV_MINT` line; an env-key script (`connectAutomation()`)
  attached; `enumerateWindows` (1 window, booted) and `enumerateTabs` answered. **Capture mode: the default was
  enough**; `key_exchange_group` is present on `SSL_CONNECT` end events without `--net-log-capture-mode=Everything`.
- **AC2.** Admin `evaluate` on the chrome wcId: `createTab('goldfinch://jars', null, { trusted: true })`; then
  `evaluate` on that tab: `goldfinchInternal.jarsAdd({ name: 'pq-probe' })` returned
  `{ id: 'pq-probe', partition: 'persist:container:pq-probe', ... }`; `jarsList()` listed `personal`, `work`,
  `pq-probe`. Default jar is `personal`. No dialog appeared.
- **AC3.** Each trace URL opened once per jar per launch with `openTab`; values read from `readDom` (regex on the
  text), census rows from `enumerateTabs`. Note `www.cloudflare.com` answers over HTTP/3, so the page-text `kex=`
  describes the QUIC connection there; the TCP/TLS handshake in the net log is the raced h2 attempt.
- **AC4.** Quit via admin `evaluate` of `goldfinch.appQuit()` (the call returned a transport error because the server
  died, expected). Net log read afterwards. **Join method for leg 2:** `SSL_CONNECT` end events sit on a `SOCKET`
  source and carry no host. Take the socket's `SOCKET_ALIVE` begin event, whose `params.source_dependency.id` names the
  `SSL_CONNECT_JOB`; that job's `SOCKET_POOL_CONNECT_JOB_CREATED` event has `params.group_id` (for example
  `https://www.cloudflare.com`; a `pm/` prefix means privacy mode). A second link, optional: `HTTP_STREAM_JOB`
  `SOCKET_POOL_BOUND_TO_SOCKET` names the socket, and the job's `destination` field gives the host. A socket that was
  raced and never used (the www.cloudflare.com TCP sockets, since h3 won) has the `group_id` but no stream job, so
  `group_id` is the reliable key. Jars are told apart by socket id and order (both jars gave `group_id`
  `https://www.cloudflare.com`; the `group_id` does not name the partition). For QUIC, `QUIC_SESSION` begin carries
  `host`; there is no `SSL_CONNECT`, so the group comes from the ServerHello `key_share` (type 0x0033) in the received
  crypto frame, which the default capture mode records.
- **AC5.** Running app, admin `evaluate` of `navigator.userAgent` on the chrome:
  `Chrome/156.0.8078.100 Electron/45.4.1`. Probe `process.versions`: electron 45.4.1, chrome 156.0.8078.100. Host
  `ca-certificates` 20261130ubuntu0.24.04.1. Date 2026-12-05.

#### AC6: root-store differential (Partial)

**Primary sources.**

- P-256 CA distrust: Chrome Root Program announcement "Chrome will soon block certificate chains that include P-256 CA
  keys", CCADB public list, posted 2026-12-03,
  `https://groups.google.com/a/ccadb.org/g/public/c/E4M_IG6VT_o`. Enforcement "in version 164 and higher", "starting at
  00:00:00 UTC on March 15, 2027"; scope: any CA certificate (root, subordinate, cross) with an ECDSA P-256 key in a
  chain to a Chrome Root Store root; leaf keys not affected; the post does not describe the mechanism as a Root Store
  constraint. Confirms the mission's secondhand dates. **Chrome 164 is after this build's Chromium 156, so the
  distrust is not in this build whatever the root store.**
- Dated constraint usable as a differential: `https://blog.google/security/sustaining-digital-certificate-security-chrome-root-store-changes/`
  (originally the Chrome security blog, May 2025): Chunghwa Telecom (ePKI Root Certification Authority, HiPKI Root CA -
  G1) and NetLock (NetLock Arany Class Gold) are not trusted by default for certificates whose earliest SCT is after
  2025-07-31 23:59:59 UTC, Chrome 139 and higher. I could not find a Chrome-published page for the Entrust cutoff
  (2024-11-11); not used.
- Root store FAQ, `https://chromium.googlesource.com/chromium/src/+/main/net/data/ssl/chrome_root_store/faq.md`: the
  Chrome Root Store is enabled by default on Linux from Chrome 114; Chrome 159 and earlier get root store updates
  only through browser updates when component updates are off. Electron has no component updater.
- Source at the build's tag (`refs/tags/156.0.8078.100`, `net/data/ssl/chrome_root_store/root_store.certs` and
  `.textproto`): 100 roots. The textproto carries the HiPKI Root CA - G1 constraint (`sct_not_after_sec: 1754006399`,
  2025-07-31 23:59:59 UTC). Compared by SHA-256 with `/usr/share/ca-certificates/mozilla` on the host (112 roots):
  **18 host roots are absent from Chrome's Root Store 156**: BJCA Global Root CA1 and CA2, Certum Trusted Network CA 2,
  GTS Root R3, Hellenic Academic and Research Institutions RootCA 2015 and ECC RootCA 2015, IdenTrust Public Sector
  Root CA 1, NetLock Arany (Class Gold), SECOM TLS ECC and RSA Root CA 2024, SecureSign Root CA14 and CA15,
  Starfield Services Root CA G2, TWCA Root Certification Authority, Telia EC and RSA TLS Root CA v3, TrustAsia Global
  Root CA G3 and G4. (6 Chrome roots are not in the host list.) Caveat: some of those may be newer than the
  snapshot rather than refused; the list shows which roots differ, not why.

**Candidates tried (host side first, per DD2), all dropped:**

1. Strategy (b), Chunghwa Telecom: `www.cht.com.tw`, `www.chttl.com.tw`, `epki.com.tw`. Since the distrust Chunghwa
   issues from `Chunghwa Telecom GCC R46 OV TLS CA 2025`, cross-signed to GlobalSign Root R46 (in Chrome's store).
   Host and Chrome both accept. No hit; `hipki.cht.com.tw`, `www.hinet.net`, `ecloud.cht.com.tw` do not answer.
2. Strategy (b), NetLock: `www.netlock.hu` now uses Certum, `www.netlock.com` uses Amazon; other Hungarian sites
   (otpbank, mnb, mvm) chain to DigiCert and Microsec e-Szigno roots. No site chaining to NetLock Arany found. Host
   bundle has HiPKI G1 and NetLock Arany; the host has no Entrust roots (so Entrust cannot differ).
3. Strategy (a), Hellenic Academic 2015: `www.aueb.gr` ends at HARICA TLS RSA Root CA 2021, a Chrome root; both accept.
4. Strategy (a), TWCA: `www.twca.com.tw`, `www.ntu.edu.tw`, tpex, twse and other Taiwan sites chain to TWCA Global Root
   CA (a Chrome root).
5. Strategy (a), SECOM 2024, TrustAsia, Telia v3, Certum, Cybertrust/SecureSign, BJCA: each served chain is
   cross-signed to a root Chrome has (Security Communication RootCA2, Certum Trusted Network CA, Telia Root CA v2,
   GlobalSign Root CA), so both stores accept.
6. A local differential run for about 90 hosts (Japan, China, Taiwan, Greece, Poland, Finland, US government and
   others): the served chain was verified with `openssl verify -purpose sslserver` against the host bundle and against
   the Chrome 156 root list alone. Every one that the host bundle accepted was also accepted by the Chrome list.

(`openssl verify` checks membership of roots; it does not apply the SCT constraint, so it is not a statement about
Chrome's behaviour on constrained roots.)

**App side (control only).** Fresh launch, no net log, default jar: `https://www.cloudflare.com/` and
`https://www.aueb.gr/` both `loadState ok`, `security secure`. No interstitial run, since no site is known that Chrome
refuses and the host accepts.

**Conclusion: Partial.** No live differential site found within the time box (about 12 candidate groups and ~90 hosts).
Supporting evidence: the Chrome Root Store ships in the source tree at this tag and carries the dated Chunghwa
constraint; the FAQ says Linux uses it from Chrome 114; the net log shows no verify-proc events at any capture mode
(planning probe), so it cannot show which list verified. It remains unproven that this Electron build applies
Chrome's Root Store.

#### Divert gate (AC7)

Rule: continue only if every measured session reports an ML-KEM hybrid and AC6 concludes "Chrome Root Store applied".
Sessions: all hybrid. AC6: Partial. **Verdict: divert.**

Summary for the operator: Goldfinch's web sessions negotiate `X25519MLKEM768` (post-quantum hybrid) in the default
jar, a second container jar, and the main process, confirmed by Cloudflare's trace pages and the net log (TCP and
QUIC). Nothing in `src/` needs to change for key exchange. Whether certificates are checked against Chrome's Root
Store with its constraints is not established: no public site was found where the two lists disagree. The P-256 CA
distrust was announced 2026-12-03 for Chrome 164 and later; this build is Chromium 156, so it is not in effect here in
any case, and it would arrive only through Electron upgrades if Chrome's Root Store applies. Decision needed: accept
"root store: not determinable by differential on this build" as the wording leg 2 records (DD2 fallback), or ask for
more work (for example a purpose-built test CA via a private fixture, which needs a trust-store change and was
excluded by this leg's constraints).

#### Surprises

- `www.cloudflare.com` pages load over HTTP/3, so the page-text `kex=` is the QUIC handshake; the TCP socket is raced
  and idle. The spec must say so (or force h2).
- One non-measured handshake in the log is classical (`gvt1.com` cache host, X25519); an "every `SSL_CONNECT`" check
  would false-fail on it, so a check must filter by host.
- Most CAs distrusted or absent in Chrome 156 now serve chains cross-signed to roots Chrome has, which is why the
  differential hunt fails.

#### Cleanup

Two launches and one probe; process list before the first launch and after the last quit showed 0 Goldfinch or
Electron processes. Launch logs redacted in `<scratch>`; no key in this entry. No native dialog appeared. No trust
store changed; Proceed never pressed.
### record-and-standing-check

**Status**: landed
**Started**: 2026-12-05
**Completed**: 2026-12-05
**Changes Made**: `scripts/lib/tls-trace.mjs`, `scripts/tls-posture-probe.mjs`, `package.json` (`tls-posture`),
`test/unit/tls-trace.test.js`, `docs/post-quantum.md` (new), `docs/RELEASING.md` (watch item),
`tests/behavior/tls-pq-posture.md`, `CLAUDE.md` (Commands line, upgrade rule). `src/` unchanged.

#### Probe runs (`npm run tls-posture`, Electron 45.4.1, 2026-12-05)

Online, exit 0:

```
www.cloudflare.com tls=TLSv1.3 kex=X25519MLKEM768 http=http/3
pq.cloudflareresearch.com tls=TLSv1.3 kex=X25519MLKEM768 http=http/2
electron=45.4.1 chrome=156.0.8078.100
```

Network unreachable, method: `--proxy-server=http://127.0.0.1:9` (a dead loopback port) passed to the probe, process
local only. Exit 2:

```
www.cloudflare.com FAILED net::ERR_TIMED_OUT
pq.cloudflareresearch.com FAILED net::ERR_TIMED_OUT
electron=45.4.1 chrome=156.0.8078.100
```

`HTTPS_PROXY=http://127.0.0.1:9` also gave exit 2 with the same lines. Each endpoint waited its 15 s timeout.

Findings while building it:
- **An ESM main that does `await app.whenReady()` at top level hangs** under Electron 45.4.1 (a minimal script printed
  `start` and never `ready`); the probe uses a `.then` chain. Recorded in the script.
- Chromium writes a few small state files into `userData` after `app.exit()`, so the directory can reappear after the
  probe's own removal. The probe removes it before exit and sweeps `goldfinch-tls-posture-*` leftovers in the temp
  directory at the next start. A residue of one run is possible; it holds no secret.

#### AC3: Electron v45.4.1 and the Chrome Root Store (static evidence, not a runtime measurement)

Read at tag `v45.4.1` (the tree and 585 files under `patches/`, `build/args/`, `BUILD.gn`, `shell/browser/net/`,
`shell/app/`):
- No patch under `patches/chromium/` (301) mentions `root_store`, `ChromeRootStore` or `chrome_root_store`. The one
  verification patch,
  `https://github.com/electron/electron/blob/v45.4.1/patches/chromium/network_service_allow_remote_certificate_verification_logic.patch`
  (lines 164-178), wraps the stock verifier in a remote one for `setCertificateVerifyProc`.
- `https://github.com/electron/electron/blob/v45.4.1/shell/browser/net/system_network_context_manager.cc#L181-L185`:
  default `CertVerifierCreationParams` through `content::GetCertVerifierParams`, untouched;
  `.../shell/browser/net/network_context_service.cc#L46-L49` likewise.
- `.../build/args/all.gn` and the other `build/args/*.gn`: no root-store or NSS argument. `shell/` `FeatureList` uses
  (`browser_process_impl.cc` L511-544, `network_context_service.cc` L33) do not touch certificate verification.
- Docs/issues: `docs/api/session.md`, `app.md`, `client-request.md` at the tag and a GitHub issue search for
  "root store" state nothing about it.
Conclusion: Electron leaves Chromium's default untouched; neither disables nor overrides. Whether that default on
Linux is the Chrome Root Store stays unproven at runtime (upstream FAQ: on from Chrome 114).

#### AC6: the P-256 site

CCADB announcement (re-read): blocks a chain when any CA certificate (root, subordinate, cross) has an ECDSA P-256 key;
leaf keys not affected; Chrome 164+, from 2027-03-15 00:00 UTC. Chosen: `www.google.com`. `openssl s_client -showcerts`
+ `openssl x509 -text`: leaf P-256; `Google Trust Services WE2` CA, **prime256v1**, pathlen 0; `GTS Root R4` secp384r1,
cross-signed by `GlobalSign Root CA`. Control site: `example.com` (chain through `SSL.com TLS ECC Root CA 2022` /
Comodo AAA; its `Cloudflare TLS Issuing ECC CA 3` is also P-256). **Surprise:** the trace hosts themselves
(`www.cloudflare.com`, `pq.cloudflareresearch.com`) are issued by `Google Trust Services WE1`, also P-256, so at
Chromium 164 the spec's key-exchange steps may be blocked; added as spec step 7 and noted in `docs/post-quantum.md`.

#### Gates

`npm test` 7581 pass 0 fail, typecheck, lint, format:check green on the staged tree; `git diff --cached --stat -- src/` empty; path-hygiene 3 pass.


---

## Decisions

### Planning probe before locking DD1 and DD2

**Context**: Two design decisions rested on empirical premises. DD1 assumes the trace endpoint reports the client's
real negotiated group. DD2 assumes the net log might reveal which root list was used.

**Decision**: The Flight Director ran a throwaway Electron main script under `node_modules/electron` 45.4.1, with a
scratch `userData` in the session scratchpad. It loaded no app and no profile. The script ran `net.fetch` against
both Cloudflare trace endpoints and wrote a net log:

- Both endpoints returned `tls=TLSv1.3` and `kex=X25519MLKEM768`.
- `SSL_CONNECT` showed `key_exchange_group: 4588`.
- The host's `curl` returned `kex=X25519` from the same endpoint.
- Root store:
  - This build's constants include `CERT_VERIFY_PROC_CHROME_ROOT_STORE_VERSION`.
  - A capture at `everything` level held only `CERT_VERIFIER_JOB` and `CERT_VERIFIER_REQUEST*` events, with no
    verify-proc events.

**Impact**:

- DD1's observable is confirmed.
- DD2 moved from "read it from the net log" to a site differential, with a fallback.
- The planning probe's script becomes DD5's standing probe.

### Divert gate at the end of leg 1: the operator accepts "partial" on the root store

**Context**: Leg 1 measured an ML-KEM hybrid (`X25519MLKEM768`) in every session it measured. It found no live site
that Chrome's Root Store refuses while the host bundle accepts it: about 90 hosts were tried, and Chunghwa, NetLock
and the host-only roots all now chain to roots Chrome trusts. So AC6 was Partial, and AC7's rule gave **divert**.

**Decision** (operator, 2026-12-05): take the Flight Director's recommendation.
- Record the root-store half as **partial**. The evidence:
  - the Chrome Root Store, with the HiPKI `sct_not_after` constraint, is in Chromium 156's source;
  - upstream turns it on by default on Linux from Chrome 114;
  - its runtime use in Electron could not be shown by a differential on this build.
- Leg 2 adds a static check of whether Electron turns the Chrome Root Store off: its patches, `BUILD.gn` / `buildflags`,
  and any feature override at the 45.4.1 tag. The check reads source only and changes no trust store.
- Leg 2 adds a spec step that is skipped below Chromium 164 and required from 164 on. It opens a site whose chain
  ends at a P-256-keyed CA and expects Goldfinch to refuse it. The P-256 distrust then becomes the differential, at
  the first upgrade where it matters.

**Impact**:
- The flight continues to leg 2.
- The mission criterion's root-store half is recorded as partial, with the 164 re-test as the standing answer.
- No source change.

### The Google request seen in the net log: squawk 0233

**Context**: Leg 1's net log showed a classical-group handshake to a `gvt1.com` host. The operator asked why the app
contacts Google at all.

**Decision**: The Flight Director investigated with two bare-Electron probes. The request is Electron's default
Hunspell dictionary download (`en-us-10-2.bdic`). The trigger is the internal `goldfinch://` session, whose
spellcheck languages are never cleared: `onSessionCreated`'s internal branch returns early, and `applySpellcheck`
skips internal sessions. Every other session is cleared. Clearing the languages stops the download;
`setSpellCheckerEnabled(false)` does not.

The defect was logged as **squawk 0233** (defect, routine). It is **deferred** to the next turnaround, because it is
outside this flight's measure-only charter (DD7). The classical group on that handshake is the Google cache host's
choice, not this flight's subject.

**Impact**: None on this flight. The net-log step of the spec is scoped to the trace hosts.

---

## Deviations

---

## Anomalies

---

## Flight Director Notes

- **2026-12-05, flight design review (Architect, sonnet): approve with changes.** No structural blocker was found.
  All medium and low issues were applied to `flight.md` and the spec:
  - **Interstitial picture.** It now comes from `captureWindow`, with the census as the assertion (`cert-blocked`,
    `loadError.name`, `security: 'none'`). `captureScreenshot` shows the hidden guest.
  - **Verify-proc fields.** `isIssuedByKnownRoot` and `verificationResult` are dropped as observables, because they
    are not exposed over MCP.
  - **Net-log host join.** `SSL_CONNECT` carries no host, so it is joined through the source dependency chain, and
    leg 1 pins the capture mode.
  - **Differential order.** The host side is checked first, and its `ca-certificates` version is recorded, because
    Mozilla's bundle may distrust the same CAs. The premise that this Electron uses Chrome's Root Store on Linux is
    stated as unverified.
  - **Probe script.** `--no-sandbox` is required, `userData` is set before ready, exit codes are preserved, and the
    lint, typecheck, Prettier and path-hygiene coverage is stated.
  - **Upgrade rule.** It is widened in place at CLAUDE.md ~150.
  - **Freshness.** Each host is contacted once per jar per launch, Proceed is never pressed, and the relaunch
    re-captures keys.
  - **Second jar.** It is created through `goldfinchInternal.jarsAdd` on a trusted `goldfinch://jars` tab.

  The Architect's questions were answered in the DDs:
  - The probe exits 1 when any one endpoint is classical.
  - Partial wording is agreed by the operator at the end-of-leg-1 gate.
  - The jar-creation mechanism is pinned.

  Not adopted: a unit drift guard between `docs/post-quantum.md`'s versions and `node_modules/electron`. It would add
  code past "measurement only"; it is offered to the operator as an option.

  No second review cycle. The changes correct observables and add precision. No decision was reversed, and no leg
  boundary moved.

- **2026-12-05, flight start.** Status `ready` → `in-flight`. Crew file `.flightops/agent-crews/leg-execution.md`
  loaded (Developer sonnet, Reviewer sonnet). Three legs; two autonomous, one HAT.
- **Leg 1 `measure-posture`: risk tier LOW.** No source, schema, interface, cache or security-surface change: it
  measures and writes the flight log only. Its risks are operational (live rig, admin session, network), and the leg's
  constraints and AC8 cover them. No per-leg design review. The divert gate at AC7 is the human checkpoint.
- **2026-12-05, leg 1 landed. Divert gate decided by the operator** (see *Decisions*). Partial root store accepted.
  The gvt1 request was investigated and logged as squawk 0233 (deferred).
- **Leg 2 `record-and-standing-check`: risk tier LOW.**
  - Additive only: a script plus a pure helper with a unit test, docs, a spec and two `CLAUDE.md` lines.
  - No `src/` change, no interface or schema change, nothing on the security surface.
  - `package.json` gains one script entry. No test pins the scripts set apart from `format` and `format:check`
    (Architect, flight review).
  - No per-leg design review. The flight-end Reviewer covers the result.
- **2026-12-06, leg 2 landed. Behavior test `tls-pq-posture` run as the flight's acceptance gate: PASS.**
  - Result: 8 of 9 checkpoints passed, and step 7 was skipped (it applies only at Chromium 164 or later). Run log
    `tests/behavior/tls-pq-posture/runs/2026-12-06-00-13-49.md`.
  - Mode: live. The Executor and Validator were resumed by id per checkpoint, and the Validator's turn overlapped the
    next Executor turn only where the next actions could not alter the saved evidence.
  - Post-run spec edits by the Flight Director: status set to `active`; a `jarsGetDefault()` precondition; apparatus
    notes (bare-wcId `openTab`, `appQuit` → `fetch failed`, session restore on relaunch, titles, key and IP hygiene,
    the QUIC/TCP split); step 7's version source; step 8's non-Debian fallback.
  - Not adopted from the Validator's notes:
    - shipping the net-log join script as a repo tool (code beyond this flight's scope);
    - tightening step 4's jar attribution (the spec already states it is by order).

    Both are carried to the debrief.
- **2026-12-06, flight-end review: `[HANDOFF:confirmed]` on the first cycle.**
  - Reviewer: Sonnet, read-only, staged tree. Gates all green: `npm test` (7586 tests, 7581 pass, 0 fail, 1 skipped,
    4 todo), `typecheck`, `lint` and `format:check`.
  - `npm run tls-posture` re-run once by the Reviewer: exit 0, both hosts `X25519MLKEM768`, versions equal the doc stamp.
  - Four non-blocking notes, not fixed in this flight and carried to the debrief:
    1. The probe leaves Chromium's small temp directory behind until the next run sweeps it. This could be stated in
       the script header or the doc.
    2. A synchronous throw outside the probe's promise chain would not exit 2. Judged unlikely.
    3. `docs/post-quantum.md` says exit 1 means "a classical group". A response with no `kex=` line also exits 1,
       which is deliberate (unmeasured is not proven hybrid) but should be said.
    4. The test fixture's `ip=` line holds a dummy value. Not a leak.
  - Both legs set to `completed`; the flight stays `in-flight` until the HAT leg.
- **2026-12-05, leg 3 `hat-and-alignment`: all four ACs passed.** Interactive leg: the Flight Director guided the
  operator, with no Developer and no Reviewer.
  - **AC1, burner tab.** Dev launch on a scratch profile; burner tab on `www.cloudflare.com/cdn-cgi/trace`. The
    operator reported "pass" without quoting the lines, so the doc records an ML-KEM hybrid with the exact value not
    recorded.
  - **AC2, packaged build.** A fresh `npm run pack` from commit `20f223e`, launched with `HOME` and
    `XDG_CONFIG_HOME` both redirected to scratch, `--no-sandbox`, Wayland per `decideOzonePlatform`, and no dead proxy
    (the real network was needed). The operator read `tls=TLSv1.3` and `kex=X25519MLKEM768` on both trace hosts, with
    uag `Chrome/156.0.8078.100 Electron/45.4.1`.
  - **AC3.** The Flight Director filled in the burner and packaged rows in `docs/post-quantum.md`.
  - **AC4.** The operator read the doc: "looks good". No changes requested.
  - **Hygiene.** Both instances were stopped by exact PID, and no Goldfinch process remains. A slip: the dev
    instance's environment check was chained with `;` before the kill and read 0. The PID was nonetheless the only
    Electron main, a child of the launcher started a minute earlier for this scratch profile. Next time, verify first
    and kill only on success.
- **Flight landed.**
  - Mission criterion *The browser's post-quantum posture* is left unchecked and annotated: key exchange is done, and
    the root store is partial until Chromium 164.
  - The mission's Flight 2 entry is checked off, and the release-trust known issue is annotated as recorded.
  - `[COMPLETE:flight]`
