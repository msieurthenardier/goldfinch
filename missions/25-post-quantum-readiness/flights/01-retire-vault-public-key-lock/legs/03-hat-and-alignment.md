# Leg: hat-and-alignment

**Status**: completed
**Flight**: [Retire the Vault's Public-Key Lock](../flight.md)

## Objective

The operator walks the surfaces automation cannot see and confirms they behave and read right. Look-and-feel fixes
are made inline. A change that adds behaviour goes through the fix-vs-feature gate first.

## Context

- Legs `admin-secret` and `retired-lock-warning` are committed (`e1b1082`, draft PR #317).
- The behavior test passed 9/9. It drove Replace and Remove offline, with the app closed, because the step-up sheet
  is unscriptable. So the sheet, the one-time key display, the live clear without a restart, the menu, and the dot's
  look are only checked here.
- The flight spec's walk-through note ("the notice appears only after unlocking there") is out of date. Leg 2's
  design review added the notice to the locked page too.

## Setup (Flight Director)

- A scratch profile (`XDG_CONFIG_HOME` under the session scratchpad, never the operator's real profile) is built by
  the fixture's `legacy-setup`. It holds an X25519 admin lock and one global login. The master password is
  `fixture master password 1`.
- The app is launched with `npm run dev:automation`, with admin automation and a dev mint. The Flight Director
  attaches with a script client (never the registered `goldfinch-dev` server) for the automation steps.

## Verification steps (one at a time, operator reports)

- [x] **H1: the locked indicator.**
  - The dot is visible, legible, and does not crowd the lock icon.
  - Hovering shows `Vault — admin key uses retired encryption`.
- [x] **H2: both badges.**
  - The Flight Director unlocks through automation with the old key.
  - The automation-held badge and the retired-lock dot show together and look right.
- [x] **H3: the menu while locked.**
  - Right-click the indicator. It shows the note `Admin key uses retired encryption` and **Review admin key…** above
    the usual items.
  - **Review admin key…** opens the vault page on its locked view, with the notice ending
    `Unlock to replace or remove it.`
- [x] **H4: unlocked page.**
  - Open a second window, then unlock on the vault page.
  - The status line reads as a warning.
  - The Master-key menu offers **Replace admin key** and **Remove admin key**.
- [x] **H5: Replace.**
  - The step-up sheet reads `Make new admin key`.
  - With the master password, the one-time display shows a `GFADMIN-` key that wraps cleanly.
  - After dismissing it:
    - the dot is gone in **both** windows with no restart;
    - the page reads `Admin key set.`;
    - the automation session that used the old key has lost its access.
- [x] **H6: Remove.**
  - With a wrong password first, the error reads `Wrong master password. The admin key was not removed.`
  - With the right one, the page reads `No admin key.`
  - The menu offers **Create admin key**, and there is no Remove item.
- [x] **H7: Create.** From `No admin key.`, **Create admin key** gives the sheet and a one-time `GFADMIN-` display.
- [x] **H8: the operator's own look around.** Anything else the operator wants to check or change.

## Outcome

All eight steps passed on 2026-12-05 with no fixes needed (flight log has the per-step record).
