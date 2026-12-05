'use strict';

// Preload for the menu-overlay sheet WebContentsView (M05 Flight 8, DD4/DD8).
// Chrome-class trust domain: file:// app chrome, mirrors find-overlay-preload.js —
// no origin gate. Exposes exactly the DD4 sheet-side channel set:
//   in:  onInit (menu-overlay:init — channel 3; {menuType, model, anchor,
//        startIndex, token})
//   in:  onCloseReset (menu-overlay:close — M15 F3 L1 DD1f; NO payload) — the EAGER
//        DOM SCRUB. Main sends it on every menu close so the shared sheet document
//        never retains a closed menu's content (a one-time recovery key's textContent
//        included). SECURITY-relevant, not tidiness: the automation resolver now admits
//        three read ops on the sheet under an allowlisted menuType, and a retained DOM
//        would make that admission unsound. See menu-overlay-manager.js's module header.
//   out: sendActivated (menu-overlay:activated — channel 4; {id, token, value?} —
//        `value` is the Leg-3 input-dialog text; passed WHOLE, main validates
//        shape via sanitizeActivatedValue before forwarding on channel 6),
//        sendDismissed (menu-overlay:dismissed — channel 5; {reason, token}),
//        requestFocus (menu-overlay:refocus — the keep-focus re-grab; NO payload)
// Main validates the sender by identity (the sheet's own webContents) and drops
// stale tokens. Stays in the eslint node-globals block alongside the other
// chrome-class preloads.

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('menuOverlay', {
  version: 1,
  platform: process.platform,
  onInit: (cb) => ipcRenderer.on('menu-overlay:init', (_e, d) => cb(d)),
  // DD1f (M15 F3 L1): main→sheet close/reset. No payload — the message IS the signal.
  onCloseReset: (cb) => ipcRenderer.on('menu-overlay:close', () => cb()),
  sendActivated: (payload) => ipcRenderer.send('menu-overlay:activated', payload),
  sendDismissed: (payload) => ipcRenderer.send('menu-overlay:dismissed', payload),
  // Keep-focus re-grab: a menu opened with `keepFocus` reports its own window blur so
  // main can pull OS focus back into the sheet (the locked-vault unlock-to-save prompt,
  // whose spawning submit also navigates the page). No payload — the message IS the
  // signal; main gates it on sheet-sender identity, the window still being focused, and
  // the open menu's own opt-in, so it can never move focus for an ordinary menu.
  requestFocus: () => ipcRenderer.send('menu-overlay:refocus'),
  // DD4 (M12 F2 chrome-unlock): the master password's DEDICATED request/response
  // secret channel. `secret` is a Uint8Array — NEVER routed through sendActivated
  // (channel-4, string-only / 24-char capped). This is the FIRST `invoke` from the
  // sheet preload (a reviewed upgrade over DD4's literal `send`): the wrong-
  // password re-prompt needs the { ok } result back to keep the sheet open.
  unlockVault: (payload) => ipcRenderer.invoke('menu-overlay:vault-unlock', payload),
  // M14 F1 L2 (flight DD2): the auth-basic sheet's DEDICATED credential channel.
  // Mirrors unlockVault — the password rides as a Uint8Array `secret` (NEVER
  // sendActivated, string-only / 24-char capped) beside the NON-SECRET username
  // string. Returns { answered }; false re-prompts (the challenge vanished),
  // true closes it (the main-side auth store owns the 'activated' close).
  authSubmit: (payload) => ipcRenderer.invoke('menu-overlay:auth-submit', payload),
  // M12 F3 Leg 4 (first-run-setup): the vault-set sheet's master-password SETUP channel.
  // Mirrors unlockVault byte-for-byte — `secret` is a Uint8Array, NEVER sendActivated
  // (string-only / 24-char capped); the sheet needs the { ok } result back to re-prompt.
  setupVault: (payload) => ipcRenderer.invoke('menu-overlay:vault-setup', payload),
  // M12 F3 Leg 5 (access-keys): the vault-stepup sheet's step-up MINT channel. Mirrors
  // setupVault — `secret` is a Uint8Array, NEVER sendActivated — but adds the NON-SECRET
  // `target` vault id. Returns { ok }; false re-prompts (wrong step-up password), true closes
  // it (main also opens vault-accesskey-show with the minted secret).
  stepupMint: (payload) => ipcRenderer.invoke('menu-overlay:vault-stepup-mint', payload),
  // M12 F4 Leg 1 (export-import): the vault-import-unlock sheet's secret channel. Mirrors
  // setupVault — `secret` is a Uint8Array, NEVER sendActivated — plus the NON-SECRET
  // `secretKind` (master | recovery). The destination target + the bundle are held main-side.
  // Returns { ok, reason? }; ok:false re-prompts (wrong secret) or, with reason:'collision' (M12 F5
  // HAT tail), surfaces a truthful "already exists" message; ok:true closes it (main runs the import).
  importVault: (payload) => ipcRenderer.invoke('menu-overlay:vault-import', payload),
  // M12 F4 Leg 2 (key-rotation): the vault-stepup sheet's RECOVERY-ROTATION channel (used when the
  // stepup sheet is in mode 'rotate-recovery'). Mirrors setupVault — `secret` (the master password)
  // is a Uint8Array, NEVER sendActivated. Returns { ok }; false re-prompts (wrong master password),
  // true closes it (main mints the new recovery key + opens vault-recovery-show).
  rotateRecovery: (payload) => ipcRenderer.invoke('menu-overlay:vault-rotate-recovery', payload),
  // M12 F4 Leg 3 (admin-key-provision): the vault-stepup sheet's ADMIN-KEY ROTATION channel (used
  // when the stepup sheet is in mode 'rotate-admin'). Mirrors rotateRecovery — `secret` (the master
  // password) is a Uint8Array, NEVER sendActivated. Returns { ok }; false re-prompts (wrong master
  // password), true closes it (main mints the new admin keypair + opens vault-adminkey-show).
  rotateAdminKey: (payload) => ipcRenderer.invoke('menu-overlay:vault-rotate-admin', payload),
  // Mission 25 F1 leg 2: the vault-stepup sheet's REMOVE-ADMIN-KEY channel (mode 'remove-admin').
  // Same shape as rotateAdminKey; returns { ok, reason? }; true closes the sheet, no key display.
  removeAdminKey: (payload) => ipcRenderer.invoke('menu-overlay:vault-remove-admin', payload),
  // M12 F4 Leg 2 (key-rotation): the vault-change-master sheet's TWO-SECRET channel — `oldSecret` +
  // `newSecret` are Uint8Arrays (the confirm check is renderer-side), NEVER sendActivated. Returns
  // { ok }; false re-prompts (wrong old password), true closes it.
  changeMaster: (payload) => ipcRenderer.invoke('menu-overlay:vault-change-master', payload),
  // M12 F4 Leg 2 (key-rotation): the vault-recover sheet's TWO-SECRET channel — `recoverySecret` +
  // `newSecret` are Uint8Arrays (the confirm check is renderer-side), NEVER sendActivated. Returns
  // { ok }; false re-prompts (wrong recovery key), true closes it (the store installs the MRK).
  recoverMaster: (payload) => ipcRenderer.invoke('menu-overlay:vault-recover', payload),
  // M18 F2 L4 (compromise-mode rotation): the vault-compromise sheet's TWO-SECRET channel —
  // `oldSecret` + `newSecret` are Uint8Arrays (the confirm check is renderer-side), NEVER
  // sendActivated. Returns { ok, reason? }; ok:false re-prompts with the ruled inline copy per the
  // non-secret reason ('reuse'|'auth'|'busy'|…); ok:true closes it (main then opens the
  // dismiss-locked recovery-show sheet with the new one-time key — never this invoke reply).
  compromiseRotate: (payload) => ipcRenderer.invoke('menu-overlay:vault-compromise', payload),
  // M18 F2 L4: the vault-compromise-recover sheet's TWO-SECRET channel — the compromise flow's
  // recovery branch (`recoverySecret` + `newSecret`, Uint8Arrays). Same { ok, reason? } contract
  // as compromiseRotate above.
  compromiseRotateRecover: (payload) => ipcRenderer.invoke('menu-overlay:vault-compromise-recover', payload),
  // M12 F3 Leg 4: the recovery-show Copy — main owns the OS clipboard (string-only, the
  // chrome-clipboard-write precedent); a one-way send, sender-validated main-side.
  copyText: (text) => ipcRenderer.send('menu-overlay:copy-text', { text }),
  // (HISTORY: `captureSave` / `menu-overlay:vault-capture-save` retired Sortie 06, DD8 - capture Save
  // rides the four-guarded `save-prompt:save` channel of the corner save prompt's own preload.)
  // M15 F1 Leg 2 (flight DD4): the bookmark-edit sheet's DEDICATED submit
  // channel. Mirrors the invoke-with-result shape (no secret) — the sheet
  // needs the { ok } result back to keep the card open + show an inline error
  // on a pre-forward validation failure. `payload` carries { token, id,
  // action: 'save' | 'remove', name?, url? } — never a raw sendActivated
  // (channel-4 is string-only / 24-char capped; DD3-preserving).
  bookmarkEditSubmit: (payload) => ipcRenderer.invoke('menu-overlay:bookmark-edit-submit', payload),
  // M15 F3 Leg 5a (AC8): the bookmarks-overflow sheet's DEDICATED drop-index
  // channel. NOT channel-4 `sendActivated` — and the disqualifier is a SIDE
  // EFFECT, not payload size: `menu-overlay:activated` closes the sheet AND
  // forwards to the chrome's overflow dispatch, which for a `bookmark:<i>` id
  // NAVIGATES the current tab. (The 24-char cap applies only to `value`; `id` is
  // unbounded, so size was never the argument.) A one-way `send` like copyText —
  // the sheet needs no reply; main gates the message on sheet-sender identity,
  // open-token freshness, AND `menuType === 'bookmarks-overflow'`, then closes
  // the sheet and forwards the bare index to the owning chrome.
  overflowDrop: (payload) => ipcRenderer.send('menu-overlay:overflow-drop', payload),
  // M15 F3 Leg 5b (AC3): the bookmarks-overflow sheet's DRAG-LIFECYCLE channel —
  // the reverse direction, where the SHEET is the drag source. `{ token, phase:
  // 'start' | 'end', index? }`, one-way like overflowDrop. `start` carries the
  // dragged row's snapshot index and is gated main-side on sheet-sender identity
  // + open-token freshness + menuType === 'bookmarks-overflow'; `end` carries the
  // same token but is gated on sender identity ALONE, because by then the sheet
  // has legitimately blur-closed and no menuType/token could still match — its
  // freshness check moves to the chrome, the only party that can still evaluate
  // it (and `end` can only CANCEL a session, never cause a write).
  sheetDrag: (payload) => ipcRenderer.send('menu-overlay:sheet-drag', payload),
  // M20 F2 L3 (flight DD3): the cert-override sheet's DEDICATED proceed
  // channel — the flight's ONE security-decision channel. One-way payload
  // shape `{ token }` ONLY: the override key and the re-navigation target are
  // both derived main-side from the entry, never from anything the sheet
  // sends. An invoke (not send) — the sheet awaits { ok, reason? } to decide
  // whether to stay open with the "Couldn't proceed" status line. No other
  // method here is named `certOverride*`/`cert-override*` — that absence is
  // itself part of AC3's closure (grep-AC; the chrome preload exposes none
  // at all).
  certOverrideProceed: (payload) => ipcRenderer.invoke('menu-overlay:cert-override-proceed', payload)
});
