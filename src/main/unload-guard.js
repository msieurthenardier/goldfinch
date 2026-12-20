// @ts-check
'use strict';

// The unload guard (Mission 27 Flight 1, leg `will-prevent-unload`).
//
// A page's `beforeunload` guard cancels main's `loadURL` / `goBack` / `reload` SILENTLY when no contents
// listens for `will-prevent-unload` (measured on Electron 45.8.2). This module decides what the one listener
// (`guest-wiring.js` `wireTabViewEvents`) does with each event, from a short-lived per-tab record of WHO asked:
//
//   operator verb     (the chrome's `tab-navigate`)   -> NO `preventDefault` (this attempt is cancelled as
//                     today), one async Leave/Stay dialog; on Leave a one-shot bypass is armed and the verb is
//                     REPLAYED through the same path, whose `will-prevent-unload` is then `preventDefault`ed.
//   automation verb   (automation/nav.js)             -> `preventDefault` (proceeds), never a dialog.
//   no record         (a page-initiated navigation, a stale record) -> today's behaviour, traced.
//
// Never `dialog.showMessageBoxSync`: it blocks the main process, the MCP server and every timer, and a dialog
// that loses modality would freeze the app with no timeout. The dialog is async with an AbortSignal and is
// parented on the tab's window; the slot is released on the abort, not on the promise (reveal-gate pattern).
// Stated residual: there is no real-input cancel (unlike the reveal gate), so a dialog that loses modality
// leaves that TAB's navigation blocked for at most 60 s, after which it aborts as Stay.
//
// Electron-free, injected deps (the house shape). Every entry point validates its inputs and never throws.

const { cleanDisplayText } = require('./display-text');

/** A pending verb record is single-use and this old at most. */
const PENDING_TTL_MS = 3000;
/** A Leave arms a bypass for the replay's own `will-prevent-unload` for this long. */
const BYPASS_TTL_MS = 5000;
/** How long an unanswered confirmation stays up. */
const CONFIRM_TIMEOUT_MS = 60000;
/** Longest host placed in the dialog. */
const HOST_MAX_CHARS = 80;

/** Buttons: Stay FIRST, so a stray Enter / Escape / window close is a Stay. */
const STAY_INDEX = 0;
const LEAVE_INDEX = 1;

/**
 * @typedef {'proceed-automation'|'proceed-bypass'|'asked'|'busy'|'none'} UnloadDecision
 * @typedef {'leave'|'stay'|'timeout'|'aborted'} UnloadOutcome
 */

/**
 * @param {object} deps
 * @param {(win: any, options: any, signal: AbortSignal) => Promise<{ response?: number, cancelId?: number }>} deps.showConfirm
 * @param {(sender: any, win: any, onGone: () => void) => () => void} deps.watch  subscribes the abort to the
 *        sender's `did-navigate` / `destroyed` and the window's `close`; returns a disposer
 * @param {() => number} deps.now
 * @param {(fn: () => void, ms: number) => any} deps.setTimeout
 * @param {(handle: any) => void} deps.clearTimeout
 * @param {{ warn?: Function }} [deps.logger]
 * @param {(line: string) => void} [deps.trace]
 */
