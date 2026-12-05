# Flight Debrief: Retire the Vault's Public-Key Lock

**Date**: 2026-12-05
**Flight**: [Retire the Vault's Public-Key Lock](flight.md)
**Status**: landed
**Duration**: 2026-12-05 (planning) - 2026-12-05 (HAT; PR #317 merged as `6cc6882`)
**Legs Completed**: 3 of 3 (`admin-secret`, `retired-lock-warning`, `hat-and-alignment`)
**Plugin version**: mission-control 1.2.4

## Outcome Assessment

### Objectives Achieved

The vault no longer depends on public-key cryptography for anything it writes.

- **New admin key.** It is a 256-bit symmetric secret (`GFADMIN-…`, an HKDF wrap of the root key in
  `mrk.adminSecret`).
- **No X25519 writer remains** in `src/main/**`. A comment-masked, bracket-matched source scan pins this
  (`no-x25519-writer-invariant.test.js`), and the scan was neuter-verified.
- **Setup and backups.** Setup mints no admin key, and both export paths carry no admin lock.
- **Old keys keep working until replaced** (mission ruling 1). Replace removes the X25519 pair in the same write
  that adds the new slot. Remove deletes every admin lock.
- **Automation fails closed.** An admin automation grant records which lock it opened, in the same manager read. It
  loses its keys as soon as that lock changes, and also if the check itself fails.
- **Warning while an old lock remains:**
  - a red dot on the vault indicator, with an sr-only description;
  - a "Review admin key…" menu entry;
  - a status line on the vault page, both locked and unlocked.

  Replace and Remove clear the dot in every window without a restart.
- **Docs.** `docs/vault.md` now has the threat model "under a quantum assumption", and the steps for backups made
  before this version.

**Evidence:**
- **Older-build premise.** Measured on a `97427a1` worktree before any code was written (leg 1 AC0).
- **Old keys on the new code.** A pre-change store's minted key opened every vault on the new tree (AC4).
- **Behavior test.** `vault-admin-key-transition` passed 9/9
  ([run log](../../../../tests/behavior/vault-admin-key-transition/runs/2026-12-05-21-07-33.md)).
- **Review and HAT.** The flight Reviewer confirmed with no blocking issues. The operator walked all eight HAT steps
  with no fixes, and the Flight Director confirmed live, during H5, that the old-key automation session lost access
  right after Replace.

### Mission Criteria Advanced

Six of the mission's eight success criteria were checked off by this flight:
- no newly written vault data depends on public-key cryptography;
- an old admin key keeps working until replaced;
- a replacement key opens every vault, including a later jar;
- the warning dot appears and clears on every path;
- the operator can clear the warning without holding an admin key;
- backups keep restoring.

**The documentation criterion is half met.** The docs are done. The release-note half waits for release prep: the
text is drafted in the flight log, and the criterion is annotated in `mission.md`. The TLS criterion belongs to
Flight 2.

## What Went Well

- **The premise gate ran first.** AC0 measured "an older build ignores `mrk.adminSecret`" on the pre-change tree
  before any source change, as a Divert gate. It held, so ruling 9 (no manager version change) stood on evidence
  rather than a reading of code.
- **The "retire a primitive" recipe** worked end to end:
  - an independent raw-`node:crypto` legacy oracle that shares no code with the app;
  - a no-writer source scan, neuter-verified;
  - a pre-change cross-check against the old build;
  - "accept both kinds, write only the new".

  It is reusable for the next primitive this project retires.
- **Two design-review cycles on leg 2 each caught real defects before code.**
  - *First pass:* the `els` wiring needed to keep `renderer.js` untouched, and the locked-page dead end behind
    "Review admin key…".
  - *Second pass:* `onOpen` clearing the refused-mode error that `renderStepup` set, and `selectVaultView` building
    three separate literals so the locked page would never have received `adminLock`.

  Neither would have been caught by unit tests written against the leg as first drafted.
- **Leg 2 was designed in parallel with leg 1's implementation** and re-audited against the landed tree. The audit
  found no design change, only one addition (Remove's error mapping), and saved a full serial design pass.
- **The behavior test ran in live mode.** One Executor and one Validator lasted the whole run. Each Validator turn
  overlapped the next Executor turn wherever the next actions could not change what the Validator might re-observe.
  Nine checkpoints and three app launches took about 50 minutes.
- **The Validator's evidence-for-pass rule worked.** It caught the Executor misattributing the AX description to
  `title` (it came from `describedby`), and the Flight Director confirmed this independently from the AX file.
- **Secret hygiene in the apparatus.** No raw test key reached a run log:
  - the attach driver substituted and redacted keys;
  - cleanup deleted the key files and redacted the bearer keys in the launch logs;
  - the Flight Director checked the redaction with a grep for key-shaped strings.
- **The HAT added coverage the unit tests and behavior spec could not.** The Flight Director held an automation
  session open with the old key while the operator replaced it through the sheet. The session's `vaultList` went
  from the login to `[]` within 15 s, which showed the fail-closed grant live.

## What Could Be Improved

### Process

- **A merged flight broke `npm test` on `main`.**
  - **What happened.** `test/unit/path-hygiene.test.js` scans *tracked* files for home-directory paths. The flight
    log's AC4 command line (an elided home-directory path) still matched.
  - **Why the gates missed it.** The Flight Director's last gate runs happened while `missions/25-…` was still
    untracked, so the test never saw the file. The flight was committed straight after, and only the debrief's test
    run found the failure.
  - **Fix.** The line is fixed on this debrief branch (`<repo>`), so `main` is red until this branch merges.
  - **Rule going forward.** Run the gates after `git add`, on the staged tree, never before.
- **Leg 2's implementer reported that internal pages can't be opened from automation.** `docs/dev-testing.md`
  ~144-149 documents the trusted `createTab` route. The leg spec named the a11y recipe but not that route. The
  behavior-test crew file's apparatus notes do carry it, but an implementing Developer doesn't read that file.
  - The cost was small: the Flight Director caught it, and the audit ran during the behavior test.
  - Any leg that asks a Developer to drive the running app should cite the "Reaching internal pages" note.
- **Python edit scripts on artifacts failed twice on exact-text anchors** (a re-wrapped line, and a
  Prettier-reflowed list). Both aborted before writing anything, as designed, and cost one re-run each.

### Technical

- **The `vault-stepup` sheet now carries four modes plus a refused state.** They are mint (absent mode),
  `rotate-recovery`, `rotate-admin` and `remove-admin`. The mode isn't in the current-menu record, so the gate cannot
  tell these channels apart by menu type (already noted in `CLAUDE.md` for the three step-up channels). The refused
  mode closes the fail-open default. Even so, `menu-overlay.js` keeps accumulating card-specific branches, so a
  per-card split is a reasonable future maintenance item.
- **A duplicated `vault-lock-state` payload typedef.** `renderer-globals.d.ts` types it twice, once for the chrome
  bridge and once for the internal bridge, so the two can drift. The leg 2 Developer flagged this.
- **The refused step-up state's look is untested by eye.** Its label "Unavailable" and empty lede were the
  Developer's choice, not specified. No opener can produce the state today.
- **Mixed-state profiles (`retired`/`both`) can last indefinitely** until the operator acts. This is intended by
  rulings 1-3 and 9.

### Documentation

- `CLAUDE.md` gained the vault bullet (both admin key kinds, the no-writer pin, `retiredAdminLock`, the broadcasts)
  and the 213-row channel count. Nothing else is missing.
- The behavior spec gained one assertion after its run (step 9 also re-tests the old key after Remove). That
  assertion has not been exercised yet. Note it at the next run.

## Deviations and Lessons Learned

| Deviation | Reason | Standardize? |
|-----------|--------|--------------|
| `adminProvisioned`'s derivation moved from leg 2 to leg 1 (AC20) | Leg 1 deleted `adminPublicKey()`, the only thing the old derivation read, so leaving it to leg 2 would have shown "no admin key" between legs | **Yes**: a leg that removes data also moves every derivation that reads it |
| The locked vault page shows the retired notice | DD7 routes "Review admin key…" to the page in both lock states, but only the unlocked page had the notice. The entry would have landed on a silent page | **Yes**: a flight adding a warning surface enumerates lock state × data state × entry point at design time |
| `rotate-admin` copy is neutral ("Make new admin key") | One no-argument mode serves both Create and Replace | No (specific to this card) |
| An unknown step-up mode is refused instead of minting | A silent mint default on an unrecognised mode is fail-open on a secret-minting card | **Yes**: a sheet card that mints or reveals refuses unknown modes |
| The `region` advisory on `#vault-indicator-note` was accepted | It is the same app-shell exception class as `#tabs` and `#brand`; the note keeps the sibling sr-only pattern shared with `#kebab-update-note` | No |
| The stale X25519 comments in `vault-store.js` were fixed in leg 2, not squawked | The flight made them stale | No |

## Key Learnings

- **Gates must run on the staged tree.** A test that scans *tracked* files (`path-hygiene`, and any future
  tracked-file scan) cannot see an untracked flight directory. A green run before `git add` proved nothing about the
  artifacts.
- **A dead end on an entry point is a design question, not an implementation detail.** "Review admin key…" was
  specified to open a page. Whether that page *says anything* in the locked state was left to whoever drew the page.
  The leg design review caught it; the flight design should have.
- **Fail-open defaults hide in fallbacks.** The step-up sheet's `else stepupMint` existed before this flight.
  Adding a mode was what made its fallback dangerous. Any flight that adds a mode to an existing switch should
  re-check the switch's default.
- **The vault indicator cannot be unpinned.**
  - Pinnable items are `toolbarPins`' media, shields and devtools only (`settings-store.js:87`). The indicator hides
    only when no vault is set up (`vault-controller.js:425`), when no retired lock can exist.
  - The operator's HAT question (kebab notice for an unpinned icon) was ruled "no change needed".
  - **Carry-forward:** if the vault indicator ever becomes pinnable, the retired-lock warning needs a second home in
    the kebab. A design-review Architect for this debrief assumed the icon was pinnable; it is not.
- **An automation session's vault grant lives only as long as its client keeps the session open.** A one-shot client
  that exits drops the held state. A HAT step that needs "automation holds the vault" needs a long-lived client.

### Test metrics

| Run | Tests | Pass | Fail | Skip | Todo | Wall clock | Host load |
|---|---|---|---|---|---|---|---|
| Debrief, `main` @ `6cc6882` | 7,580 | 7,574 | 1 | 1 | 4 | 9.9 s | ~3 |
| Mission 24 F3 debrief | 7,378 | | | | | 10.5 s | 2.7-5.5 |
| Mission 24 F1 debrief | 7,382 | | | | | 8.9 s | 0.2 |

- **The failing test is `path-hygiene` on the flight log** (above). It is fixed on this branch: `path-hygiene` passes
  3/3.
- **Wall clock is flat** at about 9-10 s despite about 200 more tests. This flight added about 95 tests, and the
  rest came from earlier squawks.
- **The heaviest new file** is `vault-admin-secret.test.js` at 1.08 s standalone, from real KDF work.
- **`ipc-gate-invariant.test.js` is now 0.64 s standalone**, down from 4.3-5.9 s in the Mission 24 debriefs. Squawk
  0219's memoization has landed, and that file no longer sets the critical path. Mission 24's recommendation on it
  can be closed.
- **No flakes** in one run. The skip and the four todo are the known capture cases, unchanged.

## Methodology Observations

1. **`agentic-workflow` Phase 2d, commit step: the gates ran before staging (1.2.4).**
   - *What the skill did.* It says "Commit after review passes". The Flight Director ran `npm test` and then
     `git add -A` and committed.
   - *What was expected.* The commit step should require the gates on the staged tree. New untracked artifacts
     (the mission directory, the flight log) are invisible to tracked-file tests until staged.
   - *Cost.* `main` went red on merge. The failure was found only by the debrief Developer's test run, and the fix
     rides the debrief PR.
   - *Where it applies.* It is project-agnostic for any repository whose tests scan tracked files.
   - *Confirmed again in this debrief.* The first staged-tree gate run, under the new `CLAUDE.md` rule, caught the
     same failure in this debrief's own text, which quoted the elided path. It was fixed before commit.
2. **`agentic-workflow` Phase 2a / `flight` Phase 4: state-matrix gaps reach leg design (1.2.4).**
   - *What happened.* The flight design fixed what the warning entry point *does* (DD7: open the page). It did not
     fix what each destination state *shows*. Leg 2's first design review raised it as a question; the Flight
     Director decided it within DD7.
   - *Expected.* The flight skill's design checklist would prompt "for each entry point you add, enumerate the
     destination's states".
   - *Cost.* One extra design-review cycle on leg 2 (the second pass was triggered by the resulting changes), plus a
     stale walk-through note in `flight.md` that the HAT leg had to correct.
3. **The flight spec is not updated when a leg's design review changes a DD's consequence (1.2.4).**
   - *What happened.* `flight.md`'s `hat-and-alignment` note ("the notice appears only after unlocking") went stale
     the moment leg 2's design review added the locked-page notice. The skill says legs are immutable once
     in-flight. It says nothing about back-propagating a leg-level design change to the flight's DD text.
   - *Cost.* Small: caught and noted in the HAT leg artifact. A later reader of `flight.md` alone would still be
     misled.
4. **Crew prompts don't carry apparatus knowledge for implementing Developers (1.2.4).**
   - *What happened.* The behavior-test crew file has "Project Apparatus Notes" (internal-page route, focus rule,
     never use registered MCP servers). A leg-execution Developer asked to run a live audit (leg 2 AC16) doesn't
     read it, and reported a reachable surface as unreachable.
   - *Expected.* The leg-execution Implement prompt would point at the project's apparatus notes whenever a leg's
     acceptance criteria need the running app.
   - *Cost.* A wrong "deferred" claim and one extra Flight Director check.
5. **`behavior-test` live mode with overlapped turns worked well (1.2.4).** This is credit, not a defect. The skill
   says "judge before advancing". The Flight Director overlapped a Validator turn with the next Executor turn only
   where the next actions could not change the judged state, and recorded each overlap in Orchestrator Notes. The
   skill could name this optimization and its safety condition explicitly.
6. **`mission` skill: a success criterion that only release prep can satisfy (1.2.4).** The criterion "the release
   notes for the shipping version carry the same instruction" cannot be met inside any flight, because notes are
   written at release-prep. It stays half-checked with an annotation. The mission skill could prompt authors to
   split criteria owned by a later process from criteria owned by flights.

## Recommendations

1. **Merge this debrief branch promptly.** It carries the `path-hygiene` fix that turns `main` green again. Until
   then, CI on `main` fails on `test/unit/path-hygiene.test.js`.
2. **In this project's Flight Director practice, run all four gates after `git add`, before `git commit`.** Add the
   rule to `CLAUDE.md`'s project-specific planning rules (an operator decision, because `CLAUDE.md` is checked-in
   source):

   > Gates run on the staged tree: `git add` first, then `npm test` / `typecheck` / `lint` / `format:check`, then
   > commit (Mission 25 F1: an untracked flight log hid a `path-hygiene` failure until merge).
3. **For any flight that adds a warning or status surface,** put a state-matrix table in the flight spec at design
   time: lock state × data state × each entry point, with what the operator sees in each cell. Adding a state-bearing
   entry point without one is how leg 2 needed a second review.
4. **Flight 2 (TLS measurement):**
   - Measure first, as a Divert gate.
   - Stamp every result with the exact Electron and Chromium versions.
   - Treat any Chromium feature switch as process-wide and restart-to-apply. A new switch must respect the
     single-`enable-features` pin and the `launch-switches` placement tests.
   - The CLAUDE.md planning rule applies: a global hook lists which earlier spike premises it could change, and
     re-runs them.
   - Leave `vault-crypto.js` untouched.
5. **When a leg asks a Developer to drive the running app,** cite `docs/dev-testing.md`'s "Reaching internal pages"
   and the apparatus notes in the leg.

## Action Items

- [x] Fix `flight-log.md:196` home-path line so `path-hygiene` passes (this branch).
- [ ] Merge this debrief branch (restores a green `main`).
- [x] Add the "gates run on the staged tree" rule to `CLAUDE.md` (Recommendation 2; operator approved, added to
      the project-specific planning rules).
- [x] Logged as squawk 0231 (servicing, routine): merge the duplicated `vault-lock-state` payload typedef in
      `renderer-globals.d.ts` into one shared type.
- [x] Logged as squawk 0232 (servicing, routine): give the refused `vault-stepup` state a deliberate lede and label (today
      "Unavailable" with an empty lede, unreachable from any opener).
- [ ] Next run of `vault-admin-key-transition`: confirm step 9's added old-key assertion.
- [ ] Release prep for the version that ships this: carry the "Backups made before this version" instruction into
      `docs/releases/vX.Y.Z.md` (text drafted in this flight's log), then check off the mission's documentation
      criterion.
- [ ] Close Mission 24's `ipc-gate-invariant` test-time recommendation: 0.64 s standalone after squawk 0219.
