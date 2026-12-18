// @ts-check
'use strict';

// Mission 26 Flight 2 (leg `local-pdf-open`): the handle and token store behind opening a local PDF.
// Electron-free; `randomBytes` is injected so the shape of both secrets is testable.
//
// Two kinds of opaque value, both lowercase hex (a standard scheme lowercases its host, so a mixed-case
// token would 404 - measured in leg `local-pdf-spike`, row 7):
//  - a HANDLE: registered by main's OS intake under the window that received the file. It names a path but
//    opens nothing by itself; the window's own chrome trades it for a tab through `tab-create`. Per window,
//    capped, dropped with the window.
//  - a TOKEN: minted inside the `tab-create` that builds the tab, bound to that tab's webContents and its
//    burner partition. It is the host of the address the guest loads. 192 bits.
//
// Every method rejects a value that is not the type it expects BEFORE comparing and never throws: a refused
// call answers `null` / `false`, so an IPC-supplied array or object can never be coerced into a match.

const crypto = require('node:crypto');

/** Handles kept per window; the oldest is evicted past this. */
const MAX_HANDLES_PER_WINDOW = 20;
/** Random bytes per token (24 bytes = 192 bits = 48 lowercase hex characters, under the 63-character label limit). */
const TOKEN_BYTES = 24;
/** Random bytes per handle (128 bits). */
const HANDLE_BYTES = 16;

/** @param {unknown} v */
const isNonEmptyString = (v) => typeof v === 'string' && v !== '';

/**
 * @param {{ randomBytes?: (n: number) => Buffer }} [deps]
 */
function createLocalPdfStore({ randomBytes = crypto.randomBytes } = {}) {
  /** @type {Map<number, Map<string, { path: string, displayPath: string, fileName: string }>>} */
  const handlesByWindow = new Map();
  /** @type {Map<string, { path: string, fileName: string, wcId: number | null, partition: string | null }>} */
  const tokens = new Map();

  /**
   * @param {unknown} windowId
   * @param {unknown} path
   * @param {unknown} displayPath
   * @param {unknown} fileName
   * @returns {string | null} the handle, or null when an argument is not what it should be
   */
  function addHandle(windowId, path, displayPath, fileName) {
    if (typeof windowId !== 'number' || !Number.isInteger(windowId)) return null;
    if (!isNonEmptyString(path) || typeof displayPath !== 'string' || !isNonEmptyString(fileName)) return null;
    let own = handlesByWindow.get(windowId);
    if (!own) {
      own = new Map();
      handlesByWindow.set(windowId, own);
    }
    const handle = randomBytes(HANDLE_BYTES).toString('hex');
    own.set(handle, {
      path: /** @type {string} */ (path),
      displayPath: /** @type {string} */ (displayPath),
      fileName: /** @type {string} */ (fileName)
    });
    while (own.size > MAX_HANDLES_PER_WINDOW) {
      const oldest = own.keys().next().value;
      if (oldest === undefined) break;
      own.delete(oldest);
    }
    return handle;
  }

  /**
   * Non-consuming: is this a live handle of THIS window?
   * @param {unknown} handle
   * @param {unknown} windowId
   * @returns {boolean}
   */
  function peekHandle(handle, windowId) {
    if (!isNonEmptyString(handle) || typeof windowId !== 'number') return false;
    return handlesByWindow.get(windowId)?.has(/** @type {string} */ (handle)) === true;
  }

  /**
   * Consume a handle of THIS window (another window's handle is refused and left alone).
   * @param {unknown} handle
   * @param {unknown} windowId
   * @returns {{ path: string, displayPath: string, fileName: string } | null}
   */
  function takeHandle(handle, windowId) {
    if (!isNonEmptyString(handle) || typeof windowId !== 'number') return null;
    const own = handlesByWindow.get(windowId);
    const found = own?.get(/** @type {string} */ (handle));
    if (!own || !found) return null;
    own.delete(/** @type {string} */ (handle));
    return found;
  }

  /** @param {unknown} windowId */
  function dropWindow(windowId) {
    if (typeof windowId !== 'number') return;
    handlesByWindow.delete(windowId);
  }

  /**
   * @param {unknown} path
   * @param {unknown} fileName
   * @returns {string | null} a fresh token (192 bits, lowercase hex), unbound
   */
  function mintToken(path, fileName) {
    if (!isNonEmptyString(path) || !isNonEmptyString(fileName)) return null;
    const token = randomBytes(TOKEN_BYTES).toString('hex');
    tokens.set(token, {
      path: /** @type {string} */ (path),
      fileName: /** @type {string} */ (fileName),
      wcId: null,
      partition: null
    });
    return token;
  }

  /**
   * @param {unknown} token
   * @param {unknown} wcId
   * @param {unknown} partition
   * @returns {boolean}
   */
  function bind(token, wcId, partition) {
    if (!isNonEmptyString(token) || typeof wcId !== 'number' || !Number.isInteger(wcId)) return false;
    if (!isNonEmptyString(partition)) return false;
    const rec = tokens.get(/** @type {string} */ (token));
    if (!rec) return false;
    rec.wcId = wcId;
    rec.partition = /** @type {string} */ (partition);
    return true;
  }

  /**
   * The handler's one question: what does this token name, asked from THIS partition? Answers nothing for an
   * unknown or revoked token, an unbound one, or another partition's.
   * @param {unknown} token
   * @param {unknown} partition
   * @returns {{ path: string, fileName: string } | null}
   */
  function resolve(token, partition) {
    if (!isNonEmptyString(token) || !isNonEmptyString(partition)) return null;
    const rec = tokens.get(/** @type {string} */ (token));
    if (!rec || rec.partition === null || rec.partition !== partition) return null;
    return { path: rec.path, fileName: rec.fileName };
  }

  /** @param {unknown} token */
  function revoke(token) {
    if (!isNonEmptyString(token)) return;
    tokens.delete(/** @type {string} */ (token));
  }

  /**
   * The tab's contents is gone: every token bound to it dies.
   * @param {unknown} wcId
   */
  function forgetWc(wcId) {
    if (typeof wcId !== 'number') return;
    for (const [token, rec] of tokens) {
      if (rec.wcId === wcId) tokens.delete(token);
    }
  }

  return { addHandle, peekHandle, takeHandle, dropWindow, mintToken, bind, resolve, revoke, forgetWc };
}

module.exports = { createLocalPdfStore, MAX_HANDLES_PER_WINDOW, TOKEN_BYTES, HANDLE_BYTES };
