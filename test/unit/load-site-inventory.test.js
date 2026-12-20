'use strict';

// Mission 26 Flight 2 (leg `local-pdf-open`, flight DD8; Flight 1 debrief, recommendation 1) - the load-site
// inventory invariant. Every place in src/main/** that starts a main-initiated navigation on a webContents
// (`loadURL`, `reload`, `reloadIgnoringCache`, `goBack`, `goForward`, `navigationHistory.restore`) is listed
// here and classified `marks` (the operator-navigation mark is raised for it, so a download policy decision can
// tell the operator's own navigation from a page's) or `exempt: <reason>`. A NEW site fails this test until it
// is classified - which is the point: the download policy's rule 5c and the local-PDF token lifecycle both
// depend on knowing every way main can load an address into a guest.
//
// Classification is by file plus enclosing function (the nearest preceding `function NAME(` or the channel
// string of the nearest preceding `.handle(` / `.on(` / `.once(` registration), never by line number.
// Wrap-insensitive: every pattern tolerates whitespace between tokens. Neuter-verified at the bottom.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { maskComments } = require('../helpers/source-scan');

const MAIN_DIR = path.join(__dirname, '..', '..', 'src', 'main');

/** The call shapes that start a navigation on a webContents. Declarations and definitions are removed first. */
const CALL =
  /\b(loadURL|reloadIgnoringCache|goBack|goForward)\s*\(|\.\s*(reload)\s*\(|navigationHistory\s*\.\s*(restore)\s*\(/g;

/** Non-guest receivers and name-only mentions: each is a call-shaped token that is NOT a navigation on a guest. */
const EXCLUDED = [
  // The chrome view's own reload (the chrome is not a guest; its recovery path is chrome-recovery.js).
  {
    file: 'window-factory.js',
    fn: 'reload',
    why: 'the chrome view reloading itself (a window-record helper), not a guest'
  },
  // The engine's and the MCP tool table's names for the nav ops: the work is in automation/nav.js.
  { file: 'automation/engine.js', fn: 'goBack', why: 'engine method name; the call is automation/nav.js goBack' },
  { file: 'automation/engine.js', fn: 'goForward', why: 'engine method name; the call is automation/nav.js goForward' },
  { file: 'automation/engine.js', fn: 'reload', why: 'engine method name; the call is automation/nav.js reload' },
  { file: 'automation/mcp-tools.js', fn: '*', why: 'tool table: names the engine ops, touches no webContents' }
];

/**
 * Site classification: `file :: enclosing function :: call`. `marks` = the operator-navigation mark is raised
 * (cited); `exempt` = why it needs none.
 */
const SITES = {
  'register-tab-ipc.js :: tab-create :: navigationHistory.restore': {
    kind: 'exempt',
    why: 'initial load of a tab main created (a chrome-restored history; no page ever asked for it)'
  },
  'register-tab-ipc.js :: tab-create :: loadURL': {
    kind: 'exempt',
    why: 'initial load of a tab main created (a web create, or a local PDF loading its token address)'
  },
  'register-tab-ipc.js :: reloadOrLoadEffective :: loadURL': {
    kind: 'marks',
    why: 'every caller (reload / hard-reload) marks first: register-tab-ipc.js runNavigateVerb (the tab-navigate verb body)'
  },
  'register-tab-ipc.js :: runNavigateVerb :: loadURL': {
    kind: 'marks',
    why: 'markOperatorNavigation(wcId) in the same branch'
  },
  'register-tab-ipc.js :: runNavigateVerb :: reload': { kind: 'marks', why: 'marks, then reloadOrLoadEffective' },
  'register-tab-ipc.js :: runNavigateVerb :: reloadIgnoringCache': {
    kind: 'marks',
    why: 'marks, then reloadOrLoadEffective'
  },
  'register-tab-ipc.js :: runNavigateVerb :: goBack': {
    kind: 'marks',
    why: 'markOperatorNavigation(wcId) in the same branch'
  },
  'register-tab-ipc.js :: runNavigateVerb :: goForward': {
    kind: 'marks',
    why: 'markOperatorNavigation(wcId) in the same branch'
  },
  'guest-wiring.js :: render-process-gone :: reload': {
    kind: 'exempt',
    why: 'kill-and-reload: the tab-navigate kill verb marked the tab when it asked for the kill (register-tab-ipc.js)'
  },
  'register-overlay-ipc.js :: menu-overlay:cert-override-proceed :: loadURL': {
    kind: 'marks',
    why: 'markOperatorNavigation(rec.activeTabWcId) after the four guards'
  },
  'register-download-ipc.js :: setImmediate :: loadURL': {
    kind: 'exempt',
    why: 'the download policy’s own divert of a PDF into the SAME tab (loop-guarded, isSafeTabUrl re-checked); not an operator load'
  },
  'automation/nav.js :: navigate :: loadURL': { kind: 'marks', why: 'deps.markOperatorNavigation?.(wcId) first' },
  'automation/nav.js :: goBack :: goBack': { kind: 'marks', why: 'deps.markOperatorNavigation?.(wcId) first' },
  'automation/nav.js :: goForward :: goForward': { kind: 'marks', why: 'deps.markOperatorNavigation?.(wcId) first' },
  'automation/nav.js :: reload :: reloadIgnoringCache': {
    kind: 'marks',
    why: 'deps.markOperatorNavigation?.(wcId) first'
  },
  'automation/nav.js :: reload :: reload': { kind: 'marks', why: 'deps.markOperatorNavigation?.(wcId) first' }
};

/** The pinned total and per-file counts of CLASSIFIED sites (exclusions are not sites). */
const EXPECTED_TOTAL = 16;
const EXPECTED_PER_FILE = {
  'register-tab-ipc.js': 8,
  'guest-wiring.js': 1,
  'register-overlay-ipc.js': 1,
  'register-download-ipc.js': 1,
  'automation/nav.js': 5
};

function mainFiles(read) {
  const out = [];
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(p);
      else if (ent.name.endsWith('.js'))
        out.push({ rel: path.relative(MAIN_DIR, p).split(path.sep).join('/'), src: read(p) });
    }
  };
  walk(MAIN_DIR);
  return out;
}

/** The nearest enclosing "function" label before `index`: a named function or a registration's channel string. */
function enclosing(masked, index) {
  const before = masked.slice(0, index);
  let best = { at: -1, label: '(top level)' };
  const consider = (re, group = 1) => {
    let m;
    while ((m = re.exec(before))) {
      if (m.index > best.at) best = { at: m.index, label: m[group] };
    }
  };
  consider(/\bfunction\s+(\w+)\s*\(/g);
  // `protocol.handle('scheme', ...)` is a protocol registration, not a navigation entry point
  consider(/(?<!protocol)\.\s*(?:handle|on|once)\(\s*'([^']+)'/g);
  consider(/\b(setImmediate)\s*\(/g);
  consider(/\b(?:const|let)\s+(\w+)\s*=\s*(?:async\s*)?\([^)]*\)\s*=>\s*\{/g);
  return best.label;
}

/** @returns {string[]} the site keys found in these sources */
function scan(files) {
  const sites = [];
  for (const { rel, src } of files) {
    const masked = maskComments(src);
    let m;
    CALL.lastIndex = 0;
    while ((m = CALL.exec(masked))) {
      const callName = m[3] ? 'navigationHistory.restore' : m[1] || m[2];
      // a function DECLARATION named like a call (automation/nav.js `function goBack(`), not a call
      if (/\bfunction\s+$/.test(masked.slice(Math.max(0, m.index - 20), m.index))) continue;
      const excluded = EXCLUDED.find((e) => e.file === rel && (e.fn === '*' || e.fn === callName));
      if (excluded) continue;
      sites.push(`${rel} :: ${enclosing(masked, m.index)} :: ${callName}`);
    }
  }
  return sites;
}

const real = () => mainFiles((p) => fs.readFileSync(p, 'utf8'));

test('DD8: every navigation load site in src/main is classified (marks or exempt with a reason)', () => {
  const sites = scan(real());
  const unclassified = sites.filter((s) => !SITES[s]);
  assert.deepEqual(unclassified, [], 'a new load site must be classified in SITES (marks, or exempt with a reason)');
  const stale = Object.keys(SITES).filter((k) => !sites.includes(k));
  assert.deepEqual(stale, [], 'a classified site that no longer exists must be removed');
  for (const [key, c] of Object.entries(SITES)) {
    assert.ok(c.kind === 'marks' || c.kind === 'exempt', key);
    assert.ok(typeof c.why === 'string' && c.why.length > 10, `${key} states its reason`);
  }
});

test('DD8: the site count is pinned, in total and per file', () => {
  const sites = scan(real());
  assert.equal(sites.length, EXPECTED_TOTAL);
  const perFile = {};
  for (const s of sites) {
    const file = s.split(' :: ')[0];
    perFile[file] = (perFile[file] || 0) + 1;
  }
  assert.deepEqual(perFile, EXPECTED_PER_FILE);
});

test('DD8: every site classified `marks` really sits beside a mark in its own file', () => {
  const files = real();
  for (const [key, c] of Object.entries(SITES)) {
    if (c.kind !== 'marks') continue;
    const rel = key.split(' :: ')[0];
    const src = maskComments(files.find((f) => f.rel === rel).src);
    assert.match(src, /markOperatorNavigation/, `${rel} raises the mark`);
  }
});

test('DD8 neuter: a fake new site in an existing file, in a new file, through the navigationHistory receiver, and wrapped across lines are all caught', () => {
  const base = real();
  const unclassifiedOf = (files) => scan(files).filter((s) => !SITES[s]);
  assert.deepEqual(unclassifiedOf(base), []);

  const add = (rel, extra) => base.map((f) => (f.rel === rel ? { ...f, src: `${f.src}\n${extra}\n` } : f));
  const fresh = unclassifiedOf(add('guest-wiring.js', "gw.on('did-finish-load', () => { wc.loadURL(url); });"));
  assert.equal(fresh.length, 1);
  assert.match(fresh[0], /guest-wiring\.js :: did-finish-load :: loadURL/);

  const viaReceiver = unclassifiedOf(add('guest-wiring.js', "gw.on('x', () => { wc.navigationHistory.goBack(); });"));
  assert.equal(viaReceiver.length, 1, 'the navigationHistory receiver is caught');

  const wrapped = unclassifiedOf(
    add('guest-wiring.js', "gw.on('y', () => {\n  wc.navigationHistory\n    .restore({ entries: [], index: 0 });\n});")
  );
  assert.equal(wrapped.length, 1, 'a wrapped navigationHistory.restore is caught');

  const brandNew = unclassifiedOf([
    ...base,
    { rel: 'new-feature.js', src: "ipc.on('open-it', () => { wc.reloadIgnoringCache(); });" }
  ]);
  assert.equal(brandNew.length, 1);

  const reload = unclassifiedOf(add('register-download-ipc.js', "ipc.on('z', () => { contents.reload(); });"));
  assert.equal(reload.length, 1);

  // a removed classified site is reported stale
  const noNav = base.map((f) =>
    f.rel === 'automation/nav.js' ? { ...f, src: f.src.replace(/return wc\.loadURL\(url\);/, 'return null;') } : f
  );
  assert.notEqual(JSON.stringify(noNav), JSON.stringify(base), 'the removal applied');
  const stale = Object.keys(SITES).filter((k) => !scan(noNav).includes(k));
  assert.deepEqual(stale, ['automation/nav.js :: navigate :: loadURL']);

  // comments never count
  const commented = unclassifiedOf(add('guest-wiring.js', '// wc.loadURL(url); wc.reload();\n/* wc.goBack() */'));
  assert.deepEqual(commented, []);
});
