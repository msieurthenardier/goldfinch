'use strict';

// Mission 26 F2 leg 5 (DD6): src/main/default-pdf-viewer.js against a fake execFile, plus the
// source-scan pins on the one child-process call site.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createDefaultPdfViewer } = require('../../src/main/default-pdf-viewer');
const { WIN_DEFAULT_APPS_URL } = require('../../src/main/default-browser');
const { maskComments, collectSources } = require('../helpers/source-scan');

const SRC = path.join(__dirname, '..', '..', 'src', 'main');

function make({ isPackaged = true, platform = 'linux', env = {}, answers = [], throwSync = false } = {}) {
  const calls = [];
  const queue = [...answers];
  const execFile = (cmd, args, opts, cb) => {
    calls.push({ cmd, args, opts });
    if (throwSync) throw new Error('sync boom');
    const a = queue.length ? queue.shift() : { stdout: '' };
    setImmediate(() => cb(a.err || null, a.stdout ?? '', ''));
  };
  const opened = [];
  const shell = {
    async openExternal(u) {
      opened.push(u);
      if (platform === 'win32' && env.__failOpen) throw new Error('nohandler');
    }
  };
  const logs = [];
  const v = createDefaultPdfViewer({
    app: { isPackaged },
    shell,
    execFile,
    platform,
    env,
    logger: { warn: (m) => logs.push(m) }
  });
  return { v, calls, opened, logs };
}

test('unsupported reasons: dev, appimage, platform — no child process, no openExternal', async () => {
  for (const [opts, reason] of [
    [{ isPackaged: false }, 'dev'],
    [{ env: { APPIMAGE: '/x.AppImage' } }, 'appimage'],
    [{ platform: 'freebsd' }, 'platform']
  ]) {
    const { v, calls, opened } = make(opts);
    const p = opts.platform || 'linux';
    assert.deepEqual(await v.getStatus(), { supported: false, reason, isDefault: null, platform: p });
    const r = await v.makeDefault();
    assert.equal(r.ok, false);
    assert.equal(r.status.reason, reason);
    assert.deepEqual(calls, []);
    assert.deepEqual(opened, []);
  }
});

test('APPIMAGE only matters on linux; win32/darwin packaged are supported', async () => {
  for (const platform of ['win32', 'darwin']) {
    const { v } = make({ platform, env: { APPIMAGE: '/x' } });
    assert.deepEqual(await v.getStatus(), { supported: true, reason: null, isDefault: null, platform });
  }
});

test('linux status runs exactly the fixed query argv with a timeout and no shell', async () => {
  const { v, calls } = make({ answers: [{ stdout: 'goldfinch.desktop\n' }] });
  assert.deepEqual(await v.getStatus(), { supported: true, reason: null, isDefault: true, platform: 'linux' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].cmd, 'xdg-mime');
  assert.deepEqual(calls[0].args, ['query', 'default', 'application/pdf']);
  assert.deepEqual(calls[0].opts, { timeout: 10000, shell: false });
});

test('stdout of another .desktop, or empty, is not default; surrounding whitespace is trimmed', async () => {
  for (const [stdout, want] of [
    ['org.gnome.Evince.desktop\n', false],
    ['', false],
    ['  goldfinch.desktop \r\n', true],
    ['goldfinch.desktop.bak\n', false],
    ['Goldfinch.desktop\n', false]
  ]) {
    const { v } = make({ answers: [{ stdout }] });
    assert.equal((await v.getStatus()).isDefault, want, JSON.stringify(stdout));
  }
});

test('a missing binary (ENOENT), a non-zero exit, a timeout and a sync throw all give isDefault null and log the class only', async () => {
  const enoent = Object.assign(new Error('spawn xdg-mime ENOENT /secret/path'), { code: 'ENOENT', name: 'Error' });
  const exit = Object.assign(new Error('Command failed'), { code: 4 });
  const timeout = Object.assign(new Error('timed out'), { killed: true, signal: 'SIGTERM', name: 'TimeoutError' });
  for (const err of [enoent, exit, timeout]) {
    const { v, logs } = make({ answers: [{ err, stdout: 'goldfinch.desktop' }] });
    assert.equal((await v.getStatus()).isDefault, null);
    assert.equal(logs.length, 1);
    assert.doesNotMatch(logs[0], /secret|path|goldfinch\.desktop/);
  }
  const { v } = make({ throwSync: true });
  assert.equal((await v.getStatus()).isDefault, null);
});

test('linux makeDefault runs exactly the fixed set argv, then re-reads the status', async () => {
  const { v, calls } = make({ answers: [{ stdout: '' }, { stdout: 'goldfinch.desktop\n' }] });
  const r = await v.makeDefault();
  assert.equal(r.ok, true);
  assert.equal(r.status.isDefault, true);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].args, ['default', 'goldfinch.desktop', 'application/pdf']);
  assert.deepEqual(calls[0].opts, { timeout: 10000, shell: false });
  assert.deepEqual(calls[1].args, ['query', 'default', 'application/pdf']);
});

test('linux makeDefault failure: ok false, status still re-read', async () => {
  const err = Object.assign(new Error('x'), { code: 'ENOENT' });
  const { v, calls, logs } = make({ answers: [{ err }, { err }] });
  const r = await v.makeDefault();
  assert.equal(r.ok, false);
  assert.equal(r.status.isDefault, null);
  assert.equal(calls.length, 2);
  assert.equal(logs.length, 2);
});

test('makeDefault takes no argument: extra arguments never reach execFile', async () => {
  const { v, calls } = make({ answers: [{}, { stdout: 'x.desktop' }] });
  await v.makeDefault('--evil', { a: 1 });
  assert.deepEqual(calls[0].args, ['default', 'goldfinch.desktop', 'application/pdf']);
});

