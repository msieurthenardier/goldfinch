'use strict';

// Squawk 0260 - cross-scan guard tying hand-kept lists that no other test ties together. Guard only.
//
// Already covered elsewhere (deliberately NOT repeated here):
//   - every `sheet`-class CHANNEL_CLASS row has a SHEET_MENU_TYPES row and vice versa, and every registration
//     passes its own row: ipc-gate-invariant.test.js ("a sheet registration takes its menu types from its own row").
//   - every ARMING_DELAY_MS type is a TEMPLATES key: sheet-arming.test.js ("drift guard").
//   - GATED entries are present in their files (forward direction): reveal-gate-wiring-invariant.test.js.
//
// Added here:
//   1. the REVERSE of the GATED pin: every real `revealGate.confirm(` site in src/main/** lives in a file the
//      GATED table names, and every literal channel it asks about appears in the GATED table.
//   2. every menu type named by vault-blur-survival, AUTOMATABLE_MENU_TYPES and the SHEET_MENU_TYPES rows is a
//      key of the sheet's TEMPLATES table (a missing one silently falls into the focusing `menu` template).
// Text scans are comment-masked and wrap-insensitive; each neuter is guarded by assertMutated.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { maskComments, collectSourcesCached, readSourceCached } = require('../helpers/source-scan');
const { SHEET_MENU_TYPES } = require('../../src/main/ipc-channel-table');
const { AUTOMATABLE_MENU_TYPES } = require('../../src/main/automation/resolve');
const { VAULT_BLUR_SURVIVAL_MENU_TYPES } = require('../../src/shared/vault-blur-survival.js');

const ROOT = path.join(__dirname, '..', '..');
const MAIN = path.join(ROOT, 'src', 'main');

function assertMutated(before, after, what) {
  assert.notEqual(after, before, `the ${what} mutation did not apply - the .replace() target is stale`);
}

// ---- 1. confirm sites vs GATED ------------------------------------------------------------------

const GATE_TEST_SRC = fs.readFileSync(path.join(__dirname, 'reveal-gate-wiring-invariant.test.js'), 'utf8');

/** The text of the `const GATED = [ ... ];` table in the reveal-gate wiring test. */
function gatedBlock(src) {
  const m = src.match(/const GATED = \[([\s\S]*?)\n\];/);
  assert.ok(m, 'the GATED table was found (a rename must retarget this scan, never pass vacuously)');
  return m[1];
}

/** @returns {{ files: Set<string>, literals: Set<string> }} files and quoted literals GATED names */
function parseGated(src) {
  const block = gatedBlock(src);
  const files = new Set([...block.matchAll(/\[\s*'([\w.-]+\.js)'/g)].map((m) => m[1]));
  const literals = new Set([...block.matchAll(/'((?:internal-|automation:)[\w:-]+|open-download)'/g)].map((m) => m[1]));
  return { files, literals };
}

/** Every `revealGate.confirm(` site under src/main: file basename -> count, plus literal `channel:` values asked. */
function scanConfirmSites(sources) {
  /** @type {Map<string, number>} */
  const perFile = new Map();
  const literals = new Set();
  for (const [file, text] of sources) {
    const masked = maskComments(text);
    const sites = [...masked.matchAll(/\brevealGate\.confirm\(\s*\w+\s*,\s*\{([^}]*)\}/g)];
    const all = (masked.match(/\brevealGate\.confirm\(/g) || []).length;
    if (all === 0) continue;
    perFile.set(path.basename(file), all);
    for (const s of sites) {
      for (const l of s[1].matchAll(/\bchannel:\s*'([^']+)'/g)) literals.add(l[1]);
    }
  }
  return { perFile, literals };
}

const REAL_SOURCES = collectSourcesCached(MAIN).map((f) => [f, readSourceCached(f)]);

/** @returns {string[]} problems found tying confirm sites to GATED */
function confirmProblems(gateTestSrc, sources) {
  const gated = parseGated(gateTestSrc);
  const { perFile, literals } = scanConfirmSites(sources);
  const problems = [];
  for (const file of perFile.keys()) {
    if (!gated.files.has(file)) problems.push(`${file} calls revealGate.confirm( but GATED names no entry for it`);
  }
  for (const file of gated.files) {
    if (!perFile.has(file)) problems.push(`GATED names ${file} but it has no revealGate.confirm( site`);
  }
  for (const l of literals) {
    if (!gated.literals.has(l)) problems.push(`confirm site asks about '${l}' which GATED does not list`);
  }
  return problems;
}

test('every real revealGate.confirm( site is covered by GATED, and every GATED file has one', () => {
  const { perFile, literals } = scanConfirmSites(REAL_SOURCES);
  // vacuity guards: the scan really saw the production sites
  assert.ok(perFile.size >= 4, `scan found ${perFile.size} files with confirm sites`);
  assert.ok(literals.has('internal-jars-cookies-value') && literals.has('automation:admin-key-mint'));
  assert.deepEqual(confirmProblems(GATE_TEST_SRC, REAL_SOURCES), []);
});

test('neuter: a new confirm site, or a dropped GATED row, flips the confirm cross-scan', () => {
  // a confirm site in a file GATED does not name
  const extra = [
    ...REAL_SOURCES,
    [path.join(MAIN, 'fake-new.js'), "await revealGate.confirm(e, { channel: 'internal-fake' });"]
  ];
  assert.ok(confirmProblems(GATE_TEST_SRC, extra).some((p) => p.includes('fake-new.js')));
  // a new channel literal in a gated file
  const jarIdx = REAL_SOURCES.findIndex(([f]) => f.endsWith('jar-data-ipc.js'));
  const jarMut = REAL_SOURCES[jarIdx][1].replace(
    "channel: 'internal-jars-cookies-value'",
    "channel: 'internal-jars-new'"
  );
  assertMutated(REAL_SOURCES[jarIdx][1], jarMut, 'jar-data-ipc channel literal');
  const lit = REAL_SOURCES.map((s, i) => (i === jarIdx ? [s[0], jarMut] : s));
  assert.ok(confirmProblems(GATE_TEST_SRC, lit).some((p) => p.includes('internal-jars-new')));
  // a GATED row dropped for a real site (whole file's rows removed)
  const gateMut = GATE_TEST_SRC.replace(/\s*\['register-download-ipc\.js', \/action:[^\n]*\/\]/, '').replace(
    /,(\s*\];)/,
    '$1'
  );
  assertMutated(GATE_TEST_SRC, gateMut, 'GATED download row');
  assert.ok(confirmProblems(gateMut, REAL_SOURCES).some((p) => p.includes('register-download-ipc.js')));
  // a GATED row with no site
  const ghost = GATE_TEST_SRC.replace(
    "['register-download-ipc.js', /action:",
    "['reveal-gate.js', /x/],\n  ['register-download-ipc.js', /action:"
  );
  assertMutated(GATE_TEST_SRC, ghost, 'GATED ghost row');
  assert.ok(confirmProblems(ghost, REAL_SOURCES).some((p) => p.includes('reveal-gate.js')));
});

// ---- 2. menu-type lists vs TEMPLATES ------------------------------------------------------------

const SHEET_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'menu-overlay.js'), 'utf8');