function createUnloadGuard({ showConfirm, watch, now, setTimeout: setTimer, clearTimeout: clearTimer, logger, trace }) {
  /** @type {Map<number, { kind: 'operator'|'automation', replay: (() => void) | null, at: number }>} */
  const pending = new Map();
  /** @type {Map<number, number>} wcId -> expiry */
  const bypass = new Map();
  /** One open dialog per window. @type {Map<any, { wcId: number, cancel: () => void }>} */
  const open = new Map();

  function clock() {
    try {
      const t = now();
      return typeof t === 'number' && Number.isFinite(t) ? t : 0;
    } catch {
      return 0;
    }
  }

  /** @param {UnloadDecision} decision @param {UnloadOutcome} [outcome] */
  function traced(decision, outcome) {
    try {
      if (trace) trace(`[unload-guard] decision=${decision}${outcome ? ` outcome=${outcome}` : ''}`);
    } catch {
      // a trace sink that throws changes nothing
    }
    return decision;
  }

  /** @param {unknown} wcId @returns {wcId is number} */
  const validId = (wcId) => typeof wcId === 'number' && Number.isInteger(wcId);

  /** Abort every open dialog for this tab (each is a Stay; its replay never runs). @param {number} wcId */
  function abortDialogsFor(wcId) {
    for (const entry of [...open.values()]) {
      if (entry.wcId === wcId) entry.cancel();
    }
  }

  /**
   * The operator's own verb is about to call Electron. `replay` re-enters the same verb path.
   * @param {number} wcId
   * @param {() => void} replay
   */
  function noteOperatorVerb(wcId, replay) {
    try {
      if (!validId(wcId) || typeof replay !== 'function') return;
      abortDialogsFor(wcId); // a new operator verb on the tab supersedes an unanswered dialog (Stay)
      pending.set(wcId, { kind: 'operator', replay, at: clock() });
    } catch {
      // never throw
    }
  }

  /** @param {number} wcId */
  function noteAutomationVerb(wcId) {
    try {
      if (!validId(wcId)) return;
      pending.set(wcId, { kind: 'automation', replay: null, at: clock() });
    } catch {
      // never throw
    }
  }

  /** The `stop` verb: nothing is pending any more. @param {number} wcId */
  function clearPending(wcId) {
    try {
      if (validId(wcId)) pending.delete(wcId);
    } catch {
      // never throw
    }
  }

  /**
   * The tab's attempt finished (main-frame `did-fail-load` / `did-stop-loading` / `did-navigate`): drop the
   * pending record. NEVER touches an open dialog - the cancelled attempt fires `did-stop-loading` while the
   * dialog is up.
   * @param {number} wcId
   */
  function settled(wcId) {
    try {
      if (validId(wcId)) pending.delete(wcId);
    } catch {
      // never throw
    }
  }

  /**
   * The tab's main frame committed (`did-navigate`): drop an armed Leave bypass. The replay's own
   * `will-prevent-unload` fires BEFORE its `did-navigate` (probe, flight log Leg 01), so a bypass the replay
   * used is already consumed; one still armed means the replay never raised the event (the page dropped its
   * handler) and must not auto-proceed an unrelated `beforeunload` on the page the commit landed on. This is
   * the earliest safe point: `settled` (`did-stop-loading` / `did-fail-load`) is NOT used, because the
   * cancelled first attempt's `did-stop-loading` and a failed replay's events are not a proof the replay's
   * own event has already fired or never will.
   * @param {number} wcId
   */
  function committed(wcId) {
    try {
      if (validId(wcId)) bypass.delete(wcId);
    } catch {
      // never throw
    }
  }

  /** The contents is gone. @param {number} wcId */
  function forget(wcId) {
    try {
      if (!validId(wcId)) return;
      pending.delete(wcId);
      bypass.delete(wcId);
    } catch {
      // never throw
    }
  }

  /** The tab stopped being in front (switch, hide, move, close): abort its dialog as Stay. @param {number} wcId */
  function tabInactive(wcId) {
    try {
      if (validId(wcId)) abortDialogsFor(wcId);
    } catch {
      // never throw
    }
  }

  /** @param {string} url */
  function hostOf(url) {
    try {
      const host = new URL(url).hostname;
      return cleanDisplayText(host, HOST_MAX_CHARS);
    } catch {
      return '';
    }
  }

  /**
   * Raise the one async dialog for an operator verb. Settles exactly once; the slot is released on the abort.
   * @param {number} wcId @param {any} sender @param {any} win @param {string} url @param {() => void} replay
   */
  function ask(wcId, sender, win, url, replay) {
    const host = hostOf(url);
    const options = {
      type: 'question',
      title: 'Leave page?',
      message: host ? `Leave ${host}?` : 'Leave this page?',
      detail: 'Changes you made may not be saved.',
      buttons: ['Stay', 'Leave'],
      defaultId: STAY_INDEX,
      cancelId: STAY_INDEX,
      noLink: true
    };
    const controller = new AbortController();
    let finished = false;
    /** @type {any} */
    let timer = null;
    /** @type {() => void} */
    let unwatch = () => {};
    /** @param {UnloadOutcome} outcome @param {boolean} abort */
    const finish = (outcome, abort) => {
      if (finished) return;
      finished = true;
      open.delete(win);
      try {
        if (timer !== null) clearTimer(timer);
      } catch {
        // ignore
      }
      try {
        unwatch();
      } catch {
        // ignore
      }
      if (abort) {
        try {
          controller.abort();
        } catch {
          // ignore
        }
      }
      if (outcome === 'leave') {
        try {
          bypass.set(wcId, clock() + BYPASS_TTL_MS);
          replay();
        } catch (err) {
          try {
            logger?.warn?.('[unload-guard] replay failed:', err && /** @type {any} */ (err).message);
          } catch {
            // ignore
          }
        }
      }
      traced('asked', outcome);
    };
    open.set(win, { wcId, cancel: () => finish('aborted', true) });
    try {
      timer = setTimer(() => finish('timeout', true), CONFIRM_TIMEOUT_MS);
    } catch {
      finish('aborted', true);
      return;
    }
    try {
      unwatch = watch(sender, win, () => finish('aborted', true));
    } catch {
      finish('aborted', true);
      return;
    }
    if (finished) return;
    Promise.resolve()
      .then(() => showConfirm(win, options, controller.signal))
      .then(
        (result) => {
          // A result from an aborted dialog arrives after `finish` already settled, so it is ignored.
          const idx = result && (result.response ?? result.cancelId);
          finish(idx === LEAVE_INDEX ? 'leave' : 'stay', false);
        },
        () => finish('stay', true)
      );
  }

  /**
   * The ONE `will-prevent-unload` decision. Calls `event.preventDefault()` only for the proceed outcomes;
   * returns the decision (the listener runs the local-PDF sweep for every other one).
   * @param {any} event
   * @param {{ wcId: number, win?: any, url?: string, sender?: any }} info
   * @returns {UnloadDecision}
   */
  function onWillPreventUnload(event, info) {
    try {
      const wcId = info && info.wcId;
      if (!validId(wcId) || !event || typeof event.preventDefault !== 'function') return traced('none');
      const t = clock();
      const bypassUntil = bypass.get(wcId);
      if (bypassUntil !== undefined) {
        bypass.delete(wcId);
        if (t < bypassUntil) {
          pending.delete(wcId);
          event.preventDefault();
          return traced('proceed-bypass');
        }
      }
      const rec = pending.get(wcId);
      pending.delete(wcId); // single-use, whatever the outcome
      if (!rec || t - rec.at > PENDING_TTL_MS) return traced('none');
      if (rec.kind === 'automation') {
        event.preventDefault();
        return traced('proceed-automation');
      }
      const win = info.win;
      if (!win || typeof win !== 'object' || !rec.replay) return traced('none');
      if (open.has(win)) return traced('busy');
      ask(wcId, info.sender, win, typeof info.url === 'string' ? info.url : '', rec.replay);
      return 'asked'; // traced when the dialog settles
    } catch {
      return 'none';
    }
  }

  return {
    noteOperatorVerb,
    noteAutomationVerb,
    clearPending,
    onWillPreventUnload,
    settled,
    committed,
    forget,
    tabInactive
  };
}

module.exports = { createUnloadGuard, PENDING_TTL_MS, BYPASS_TTL_MS, CONFIRM_TIMEOUT_MS };
