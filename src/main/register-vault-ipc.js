// @ts-check
'use strict';

// Electron-free registration for the guarded goldfinch://vault management surface
// (M12 Flight 3 / DD2). Every vault channel goes through registerInternalHandler
// (origin + session-identity gated) — a non-internal sender is rejected — mirroring
// register-settings-ipc.js. This is a SCAFFOLD: leg 1 lands only the metadata-only
// `internal-vault-state` read; later legs add CRUD / reveal / totp / access-key /
// setup / autolock handlers to THIS module.

const { GLOBAL_ID } = require('../shared/reserved-ids');
const { metadataOf } = require('../shared/vault-item-schema');
const { VaultLockedError } = require('./vault/vault-store');
const { mapVaultSheetError, VAULT_ITEM_COPY_CONFIG } = require('./vault/vault-sheet-errors');
const { parseOtpauth, totp, normalizeTotpField, totpSecondsRemaining } = require('./vault/vault-crypto');
const path = require('node:path');

// The manager-wide global vault's display label (the store keys it by GLOBAL_ID).
const GLOBAL_LABEL = 'Global';

/**
 * Wrap a handler body so a LOCKED store surfaces as a STRUCTURED `{ locked: true }`
 * result instead of a thrown error. A thrown error only serializes to a string
 * across `registerInternalHandler`, so the page could not `instanceof`-detect the
 * lock — it must receive an object it can branch on and route to the (leg-4) unlock
 * path. Any other error propagates (a rejected invoke) as before.
 * @template {any[]} A
 * @param {(...args: A) => any} fn
 * @returns {(...args: A) => any}
 */
function catchLocked(fn) {
  return (...args) => {
    try {
      return fn(...args);
    } catch (err) {
      if (err instanceof VaultLockedError) return { locked: true };
      throw err;
    }
  };
}

/**
 * Return the item to persist with its `totp` field normalized to the canonical
 * `otpauth://` URI string (M12 F3 Leg 3) — but ONLY when a `totp` is present AND
 * NOT in `unchangedSecrets`. A preserved (unchanged) totp is already the stored
 * canonical string and is resolved from the existing item by the store's
 * saveItemPreservingSecrets — re-normalizing an empty placeholder here would throw.
 * A malformed/out-of-range totp throws VaultFormatError (nothing is stored).
 * @param {any} item
 * @param {string[]} unchangedSecrets
 * @returns {any}
 */
function normalizeTotpForSave(item, unchangedSecrets) {
  if (!item || typeof item !== 'object') return item;
  if (typeof item.totp !== 'string' || item.totp.length === 0) return item;
  if (Array.isArray(unchangedSecrets) && unchangedSecrets.includes('totp')) return item;
  return { ...item, totp: normalizeTotpField(item.totp) };
}

