# Is Goldfinch post-quantum?

Short answer: **partly, and measured**. The web connections use a post-quantum hybrid key exchange. The vault's lock is
symmetric. Certificate trust and release trust are classical, and nothing in the app turns them off or on.

Mission 25 (Flights 1 and 2) is the source. This page is the one place the answers live.

## Summary

| Area | State |
|---|---|
| **The vault** | Symmetric keys only since Mission 25 Flight 1. See `docs/vault.md` *Under a quantum assumption*; not repeated here. |
| **TLS key exchange** | **Measured: post-quantum hybrid** (`X25519MLKEM768`) in every session measured. Table below. |
| **Certificate trust** | **Partial.** Chrome's Root Store is in the Chromium source and Electron does not switch it off (static evidence), but no live test showed it in use. Re-tested at Chromium 164. |
| **Release trust** | Classical (GitHub attestation and TLS). Watch item, no action: [`RELEASING.md`](RELEASING.md) *Release trust under a quantum assumption (watch item)*. |

## TLS key exchange

> **Measured on Electron 45.8.2 / Chromium 156.0.8078.159**, 2026-12-19, dev launch on Linux. This is the re-measure for
> the 45.6.0 → 45.8.2 bump (squawk 0252); the first measurement was on 45.4.1 on 2026-12-05. The burner-tab and
> packaged-build rows below were read by the operator on 45.4.1 and were not re-read on 45.6.0 or 45.8.2.