/** @returns {Set<string>} the keys of the sheet's private TEMPLATES table */
function templateKeys(src) {
  const body = src.match(/const TEMPLATES = \{([\s\S]*?)\n {2}\};/);
  assert.ok(body, 'the TEMPLATES table was found (a rename must retarget this scan, never pass vacuously)');
  const keys = new Set([...body[1].matchAll(/^\s*(?:'([a-z-]+)'|([a-z]+)):/gm)].map((m) => m[1] || m[2]));
  assert.ok(keys.size >= 20, `parsed ${keys.size} template keys`);
  return keys;
}

/** The menu types named by the three importable lists, each tagged with its source. */
function listedMenuTypes(extra = {}) {
  /** @type {Array<[string, string]>} */
  const out = [];
  for (const t of VAULT_BLUR_SURVIVAL_MENU_TYPES) out.push([t, 'vault-blur-survival']);
  for (const t of AUTOMATABLE_MENU_TYPES) out.push([t, 'AUTOMATABLE_MENU_TYPES']);
  for (const [channel, row] of Object.entries(SHEET_MENU_TYPES)) {
    if (Array.isArray(row)) for (const t of row) out.push([t, `SHEET_MENU_TYPES[${channel}]`]);
  }
  for (const [t, why] of Object.entries(extra)) out.push([t, why]);
  return out;
}

function missingTemplates(keys, listed) {
  return listed.filter(([t]) => !keys.has(t)).map(([t, from]) => `${t} (${from})`);
}

test('every menu type in vault-blur-survival, AUTOMATABLE_MENU_TYPES and the SHEET_MENU_TYPES rows has a TEMPLATES entry', () => {
  const listed = listedMenuTypes();
  assert.ok(listed.length >= 20, `collected ${listed.length} listed menu types`);
  assert.deepEqual(missingTemplates(templateKeys(SHEET_SRC), listed), []);
});

test('neuter: a listed menu type without a TEMPLATES entry flips the menu-type cross-scan', () => {
  const keys = templateKeys(SHEET_SRC);
  assert.deepEqual(missingTemplates(keys, listedMenuTypes({ 'vault-new-card': 'fake allowlist addition' })), [
    'vault-new-card (fake allowlist addition)'
  ]);
  // dropping a real TEMPLATES row is caught too
  const mut = SHEET_SRC.replace(/^\s*'cert-viewer': 'cert-viewer',[^\n]*\n/m, '');
  assertMutated(SHEET_SRC, mut, 'TEMPLATES cert-viewer row');
  assert.ok(missingTemplates(templateKeys(mut), listedMenuTypes()).some((s) => s.startsWith('cert-viewer ')));
});
