# Flight: Measure the Browser's Post-Quantum Posture

**Status**: completed
**Mission**: [Post-Quantum Readiness](../../mission.md)

## Contributing to Criteria

- [ ] **The browser's post-quantum posture is measured and recorded** on the shipping Electron version: whether TLS
      key exchange is post-quantum hybrid, and whether Chrome's root-store constraints (the P-256 CA distrust) are
      inherited. A re-runnable check exists, and the Electron-upgrade rule says to re-run it. _(Behavior-test backed;
      needs network.)_
- [ ] Known Issue **Release trust rests on others' signatures**: recorded in `docs/RELEASING.md` as a watch item
      (the mission names that file; no code).

---

## Pre-Flight

### Objective

Find out, on the build Goldfinch ships (Electron 45.4.1, Chromium 156.0.8078.100), whether the browser's TLS
connections use post-quantum hybrid key exchange in every kind of web session, and whether certificates are verified
against Chrome's Root Store with Chrome's own constraints, or against the operating system's list. Record the answers
with the exact versions. Leave behind a check that anyone can re-run in minutes, and a rule that says to re-run it at
every Electron upgrade. No browser behaviour changes in this flight (mission ruling 4): if the measurement finds a
gap, the flight stops and the operator decides.

### Open Questions

- [x] May the check use the network? → **Yes** (operator, 2026-12-05). See DD1.
- [x] Which checks, and should the packaged build be measured? → Left to the Flight Director (operator,
      2026-12-05). See DD3 and DD4.
- [x] Does this Electron negotiate a post-quantum hybrid at all? → **Yes, in the main process** (planning probe,
      below). Whether the app's own web sessions do is leg 1's measurement.
- [x] Does Chromium's network log show which root list verified a certificate? → **No.** This build defines the event
      type `CERT_VERIFY_PROC_CHROME_ROOT_STORE_VERSION`, but a net log captured at `everything` level contains only
      `CERT_VERIFIER_JOB` / `CERT_VERIFIER_REQUEST*` events (the verify-proc events are not logged there). See DD2.
- [ ] Which site gives a clean differential between Chrome's Root Store and the system list? → **Leg 1** (DD2 sets the
      method and the fallback).

**Planning probe (2026-12-05, Flight Director).** A throwaway Electron main script (scratch `userData`, not the app,
not a profile) ran `net.fetch` under `node_modules/electron` 45.4.1 against two Cloudflare trace endpoints, with a
net log:

| Endpoint | `tls=` | `kex=` |
|---|---|---|
| `https://www.cloudflare.com/cdn-cgi/trace` | TLSv1.3 | `X25519MLKEM768` |
| `https://pq.cloudflareresearch.com/cdn-cgi/trace` | TLSv1.3 | `X25519MLKEM768` |

The net log's `SSL_CONNECT` event agreed: `"key_exchange_group":4588` (0x11EC, `X25519MLKEM768`). For contrast, the
host's `curl` reached the same endpoint with `kex=X25519`, which shows the endpoint reports the client's real
negotiation rather than a constant. The probe did not load the app: no `enable-features` composition, no per-jar
sessions, no certificate verify proc. That is what leg 1 measures.

### Design Decisions

**DD1. The key-exchange observable is Cloudflare's trace endpoint, read from a real tab.**
`https://www.cloudflare.com/cdn-cgi/trace` returns plain text whose `kex=` line names the negotiated group, and
`tls=` the protocol version. `https://pq.cloudflareresearch.com/cdn-cgi/trace` is the cross-check.

- **Act path:** admin `openTab({ url, jarId })` (`docs/mcp-automation.md`, `openTab` row) in a dev launch.
- **Read path:** `readDom` on that tab (a read that does not activate; `automation-observe.test.js`), with
  `captureScreenshot` as rendered-state evidence. The page is `text/plain`, so its body text is the observable.
