# Leg: hat-and-alignment

**Status**: completed
**Flight**: [Chrome-like Tab between the toolbar and the page](../flight.md)

## Objective
A person confirms, with a real keyboard and mouse, that Tab and Shift+Tab move the keyboard between the toolbar and the page in both directions the way Google Chrome does, that no case strands the keyboard, and that the window controls are out of the Tab order but still work with the mouse. This is the behavior spec's row 25(b) and the charter's "confirmed by a person with a real keyboard" criteria.

## Context
- **DD8**: the signal is where typed text lands — cross with a real key, type a few characters, see which control got them. `document.activeElement` and the census are not the evidence here.
- Legs 1-2 are committed (`51d4c86`, draft PR #325). The behavior test passed 25/25 driven checkpoints (run 2026-12-10-21-06-53).
- **Open observation to check** (flight log): once, right after typing one letter into the address bar, the census reported the suggestions sheet as holding the keyboard. Step 1 checks it with a real keyboard.
- Apparatus: the Flight Director launches the dev app (`npm run dev:automation`, no automation key needed) and the keyboard-nav fixtures on `127.0.0.1:8000`, and stops both by pid at the end. The operator only types and clicks. Nothing on the operator's real profile is touched (the dev profile is isolated).

## Steps (one at a time; the Flight Director waits for each result)
1. **Address bar, fresh launch.** Click in the address bar, type `hello world` slowly. All 11 characters land in the address bar (suggestions may appear; the keyboard stays in the bar). Press Escape, then Ctrl+A and Delete.
2. **Page → toolbar, forward (the bug).** Open `127.0.0.1:8000/form.html`. Click in the first field, Tab through to the **last** button, Tab once more, type `abc`. The text lands in the address bar.
3. **Page → toolbar, backward.** Click in the first field, Shift+Tab, press Enter or Space. The toolbar's last control before the page (the last bookmark, or the last toolbar button if no bookmarks bar shows) is focused and visibly ringed; nothing is typed into the page.
4. **Toolbar → page, forward.** Click in the address bar, Tab through the toolbar to its last control, Tab once more, type `xyz`. The text lands in the page's **first** field.
5. **Toolbar → page, backward.** Focus the active tab (Tab until the ring is on it, or Shift+Tab from the address bar), Shift+Tab once, press Enter. The page's **last** control (the button) is activated or ringed, not a toolbar control.
6. **Window controls.** Walk the whole cycle with Tab (and once with Shift+Tab): the ring never lands on Minimize, Maximize or Close. Then click Maximize (and restore), Minimize (and bring the window back). Both work with the mouse. Do not click Close.
7. **Side panel open.** Open the media panel. From the page's last button, Tab: the ring lands on the panel's first control (not the address bar). Tab through the panel; after its last control Tab goes to the address bar. Close the panel.
8. **No page to enter.** (a) Open `http://nonexistent.invalid/`. Tab from the toolbar's last control reaches **Retry**, then the address bar; the keyboard never disappears. (b) Open a new tab (Ctrl+T) showing the welcome screen: Tab from the toolbar reaches the welcome controls, then the address bar.
9. **Built-in page.** Open the Jars page from the menu. Tab from the toolbar's last control: the first jar link gets the ring; type nothing. Shift+Tab: back to the toolbar's last control.
10. **Fullscreen.** On `127.0.0.1:8000/fullscreen.html`, click the **fullscreen** button. Click in the last field, Tab: the ring wraps to the first field (the hidden toolbar never takes it); type `q`, it lands in the first field. Shift+Tab wraps back to the last field. Press Escape to leave fullscreen.
11. **Regressions.** On the form page: F6 from the address bar enters the page (type: text lands where the page last had focus, or nothing is typed into the toolbar); F6 again returns to the address bar; Shift+F6 from the page lands on the toolbar's last control; Ctrl+L from the page focuses and selects the address bar.

## Acceptance criteria
- [x] AC1 — Each of steps 1-11 is reported as observed by the operator.
- [x] AC2 — A failure is diagnosed and fixed (new commit, never an amend; a Developer for code changes, the fix-vs-feature gate applied) and its step re-walked before moving on.
- [x] AC3 — The flight log records each step's outcome; the behavior spec's row 25(b) is recorded as observed.

## Verification
The operator's report per step, recorded in the flight log's Leg 3 entry.

## Outcome (2026-12-10)
All 11 steps passed with the operator's real keyboard. Step 8 failed twice and passed after HAT step 8 fixes 1 and 2 (a failed typed navigation left no view holding the keyboard; see the flight log). Step 1 reproduced the open observation once (the first keystroke after launch lost the rest of the word), logged as squawk 0239, out of this sortie's charter.
