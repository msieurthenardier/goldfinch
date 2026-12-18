'use strict';

// Electron-free default-PDF-viewer status/action module (Mission 26 Flight 2 leg 5, DD6).
// Every live handle is injected so the decision logic runs under `node --test` with fakes.
// Takes NO page-supplied input anywhere: the two xdg-mime argument arrays below are the ONLY
// child-process invocations in src/main/** (source-scan pinned in default-pdf-viewer.test.js).

const { WIN_DEFAULT_APPS_URL } = require('./default-browser');

const DESKTOP_FILE = 'goldfinch.desktop';
const PDF_MIME = 'application/pdf';
const EXEC_TIMEOUT_MS = 10000;

function createDefaultPdfViewer({ app, shell, execFile, platform, env, logger }) {
  const log = (what, err) => {
    try {
      // Error class only — never a path or the command's output.
      logger.warn(`[default-pdf-viewer] ${what}: ${err && err.name ? err.name : 'error'}`);
    } catch {
      /* logging must never throw */
    }
  };

  function support() {
    if (!app.isPackaged) return 'dev';
    if (platform === 'linux' && env && env.APPIMAGE) return 'appimage';
    if (platform !== 'linux' && platform !== 'darwin' && platform !== 'win32') return 'platform';
    return null;
  }

  // Resolves { err, stdout }; never rejects. No custom env: xdg-mime needs the session's XDG_*
  // variables and DISPLAY.
  function run(args) {
    return new Promise((resolve) => {
      try {
        execFile('xdg-mime', args, { timeout: EXEC_TIMEOUT_MS, shell: false }, (err, stdout) => {
          resolve({ err: err || null, stdout: typeof stdout === 'string' ? stdout : String(stdout ?? '') });
        });
      } catch (err) {
        resolve({ err, stdout: '' });
      }
    });
  }

  async function getStatus() {
    const reason = support();
    if (reason) return { supported: false, reason, isDefault: null, platform };
    let isDefault = null;
    if (platform === 'linux') {
      const r = await run(['query', 'default', 'application/pdf']);
      if (r.err) log('query failed', r.err);
      else isDefault = r.stdout.trim() === DESKTOP_FILE;
    }
    return { supported: true, reason: null, isDefault, platform };
  }

  async function makeDefault() {
    if (support()) return { ok: false, status: await getStatus() };
    let ok = false;
    if (platform === 'linux') {
      const r = await run(['default', 'goldfinch.desktop', 'application/pdf']);
      if (r.err) log('make-default failed', r.err);
      else ok = true;
    } else if (platform === 'win32') {
      try {
        await shell.openExternal(WIN_DEFAULT_APPS_URL);
        ok = true;
      } catch (err) {
        log('open default apps failed', err);
      }
    }
    // darwin: no API an app may call — the row shows instructions, nothing is done here.
    return { ok, status: await getStatus() };
  }

  return { getStatus, makeDefault };
}

module.exports = { createDefaultPdfViewer, DESKTOP_FILE, PDF_MIME };
