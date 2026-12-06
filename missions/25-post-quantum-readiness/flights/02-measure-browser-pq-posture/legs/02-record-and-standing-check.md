# Leg: record-and-standing-check

**Status**: completed
**Flight**: [Measure the Browser's Post-Quantum Posture](../flight.md)

## Objective

Turn leg 1's measurements into a permanent record and a check anyone can re-run. This leg adds:

- a seconds-long probe (`npm run tls-posture`) with a unit-tested pure core;
- `docs/post-quantum.md`;
- the release-trust watch item in `docs/RELEASING.md`;
- a static check of whether Electron turns Chrome's Root Store off;
- the `tls-pq-posture` behavior spec, finalised, including the step that becomes required at Chromium 164;
- the widened Electron-upgrade rule in `CLAUDE.md`.

`src/` does not change.

## Context

- **Leg 1 results** (flight log, `### measure-posture`):
  - Every measured session negotiated `X25519MLKEM768`: the default jar on both endpoints, a second jar, the net log
    over TCP, and QUIC.
  - The page's `kex=` for `www.cloudflare.com` comes from **HTTP/3 (QUIC)**. Its TCP sockets are raced and idle.
  - The default net-log capture mode is enough.
  - The net-log join method is recorded in the leg 1 entry. `SSL_CONNECT` → its `SOCKET`'s `SOCKET_ALIVE` begin → the
    `SSL_CONNECT_JOB` → that job's `SOCKET_POOL_CONNECT_JOB_CREATED` `group_id`.
  - The root store is **partial**: no live differential exists.
  - Versions: Electron 45.4.1, Chromium 156.0.8078.100, host `ca-certificates` 20261130ubuntu0.24.04.1, 2026-12-05.
- **Operator decision at the divert gate** (flight log, *Decisions*):
  - Record the root store as partial.
  - Add a static check of Electron's handling of the Chrome Root Store.
  - Add a spec step for Chromium ≥ 164 that uses the P-256 distrust as the differential.
- **Flight design decisions that apply:** DD4 (the packaged build and burner go to the HAT), DD5 (the standing check,
  its exit codes and the upgrade rule), DD6 (one new document) and DD7 (no `src/` change).
- **Squawk 0233** (deferred): the internal session downloads a spellcheck dictionary from Google. The probe must not
  repeat that.
- **P-256 distrust source:** CCADB announcement, 2026-12-03, `https://groups.google.com/a/ccadb.org/g/public/c/E4M_IG6VT_o`
  (Chrome 164+, from 2027-03-15 00:00 UTC). Leg 1 cites it.

## Inputs

- Leg 1 is landed (uncommitted: the flight log and leg files are staged on `flight/02-measure-browser-pq-posture`).
- `node_modules/electron` 45.4.1. Network access.

## Outputs

- `scripts/lib/tls-trace.mjs` (pure, no `electron` import), `scripts/tls-posture-probe.mjs` (Electron main),
  `package.json` script `tls-posture`.
- `test/unit/tls-trace.test.js`.
- `docs/post-quantum.md` (new); `docs/RELEASING.md` (new watch-item section).
- `tests/behavior/tls-pq-posture.md` finalised (still `draft` until the Flight Director's run passes).
- `CLAUDE.md`: the Commands entry and the widened upgrade rule.
- The flight log entry for this leg.

## Acceptance Criteria

- [x] **AC1: pure core.** `scripts/lib/tls-trace.mjs` exports these functions:
  - `parseTrace(text)` → `{ tls, kex, http }` (each `string|null`), read from Cloudflare trace text.
  - `isPqHybrid(kex)` → `true` only for a named ML-KEM hybrid (contains `MLKEM`, case-sensitive as Cloudflare prints
    it); `false` for `X25519`, `P-256`, `null` and `''`.
  - `probeExitCode(results)` → `0` when every result has a hybrid `kex`, `2` when any fetch failed (network), else
    `1`. A failure outranks a classical result, so that a network outage never reads as a regression.

  `test/unit/tls-trace.test.js` covers every branch, including a non-string input to `parseTrace` (`null`, an object):
  each field `null`, no throw. It also covers an empty results array: `2`, because nothing was measured.
- [x] **AC2: the probe.** `scripts/tls-posture-probe.mjs`, run by `npm run tls-posture` =
  `electron scripts/tls-posture-probe.mjs --no-sandbox`, does the following:
  - It sets `userData` to a fresh `fs.mkdtempSync(path.join(os.tmpdir(), 'goldfinch-tls-posture-'))` before `ready`,
    and removes that directory before exit.
  - It calls `session.defaultSession.setSpellCheckerLanguages([])` before any request, so the probe makes no
    dictionary request (squawk 0233's mechanism).
  - It `net.fetch`es both trace endpoints, each with a 15 s timeout.
  - It prints one line per endpoint (`host tls kex http`) and one versions line (`electron=… chrome=…`).
  - It exits with `probeExitCode` via `app.exit(code)`, then `process.exit(code)`.
  - **Run it and quote the output in the flight log.** Expected: exit 0, `X25519MLKEM768` twice, Electron 45.4.1 /
    Chromium 156.0.8078.100.
  - Run it once more with the network unreachable, without touching any system setting: for example, set
    `HTTPS_PROXY` to a dead loopback port if Electron's `net` honours it, or else pass `--proxy-server` to a dead
    port. Show that it exits 2, and say which method was used.
- [x] **AC3: static check of Electron and the Chrome Root Store.**
  - Read Electron's source at tag `v45.4.1`: `patches/chromium/` (grep `root_store`, `ChromeRootStore`,
    `chrome_root_store`, `cert_verifier`), `BUILD.gn` / `buildflags` / `build/args/*.gn`, and any
    `features` / `base::Feature` overrides that touch certificate verification.
  - Report whether Electron disables, overrides or leaves untouched Chromium's Chrome Root Store on Linux, citing a
    URL and line at the tag for each finding.
  - Also look for any Electron documentation or issue that states it.
  - The result goes into `docs/post-quantum.md` and the flight log, worded strictly as **static evidence, not a
    runtime measurement**.
- [x] **AC4: `docs/post-quantum.md`.** One page, plain language, written for a reader asking "is Goldfinch
  post-quantum?". Sections:
  - **Summary:** what is and isn't quantum-safe. The vault: link `docs/vault.md` *Under a quantum assumption*, don't
    repeat it. TLS key exchange. Certificate trust. Release trust: link the new `RELEASING.md` section.
  - **TLS key exchange:** the measured table (session or check → result), the date, and a stamp reading *Measured on
    Electron 45.4.1 / Chromium 156.0.8078.100*. Note that the burner and packaged-build rows are filled in at the HAT
    (leave them as "pending operator check" until then).
  - **Certificate trust:** **partial**.
    - What was shown: the store and its constraint are in Chromium 156's source; upstream turns it on by default on
      Linux from 114; the AC3 static finding.
    - What could not be shown: no live differential; about 90 hosts tried. Cite leg 1 by flight path, not by quoting
      hosts.
    - The P-256 distrust: Chrome 164+, from 2027-03-15, from the CCADB source. This build is 156, so not yet.
    - The Chromium ≥ 164 re-test: the spec step, and what a pass and a fail would mean.
  - **Re-running:** `npm run tls-posture` (seconds, exit codes) and `/mission-control:behavior-test tls-pq-posture`
    (in-app), at every Electron bump. Updating the stamp is part of the bump.
  - **Paths:** written as `<scratch>` / `<repo>` only.
- [x] **AC5: `docs/RELEASING.md`.** A new short section, *Release trust under a quantum assumption (watch item)*:
  - installers are not code-signed;
  - authenticity rests on the GitHub attestation (Sigstore, ECDSA P-256) and GitHub's TLS;
  - what to watch (GitHub and Sigstore post-quantum signing plans);
  - no action today; this is the mission's Known Issue.

  Cross-link `docs/post-quantum.md`. Leave the launch-switches table unchanged. If `log-net-log` is mentioned, say the
  dev launch honours it and that its packaged refusal stays unmeasured as a removal effect.
- [x] **AC6: the spec is finalised** (`tests/behavior/tls-pq-posture.md`, status stays `draft`):
  - Step 1 notes that `www.cloudflare.com` usually answers over HTTP/3, so `kex=` is the QUIC handshake. Record the
    `http=` value.
  - Step 4 gives leg 1's join method verbatim and the default capture mode. It is scoped to the trace hosts, so other
    hosts' handshakes (for example a Google cache host's) are out of scope. Expected: at least three TCP
    `SSL_CONNECT`s to the trace hosts with group 4588. QUIC is corroborated by the page text, not required from the
    log.
  - **Root-store steps:**
    - **Remove** the live-differential steps (old 5 and 6), because no site exists.
    - **Add a control step:** a site both stores accept reads `loadState ok`, `security secure`.
    - **Add a P-256 step.** Leg 2 picks a site whose chain includes a P-256-keyed CA within the scope of the CCADB
      announcement, from that announcement's own wording on which certificates are affected (a root or intermediate
      with a P-256 key). Verify the key type with `openssl s_client -showcerts` + `openssl x509 -text`, and record the
      site and its chain in the spec.
      - Below Chromium 164: expected `loadState ok`, `security secure` (the distrust is not yet in force). That is a
        baseline, not the test.
      - At Chromium 164 or later: expected `loadState cert-blocked`, `security none`, and a `captureWindow` of the
        interstitial. A secure result there is a **fail**, meaning Electron does not apply Chrome's Root Store
        constraints.
      - If the site's chain has changed by the time of the run, the step is **stale**: stop and report, not fail.
    - Never press Proceed.
  - The version-stamp step compares against `docs/post-quantum.md`.
  - Paths are `<scratch>` only.
