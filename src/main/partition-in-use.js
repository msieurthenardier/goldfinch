// @ts-check
'use strict';

// Mission 27 Flight 1 (leg `partition-predicate`, PR2): the ONE scan that answers "does any live tab or popup,
// in any window, run in this session partition?". Create (local-PDF tab), re-arm, serve and download Retry all
// ask it. Electron-free: `registry` and `popupRegistry` are injected. `tabViews` is a Map keyed by the tab's
// wcId; a popup entry carries `popupWcId` (`popup-registry.js`).

/**
 * @param {{
 *   registry: { records: () => any[] },
 *   popupRegistry?: { listForRecord?: (record: any) => any[] } | null
 * }} deps
 * @returns {(partition: unknown, opts?: { exceptWcId?: unknown }) => boolean}
 */
function createPartitionInUse({ registry, popupRegistry }) {
  return (partition, opts) => {
    if (typeof partition !== 'string' || partition === '') return false;
    // Only an integer names an entry to skip; anything else is treated as absent, never compared loosely.
    const except =
      opts && typeof opts === 'object' && Number.isInteger(/** @type {any} */ (opts).exceptWcId)
        ? /** @type {number} */ (/** @type {any} */ (opts).exceptWcId)
        : null;
    try {
      for (const record of registry.records()) {
        for (const [wcId, entry] of record.tabViews.entries()) {
          if (except !== null && wcId === except) continue;
          if (entry && entry.partition === partition) return true;
        }
        const popups = (popupRegistry && popupRegistry.listForRecord && popupRegistry.listForRecord(record)) || [];
        for (const popup of popups) {
          if (except !== null && popup.popupWcId === except) continue;
          if (popup.partition === partition) return true;
        }
      }
    } catch {
      // Fail safe: an unreadable registry counts as "in use" (refuses create, re-arm and serve).
      return true;
    }
    return false;
  };
}

module.exports = { createPartitionInUse };
