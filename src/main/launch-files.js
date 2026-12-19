// @ts-check
'use strict';

// Mission 26 Flight 2 (leg `local-pdf-open`): the OS-handed FILE intake filter, the sibling of
// `src/shared/launch-urls.js`. Cold-launch argv, `second-instance` argv and macOS `open-file` hand main
// paths that anyone can craft (a link in another program, a hostile launcher): this is the one decision that
// admits them. Electron-free; `platform`, `path` and `fs` are injected.
//
// Two stages, and nothing touches the filesystem in the first:
//  - `filterLaunchFiles` (pure) keeps only absolute paths for THIS platform and `file:` URLs naming this
//    machine, converted to paths. It refuses flags, relative paths (the dev argv carries `.`), a drive path
//    on a platform that has no drives, UNC paths and `file://<other host>/` (a stat there opens a network
//    connection and can leak credentials), and any control character. Paths are NOT trimmed (a trailing
//    space is part of a name) and NOT de-duplicated (two opens are two tabs).
//  - `admitLaunchFile` (the only stage that stats) wants a regular file with a `.pdf` extension. A symlink is
//    followed and admitted when its target is a regular file; a dangling one is refused. The magic bytes are
//    checked again, on the open descriptor, when the file is served.
//
// Logs elsewhere name only a COUNT, never a path.

const { fileURLToPath } = require('node:url');
const { cleanDisplayText } = require('./display-text');

/** Same cap as the other launch buffer. */
const MAX_LAUNCH_FILES = 20;
/** Longest display path pushed to the chrome, in characters (same as `addressForChrome`). */
const DISPLAY_PATH_MAX_CHARS = 8192;
/** Longest display file name pushed to the chrome, in characters. */
const DISPLAY_NAME_MAX_CHARS = 255;

// eslint-disable-next-line no-control-regex -- the point is to match control characters
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/u;

/**
 * @param {string} candidate
 * @param {{ platform: string, path: any }} ctx
 * @returns {string | null} an absolute path, or null
 */
function toPath(candidate, { platform, path }) {
  const windows = platform === 'win32';
  let p = candidate;
  if (/^file:/i.test(candidate)) {
    let url;
    try {
      url = new URL(candidate);
    } catch {
      return null;
    }
    if (url.host !== '' && url.hostname.toLowerCase() !== 'localhost') return null;
    try {
      p = fileURLToPath(url, { windows });
    } catch {
      return null;
    }
  }
  if (p === '' || CONTROL.test(p) || p.startsWith('-')) return null;
  if (windows) {
    // A drive path only: no UNC (`\\host\...`, `//host/...`), no rooted-without-a-drive path, no device path.
    if (!/^[A-Za-z]:[\\/]/.test(p)) return null;
    if (!path.win32.isAbsolute(p)) return null;
  } else if (!path.posix.isAbsolute(p)) {
    return null;
  }
  return p;
}

/**
 * @param {unknown} candidates
 * @param {{ platform: string, path: any }} ctx
 * @returns {string[]}
 */
function filterLaunchFiles(candidates, ctx) {
  /** @type {string[]} */
  const out = [];
  if (!Array.isArray(candidates)) return out;
  for (const candidate of candidates) {
    if (out.length >= MAX_LAUNCH_FILES) break;
    try {
      if (typeof candidate !== 'string' || candidate === '') continue;
      const p = toPath(candidate, ctx);
      if (p !== null) out.push(p);
    } catch {
      /* never throws */
    }
  }
  return out;
}

/**
 * argv[0] (the executable) is ignored; everything else goes through the same filter.
 * @param {unknown} argv
 * @param {{ platform: string, path: any }} ctx
 * @returns {string[]}
 */
function extractLaunchFiles(argv, ctx) {
  if (!Array.isArray(argv)) return [];
  return filterLaunchFiles(argv.slice(1), ctx);
}

/**
 * @typedef {{ path: string, displayPath: string, fileName: string }} AdmittedFile
 *   `path` is the RESOLVED target the handler will open; `displayPath` is the path as given (what the
 *   operator sees, cleaned and capped); `fileName` is the base name as given (the address's name part).
 */

/** The five bytes every PDF starts with. */
const PDF_MAGIC = Buffer.from('%PDF-', 'latin1');

/**
 * @param {any} fs
 * @param {string} target
 * @returns {boolean}
 */
function startsWithPdfMagic(fs, target) {
  let fd = -1;
  try {
    fd = fs.openSync(target, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK || 0));
    const head = Buffer.alloc(PDF_MAGIC.length);
    const got = fs.readSync(fd, head, 0, PDF_MAGIC.length, 0);
    return got === PDF_MAGIC.length && head.equals(PDF_MAGIC);
  } catch {
    return false;
  } finally {
    if (fd >= 0) {
      try {
        fs.closeSync(fd);
      } catch {
        // nothing to do
      }
    }
  }
}

/**
 * @param {unknown} candidate an absolute path that already passed `filterLaunchFiles`
 * @param {{ fs: { statSync: (p: string) => { isFile: () => boolean }, realpathSync: (p: string) => string, openSync: (p: string, flags: number) => number, readSync: (fd: number, buf: Buffer, off: number, len: number, pos: number) => number, closeSync: (fd: number) => void, constants: { O_RDONLY: number, O_NONBLOCK?: number } }, path: any, platform: string }} deps
 * @returns {AdmittedFile | null}
 */
function admitLaunchFile(candidate, { fs, path, platform }) {
  try {
    if (typeof candidate !== 'string' || candidate === '') return null;
    const flavour = platform === 'win32' ? path.win32 : path.posix;
    const fileName = flavour.basename(candidate);
    if (fileName === '' || !/\.pdf$/i.test(fileName)) return null;
    // `statSync` follows a symlink: a dangling one throws, a link to a directory/FIFO is not a file.
    if (!fs.statSync(candidate).isFile()) return null;
    const resolved = fs.realpathSync(candidate);
    if (typeof resolved !== 'string' || resolved === '') return null;
    // A `.pdf`-named file that is not a PDF is refused here, not opened as an empty tab (leg
    // `local-pdf-chrome`). Non-blocking, so a FIFO swapped in after the stat cannot hang intake; any
    // read error refuses. The handler checks the magic again when it serves.
    if (!startsWithPdfMagic(fs, resolved)) return null;
    return {
      path: resolved,
      displayPath: cleanDisplayText(candidate, DISPLAY_PATH_MAX_CHARS),
      fileName
    };
  } catch {
    return null;
  }
}

/**
 * The file name as the chrome is shown it: cleaned and capped. Display only.
 * @param {string} fileName
 * @returns {string}
 */
function displayNameOf(fileName) {
  return cleanDisplayText(fileName, DISPLAY_NAME_MAX_CHARS);
}

module.exports = {
  filterLaunchFiles,
  extractLaunchFiles,
  admitLaunchFile,
  displayNameOf,
  MAX_LAUNCH_FILES,
  DISPLAY_PATH_MAX_CHARS,
  DISPLAY_NAME_MAX_CHARS
};