- **Premise verified at planning:** the endpoint reports per-client values (curl `X25519`, Electron `X25519MLKEM768`).
- Rationale: no Electron API exposes the negotiated group. The endpoint is public, needs no account, and the operator
  allows network use.
- Trade-off: the check depends on a third party's diagnostic page and on Cloudflare continuing to offer the hybrid
  group. A failing check is therefore triaged against the second endpoint and against the planning probe's script
  (DD5) before it is believed.

**DD2. The root-store observable is a differential: the app's verdict against the system list's verdict on the
same site.**

- **What it decides.** Chrome ships distrust as Root Store constraints (for example, the dated distrust of Entrust,
  and of Chunghwa Telecom and Netlock), and the P-256 CA distrust is the same mechanism at a later Chrome version.
  If Goldfinch refuses a site the system list accepts, and the refusal matches Chrome's constraint, then Electron
  applies Chrome's Root Store with its constraints. If Goldfinch accepts it, it does not, and the P-256 distrust will
  never reach Goldfinch through Chromium.
- **App side.** Navigate a tab to the site and read the verdict from the automation census:
  - A refused site gives `loadState: 'cert-blocked'`, `loadError.name` (the engine's error name) and
    `security: 'none'` (`docs/mcp-automation.md` ~531-548). An accepted site gives `security: 'secure'`
    (`src/shared/site-security.js`).
  - The interstitial is a chrome-DOM panel in the guest slot, so its picture comes from `captureWindow`, never from
    `captureScreenshot`, which shows the hidden guest.
  - The verify proc's `verificationResult` and `isIssuedByKnownRoot` (`src/main/cert-observer.js` `procFor`) are not
    exposed over MCP, so they are not an observable for this flight.
  - The run never presses Proceed: an override would turn the verdict into `overridden` for the session
    (`cert-trust.js`).
  - The site is visited on a fresh launch, because Chromium's verify cache lasts one launch.
- **System side.** `curl -sv` / `openssl s_client -verify_return_error` against the host's CA bundle, from the shell,
  **checked first**.
  - Leg 1 records the host's `ca-certificates` version and confirms the host **accepts** the site before trying the
    app.
  - Mozilla's bundle (what Debian and curl use) also distrusted several of the same CAs. A candidate the host
    refuses too gives no differential and is discarded.
- **Unverified premise, stated plainly:** it is not known whether this Electron build uses Chrome's Root Store on
  Linux at all. Electron is not Chrome, and the build flag may differ. The event-type constant
  `CERT_VERIFY_PROC_CHROME_ROOT_STORE_VERSION` existing in the build does not prove it is used.
- **Leg 1 chooses the site** and records why: a live site whose chain Chrome's Root Store constrains while the
  host's list still trusts it. It confirms the constraint's date and scope from the Chrome Root Program's own pages,
  and confirms the mission's P-256 dates (Chrome 164, 2027-03-15) from a primary source.
- **Fallback if no clean live differential exists:** record "not determinable by differential on this build"
  together with the supporting evidence available (the event type compiled into the build, Electron's documentation
  and source on the root store), mark the root-store half of the criterion **partial**, and raise it to the operator
  at the divert gate at the end of leg 1. The operator agrees the wording that leg 2 puts in the document. Never manufacture a result by changing the host's trust store,
  and never add a root to any store.
- Trade-off: a live site can change its certificate. The spec names the site and the constraint it relies on, so a
  later run that finds the site moved is recognisably stale, not a false pass.

**DD3. The measurement runs in the app, in a dev launch, in each kind of web session automation can reach.**
`npm run dev:automation` with `GOLDFINCH_AUTOMATION_ADMIN=1` and `GOLDFINCH_AUTOMATION_DEV_MINT=1`, a scratch
`XDG_CONFIG_HOME`, and env-key scripts through `connectAutomation()`, never the registered `goldfinch-dev` server.

- **Sessions:** the default jar, and a second container jar created for the run.
- **Burner tabs are not reachable by automation** (`docs/mcp-automation.md`: "Burner tabs are unautomatable"), so the
  burner is checked by the operator in the HAT leg.
- **Main-process requests** (the update check's `net.fetch` on the default session) are covered by the planning
  probe's method. DD5's script re-measures them.
- **The second jar is created the documented way.**
  - Admin runs `createTab('goldfinch://jars', null, { trusted: true })` on the chrome (`docs/dev-testing.md`,
    *Reaching internal pages*).
  - Then it calls `evaluate` with `goldfinchInternal.jarsAdd(…)` on that tab (`internal-preload.js` `jarsAdd` →
    `internal-jars-add`), and reads the new jar's id back with `jarsList()`.
  - Leg 1 pins the payload shape against `jar-registry-ipc.js` `handleAdd`.
- **Freshness.** Each trace host is contacted once per launch per jar, so no TLS 1.3 resumption or HTTP/2 coalescing
  hides a handshake. The second jar is a different partition, so it gets a separate socket pool and its own
  `SSL_CONNECT`.
- **Measured once in a dev launch with `--log-net-log`.** The switch is honoured in a dev launch and refused in a
  packaged build (`src/main/launch-switches.js` refused set, gated by `if (!isPackaged) return`). The tab's
  `SSL_CONNECT` `key_exchange_group` corroborates the page text.
  - `SSL_CONNECT` carries no hostname. Each event is tied to its host through the net log's source dependency chain
    (`SOCKET` / `HTTP2_SESSION` / `URL_REQUEST`).
  - Leg 1 pins the join and the capture mode: the default, or `--net-log-capture-mode=Everything` if the default
    lacks `key_exchange_group`.
  - The log is complete only after a normal quit (admin `evaluate` of `goldfinch.appQuit()` on the chrome).
  - This is a launch argument, not code.
- Rationale: the guests run with the app's own `enable-features` composition (`main.js`, the one
  `appendSwitch('enable-features'` site), per-partition sessions and the verify proc on every web session
  (`session-runtime.js` `setCertificateVerifyProc`), none of which the planning probe had.
- Trade-off: two jars, not every jar. All web sessions share one network service and one SSL config, so the second
  jar is a check on partitioning, not an expectation of difference.

**DD4. The packaged build is confirmed by the operator, not by automation.**
The dev launch runs the same `node_modules/electron` binary that electron-builder packs, and the fuses turned off in
packaged builds (`runAsNode`, `enableNodeOptionsEnvironmentVariable`, `enableNodeCliInspectArguments`) do not touch the
network stack. The dev launch also passes `--no-sandbox` and the packaged build does not; the operator's read
covers that difference too. A packaged build refuses `--log-net-log` and has no dev mint, so automation cannot read it without new
code.

- The HAT leg therefore has the operator open the trace page in an `npm run pack` build, launched with **both `HOME`
  and `XDG_CONFIG_HOME` redirected** (CLAUDE.md *Packaged build on a dev host*), and read `kex=`.
- The operator does the same in a burner tab.
- Rationale: the mission criterion names "the shipping Electron version". One operator read closes the gap between
  the dev binary and the shipping artifact for a few minutes' cost.
- Trade-off: the packaged confirmation is by eye and not re-runnable by agents. The standing check (DD5) runs on the
  dev binary, which is the same Electron version.

**DD5. The standing check has two parts: a seconds-long script and the behavior spec.**

- **`scripts/tls-posture-probe.mjs`** (name final in leg 2), run as `npm run tls-posture`. It is the planning probe,
  made permanent:
  - It runs on Electron's own binary as `electron scripts/tls-posture-probe.mjs --no-sandbox`. Electron 45 loads an
    ESM main script.
  - It calls `app.setPath('userData', …)` before `ready`, pointing at a scratch directory under the OS temp
    directory, and deletes that directory at exit. It never touches a profile.
  - Exit codes are set with `app.exit(code)` and then `process.exit(code)`, the pattern `main.js` uses, so they
    survive the quit.
  - Lint covers it through the `scripts/**` block (`eslint.config.mjs` ~117). It is not typechecked, because
    `jsconfig.json` covers only `src/**`. Prettier covers it.
  - Paths in the script, the spec and the doc are written as `<scratch>`, never real home or temp paths
    (`path-hygiene.test.js` scans `docs` and `tests/behavior`).
  - It prints the Electron and Chromium versions and each endpoint's `tls=` / `kex=`.
  - It exits `0` when every endpoint reports an ML-KEM hybrid, `1` when **any** reports a classical group (one classical answer is already a regression to look at), and `2` on a
    network failure.
  - It is not part of `npm test`, because it needs the network.
- **`tests/behavior/tls-pq-posture.md`** is the in-app acceptance gate: tabs in two jars, the root-store
  differential, and version stamping.
- **The Electron-upgrade rule** is widened in place in `CLAUDE.md`. The sentence at ~150 is edited, rather than a new
  bullet added. Today it reads "every Electron major bump
  re-runs the full store suite and the `third-party-cookie-isolation` behavior spec" (App database section). The widened rule adds: re-run `npm run tls-posture` and
  `tls-pq-posture`, and update the recorded versions.
  - The rule covers **every Electron bump**, not only majors, because Chrome's Root Store ships inside the binary:
    Electron has no component updater to deliver it separately. A minor bump can therefore carry a new Root Store.
- Rationale: the script answers "did the upgrade drop the hybrid?" in seconds with no agents. The spec answers it for
  the app's real sessions and also covers trust.

**DD6. The results live in one new document, `docs/post-quantum.md`.**
It contains:

- **TLS key exchange:** per session kind, with the endpoint and date.
- **Certificate trust:** Root Store or system list, the evidence, and what that means for the P-256 distrust.
- **Measured-on stamp:** the exact Electron and Chromium versions.
- **A short "what is and isn't quantum-safe in Goldfinch" summary**, linking to `docs/vault.md`'s *Under a quantum
  assumption* rather than repeating it.
- **The release-trust watch item:** its full text goes in `docs/RELEASING.md` (the mission names that file), and this
  document links to it.
  - `RELEASING.md` already lists `log-net-log` as refused and unmeasured (~313).
  - The new text cross-links to that entry and does not claim the switch's effect was measured.

Rationale: TLS has no doc of its own today. Putting the findings in `vault.md` or `dev-testing.md` would bury them, and
a future reader asking "is Goldfinch post-quantum?" needs one page.

**DD7. Measurement only. A gap is a stop, not a fix.**

- **If either jar negotiates a classical group,** or Chrome's Root Store is not in use, leg 1 records the finding and
  the flight diverts to the operator before leg 2. Any remedy goes through its own planning, and any feature switch
  only through the single composed `enable-features` site.
- **No global hook is installed**, so the CLAUDE.md global-hook re-run rule does not apply.
- **`src/` is not expected to change.** The only repository changes are the script, its `package.json` entry, the
  spec, and the docs. This complies with mission ruling 4 and the "TLS is measured, not patched" constraint.

### Prerequisites

- [x] Electron 45.4.1 / Chromium 156.0.8078.100 installed (`node_modules/electron`; checked at planning).
- [x] Network reaches both trace endpoints from this host (curl and the Electron probe, 2026-12-05).
- [x] A post-quantum hybrid is offered by this Electron's network stack (planning probe).
- [ ] The dev rig launches on the flight branch with a scratch profile (`npm run dev:automation`, admin + dev mint). Probed
      at the start of leg 1.
- [ ] `npm run pack` succeeds on this host (needed by the HAT leg; leg 2 or the Flight Director builds it).

### Pre-Flight Checklist

- [x] All open questions resolved (the differential site is delegated to leg 1, with a fallback in DD2)
- [x] Design decisions documented
- [x] Prerequisites verified (rig and `npm run pack` are probed at the start of the legs that need them)
- [x] Validation approach defined
- [x] Legs defined

---

## In-Flight

### Technical Approach

1. **Leg 1 measures and records in the flight log only. No repository change.**
   - First, the planning probe is re-run from the scratchpad, so sandbox and display problems surface before the rig.
   - The dev rig with a scratch profile.
   - Trace pages in the default jar and a second jar, read by `readDom` and screenshot, then corroborated by
     `--log-net-log`.
   - The root-store differential (DD2): the site's choice, Chrome Root Program citations, the app's verdict against
     the system list's verdict.
   - The version stamp.
   - Then the divert gate (DD7).
2. **Leg 2 turns the findings into the permanent record and check:**
   - the probe script and its npm entry;
   - `docs/post-quantum.md`;
   - the `docs/RELEASING.md` watch item;
   - the `CLAUDE.md` upgrade clause;
   - the behavior spec finalised with leg 1's site, then run as the acceptance gate.
3. **The HAT leg:** the operator confirms the packaged build and a burner tab, and reads the new document.

### Checkpoints

- [ ] Both jars negotiate an ML-KEM hybrid in the app, corroborated by the net log (leg 1)
- [ ] Root-store question answered with a differential, or recorded as partial and raised (leg 1)
- [ ] Divert gate passed or decided by the operator (end of leg 1)
- [ ] `npm run tls-posture` exits 0 on this host (leg 2)
- [ ] `tls-pq-posture` behavior test passes (leg 2)
- [ ] Packaged build and burner confirmed by the operator (HAT)

### Adaptation Criteria

**Divert if**:

- Any measured web session negotiates a classical key exchange (`X25519`, `P-256` …) where the planning probe saw
  `X25519MLKEM768`.
- Chrome's Root Store is shown not to be in use, so the P-256 distrust would never arrive through Electron upgrades.
- Both trace endpoints stop reporting `kex=` (the observable is gone), and no replacement can be agreed.
- Leg 1 finds that a measurement needs a change in `src/`.

**Acceptable variations**:

- A different differential site or constraint than leg 1 first tries, with the reason recorded.
- The probe script's name, its output format, or an ESM-versus-CJS choice for Electron's loader.
- The root-store half recorded as partial under DD2's fallback, with the operator's agreement.

### Legs

> **Note:** These are tentative suggestions, not commitments. Legs are planned and created one at a time as the flight
> progresses. This list will evolve based on discoveries during implementation.

- [x] `measure-posture`: In-app measurement of key exchange in two jars (page text plus net log), the root-store
      differential, and the version stamp. Results go in the flight log, followed by the divert gate.
- [x] `record-and-standing-check`: the probe script and `npm run tls-posture`, `docs/post-quantum.md`, the
      `RELEASING.md` watch item, the `CLAUDE.md` Electron-upgrade clause, and the `tls-pq-posture` spec finalised and
      run.
- [x] `hat-and-alignment` _(optional)_: The operator checks `kex=` in a packaged build and in a burner tab, and reads
      the new document.

---

## Post-Flight

### Completion Checklist

- [x] All legs completed
- [ ] Code merged
- [x] Tests passing (`npm test`, typecheck, lint, format:check on the staged tree)
- [x] Documentation updated (`docs/post-quantum.md`, `docs/RELEASING.md`, `CLAUDE.md`)

### Verification

- `npm run tls-posture` prints Electron 45.4.1 / Chromium 156.0.8078.100 and an ML-KEM hybrid `kex=` for both
  endpoints, exiting 0.
- `/mission-control:behavior-test tls-pq-posture` passes. Its run log names the versions, both jars' `kex=`, and the
  root-store verdicts.
- The operator has read `kex=` in a packaged build and in a burner tab (HAT).
- `docs/post-quantum.md` states both answers with the versions. `CLAUDE.md` tells the next Electron bump to re-run
  both checks.
