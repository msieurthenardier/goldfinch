'use strict';
// @ts-check

// Sortie 11 leg `hat-and-alignment` (HAT step 8 fixes 1-2): a taken-over guest (load failure or
// crash) is hidden, and a hidden view takes the window's keyboard focus with it. The chrome's own
// `focusHeading()` only moves DOM focus; it cannot pull OS focus back into the chrome VIEW, so Tab
// then reached nobody. This is the one main-side reclaim: when the ACTIVE tab's guest is taken over
// and no view of the window really holds the keyboard (the census's `keyboardFocusOf` answers `tab`
// or `null`), focus the chrome view.
//
// "Holds the keyboard" is `webContents.isFocused()`, never "is open/visible": the address-bar
// suggestions sheet opens with `noFocus` and must not block the reclaim.
//
// Electron-free: the live handles are read off the window record. Never throws. Refuses for a
// background tab, a tab not taken over, a destroyed chrome, a window that is not focused (a real
// app switch must never pull focus back, the same posture as `chromeNavPending`'s blur listener),
// and a chrome, sheet, find overlay or save prompt that holds the keyboard.
//
// `GOLDFINCH_FOCUS_TRACE=1` prints one stderr line per decision: trigger, decision, reason. No URL,
// title or page content; the two "nothing to do" refusals (not the active tab, not taken over) are silent.

const { guestTakenOver } = require('../shared/load-failure');
const { keyboardFocusOf } = require('./window-census');

/**
 * @param {string} trigger
 * @param {string} decision
 * @param {string} reason
 */
function trace(trigger, decision, reason) {
  if (process.env.GOLDFINCH_FOCUS_TRACE !== '1') return;
  process.stderr.write(`[focus-reclaim] trigger=${trigger} decision=${decision} reason=${reason}\n`);
}

/**
 * @param {any} owner  the window record `{ win, chromeView, tabViews, activeTabWcId, sheet, findOverlay, savePrompt }`
 * @param {number} wcId  the tab whose guest was taken over (or the active tab, for a sheet hide)
 * @param {string} [trigger]  trace label only
 * @returns {boolean} true when the chrome view was focused
 */
function reclaimChromeFocus(owner, wcId, trigger = 'unknown') {
  try {
    if (!owner || owner.activeTabWcId !== wcId) return skip(trigger, 'not-active-tab');
    const entry = owner.tabViews && owner.tabViews.get(wcId);
    if (!entry || !guestTakenOver(entry)) return skip(trigger, 'not-taken-over');
    const chrome = owner.chromeView && owner.chromeView.webContents;
    if (!chrome || chrome.isDestroyed()) return skip(trigger, 'chrome-gone');
    if (!owner.win || owner.win.isDestroyed() || !owner.win.isFocused()) return skip(trigger, 'window-not-focused');
    const holder = keyboardFocusOf(owner);
    if (holder !== 'tab' && holder !== null) return skip(trigger, `held-by-${holder}`);
    chrome.focus();
    trace(trigger, 'reclaimed', `was-${holder === null ? 'nobody' : holder}`);
    return true;
  } catch {
    return skip(trigger, 'error');
  }
}

/**
 * @param {string} trigger
 * @param {string} reason
 * @returns {false}
 */
function skip(trigger, reason) {
  // Uninteresting on every navigation / focus event: only a taken-over active guest is a decision.
  if (reason === 'not-active-tab' || reason === 'not-taken-over') return false;
  trace(trigger, 'refused', reason);
  return false;
}

module.exports = { reclaimChromeFocus };
