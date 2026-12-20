// @ts-check
'use strict';

// Mission 27 Flight 1 (leg `local-pdf-tab-extraction`, finding #30): the local-PDF create branch and the
// history re-arm, lifted verbatim out of `register-tab-ipc.js`. Electron-free: every live handle is injected.
// `rearmFor` is the ONE re-arm site and is called only from `register-tab-ipc.js` `runNavigateVerb`'s
// reload / reloadIgnoringCache / goBack / goForward branches (source-scan pinned in
// `local-pdf-wiring-invariant.test.js`); nothing a page does re-arms a token.

/**
 * @param {{
 *   localPdfStore?: any,
 *   makeLocalPdfHandler?: any,
 *   isPartitionInUse?: any,
 *   ownLocalPdfDocumentFor: (entry: any, url: any, store: any, wcId: number) => any,
 *   logger: { warn: (...args: any[]) => void }
 * }} deps
 */
function createLocalPdfTab({ localPdfStore, makeLocalPdfHandler, isPartitionInUse, ownLocalPdfDocumentFor, logger }) {
  // Mission 26 Flight 2 (leg `local-pdf-open`, DD2): a local PDF needs a burner nobody else is using, so
  // its token's handler is the only thing on that session. The chrome mints a fresh burner for it; main
  // refuses one any live tab or popup already runs in (this needs the registry, so it is here and not in
  // the pure validator). The handle is taken with the SAME window id the peek used.
  // Returns the taken file record, or null (a refusal: the create returns null).
  function takeForCreate({ localPdf, partition, winId }) {
    if (!localPdfStore || typeof makeLocalPdfHandler !== 'function' || typeof isPartitionInUse !== 'function') {
      return null;
    }
    // No `exceptWcId` (B6): the new view is not in `tabViews` yet, so ANY user of the partition refuses.
    // No `await` sits between this check and the `protocol.handle` install below (the handler body is
    // synchronous from here through the install), so the check cannot go stale.
    if (isPartitionInUse(partition)) return null;
    const file = localPdfStore.takeHandle(localPdf.handle, winId);
    if (!file) return null;
    return file;
  }

  // Mission 26 Flight 2 (leg `local-pdf-open`, DD1): mint the token, bind it to THIS contents and its
  // partition, and install the `goldfinch-file` handler on THIS session only - before the view is
  // attached or loads anything. A second `handle` of one scheme on a session throws, so the install
  // checks first and is wrapped; ANY failure refuses the create and destroys the view (no half-built tab).
  // Returns the entry object, or null on failure (the view is destroyed; the caller returns null).
  function installForView(view, file, partition) {
    if (!localPdfStore) return null;
    const token = localPdfStore.mintToken(file.path, file.fileName);
    try {
      if (!token || !localPdfStore.bind(token, view.webContents.id, partition)) throw new Error('bind');
      const session = view.webContents.session;
      if (session.protocol.isProtocolHandled('goldfinch-file')) throw new Error('already handled');
      session.protocol.handle('goldfinch-file', makeLocalPdfHandler(partition, view.webContents.id));
    } catch (err) {
      logger.warn('[tab-create] local PDF handler refused:', err && (err.message || err));
      if (token) localPdfStore.revoke(token);
      if (!view.webContents.isDestroyed()) view.webContents.destroy();
      return null;
    }
    return {
      displayPath: file.displayPath,
      fileName: file.fileName,
      token,
      address: `goldfinch-file://${token}/${encodeURIComponent(file.fileName)}`
    };
  }

  // Leg `local-pdf-history-rearm`: the ONE place a suspended local-PDF token is turned back on. Runs inside
  // main's handling of the chrome's own Back / Forward / Reload, BEFORE the call. `direction` 0 (reload) reads
  // the current entry only; -1 (Back) / +1 (Forward) scan EVERY entry below / above the active index, because
  // Chromium's history-manipulation intervention can skip activation-less entries and land further than one
  // step away (FD ruling after the live smoke's skipped-entry row). Re-arms only a token this tab itself once
  // served, bound to this exact contents, whose rebuilt address equals that entry's. Each entry read is in its
  // own `try` (a throwing entry is skipped and the scan and the verb continue). Re-arming a token the step then
  // does not land on is safe: the sweep at `did-navigate` / `did-navigate-in-page` / `did-fail-load` /
  // `did-stop-loading` (guest-wiring.js) suspends it again.
  function rearmFor(wc, wcId, owner, direction) {
    if (!localPdfStore) return;
    let entry;
    let history;
    let active;
    let length;
    try {
      entry = owner.tabViews.get(wcId);
      if (!entry || !(entry.localPdfSeen instanceof Map) || entry.localPdfSeen.size === 0) return;
      // Mission 27 F1 (PR1): never re-arm while another tab or popup shares this burner (the tab itself is
      // skipped). Back then lands on the suspended address: a 404 with the path still shown.
      if (typeof isPartitionInUse !== 'function' || isPartitionInUse(entry.partition, { exceptWcId: wcId })) return;
      history = wc.navigationHistory;
      active = history.getActiveIndex();
      length = history.length();
      if (!Number.isInteger(active) || !Number.isInteger(length)) return;
    } catch {
      return;
    }
    const indexes = [];
    if (direction === 0) indexes.push(active);
    else if (direction < 0) for (let i = active - 1; i >= 0; i--) indexes.push(i);
    else for (let i = active + 1; i < length; i++) indexes.push(i);
    for (const index of indexes) {
      try {
        if (index < 0 || index >= length) continue;
        const target = history.getEntryAtIndex(index);
        const doc = ownLocalPdfDocumentFor(entry, target && target.url, localPdfStore, wcId);
        if (doc) localPdfStore.rearm(doc.token, wcId);
      } catch {
        // skip this entry
      }
    }
  }

  return { takeForCreate, installForView, rearmFor };
}

module.exports = { createLocalPdfTab };
