# Flight Log: Goldfinch as the System PDF Viewer

**Flight**: [Goldfinch as the System PDF Viewer](flight.md)

## Summary

Not started.

---

## Reconnaissance Report

Source: Flight 1 debrief (`../01-pdf-links-open/flight-debrief.md`), checked against `main` at `03fd150` on 2026-12-17.

| Item | Classification | Evidence | Recommendation |
|------|----------------|----------|----------------|
| Rec 1 — operator-load-site inventory invariant | confirmed-live | No scan exists. Marks are pinned per existing site only (`test/unit/download-policy-wiring-invariant.test.js`). | DD8, Leg 2 |
| Rec 2 — a local PDF meets the download policy | confirmed-live (unmeasured) | `src/main/pdf-open-policy.js:285-299` (rule 5c `viewerSave`), rule 7 | DD9, measured in Leg 1 |
| HAT carry-over — the viewer's Save click | confirmed-live | Out-of-process frame; MCP `click` cannot reach it (CLAUDE.md, unobservable surfaces) | Leg 4 |
| HAT carry-over — a `download`-link PDF in a burner | confirmed-live | MCP `openTab` takes a `jarId` only | Leg 4 |
| HAT carry-over — a clicked cross-site frame download | confirmed-live | Cross-site OOPIF input cannot be delivered | Leg 4 |
| Squawk 0244 (spec wording) / 0245 (test line) | confirmed-live, out of scope | `squawks/0244-…`, `squawks/0245-…` | Not folded in (separate turnaround) |

---

## Leg Progress

---

## Decisions

### Planning rulings (operator, 2026-12-17)
- A fresh burner per local file.
- The address bar shows the full path.
- A file dropped over a page: the page wins.
- Linux: Settings runs `xdg-mime` for the operator.
- HAT on Linux and Windows only. There is no Mac, so DD13 decides how the macOS criterion is handled.

---

## Anomalies

---

## Session Notes

### Flight Director Notes

**Design review, cycle 1 (Architect, Sonnet): approve with changes.** Thirteen issues; the FD spot-checked the three high-severity ones against the code before applying them:
- The NSIS `APP_ASSOCIATE` writes the `.pdf` default (`FileAssociation.nsh:65-67`).
- `normalizeHomePageInput('/docs/a.pdf')` returns `https:///docs/a.pdf`.
- `renderer.js` is 1447 lines.

Operator rulings on four of the review's questions:
- Enter on an unchanged address is a no-op.
- Over-page drop is built only if a main-side witness is found.
- The Windows installer offers Goldfinch for PDFs and never takes over the default.
- The macOS criterion is amended to "built, not hand-verified" (mission.md edited).

Fifth question, the same file opened twice: two tabs, following the per-file ruling.

Applied:
- DD1: handler headers, Range support, the fd stat, Shields, guard measurement and the crypto line.
- DD2: one-line citations of the exclusions.
- DD3: the substitution sites, the security chip, the title, the Enter guard, the fail-closed chrome flows, the downloads list.
- DD4: mint at delivery with a TTL, refuse UNC paths, a `localPdf` field on `tab-create`, a new chrome controller.
- DD5: rewritten.
- DD6: the `execFile` pin.
- DD7: Windows writes through `installer.nsh` only.
- DD8: classification by receiver and function.
- DD9: the trace, plus the `blob:` case.
- DD10.
- DD12: probe 9.
- DD13.
- Leg 2 split: drop is now its own leg (five legs).

Re-review warranted.

**Design review, cycle 2 (Architect, Sonnet): approve with changes; applied by the FD as design calls.** That uses the two-cycle cap; the remaining judgement goes to operator approval.
- DD2: the chrome mints the burner, and main admits a fresh, unused `isBurnerPartition`.
- DD4:
  - an opaque per-window handle is pushed and the token is minted at create, with no TTL during the restore;
  - a `localPdf` branch is added before the URL check, using an injected peek;
  - `external-urls-controller.js` is extended line-neutrally (bridge object in place of an arrow), or an extraction is named;
  - `file:` URLs are percent-decoded.
- DD3:
  - the `localPdf` flag rides every adopt path, with a test per path;
  - the Enter guard goes before `toUrl` and compares by value;
  - duplicate is refused main-side through `tab-history-snapshot` returning `null`.
- DD5: the preload's own isolated-world drop listener, because a `File` passed across `contextBridge` is a clone.
- DD7: `fileAssociations` under `mac`/`linux` only (feasibility confirmed at `platformPackager.js:582-584` and `NsisTarget.js:739-740`), with a test pin.

Rejected: the proposed main-side `tab-navigate` backstop. The FD probe gave `new URL('https:///docs/a.pdf').href === 'https://docs/a.pdf'`, so an empty-host check never fires, and the address is valid http(s) that `isSafeTabUrl` rightly admits.
