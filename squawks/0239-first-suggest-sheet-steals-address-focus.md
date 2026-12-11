# Squawk 0239: The first address-bar keystroke after launch can move the keyboard to the suggestions sheet

**Status**: open
**Type**: defect
**Severity**: routine
**Reported**: 2026-12-10

## Report

On a fresh launch, the first letter typed in the address bar lands, and the rest of the word does not: the keyboard has
moved to the suggestions sheet (the menu-overlay view) that the first keystroke opened. It happens the very first time
the sheet is built in a window and could not be reproduced afterwards.

Seen twice:

- By the operator in sortie 11's HAT, step 1 (dev launch, `hello world` typed into the address bar: one letter landed
  the very first time; later attempts in the same window landed all 11).
- By automation in `tests/behavior/chrome-guest-keyboard-nav/runs/2026-12-10-21-06-53.md`, row 7: the census'
  `keyboardFocus` read `sheet` right after `q` was typed into the address bar.

Reproduce: launch a fresh dev window (`npm run dev:automation`), click the address bar and type a word before anything
else opens a menu. Whether a letter is lost may depend on timing; it was seen once per window.

## Evidence

- `src/main/menu-overlay-manager.js` `deliverInit`: `if (!payload.noFocus) view.webContents.focus?.();`. The
  suggestions open with `noFocus`, so this call is not what moves the keyboard.
- `src/main/menu-overlay-manager.js` `ensureView` / `show`: the sheet view is built lazily on the first open
  (`createSheetView()`, then `cv.addChildView(v)`, `v.setVisible(true)`), and a queued init is delivered from its
  first `did-finish-load`. Suspect: a newly built and attached `WebContentsView` taking native focus on its first load
  (Chromium, or WSLg), which a later open of the already-loaded view does not do.
- Not introduced by sortie 11: its diff (`git diff main --stat`) does not touch `menu-overlay-manager.js` or the
  address-bar/suggestion controllers.

Expected fix: find what takes focus on the first build (measure with the census `keyboardFocus` right after the first
open), then either hand the keyboard back to the chrome after the first load when the open was `noFocus`, or build the
sheet without taking focus. If the cause turns out to need a design call (for example building the sheet eagerly at
window creation), escalate to a sortie rather than growing this squawk.

## Deferral

Found mid-flight in sortie 11 (Chrome-like Tab cycle), outside its charter. Left open; revisit at the next squawk
turnaround or when the menu-overlay sheet is next touched.
