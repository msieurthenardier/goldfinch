/**
 * Global type declarations for the menu-overlay sheet page (M05 Flight 8, Leg 2).
 * Mirrors the contextBridge surface exposed by src/preload/menu-overlay-preload.js.
 *
 * NOTE: the sheet document has window.menuOverlay, NOT window.goldfinch (the
 * project-wide renderer-globals.d.ts makes the chrome bridge *appear* typed here
 * too — it is absent at runtime). Same shim pattern as find-overlay-globals.d.ts.
 */

/** The serialized menu model delivered on menu-overlay:init (channel 3). The
 * model is template-shaped per menuType (Leg 3): `menu` items
 * {id,label,color?,variant?}; `info-popup` rows {type:'note'|'row'|'action',…};
 * `input-dialog` uses a fixed layout (model may be empty). */
interface MenuOverlayInitPayload {
  menuType: string;
  model: Array<{
    id?: string;
    label?: string;
    color?: string;
    variant?: string;
    type?: 'item' | 'separator' | 'note' | 'row' | 'action';
    text?: string;
    value?: string;
  }>;
  anchor: { alignRight?: number; alignLeft?: number; x?: number; y: number };
  startIndex?: number;
  token: number;
  /** Opt-in: this menu must survive — and hold OS focus across — a focus steal by its
   * own guest (the locked-vault unlock-to-save prompt, spawned by a submit that also
   * navigates the page). Absent/false = the ordinary blur-dismissable behavior. */
  keepFocus?: boolean;
  /** Leg `vault-picker-controls`: the vault picker's destination display string (the "Fill on ..." line). */
  destination?: string;
}