- [x] **AC7: `CLAUDE.md`.**
  - **Commands:** add `npm run tls-posture`, one line: what it prints and its exit codes, network needed, not part of
    `npm test`, see `docs/post-quantum.md`.
  - **App database section:** widen the sentence at ~150 in place, from "every Electron major bump" to every Electron
    bump. Keep both existing re-runs and add `npm run tls-posture` and the `tls-pq-posture` spec, updating
    `docs/post-quantum.md`'s stamp. Give the reason in a short clause: Chrome's Root Store and TLS defaults ship
    inside the binary.
  - Touch nothing else. Don't change the 41 / 1448 / 1100 numbers.
- [x] **AC8: gates on the staged tree.**
  - `git add -A`, then `npm test`, `npm run typecheck`, `npm run lint`, `npm run format` and `npm run format:check`.
    All are green.
  - `git diff --cached --stat -- src/` is empty.
  - `node --test test/unit/path-hygiene.test.js` passes.

## Verification Steps

- AC1: `node --test test/unit/tls-trace.test.js` passes.
- AC2: the flight log quotes both probe runs, with their exit codes.
- AC3: each finding has a tag-pinned URL.
- AC4–AC7: read the files. AC7: `git diff CLAUDE.md` touches only the two places.
- AC8: as stated.
- **The behavior test** (`tls-pq-posture`) is run by the Flight Director after this leg lands, as the flight's
  acceptance gate. It is not the Developer's AC.

## Citation Audit (2026-12-05)

Checked against the working tree:
- `CLAUDE.md:150` ("every Electron major bump re-runs the full store suite");
- `docs/RELEASING.md` *Launch switches* table with `ssl-key-log-file`, `log-net-log` (~313);
- `scripts/dev-launch.mjs:38` (`require('electron')` resolves to the binary in plain Node);
- `eslint.config.mjs` ~117 `scripts/**` block;
- the leg 1 flight-log entry (join method, results).

All present.