test('win32 opens the shared Default apps URL; darwin does nothing; neither claims a status', async () => {
  const w = make({ platform: 'win32' });
  const r = await w.v.makeDefault();
  assert.equal(r.ok, true);
  assert.deepEqual(w.opened, [WIN_DEFAULT_APPS_URL]);
  assert.equal(r.status.isDefault, null);
  assert.deepEqual(w.calls, []);

  const bad = make({ platform: 'win32', env: { __failOpen: true } });
  assert.equal((await bad.v.makeDefault()).ok, false);
  assert.equal(bad.logs.length, 1);
  assert.doesNotMatch(bad.logs[0], /ms-settings/);

  const d = make({ platform: 'darwin' });
  const dr = await d.v.makeDefault();
  assert.equal(dr.ok, false);
  assert.equal(dr.status.isDefault, null);
  assert.deepEqual(d.calls, []);
  assert.deepEqual(d.opened, []);
});

// ---- source-scan pins ----

const read = (f) => maskComments(fs.readFileSync(f, 'utf8'));
const mainFiles = () => collectSources(SRC).filter((f) => f.endsWith('.js'));

// The scans are functions of (file -> masked text) so the neuter checks can feed planted text.
function scanChildProcess(files) {
  const execFileCalls = [];
  const bad = [];
  for (const [name, text] of files) {
    for (const m of text.matchAll(/(?<![.\w])execFile\s*\(([^)]*)\)/g)) execFileCalls.push([name, m[1]]);
    for (const m of text.matchAll(/(?<![.\w])(?:exec|execSync|execFileSync|spawn|spawnSync|fork)\s*\(/g)) {
      bad.push(`${name}: ${m[0]}`);
    }
    if (/shell\s*:\s*true/.test(text)) bad.push(`${name}: shell: true`);
    if (/require\(\s*['"](?:node:)?child_process['"]\s*\)/.test(text) && name !== 'main.js') {
      bad.push(`${name}: child_process outside main.js`);
    }
  }
  return { execFileCalls, bad };
}

test('execFile: one call site, in default-pdf-viewer.js, behind `run`; no other child-process API anywhere in src/main', () => {
  const files = mainFiles().map((f) => [path.basename(f), read(f)]);
  const { execFileCalls, bad } = scanChildProcess(files);
  assert.deepEqual(bad, []);
  assert.equal(execFileCalls.length, 1, JSON.stringify(execFileCalls));
  assert.equal(execFileCalls[0][0], 'default-pdf-viewer.js');
  // Exactly one place requires child_process, with exactly execFile, and injects it.
  const main = read(path.join(SRC, 'main.js'));
  assert.equal((main.match(/child_process/g) || []).length, 1);
  assert.match(main, /const \{ execFile \} = require\('node:child_process'\);/);
  assert.match(main, /createDefaultPdfViewer\(\{[^}]*\bexecFile,/);
});

test('the module passes the command and options as literals; the two argument arrays are the only ones', () => {
  const text = read(path.join(SRC, 'default-pdf-viewer.js'));
  assert.match(text, /execFile\('xdg-mime', args, \{ timeout: EXEC_TIMEOUT_MS, shell: false \}/);
  const arrays = [...text.matchAll(/run\(\[([^\]]*)\]\)/g)].map((m) => m[1].replace(/\s+/g, ' ').trim());
  assert.deepEqual(arrays, [
    "'query', 'default', 'application/pdf'",
    "'default', 'goldfinch.desktop', 'application/pdf'"
  ]);
  // Neither array (nor the command) takes an argument from a caller: no run( receives an identifier,
  // and no function parameter of getStatus/makeDefault exists.
  assert.deepEqual(
    [...text.matchAll(/(?<!function )\brun\(([^[)][^)]*)\)/g)].map((m) => m[1]),
    []
  );
  assert.match(text, /async function getStatus\(\)/);
  assert.match(text, /async function makeDefault\(\)/);
  assert.match(text, /const EXEC_TIMEOUT_MS = 10000;/);
});

test('neuter: the child-process scan sees a second call site, shell: true and a spawn', () => {
  const clean = [['default-pdf-viewer.js', "execFile('xdg-mime', args, { shell: false }, cb)"]];
  assert.equal(scanChildProcess(clean).bad.length, 0);
  const second = [...clean, ['x.js', "execFile('ls', [], cb)"]];
  assert.equal(scanChildProcess(second).execFileCalls.length, 2);
  assert.deepEqual(scanChildProcess([['x.js', 'spawn("ls")']]).bad, ['x.js: spawn(']);
  assert.deepEqual(scanChildProcess([['x.js', 'execSync("ls")']]).bad, ['x.js: execSync(']);
  assert.deepEqual(scanChildProcess([['x.js', 'const o = { shell: true };']]).bad, ['x.js: shell: true']);
  assert.deepEqual(scanChildProcess([['x.js', "require('node:child_process')"]]).bad, [
    'x.js: child_process outside main.js'
  ]);
  // Method calls (sqlite handle.exec, regex .exec) are not flagged.
  assert.deepEqual(scanChildProcess([['x.js', 'handle.exec("PRAGMA x"); re.exec(s)']]).bad, []);
});

test('ms-settings: stays a single literal in src/ (the existing openExternal pin, re-checked)', () => {
  const hits = [];
  for (const file of collectSources(path.join(__dirname, '..', '..', 'src'))) {
    const text = maskComments(fs.readFileSync(file, 'utf8'));
    if (/ms-settings:/.test(text)) hits.push(path.basename(file));
  }
  assert.deepEqual(hits, ['default-browser.js']);
});