interface MenuOverlayBridge {
  version: number;
  /** process.platform, carried from Leg 1. */
  platform: string;
  /** main → sheet: render + open a menu from the model (channel 3). */
  onInit(cb: (d: MenuOverlayInitPayload) => void): void;
  /** main → sheet: EAGER DOM SCRUB on every menu close (M15 F3 L1, DD1f). No payload.
   * The handler runs report.silence() + menuController.closeAll() so the shared sheet
   * document never retains a closed menu's content — the premise the automation
   * resolver's sheet admission rests on. Optional so an older preload degrades to the
   * pre-DD1f lazy scrub rather than throwing at boot. */
  onCloseReset?(cb: () => void): void;
  /** sheet → main: an item was activated (channel 4). `value` (Leg 3) is the
   * input-dialog's text — main validates (string, ≤24) before forwarding. */
  sendActivated(payload: { id: string; token: number; value?: string }): void;
  /** sheet → main: the menu dismissed (channel 5). */
  sendDismissed(payload: { reason: string; token: number }): void;
  /** sheet → main: a keep-focus menu lost OS focus (no payload). Main re-grabs it for
   * the sheet — gated on sheet identity, the window still being focused, and the menu's
   * own `keepFocus` opt-in. Optional so an older preload simply never re-grabs. */
  requestFocus?(): void;
  /** sheet → main: the DEDICATED vault-unlock secret channel (M12 F2, DD4). The
   * master password rides as a Uint8Array (never channel-4 activated). Returns
   * { ok } — false re-prompts the sheet (wrong password); true closes it. */
  unlockVault(payload: { token: number; secret: Uint8Array }): Promise<{ ok: boolean }>;
  /** sheet → main: the DEDICATED auth-basic credential channel (M14 F1 L2, DD2). The
   * password rides as a Uint8Array `secret` beside the NON-SECRET username (never
   * channel-4 activated). Returns { answered } — false re-prompts (challenge gone);
   * true closes it (the main-side auth store owns the 'activated' close). */
  authSubmit(payload: {
    token: number;
    username: string;
    secret: Uint8Array;
  }): Promise<{ answered: boolean; reason?: string }>;
  /** sheet → main: the DEDICATED vault-set master-password setup channel (M12 F3 Leg 4).
   * Mirrors unlockVault — the password rides as a Uint8Array. Returns { ok }; false
   * re-prompts the sheet, true closes it (main also opens vault-recovery-show). */
  setupVault(payload: { token: number; secret: Uint8Array }): Promise<{ ok: boolean }>;
  /** sheet → main: the DEDICATED vault-stepup access-key MINT channel (M12 F3 Leg 5).
   * Mirrors setupVault — the master password rides as a Uint8Array — plus the NON-SECRET
   * target vault id. Returns { ok }; false re-prompts (wrong step-up password), true closes
   * it (main also opens vault-accesskey-show with the minted secret). */
  stepupMint(payload: { token: number; secret: Uint8Array; target?: string }): Promise<{ ok: boolean }>;
  /** sheet → main: the DEDICATED vault-import bundle-unlock channel (M12 F4 Leg 1). Mirrors
   * setupVault — the secret rides as a Uint8Array — plus the NON-SECRET secretKind
   * (master | recovery). The destination target + the bundle are held main-side. Returns
   * { ok, reason? }; ok:false re-prompts (wrong secret) or, with reason:'collision' (M12 F5 HAT
   * tail), surfaces a truthful "already exists" message; ok:true closes it (main runs the import). */
  importVault(payload: {
    token: number;
    secret: Uint8Array;
    secretKind: 'master' | 'recovery';
  }): Promise<{ ok: boolean; reason?: string }>;
  /** sheet → main: the DEDICATED recovery-key ROTATION channel (M12 F4 Leg 2). Used when the
   * reused vault-stepup sheet is in mode 'rotate-recovery'; the master password rides as a
   * Uint8Array. Returns { ok }; false re-prompts (wrong master password), true closes it (main
   * mints the new recovery key + opens vault-recovery-show). */
  rotateRecovery(payload: { token: number; secret: Uint8Array }): Promise<{ ok: boolean }>;
  /** sheet → main: the DEDICATED admin-key ROTATION/PROVISION channel (M12 F4 Leg 3). Used when the
   * reused vault-stepup sheet is in mode 'rotate-admin'; the master password rides as a Uint8Array.
   * Returns { ok }; false re-prompts (wrong master password), true closes it (main mints the new
   * admin key + opens vault-adminkey-show). */
  rotateAdminKey(payload: { token: number; secret: Uint8Array }): Promise<{ ok: boolean }>;
  /** sheet → main: the REMOVE-ADMIN-KEY channel (Mission 25 F1 leg 2). Used when the reused
   * vault-stepup sheet is in mode 'remove-admin'. Returns { ok, reason? }; true closes the sheet. */
  removeAdminKey(payload: { token: number; secret: Uint8Array }): Promise<{ ok: boolean; reason?: string }>;
  /** sheet → main: the DEDICATED master-password CHANGE channel (M12 F4 Leg 2). The old + new
   * master passwords ride as Uint8Arrays (the confirm check is renderer-side). Returns { ok };
   * false re-prompts (wrong old password), true closes it. */
  changeMaster(payload: { token: number; oldSecret: Uint8Array; newSecret: Uint8Array }): Promise<{ ok: boolean }>;
  /** sheet → main: the DEDICATED RECOVER-after-forgotten-master channel (M12 F4 Leg 2). The
   * recovery key + new master password ride as Uint8Arrays (the confirm check is renderer-side).
   * Returns { ok }; false re-prompts (wrong recovery key), true closes it (the store installs the
   * MRK — the user ends unlocked). */
  recoverMaster(payload: {
    token: number;
    recoverySecret: Uint8Array;
    newSecret: Uint8Array;
  }): Promise<{ ok: boolean }>;
  /** sheet → main: the DEDICATED compromise-mode rotation channel (M18 F2 L4), master
   * branch. Current + new master passwords ride as Uint8Arrays (confirm check is
   * renderer-side). Returns { ok, reason? }; false re-prompts with the ruled inline copy
   * per the non-secret reason, true closes it (main opens the dismiss-locked
   * recovery-show sheet — the one-time key never rides this reply). */
  compromiseRotate(payload: {
    token: number;
    oldSecret: Uint8Array;
    newSecret: Uint8Array;
  }): Promise<{ ok: boolean; reason?: string }>;
  /** sheet → main: the compromise flow's RECOVERY branch (M18 F2 L4). The recovery key +
   * new master password ride as Uint8Arrays. Same { ok, reason? } contract as
   * compromiseRotate. */
  compromiseRotateRecover(payload: {
    token: number;
    recoverySecret: Uint8Array;
    newSecret: Uint8Array;
  }): Promise<{ ok: boolean; reason?: string }>;
  /** sheet → main: copy a string to the OS clipboard (M12 F3 Leg 4 recovery-show Copy).
   * One-way; sender-validated main-side. */
  copyText(text: string): void;
  /** sheet → main: the DEDICATED bookmark-edit submit channel (M15 F1 Leg 2, flight
   * DD4) — no secret, but the same request/response discipline. `action:'save'` carries
   * the current name/url field values; `action:'remove'` carries neither. Returns
   * { ok }; false keeps the card open with a generic inline error (rejection path (a) —
   * a pre-forward validation failure), true means main already closed the sheet
   * (close-only-on-success). */
  bookmarkEditSubmit(payload: {
    token: number;
    id: string;
    action: 'save' | 'remove';
    name?: string;
    url?: string;
  }): Promise<{ ok: boolean }>;
  /** sheet → main: the DEDICATED bookmarks-overflow DROP-INDEX channel (M15 F3 Leg 5a,
   * AC8). One-way — a bar item was released over the sheet's row list at snapshot-local
   * insertion index `index`. Carries NO bookmark id, url, or jar: the chrome resolves all
   * three from its own dragstart-time hold, so this message cannot be aimed. Main gates it
   * on sheet-sender identity + open-token freshness + menuType === 'bookmarks-overflow'.
   * Optional so an older preload degrades to an inert sheet rather than throwing. */
  overflowDrop?(payload: { token: number; index: number }): void;
  /** sheet → main: the bookmarks-overflow DRAG-LIFECYCLE channel (M15 F3 Leg 5b, AC3) —
   * the reverse direction, where the sheet's rows are the drag SOURCE. One-way.
   * `phase:'start'` carries the dragged row's snapshot-local `index` (the sheet knows no
   * bookmark id and no url — DD9); `phase:'end'` carries only the same token. Main gates
   * `start` on sheet-sender identity + open-token freshness + menuType ===
   * 'bookmarks-overflow', and `end` on sender identity alone — by then the sheet has
   * legitimately blur-closed, so the token/menuType freshness check moves to the chrome,
   * the only party that can still evaluate it.
   * Optional so an older preload degrades to an inert sheet rather than throwing. */
  sheetDrag?(payload: { token: number; phase: 'start' | 'end'; index?: number }): void;
  /** sheet → main: the DEDICATED cert-override proceed channel (Mission 20 Flight 2
   * Leg 3, flight DD3) — the flight's ONE security-decision invoke. Payload carries
   * ONLY the open token; the override key and re-navigation target are both derived
   * main-side from the active tab's entry, never from anything sent here. Returns
   * { ok }; true means main already closed the sheet (proceeded); false ('sender' |
   * 'token' | 'menu-type' | 'entry') keeps the card open with the status line. */
  certOverrideProceed(payload: { token: number }): Promise<{ ok: boolean; reason?: string }>;
}

interface Window {
  menuOverlay: MenuOverlayBridge;
}