/**
 * @param {object} args
 * @param {{ handle: (channel: string, fn: (...a: any[]) => any) => void }} args.ipcMain
 * @param {{ confirm: (event: any, request: any, info?: { interrupted?: boolean }) => Promise<string>, applies?: (event: any) => boolean, epoch?: () => number, itemWritten: (event: any, p: any) => void, itemCopied: (event: any, p: any) => void, itemDeleted: (vaultId: string, itemId: string) => void, dropAllGrants: () => void }} args.revealGate
 *        REQUIRED (leg `admin-reach`, DD2): the reveal gate (`reveal-gate.js`). Every handler here that
 *        returns a secret or lets the caller choose where an encrypted bundle is written asks it first;
 *        registration throws without it, so a registrar can never quietly skip the confirmation.
 * @param {(ipcMain: any, channel: string, handler: (...a: any[]) => any) => void} args.registerInternalHandler
 * @param {() => InstanceType<typeof import('./vault/vault-store').VaultStore>} args.getVaultStore
 *        Accessor for the memoized vault-store singleton (resolved per call so the
 *        handler always reads live lock/setup state).
 * @param {{ list: () => Array<{ id: string, name: string }> }} args.jars
 *        Injected because the store exposes no public vault-enumeration method — the
 *        handler composes the vault list itself as `'global' + jars.list()`.
 * @param {((bundle: any, savePath?: string) => Promise<{ ok?: boolean, canceled?: boolean, path?: string }>)} [args.vaultSaveBundle]
 *        Main-side export delegate (M12 F4 Leg 1): given a ciphertext-only bundle, writes it —
 *        with a pre-chosen `savePath` (the page Export modal) directly, else runs the save dialog
 *        (the jars delete-first offer). Injected because this module has no Electron `dialog` /
 *        `fs` handle. Gated — offline tests that omit it skip `internal-vault-export`.
 * @param {((target: string) => Promise<{ path?: string, canceled?: boolean }>)} [args.vaultPickSavePath]
 *        Main-side save-location picker (M12 F5 HAT, I14): runs the save dialog ONLY (no write) so
 *        the page Export modal can choose a location up front, then bind source→path at submit.
 *        Only needs Electron `dialog`. Gated — offline tests that omit it skip
 *        `internal-vault-pick-save-path`.
 * @param {(() => ({ admin: boolean, vaultIds: string[] } | null))} [args.getCompromiseReport]
 *        Session-held compromise-mode revocation report accessor (M18 F2 L4, flight DD6) — the
 *        page's persistent "Everything rotated" card renders from it. Optional: absent (offline
 *        harnesses) the state read reports `compromiseReport: null`.
 * @param {(() => void)} [args.clearCompromiseReport]
 *        Drops the session-held report — the page card's dismiss affordance. Gated — offline
 *        tests that omit it skip `internal-vault-compromise-dismiss`.
 * @param {(() => ({ route: 'change-master' | 'recover' } | null))} [args.getSeverOffer]
 *        M18 F3 L3 (DD7): the post-fresh-adopt sever offer's route projection — non-secret
 *        display state, computed from the offer's secretKind + the CURRENT lock state (so a
 *        lock/unlock flips the card's route live). Optional (offline harnesses omit it); absent,
 *        the state read reports `severOffer: null`. The offer's own dismiss is a
 *        register-browser-ipc.js channel (vaultImportSeverDismiss) — not this module's job.
 * @param {(() => void)} [args.broadcastVaultLockState]
 *        Squawk 0059: post-revoke page-refresh seam — re-broadcasts vault-lock-state after a
 *        real access-key revoke so other windows' vault pages re-list. Optional (offline
 *        tests omit it); absent, the revoke completes without a broadcast.
 */