The far end (Cloudflare's `/cdn-cgi/trace` page) reports the group it actually negotiated with the client as
`kex=`. Chromium's net log gives the same answer from the client side.

| Session or check | Result |
|---|---|
| Default jar, `www.cloudflare.com` trace | `tls=TLSv1.3 kex=X25519MLKEM768` (over HTTP/3, so this is the QUIC handshake) |
| Default jar, `pq.cloudflareresearch.com` trace | `tls=TLSv1.3 kex=X25519MLKEM768` (HTTP/2) |
| A second container jar, `www.cloudflare.com` trace | `tls=TLSv1.3 kex=X25519MLKEM768` (HTTP/3) |
| Net log, TCP handshakes to the trace hosts | three of three `key_exchange_group` 4588 (`X25519MLKEM768`) |
| Net log, QUIC sessions to `www.cloudflare.com` | ServerHello key share 0x11EC (`X25519MLKEM768`) |
| Main process (`npm run tls-posture`) | both endpoints `X25519MLKEM768`, exit 0 |
| Burner tab, `www.cloudflare.com` trace | `tls=TLSv1.3`, `kex=` an ML-KEM hybrid (operator reported pass; exact value not recorded), read by the operator, 2026-12-05 (dev launch) |
| Packaged build (`npm run pack`, Linux, scratch profile, unsandboxed: `--no-sandbox`, required for an unpacked build on a dev host), both trace hosts | `tls=TLSv1.3 kex=X25519MLKEM768` on both, `uag` Chrome/156.0.8078.100 Electron/45.4.1, read by the operator, 2026-12-05 |

Sandboxed, Windows and macOS packaged builds were not read.

A classical group on some other host (for example a Google cache host that chose X25519) is that server's choice and
is not a statement about the client.

Source: `missions/25-post-quantum-readiness/flights/02-measure-browser-pq-posture/flight-log.md`, `### measure-posture`
`### record-and-standing-check` and `### hat-and-alignment`.

## Certificate trust

**Partial.** Key exchange protects today's traffic against later decryption. Certificate trust is a separate
question: which certificate authorities the app believes.

**What was shown**

- Chromium 156's source tree holds Chrome's Root Store (100 roots) and its dated constraints, for example the
  HiPKI Root CA - G1 cutoff.
- Upstream enables the Chrome Root Store by default on Linux from Chrome 114 (the root store FAQ).
- **Static evidence, not a runtime measurement:** Electron v45.8.2 (as v45.6.0 and v45.4.1 before it) contains no patch, build argument or feature
  override that mentions the Chrome Root Store, and passes Chromium's default certificate-verifier parameters through
  unchanged. Details and URLs below.

**What could not be shown.** No live site was found where Chrome's Root Store refuses a certificate that the host's
`ca-certificates` list accepts, about 90 hosts tried (flight log `### measure-posture`, AC6). Most CAs that Chrome has
distrusted or dropped now serve chains cross-signed to roots Chrome keeps. So there is no live differential on this
build, and the net log shows no verification-procedure events that could say which list was used.

**Static check of Electron at tag v45.8.2** (reading source only; first done at v45.4.1, re-checked at v45.5.0 and
v45.6.0):

- `patches/chromium/` has 401 patches (296 at v45.6.0, 301 at v45.4.1). None mentions `root_store`, `ChromeRootStore` or `chrome_root_store`. The only
  certificate-verification patch,
  [`network_service_allow_remote_certificate_verification_logic.patch`](https://github.com/electron/electron/blob/v45.8.2/patches/chromium/network_service_allow_remote_certificate_verification_logic.patch)
  (lines 164-178), wraps the verifier in a remote one that Electron's `setCertificateVerifyProc` API feeds; it
  delegates to the stock verifier underneath.
- Electron builds its default network context with Chromium's own parameters:
  [`shell/browser/net/system_network_context_manager.cc` lines 181-185](https://github.com/electron/electron/blob/v45.8.2/shell/browser/net/system_network_context_manager.cc#L181-L185)
  (`content::GetCertVerifierParams` with default creation parameters). See also
  [`network_context_service.cc` lines 46-49](https://github.com/electron/electron/blob/v45.8.2/shell/browser/net/network_context_service.cc#L46-L49).
- [`build/args/all.gn`](https://github.com/electron/electron/blob/v45.8.2/build/args/all.gn) and the other
  `build/args/*.gn` files set no root-store or NSS argument; `shell/` has no `base::Feature` override that touches
  certificate verification (its `FeatureList` uses are the D-Bus secret portal, the macOS keychain key provider and a
  network data migration).
- No Electron documentation or issue found states that Electron disables or enables the Chrome Root Store.

Reading: Electron leaves Chromium's default untouched. Whether Chromium's default on Linux is Chrome's Root Store in a
build without Chrome's component updater is the remaining unproven link.

**The P-256 distrust.** Chrome announced on 2026-12-03 (CCADB public list,
<https://groups.google.com/a/ccadb.org/g/public/c/E4M_IG6VT_o>) that from Chrome 164, starting 2027-03-15 00:00 UTC,
it blocks any chain in which a CA certificate (root, subordinate or cross-certificate) has an ECDSA P-256 key. Leaf
keys are not affected. This build is Chromium 156, so the distrust is not in force here.

**The Chromium 164 re-test.** The behavior spec `tls-pq-posture` has a step that opens a site whose chain contains a
P-256-keyed CA. Below 164 it is a baseline (the page loads). At 164 or later:

- the page is blocked with a certificate error: **pass**, and the distrust (and so Chrome's Root Store constraints)
  demonstrably reaches Goldfinch, which closes the partial finding;
- the page loads securely: **fail**, Electron does not apply Chrome's constraints and that needs its own planning.

One consequence to plan for: the trace hosts used above currently serve chains through a P-256 intermediate (Google
Trust Services WE1). Unless those operators change, the TLS rows in the spec will themselves be blocked at 164 and
need another host.

## Re-running

At every Electron bump (see `docs/electron-bump-checklist.md`), and updating the version stamp above as part of it:

- `npm run tls-posture`: seconds, needs network, not part of `npm test`. Prints one line per endpoint and a versions
  line. Exit 0: every endpoint negotiated an ML-KEM hybrid. 1: a classical group, or no `kex=` line in the response. 2: a fetch failed (network); a
  failure outranks a classical result, so an outage never reads as a regression.
- `/mission-control:behavior-test tls-pq-posture`: the in-app measurement (two jars, net log) and the root-store steps.

Evidence files from the measurement live under `<scratch>` and are not kept in the repository.
