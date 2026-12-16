# Flight Debrief: Site-scoped Cookies card in the privacy panel

**Date**: 2026-12-16
**Flight**: [Site-scoped Cookies card in the privacy panel](flight.md)
**Status**: landed
**Duration**: 2026-12-16 - 2026-12-16
**Legs Completed**: 2 of 2 (1 autonomous + HAT)
**Plugin version**: 1.2.6

## Outcome Assessment

### Objectives Achieved
- The privacy panel's Cookies card now counts, lists and clears only the tab's own registrable site. It does this through one main-side predicate (`src/main/site-cookies.js`), shared by `privacy-cookies` and `privacy-clear-cookies`.
- The site comes from `wc.getURL()`. The clear echoes the site the card displayed and removes nothing on a mismatch.
- The third-party cookie figure and **Clear third-party** are gone, and **Clear all cookies** became **Clear this site's cookies**.
- **All cookies in this jar** opens `goldfinch://jars` at the jar's Cookies tab.
- A HAT fix gave disabled `.text-btn` buttons a disabled look, which corrected three buttons.
- Shipped in PR #332 with the v0.20.3 release prep.

### Charter Criteria Assessment
| Criterion | Status | Notes |
|-----------|--------|-------|
| A site that sets no cookies, in a jar holding other sites' cookies, shows none of them | met | Unit scenario (AC4); live smoke on 127.0.0.2 in a jar of 28 other-site cookies; HAT H1 on center-label.com |
| A clear on site A leaves site B's cookies untouched | met | Unit scenario through the real gate (AC6); live: fixture log showed `b_fp` still sent; HAT H3 (still signed in) and H6 (second window) |
| Each clear button removes exactly what the card counts, and is labelled that way | met | One predicate for count and clear (structural). The `site` echo refuses a stale clear (AC5/AC7). One cookie button remains, **Clear this site's cookies**. |
| The jar-wide view is one step away, and no jar-wide figure is presented as this site's | met | The link lands on the jar's Cookies tab (live smoke, HAT H4). It is absent on burner and internal tabs (HAT H5). |

### Mission Criteria Advanced
Not applicable: this is a sortie, and the charter criteria above stand in.

## What Went Well
- **The squawk gate routed the work correctly.**
  - The defect looked like a squawk but needed a design call: what the card counts and what Clear deletes.
  - Squawk criterion 2 failed out loud, and the work went to a sortie with an agreed charter.
  - The design call mattered. Option (b), counting cookies of the domains this tab contacted, looked reasonable but would have kept the destructive behaviour for embedded services. Tracing that scenario before choosing rejected it.
- **Reading the actual query found the root cause that squawk 0131 missed.**
  - In October, 0131 relabelled the same symptom "Stored: …" on a partition-copy diagnosis.
  - This time the first step was to read `cookies.get({})`, and that set the scope of the whole fix.
- **The design reviews caught three things before any code was written:**
  - The `renderer.js` budget, which is at zero headroom, solved by a net-zero dep swap.
  - The site source, which became `wc.getURL()` plus the displayed-`site` echo. This turns a stale-card Clear into a no-op instead of a wrong clear.
  - A vacuous test harness. `register-browser-ipc.test.js` had an identity `registrableDomain`, an empty cookie store and a constant `getURL`, so AC4/AC6/AC7 would have passed without testing anything.
- **Tests drive the user's trigger.** Panel tests click the rendered buttons rather than calling `clearCookies()`. IPC refusal tests send arrays and objects through the real gate fixture.
- **The live smoke was meaningful.**
  - It ran in a persistent jar that already held 28 other-site cookies, so "other sites not listed" was a real check.
  - Survival of site B was read server-side from the fixture log, not from the panel.
  - Every apparatus primitive was exercised.
- **The HAT paid for itself.** It found the one defect that units, review and the live smoke could not see: the disabled look. The shared-mechanism enumeration then found two more buttons with the same gap.

