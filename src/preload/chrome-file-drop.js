// @ts-check
'use strict';

// Mission 26 Flight 2 (leg `local-pdf-drop`, DD5): the pure half of the chrome's OS file-drop intake.
// The chrome preload registers two document-level listeners and hands them to this module, so the
// decision ("is this a file drag", "which paths") runs under `node --test` with an injected
// `getPathForFile` (Electron's `webUtils.getPathForFile`, which needs the ORIGINAL `File` — a File that
// crossed `contextBridge` is a clone — so the preload, not the page world, makes the native call).
//
// Nothing here logs, and nothing is handed to the page world.

/** The two chrome drags that already have an owner. Drift-guarded against the controllers' constants. */
const TAB_DND_MIME = 'application/x-goldfinch-tab';
const BOOKMARK_DND_MIME = 'application/x-goldfinch-bookmark';
const MAX_DROP_FILES = 20;

/**
 * True only for an OS file drag: `Files` present, and neither the tab nor the bookmark type (the owning
 * handler wins a mixed drag). Never throws.
 * @param {any} types `dataTransfer.types`
 * @returns {boolean}
 */
function isFileDrag(types) {
  try {
    if (!types || typeof types.length !== 'number') return false;
    const list = Array.from(types);
    return list.includes('Files') && !list.includes(TAB_DND_MIME) && !list.includes(BOOKMARK_DND_MIME);
  } catch {
    return false;
  }
}

/**
 * At most the first 20 files (capped BEFORE any native call), each through its own `try`; non-empty
 * strings only.
 * @param {any} files `dataTransfer.files`
 * @param {(file: any) => any} getPathForFile
 * @returns {string[]}
 */
function pathsOf(files, getPathForFile) {
  /** @type {string[]} */
  const out = [];
  let list;
  try {
    list = files && typeof files.length === 'number' ? Array.from(files).slice(0, MAX_DROP_FILES) : [];
  } catch {
    return out;
  }
  for (const file of list) {
    try {
      const p = getPathForFile(file);
      if (typeof p === 'string' && p !== '') out.push(p);
    } catch {
      /* one file's throw skips that file only */
    }
  }
  return out;
}

/**
 * @param {{ getPathForFile: (file: any) => any, send: (payload: { paths: string[] }) => void }} deps
 */
function createFileDropHandlers({ getPathForFile, send }) {
  return {
    /** @param {any} e */
    onDragOver(e) {
      const dt = e && e.dataTransfer;
      if (!dt || !isFileDrag(dt.types)) return;
      e.preventDefault();
      try {
        dt.dropEffect = 'copy';
      } catch {
        /* a read-only data transfer is not a reason to fail the drag */
      }
    },
    /** @param {any} e */
    onDrop(e) {
      const dt = e && e.dataTransfer;
      if (!dt || !isFileDrag(dt.types)) return;
      // Always cancel the default action: a `Files` drop on the chrome document would otherwise navigate it.
      e.preventDefault();
      /** @type {string[]} */
      let paths = [];
      try {
        paths = pathsOf(dt.files, getPathForFile);
      } catch {
        /* an unreadable files list is no files */
      }
      if (paths.length > 0) send({ paths });
    }
  };
}

module.exports = {
  TAB_DND_MIME,
  BOOKMARK_DND_MIME,
  MAX_DROP_FILES,
  isFileDrag,
  pathsOf,
  createFileDropHandlers
};