function registerVaultIpc({
  ipcMain,
  revealGate,
  registerInternalHandler,
  getVaultStore,
  jars,
  vaultSaveBundle,
  vaultPickSavePath,
  getCompromiseReport,
  clearCompromiseReport,
  getSeverOffer,
  // Squawk 0059: the post-revoke page-refresh seam — main.js binds its
  // broadcastVaultLockState so a successful access-key revoke re-broadcasts the
  // (unchanged) lock state, which is the only channel OTHER windows' vault pages
  // refresh off (the revoking page re-lists its own view; a second window would
  // otherwise stay stale — the mint symmetry, see register-overlay-ipc.js).
  // Chrome's handlers are inert on the duplicate state (M18 F2). Optional
  // (offline tests omit it); a narrow bound function, never main's internals.
  broadcastVaultLockState
}) {
  if (!revealGate || typeof revealGate.confirm !== 'function') {
    throw new Error('registerVaultIpc: revealGate is required (leg admin-reach, DD2)');
  }
  for (const m of ['itemWritten', 'itemCopied', 'itemDeleted', 'dropAllGrants']) {
    if (typeof (/** @type {any} */ (revealGate)[m]) !== 'function') {
      throw new Error(`registerVaultIpc: revealGate.${m} is required (Mission 24 F2, item-write grants)`);
    }
  }
  /** @param {string} decision */
  const proceeds = (decision) => decision === 'not-applicable' || decision === 'confirmed';
  /** Marker: the metadata lookup could not be completed (not "no such item"). */
  const LOOKUP_FAILED = Symbol('lookup-failed');
  /**
   * The item's non-secret label from the metadata projection; `null` when there is genuinely no such
   * item (today's no-dialog path); `LOOKUP_FAILED` when the projection cannot be read or the payload
   * does not name an item by strings - the caller then refuses if the gate applies (fail-closed). A
   * LOCKED vault throws `VaultLockedError` out of here so the caller answers `{ locked: true }` before
   * any dialog.
   * @param {unknown} vaultId
   * @param {unknown} itemId
   * @param {boolean} touch  false for the code poll: the projection read must not re-arm the idle timer
   * @returns {{ title: string } | null | typeof LOOKUP_FAILED}
   */
  function itemMeta(vaultId, itemId, touch) {
    if (typeof vaultId !== 'string' || typeof itemId !== 'string') return LOOKUP_FAILED;
    try {
      const meta = getVaultStore()
        .listItemsMeta(vaultId, { touch })
        .find((/** @type {any} */ m) => m && m.id === itemId);
      return meta ? { title: typeof meta.title === 'string' ? meta.title : '' } : null;
    } catch (err) {
      if (err instanceof VaultLockedError) throw err;
      return LOOKUP_FAILED;
    }
  }
  /**
   * One log line when the gate's copy note is skipped (squawk 0223): the reason code and channel only,
   * never an id or title. console.warn is the precedent (register-overlay-ipc.js `[cert-override-proceed]`).
   * @param {string} reason
   */
  function noteSkipped(reason) {
    console.warn(`[internal-vault-item-copy] ${reason}`);
  }
  /**
   * After a copy that wrote an item: resolve the destination id and tell the gate. Strings only, checked
   * before any comparison; skips when the written id is not exactly determined.
   * @param {any} event
   * @param {any} result
   * @param {{ sourceVaultId: unknown, itemId: unknown, destVaultId: unknown, matchId: unknown }} p
   * @param {Set<string> | null} idsBefore
   */
  function noteCopy(event, result, { sourceVaultId, itemId, destVaultId, matchId }, idsBefore) {
    const outcome = result && result.outcome;
    if (outcome !== 'replaced' && outcome !== 'copied' && outcome !== 'kept-both') return;
    if (typeof sourceVaultId !== 'string' || typeof itemId !== 'string' || typeof destVaultId !== 'string') return;
    /** @type {string | null} */
    let destItemId = null;
    if (outcome === 'replaced') {
      if (typeof matchId === 'string') destItemId = matchId;
    } else if (!idsBefore) {
      noteSkipped('copy-note-no-baseline');
    } else {
      const added = getVaultStore()
        .listItemsMeta(destVaultId, { touch: false })
        .map((/** @type {any} */ m) => m && m.id)
        .filter((/** @type {any} */ id) => typeof id === 'string' && !idsBefore.has(id));
      if (added.length === 1) destItemId = added[0];
      else noteSkipped(added.length === 0 ? 'copy-note-no-new-id' : 'copy-note-ambiguous-new-id');
    }
    if (destItemId === null) return;
    const live = itemMeta(destVaultId, destItemId, false);
    revealGate.itemCopied(event, {
      srcVaultId: sourceVaultId,
      srcItemId: itemId,
      destVaultId,
      destItemId,
      titleAfter: live !== LOOKUP_FAILED && live ? live.title : null
    });
  }
  /** The grant epoch, read before a confirmation opens (a lock bumps it). */
  const epochNow = () => (typeof revealGate.epoch === 'function' ? revealGate.epoch() : 0);
  /**
   * True when the vault was locked and unlocked again while a confirmation was open: the operator
   * confirmed for a vault session that no longer exists, so nothing is read. A vault that is locked NOW
   * is not this case (the read answers `{ locked: true }` as ever).
   * @param {number} epochAtOpen
   */
  function lockStraddled(epochAtOpen) {
    if (epochNow() === epochAtOpen) return false;
    const store = getVaultStore();
    return typeof store.isUnlocked === 'function' ? store.isUnlocked() : true;
  }
  /**
   * Today's handler body for one gated per-item read, with the gate in front of the store call. The
   * locked mapping is explicit (the synchronous `catchLocked` cannot wrap an awaited gate): a locked
   * vault answers before any dialog, and again if it locked while the dialog was up.
   * @param {'reveal'|'code'} action
   * @param {string} channel
   * @param {{ code: null } | {}} refusal  the refusal shape (`refused` is added)
   * @param {(vaultId: string, itemId: string) => any} read  the store-side read, run exactly as today
   */
  function gatedItemRead(action, channel, refusal, read) {
    return async (/** @type {any} */ event, /** @type {any} */ payload) => {
      const { vaultId, itemId } = payload || {};
      try {
        const meta = itemMeta(vaultId, itemId, action !== 'code');
        if (meta === LOOKUP_FAILED) {
          // Fail closed: when the gate applies, an unreadable lookup is a refusal, never an ungated read.
          if (typeof revealGate.applies !== 'function' || revealGate.applies(event)) {
            return { ...refusal, refused: 'not-confirmed' };
          }
        } else if (meta) {
          const epochAtOpen = epochNow();
          /** @type {{ interrupted?: boolean }} */
          const info = {};
          const decision = await revealGate.confirm(
            event,
            {
              channel,
              action,
              subject: meta.title,
              grant: { vaultId, itemId }
            },
            info
          );
          // `busy` (another dialog was open; nobody was asked) and a `gone` the operator did not cause (the
          // tab is not in front, stopped being in front, or real input reached the window - fix 1 of leg
          // `hat-and-alignment`) ride beside the usual refusal so the page can retry instead of latching
          // "not shown"; every other decision keeps today's bare shape (a navigation `gone` included).
          if (decision === 'busy' || (decision === 'gone' && info.interrupted === true)) {
            return { ...refusal, refused: 'not-confirmed', busy: true };
          }
          if (!proceeds(decision) || lockStraddled(epochAtOpen)) return { ...refusal, refused: 'not-confirmed' };
        }
        return read(vaultId, itemId);
      } catch (err) {
        if (err instanceof VaultLockedError) return { locked: true };
        throw err;
      }
    };
  }
  /**
   * The vault(s) an export names, from main's own data (never the page's payload text).
   * @param {unknown} target  a vault id, or null for the whole profile
   */
  function exportSubject(target) {
    if (target === null || target === undefined) return 'the whole profile (every vault)';
    if (target === GLOBAL_ID) return GLOBAL_LABEL;
    try {
      const jar = jars.list().find((j) => j.id === target);
      if (jar) return jar.name;
    } catch {
      // fall through to the generic label
    }
    return 'one vault';
  }
  /**
   * The destination folder's NAME for a pre-chosen save path (a path the page supplied): its parent
   * folder's basename. No path (the save dialog runs later) names nothing.
   * @param {unknown} savePath
   */
  function exportDestination(savePath) {
    if (typeof savePath !== 'string' || savePath === '') return undefined;
    return path.basename(path.dirname(savePath)) || undefined;
  }
  // Page state: the manager-wide `global` vault followed by each persistent jar's
  // vault, as { vaultId, label }. When the store is UNLOCKED each row also carries
  // a metadata-only item `count` (via listItemsMeta — no secret, no plaintext); when
  // LOCKED the count is OMITTED and the read stays NON-THROWING (labels need no MRK).
  registerInternalHandler(ipcMain, 'internal-vault-state', () => {
    const store = getVaultStore();
    const unlocked = store.isUnlocked();
    const vaults = [{ vaultId: GLOBAL_ID, label: GLOBAL_LABEL }];
    for (const jar of jars.list()) {
      // Defense in depth (M12 F1): jars.js reserves the `global` id, so no
      // persistent jar can hold it — but never double-list the reserved sentinel.
      if (jar.id === GLOBAL_ID) continue;
      vaults.push({ vaultId: jar.id, label: jar.name });
    }
    if (unlocked) {
      for (const row of vaults) {
        // Guarded on isUnlocked() above; still per-vault try/catch so a single
        // corrupt/absent vault can never make the whole state read throw.
        try {
          row.count = store.listItemsMeta(row.vaultId).length;
        } catch {
          // leave count omitted — non-throwing.
        }
      }
    }
    const setUp = store.isSetUp();
    // M18 F2 L4 (flight DD1/DD6): two additive NON-SECRET fields. `adminProvisioned`
    // (derived from `adminLockState()`, which reads manager.json fields — readable locked) drives the
    // Master-key section's provision state; false pre-setup, and try/caught so a
    // corrupt manager degrades to false rather than making this read throw (this
    // handler has always been non-throwing). `compromiseReport` is the session-held
    // revocation report behind the persistent "Everything rotated" card — null when
    // no rotation happened this session (or the accessor isn't wired).
    let adminProvisioned = false;
    // Four-state admin lock ('none' | 'retired' | 'current' | 'both') for the page's status line;
    // 'none' when not set up or on a read failure.
    let adminLock = 'none';
    if (setUp) {
      try {
        adminLock = store.adminLockState();
        adminProvisioned = adminLock !== 'none';
      } catch {
        adminLock = 'none';
        adminProvisioned = false;
      }
    }
    return {
      setUp,
      unlocked,
      vaults,
      adminProvisioned,
      adminLock,
      compromiseReport: getCompromiseReport ? getCompromiseReport() : null,
      // M18 F3 L3 (DD7): the post-fresh-adopt sever offer's route — null when no offer is
      // pending (or the accessor isn't wired, offline harnesses).
      severOffer: getSeverOffer ? getSeverOffer() : null
    };
  });

  // Explicit global LOCK (M12 F5 HAT batch 1, I6). The vault page's "Lock now" button
  // invokes this to zeroize ALL vault keys immediately. `lockNow()` is global (clears every
  // vaultKey + the MRK) and idempotent — a no-op when already locked — and its onLock hook
  // ALREADY broadcasts `vault-lock-state` to every chrome + internal page, so this handler
  // must NOT re-broadcast (double-broadcast). Carries NO secret in either direction;
  // registerInternalHandler rejects any non-internal sender before the body runs.
  registerInternalHandler(ipcMain, 'internal-vault-lock', () => {
    getVaultStore().lockNow();
    return { ok: true };
  });

  // Compromise-report DISMISS (M18 F2 L4, flight DD6). The page card's dismiss
  // affordance — clones the internal-vault-lock bare-IPC idiom above: an
  // origin-gated internal handler that mutates main-side state and returns
  // { ok: true }, carrying NO secret in either direction and broadcasting
  // nothing (the page refreshes itself after the invoke resolves). Gated on the
  // clearCompromiseReport injection (offline tests omit it).
  if (clearCompromiseReport) {
    registerInternalHandler(ipcMain, 'internal-vault-compromise-dismiss', () => {
      clearCompromiseReport();
      return { ok: true };
    });
  }

  // Per-jar vault-file presence (M12 F4 Leg 6). Answers "does THIS jar have a
  // `.gfvault` file" so the jars page's Delete confirm can decide whether to surface
  // the export-first offer. `internal-vault-state` cannot answer this — it enumerates
  // every jar regardless of file presence and its item count is locked-ambiguous. A
  // pure filesystem probe: needs no MRK, non-throwing on a locked store, non-secret.
  registerInternalHandler(ipcMain, 'internal-vault-has', (_event, vaultId) => {
    if (typeof vaultId !== 'string') return { present: false };
    return { present: getVaultStore().hasVault(vaultId) };
  });

  // Metadata-only item list for one vault (DD10). Returns { items } (no secret) or
  // the structured { locked: true }. `vaultId` is the row id from internal-vault-state.
  registerInternalHandler(
    ipcMain,
    'internal-vault-list',
    catchLocked((_event, vaultId) => {
      return { items: getVaultStore().listItemsMeta(vaultId) };
    })
  );

  // Explicit single-item reveal (DD6). Returns the FULL item (incl. secrets) for the
  // requested id ONLY — { item } (item null when absent) — or { locked: true }.
  registerInternalHandler(
    ipcMain,
    'internal-vault-reveal',
    gatedItemRead('reveal', 'internal-vault-reveal', {}, (vaultId, itemId) => ({
      item: getVaultStore().revealItem(vaultId, itemId)
    }))
  );

  // Full-item save with the OUT-OF-BAND unchanged-secret signal (DD3/DD6):
  // { item, unchangedSecrets:[names] } → saveItemPreservingSecrets. Returns the saved
  // item's METADATA only (never echoes a secret back to the page) or { locked: true }.
  //
  // TOTP ENROLLMENT (M12 F3 Leg 3): normalize the `totp` field to the canonical
  // `otpauth://` URI string — but ONLY when it is present AND NOT in unchangedSecrets
  // (an unchanged/preserved totp is already the stored canonical string; the store
  // pulls it from the existing item, so re-normalizing here would be wrong). A
  // malformed/out-of-range totp throws VaultFormatError (propagates as a rejected
  // invoke — nothing is stored), NOT caught by catchLocked (that's lock-only).
  registerInternalHandler(
    ipcMain,
    'internal-vault-item-save',
    catchLocked((event, payload) => {
      const { vaultId, item, unchangedSecrets } = payload || {};
      const unchanged = unchangedSecrets || [];
      const toSave = normalizeTotpForSave(item, unchanged);
      // Gate bookkeeping (Mission 24 F2): the stored title BEFORE the write; never changes the reply.
      /** @type {string | null} */
      let titleBefore = null;
      try {
        const before = itemMeta(vaultId, item && item.id, false);
        if (before !== LOOKUP_FAILED && before) titleBefore = before.title;
      } catch {
        titleBefore = null;
      }
      const saved = getVaultStore().saveItemPreservingSecrets(vaultId, toSave, unchanged);
      try {
        if (typeof vaultId === 'string' && saved && typeof saved.id === 'string') {
          revealGate.itemWritten(event, {
            vaultId,
            itemId: saved.id,
            kind:
              titleBefore !== null && Array.isArray(unchanged) && unchanged.length > 0 ? 'kept-secrets' : 'new-secrets',
            titleBefore
          });
        }
      } catch {
        // the gate's bookkeeping can never change the reply
      }
      return { item: metadataOf(saved) };
    })
  );

  // Live TOTP code (M12 F3 Leg 3 / DD4): MRK-gated single-item reveal → compute the
  // current code + seconds-remaining IN MAIN and return { code, secondsRemaining }
  // ONLY. The seed NEVER crosses this channel (the page's live display needs no
  // seed). { code: null } when the item has no totp (or is absent); { locked: true }
  // when the store is locked. The page polls per-period and counts down locally.
  registerInternalHandler(
    ipcMain,
    'internal-vault-totp-code',
    gatedItemRead('code', 'internal-vault-totp-code', { code: null }, (vaultId, itemId) => {
      // `totp` is a login-only field carried verbatim on the opaque item payload; the
      // store's VaultItem typedef declares only the shared keys, so read it as `any`.
      const item = /** @type {any} */ (getVaultStore().revealItem(vaultId, itemId, { touch: false }));
      if (!item || !item.totp) return { code: null };
      const p = parseOtpauth(item.totp);
      const nowMs = Date.now();
      return {
        code: totp(p.secret, p, nowMs),
        secondsRemaining: totpSecondsRemaining(p.period, nowMs)
      };
    })
  );

  // Delete an item by id. Returns { deleted } (false on a missing id) or { locked: true }.
  registerInternalHandler(
    ipcMain,
    'internal-vault-item-delete',
    catchLocked((_event, payload) => {
      const { vaultId, itemId } = payload || {};
      const deleted = getVaultStore().deleteItem(vaultId, itemId);
      try {
        if (deleted === true && typeof vaultId === 'string' && typeof itemId === 'string') {
          revealGate.itemDeleted(vaultId, itemId);
        }
      } catch {
        // the gate's bookkeeping can never change the reply
      }
      return { deleted };
    })
  );

  // Copy an item into another vault (Sortie 04 DD1/DD3/DD7). Fully MAIN-SIDE: the page sends only
  // ids plus the operator's resolution/matchId; the store plans + writes the destination at most
  // once and answers an outcome (a collision answers `needs-resolution` with NON-SECRET match
  // metadata only). Async, so catchLocked's sync try/catch can't wrap it — VaultLockedError is
  // hand-mapped to `{ locked: true }` (the internal-vault-export precedent); busy/state ride as
  // reasons via VAULT_ITEM_COPY_CONFIG; any other error rethrows unchanged. No broadcast (a second
  // window is stale until its next refresh, exactly as after save/delete). No MCP surface.
  registerInternalHandler(ipcMain, 'internal-vault-item-copy', async (event, payload) => {
    const { sourceVaultId, itemId, destVaultId, resolution, matchId } = payload || {};
    try {
      // Gate bookkeeping (Mission 24 F2): the destination's item ids before the copy (copyItem is
      // synchronous, so nothing interleaves); never changes the reply.
      /** @type {Set<string> | null} */
      let idsBefore = null;
      try {
        if (typeof destVaultId === 'string') {
          idsBefore = new Set(
            getVaultStore()
              .listItemsMeta(destVaultId, { touch: false })
              .map((/** @type {any} */ m) => m && m.id)
          );
        }
      } catch {
        idsBefore = null;
      }
      const result = getVaultStore().copyItem(sourceVaultId, itemId, destVaultId, { resolution, matchId });
      try {
        noteCopy(event, result, { sourceVaultId, itemId, destVaultId, matchId }, idsBefore);
      } catch {
        // the gate's bookkeeping can never change the reply
      }
      return { ok: true, ...result };
    } catch (err) {
      if (err instanceof VaultLockedError) return { locked: true };
      const mapped = mapVaultSheetError(err, VAULT_ITEM_COPY_CONFIG);
      if (mapped === null) throw err;
      return mapped;
    }
  });

  // Access-key management (M12 F3 Leg 5, flight DD5 / mission durable-grant step-up).
  // These are the vault-store `access` ENVELOPES (mintAccessKey/revokeAccessKey), NOT
  // the MCP `automationKeyHashes` transport tokens. Minting requires a fresh master
  // password on the chrome-owned vault-stepup sheet (register-overlay-ipc.js) — it does
  // NOT ride an internal channel. These two channels cover LIST + REVOKE only; no secret
  // ever crosses either (keyIds are plaintext envelope fingerprints).

  // List a vault's access-key grants by keyId ONLY (no secret — grep AC). MRK-gated →
  // structured { locked: true } via catchLocked; the store's listAccessKeys resolves the
  // target through _resolveTarget (burner/unknown rejected). `vaultId` is the row id.
  registerInternalHandler(
    ipcMain,
    'internal-vault-accesskey-list',
    catchLocked((_event, vaultId) => {
      return { keys: getVaultStore().listAccessKeys(vaultId) };
    })
  );

  // Revoke an access key by keyId — immediate (envelope deletion). The store's
  // revokeAccessKey takes a RAW vaultId (unlike mint/list, which _resolveTarget
  // internally), so the handler resolves the caller's target through the store's PUBLIC
  // resolveTarget FIRST — rejecting a burner/unknown/traversal target with no raw-path
  // construction, the same main-side authority for symmetry. A VaultStateError (bad
  // target) propagates as a rejected invoke; a LOCKED store surfaces { locked: true } via
  // catchLocked (revokeAccessKey's _requireMrk throws VaultLockedError). Returns
  // { revoked } (false for a stale keyId — the page refresh reflects reality).
  registerInternalHandler(
    ipcMain,
    'internal-vault-accesskey-revoke',
    catchLocked((_event, payload) => {
      const { vaultId, keyId } = payload || {};
      const store = getVaultStore();
      const revoked = store.revokeAccessKey(store.resolveTarget(vaultId), keyId);
      // Squawk 0059 (the mint symmetry): a REAL envelope deletion re-broadcasts
      // vault-lock-state so any other window's open vault page re-lists its access
      // keys. A stale keyId ({ revoked:false }) wrote nothing — no broadcast.
      if (revoked) broadcastVaultLockState?.();
      return { revoked };
    })
  );

  // Portable EXPORT (M12 F4 Leg 1 / DD1 — Option A). Fully MAIN-SIDE: build the ciphertext-only
  // bundle from the store (exportVault requires unlocked → VaultLockedError → { locked: true }),
  // then hand it to the injected save-dialog delegate which writes the chosen path. The bundle
  // (all ciphertext + kdf + admin PUBLIC key) never transits to the page — the internal page is
  // sandbox:true and can't write files anyway. NO password is entered anywhere (the export is a
  // frictionless unlock-window op). catchLocked is lock-only; exportVault is synchronous, so its
  // VaultLockedError is mapped here explicitly (the async wrapper would swallow catchLocked's
  // synchronous try/catch). Gated on the vaultSaveBundle injection (offline tests omit it).
  if (vaultSaveBundle) {
    registerInternalHandler(ipcMain, 'internal-vault-export', async (event, target, savePath) => {
      let bundle;
      try {
        // Leg `admin-reach` (DD2): the caller picks where an encrypted bundle lands, so the gate sits
        // BEFORE the bundle is built. A locked store answers first (no dialog for a request that would fail).
        const store = getVaultStore();
        if (typeof store.isUnlocked === 'function' && !store.isUnlocked()) return { locked: true };
        const epochAtOpen = epochNow();
        const decision = await revealGate.confirm(event, {
          channel: 'internal-vault-export',
          action: 'export',
          subject: exportSubject(target),
          destination: exportDestination(savePath)
        });
        if (!proceeds(decision) || lockStraddled(epochAtOpen)) {
          return { ok: false, canceled: true, refused: 'not-confirmed' };
        }
        // L3: the STORE's exportVault stays single-arg — the target-only build is the invariant a
        // unit test pins. The pre-chosen save PATH is handled entirely by the main-side save
        // delegate, never threaded into the store.
        bundle = getVaultStore().exportVault(target);
      } catch (err) {
        if (err instanceof VaultLockedError) return { locked: true };
        throw err;
      }
      // Dual-mode (M12 F5 HAT, I14): with a pre-chosen savePath (the page Export modal picked the
      // location up front) write directly; without one (the jars delete-first offer) run the dialog.
      return await vaultSaveBundle(bundle, typeof savePath === 'string' ? savePath : undefined);
    });
  }

  // Whole-profile portable EXPORT (M18 F3 L3 / DD1 ruling 7). The vault page's Export modal now
  // exports the WHOLE PROFILE (v2 bundle) — one bundle, one secret, the operator's mission
  // ruling; the per-vault source select is retired from that modal. Mirrors internal-vault-export
  // byte-for-byte (exportProfile requires unlocked → VaultLockedError → { locked: true }; the
  // bundle never transits to the page), differing only in WHICH store method builds the bundle
  // and in carrying `carried` on a successful write, so the page's completion surface can state
  // which vaults were exported. The jars page's delete-time single-vault export
  // (`exportVault`/internal-vault-export) is UNTOUCHED — a deliberately separate, intentional
  // caller. Gated on vaultSaveBundle.
  //
  // M18 F3 L5 (ruling 4c): `exportProfile()` now returns `{ bundle, carried }` — `carried` is a
  // MAIN-PROCESS-ONLY parallel list of the real jar/Global NAMES (built by the store from its own
  // pre-encryption local enumeration), never a bundle-vault id/handle. It is NEVER attached to
  // `bundle` before the save call, so it can never be serialized into the bundle file — only
  // `bundle` itself is handed to `vaultSaveBundle`. The reply forwards `carried` as-is; the page
  // (`vault.js:634-654`) consumes it directly as names, no id→name lookup needed any more (the
  // bundle's own vaults now carry opaque entryHandles, not name-slug ids).
  if (vaultSaveBundle) {
    registerInternalHandler(ipcMain, 'internal-vault-export-profile', async (event, savePath) => {
      let built;
      try {
        // Leg `admin-reach` (DD2): as internal-vault-export - confirm BEFORE the bundle is built.
        const store = getVaultStore();
        if (typeof store.isUnlocked === 'function' && !store.isUnlocked()) return { locked: true };
        const epochAtOpen = epochNow();
        const decision = await revealGate.confirm(event, {
          channel: 'internal-vault-export-profile',
          action: 'export',
          subject: exportSubject(null),
          destination: exportDestination(savePath)
        });
        if (!proceeds(decision) || lockStraddled(epochAtOpen)) {
          return { ok: false, canceled: true, refused: 'not-confirmed' };
        }
        built = getVaultStore().exportProfile();
      } catch (err) {
        if (err instanceof VaultLockedError) return { locked: true };
        throw err;
      }
      const res = await vaultSaveBundle(built.bundle, typeof savePath === 'string' ? savePath : undefined);
      if (res && res.ok) {
        return { ...res, carried: built.carried, skipped: built.skipped };
      }
      return res;
    });
  }

  // Save-location PICK (M12 F5 HAT, I14). The page's Export modal picks a location up front via the
  // save dialog (main-side) BEFORE binding a source vault — it holds NO main-side state (unlike
  // import): the chosen path round-trips to the page and back on submit (bound source→path in the
  // export handler above). Runs the save dialog ONLY — no bundle build, no write. Gated on the
  // vaultPickSavePath injection (offline tests omit it).
  if (vaultPickSavePath) {
    registerInternalHandler(ipcMain, 'internal-vault-pick-save-path', async (_event, target) => {
      return await vaultPickSavePath(target);
    });
  }
}

module.exports = { registerVaultIpc };