## What Could Be Improved

### Process
- **The Flight Director offered a squawk before checking the squawk criteria.** The operator said yes, and the squawk skill's gate then refused it, costing one round trip. Qualify before naming the vehicle.
- **DD8 audited the wrong shared mechanism.**
  - It covered the panel render cycle but not the button class's disabled-state styling.
  - AC9 said "disabled when count is 0" (behaviour) and nothing about appearance, so no check before the HAT could catch it.
  - When a leg disables a control, add a visual-state line to the HAT script up front.
- **The flight-review Reviewer's output had two weaknesses:**
  - It made one wrong non-blocking claim: that "Clear site storage" is jar-wide, when it is `clearStorageData({ origin })`. The Flight Director rejected it after reading the handler.
  - It did not assess test redundancy, which it had been asked to do. The debrief Developer did that assessment instead and found none.

### Technical
- **The new `.text-btn:disabled` rule has no source-scan pin.** Precedents exist (`toolbar-focus-ring-pin.test.js`, `bookmarks-bar-css-pin.test.js`), and a later restyle could silently remove the rule.
- **Two row caps that are not single-sourced:** the list is capped at 300 in main and the panel renders 50. The "showing the first 50 of N" line patches over the difference. Low cost.
- **The card still reads the whole jar on every panel open.** This was accepted at design and is unchanged from before.
- **`registrableDomain` is now load-bearing for a destructive action.**
  - It fails closed on unlisted TLDs (`.test` is its own site) and handles PSL tenants (`a.github.io` ≠ `b.github.io`, unit-tested).
  - Anyone writing fixtures needs to know the `.test` behaviour. It is recorded in the leg 1 log only.

### Documentation
- CLAUDE.md gained one accurate bullet for the card.
- Two reusable patterns from this flight are not in CLAUDE.md's *Patterns* section:
  - A destructive IPC echoes the scope the view displayed, and main re-derives and compares it.
  - One pure predicate serves both the read path and the write path.
- No `docs/` page describes the privacy panel's Cookies card. None existed before either.

## Deviations and Lessons Learned

| Deviation | Reason | Standardize? |
|-----------|--------|--------------|
| `site` echo on the clear, added at flight-design review | The chrome's displayed URL can lag, and a stale card's clear must not hit another site | yes: echo the displayed scope on destructive panel actions |
| `renderer.js` dep swap (direct import frees a line for `openJarsPage`) | Zero-headroom line budget | yes: the existing CLAUDE.md rule ("extraction, not compaction") held |
| Harness options with unchanged defaults in `register-browser-ipc.test.js` | Identity stubs would have made the scenario ACs vacuous | yes: real `trackers` functions in tests that claim domain semantics |
| HAT fix: `.text-btn:disabled` in the chrome stylesheet | A disabled button looked enabled | no (one-off), but see the pin action item |
| Release prep (v0.20.3) rode the sortie PR | Operator request; sortie 11 precedent | no rule needed; keep the debrief ahead of the merge |

## Key Learnings
- **Read the query before trusting the label.** Two sessions looked at "N third-party cookies". The one that read `cookies.get({})` fixed it.
- **A count and its clear must share one predicate and one source for the site.** The original bug was two handlers each carrying a copy of a comparison, scoped by nothing.
- **"Disabled in code" is not "looks disabled."** A class that sets explicit colour and hover overrides the user-agent's disabled look. Only the HAT can see this, unless a source-scan pin stands guard.
- **Test metrics:**
  - 7,679 tests: 7,674 pass, 0 fail, 1 skipped (`jq` not installed, the same environmental skip as sortie 11), 4 todo (the known save-moment corpus).
  - Runner time 9.83 s, against sortie 11's 11.10 s for 7,642 tests and sortie 10's 8.96 s for 7,323.
  - That puts this run back in the sortie 09/10 band (9.0–9.8 s), which supports sortie 11's guess that its 11.1 s was WSL2 host noise. Sortie 11's "re-measure on a quiet host" item can close.
  - No flakes on two full runs.
  - The slowest files (isolated timing, which includes startup) are vault and automation suites. None was touched by this flight.
  - No test was made redundant.

## Methodology Observations
- **`/mission-control:squawk` → Log, step 1 (Qualify); plugin 1.2.6.**
  - What happened: the Flight Director, outside any skill, offered "log it as a squawk" in the diagnosis reply, before running the four criteria. The operator agreed. The skill's own Qualify step then failed criterion 2, and the work was re-routed to a sortie.
  - Expected: the vehicle is recommended after qualifying.
  - Cost: one operator round trip, and a "yes" that could not be honoured.
  - The gate itself worked as designed. The slip was in the free-form reply before the skill loaded.
- **`/mission-control:agentic-workflow` → Phase 2d (Flight Review); plugin 1.2.6.**
  - What happened: the Reviewer stated a factual error as a non-blocking note ("Clear site storage is still jar-wide"). It also skipped the redundant-tests assessment the skill requires, saying so openly.
  - Expected: a code-cited note, and the redundancy assessment done.
  - Cost: a Flight Director code check to reject the note, plus the redundancy assessment moving to the debrief.
  - No rework, but a Flight Director who accepted the note without reading the handler would have logged a false finding.
- **`/mission-control:agentic-workflow` → PR lifecycle ("Flight landed → mark PR ready"); plugin 1.2.6.**
  - What happened: `gh pr edit` failed. GitHub's GraphQL `projectCards` deprecation (Projects classic) errors the whole command in GitHub CLI.
  - Workaround: the REST `PATCH /pulls/{n}` for title and body, then `gh pr ready`.
  - Cost: one failed call.
  - This is tooling, not methodology, but the skill's PR steps assume `gh pr edit` works.
- **`/mission-control:agentic-workflow` → Phase 2a (risk-tiered leg design review); plugin 1.2.6.** Recorded as working well.
  - The high-risk tier's Developer design review found a test harness whose identity stubs would have let three scenario ACs pass vacuously.
  - Scenario-AC item 7 of the review prompt also turned "call `clearCookies()`" into "click the rendered button".
- **`/mission-control:sortie`; plugin 1.2.6.** It was the right vehicle:
  - one decision cluster (count scope and clear scope)
  - one leg plus the HAT
  - a charter that was never reinterpreted

  A second cluster (a per-page third-party figure) was pre-declared as a divert condition and never arose.

## Recommendations
1. **Pin `.text-btn:disabled` with a source-scan test** beside `toolbar-focus-ring-pin.test.js`, so the disabled look cannot be silently removed. *(logged: squawk 0243)*
2. **Add the two patterns to CLAUDE.md's *Patterns* section:**
   - "destructive IPC echoes the displayed scope, and main re-derives and compares it"
   - "one pure predicate for the read and write paths"

   *(squawk candidate; the operator did not log it at the debrief)*
3. **Make a visual-state HAT line standard** whenever a leg makes a control disabled, hidden or otherwise state-dependent. AC wording describes behaviour, and only a person sees appearance.
4. **Qualify before offering a vehicle.** Run the squawk or sortie criteria before naming either to the operator.
5. **Single-source the cookie list caps** (300 in main, 50 rendered) next time this card is touched. This is not worth a flight of its own.

## Action Items
- [ ] Source-scan pin for `.text-btn:disabled` (Recommendation 1) — squawk 0243
- [ ] CLAUDE.md *Patterns* entries for echoed-scope destructive IPC and the shared read/write predicate (Recommendation 2)
- [x] Close sortie 11's "re-measure test timing on a quiet host": 9.83 s here, back in the 9.0–9.8 s band
- [ ] Carried, not this flight's: make the `jq`-missing skip reason visible in the test summary (sortie 10 and 11 debriefs)
