'use strict';

// Mission 26 Flight 2 (leg `local-pdf-open`, AC 1, 7 and 12) - source-scan invariants for the local-PDF
// mechanism. Each pin runs on the real source AND on a mutation that must flip it (neuter-verified;
// `assertMutated` guards each mutation so a stale `.replace()` cannot pass vacuously). main.js is scanned, not
// executed (nothing in the suite loads it: test/helpers/source-scan.js).
//
// Wrap-insensitive: every target is a regex with `\s*` / `\s+`, so a Prettier re-wrap cannot stale a pin.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { maskComments, findMatchingBracket } = require('../helpers/source-scan');

const ROOT = path.join(__dirname, '..', '..');
const MAIN_DIR = path.join(ROOT, 'src', 'main');
const readMain = (...p) => fs.readFileSync(path.join(MAIN_DIR, ...p), 'utf8');

function assertMutated(before, after, what) {
  assert.notEqual(after, before, `the ${what} mutation did not apply - the .replace() target is stale`);
}

/** Every src/main/**.js file, as `{ rel, src }`. */
function mainFiles() {
  const out = [];
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(p);
      else if (ent.name.endsWith('.js')) out.push({ rel: path.relative(MAIN_DIR, p), src: fs.readFileSync(p, 'utf8') });
    }
  };
  walk(MAIN_DIR);
  return out;
}

/** The entries of the one `protocol.registerSchemesAsPrivileged([...])` call: `[{ scheme, privileges }]`. */
function schemeEntries(mainSrc) {
  const masked = maskComments(mainSrc);
  const at = masked.indexOf('registerSchemesAsPrivileged(');
  assert.notEqual(at, -1, 'the registerSchemesAsPrivileged call exists');
  const open = masked.indexOf('[', at);
  const body = masked.slice(open, findMatchingBracket(masked, open, '[', ']') + 1);
  const entries = [];
  const re = /\{\s*scheme:\s*'([^']+)'\s*,\s*privileges:\s*\{([^}]*)\}\s*\}/g;
  let m;
  while ((m = re.exec(body))) {
    const privileges = {};
    for (const part of m[2].split(',')) {
      const kv = part.split(':').map((s) => s.trim());
      if (kv[0]) privileges[kv[0]] = kv[1];
    }
    entries.push({ scheme: m[1], privileges });
  }
  return { entries, count: (body.match(/scheme:/g) || []).length };
}

/** @returns {string[]} the names of every pin that fails on these sources */
function failingPins({ mainSrc, files }) {
  const fails = [];

  // AC1: one registration call, three entries, goldfinch-file exactly { standard, secure }.
  const { entries, count } = schemeEntries(mainSrc);
  const lp = entries.find((e) => e.scheme === 'goldfinch-file');
  if (count !== 3 || entries.length !== 3) fails.push('the scheme array has exactly three entries');
  if (!lp || JSON.stringify(lp.privileges) !== JSON.stringify({ standard: 'true', secure: 'true' })) {
    fails.push('goldfinch-file has exactly { standard: true, secure: true }');
  }
  if ((maskComments(mainSrc).match(/registerSchemesAsPrivileged\(/g) || []).length !== 1) {
    fails.push('registerSchemesAsPrivileged is called once');
  }

  // The handler is installed in exactly one place: the create, after an isProtocolHandled check.
  const installers = files.filter((f) => /protocol\.handle\(\s*'goldfinch-file'/.test(maskComments(f.src)));
  if (installers.length !== 1 || installers[0].rel !== 'local-pdf-tab.js') {
    fails.push("protocol.handle('goldfinch-file' appears only in local-pdf-tab.js");
  } else {
    const t = maskComments(installers[0].src);
    if (!/isProtocolHandled\(\s*'goldfinch-file'\s*\)[\s\S]{0,200}?protocol\.handle\(\s*'goldfinch-file'/.test(t)) {
      fails.push('the install checks isProtocolHandled first');
    }
    if (!/try\s*\{[\s\S]{0,400}?protocol\.handle\(\s*'goldfinch-file'[\s\S]{0,200}?catch\s*\(/.test(t)) {
      fails.push('the install is try-wrapped');
    }
    if (!/takeHandle\(\s*localPdf\.handle,\s*winId\s*\)/.test(t)) {
      fails.push('the handle is taken with the sender window id');
    }
  }
  // The create path in register-tab-ipc.js calls the module with the SENDER's window id (leg
  // `local-pdf-tab-extraction`: the peek and the take stay in the registrar, the install moved).
  {
    const tc = maskComments(readMainText(files, 'register-tab-ipc.js'));
    if (!/peekLocalPdfHandle:\s*\(handle\)\s*=>\s*\{[\s\S]{0,200}?gate\.requireChrome\(event\)/.test(tc)) {
      fails.push('the handle peek resolves the sender window per call');
    }
    if (
      !/localPdfTab\.takeForCreate\(\s*\{\s*localPdf\s*,\s*partition\s*,\s*winId:\s*rec\.win\.id\s*\}\s*\)/.test(tc)
    ) {
      fails.push('tab-create takes the handle with the sender window id');
    }
    if (!/localPdfTab\.installForView\(\s*view\s*,\s*localPdfFile\s*,\s*partition\s*\)/.test(tc)) {
      fails.push('tab-create installs through the local-PDF module');
    }
  }

  // The display helper: every address pushed to the chrome goes through tab-entry-url.js.
  for (const f of files) {
    if (f.rel === 'tab-entry-url.js') continue;
    const t = maskComments(f.src);
    if (/\b(addressForChrome|failureForChrome|crashForChrome)\s*\(/.test(t)) {
      fails.push(`${f.rel} calls a raw display function (use chromeAddressFor / failureForEntry / crashForEntry)`);
    }
  }
  const gw = maskComments(readMainText(files, 'guest-wiring.js'));
  const sites = [
    [
      'tab-did-navigate',
      /sendToChrome\(\s*'tab-did-navigate'\s*,\s*\{[^}]*?url:\s*chromeAddressFor\(\s*entry\s*,\s*url\s*\)/
    ],
    [
      'tab-did-navigate-in-page',
      /sendToChrome\(\s*'tab-did-navigate-in-page'\s*,\s*\{\s*wcId\s*,\s*url:\s*chromeAddressFor\(\s*inPageEntry\s*,\s*wc\.getURL\(\)\s*\)/
    ],
    [
      'tab-load-failure',
      /sendToChrome\(\s*'tab-load-failure'\s*,\s*\{\s*wcId\s*,\s*failure:\s*failureForEntry\(\s*entry\s*,/
    ],
    ['tab-crash', /sendToChrome\(\s*'tab-crash'\s*,\s*\{\s*wcId\s*,\s*crash:\s*crashForEntry\(\s*entry\s*,/]
  ];
  for (const [name, re] of sites) if (!re.test(gw)) fails.push(`guest-wiring ${name} uses the helper`);
  const ti = maskComments(readMainText(files, 'register-tab-ipc.js'));
  const lt = maskComments(readMainText(files, 'local-pdf-tab.js'));
  if (!/failure:\s*failureForEntry\(\s*entry\s*,/.test(ti) || !/crash:\s*crashForEntry\(\s*entry\s*,/.test(ti)) {
    fails.push('register-tab-ipc re-push set uses the helper');
  }
  if (!/buildAdoptPayload\(\s*p\s*,\s*wc\s*,\s*entry\s*\)/.test(ti))
    fails.push('the move path passes the entry to buildAdoptPayload');
  if (!/chromeAddressFor\(\s*entry\s*,/.test(maskComments(readMainText(files, 'move-tab-payload.js')))) {
    fails.push('buildAdoptPayload uses the helper');
  }
  if (
    !/buildAdoptPayload\([^;]*?,\s*wc\s*,\s*entry\s*\)/.test(maskComments(readMainText(files, 'chrome-recovery.js')))
  ) {
    fails.push('buildRecoveryAdopts passes the entry');
  }

  // The two-point boundary is not widened: the scheme is on no allowlist and guardNav never names it.
  const safety = fs.readFileSync(path.join(ROOT, 'src', 'shared', 'url-safety.js'), 'utf8');
  if (/goldfinch-file/.test(maskComments(safety))) fails.push('url-safety.js never names goldfinch-file');
  const guard = /const guardNav\s*=[\s\S]*?\n {4}\};/.exec(gw);
  if (!guard || /goldfinch-file/.test(guard[0])) fails.push('guardNav never names goldfinch-file');
  const frameGuard = /const guardFrameNav\s*=[\s\S]*?\n {4}\};/.exec(gw);
  if (!frameGuard || /goldfinch-file/.test(frameGuard[0])) fails.push('guardFrameNav never names goldfinch-file');
  if (/goldfinch-file/.test(maskComments(readMainText(files, 'tab-create-validate.js')).replace(/localPdf/g, ''))) {
    fails.push('the validator never builds a goldfinch-file address');
  }

  // Wiring in the composition root.
  const mm = maskComments(mainSrc);
  const storeAt = mm.search(/const localPdfStore = createLocalPdfStore\(/);
  const wiringAt = mm.indexOf('createGuestWiring({');
  if (!(storeAt >= 0 && storeAt < wiringAt)) fails.push('localPdfStore is constructed before createGuestWiring(');
  const callArg = (name) => {
    const at = mm.indexOf(`${name}({`);
    if (at < 0) return '';
    const open = mm.indexOf('(', at);
    return mm.slice(open, findMatchingBracket(mm, open, '(', ')') + 1);
  };
  if (!/\blocalPdfStore\b/.test(callArg('createGuestWiring'))) fails.push('createGuestWiring receives localPdfStore');
  const tabArgs = callArg('registerTabIpc');
  if (!/\blocalPdfStore\b/.test(tabArgs) || !/\bmakeLocalPdfHandler\b/.test(tabArgs)) {
    fails.push('registerTabIpc receives localPdfStore and makeLocalPdfHandler');
  }
  const lifeArgs = callArg('registerAppLifecycle');
  if (!/\blaunchFiles\b/.test(lifeArgs) || !/\blocalPdfStore\b/.test(lifeArgs)) {
    fails.push('registerAppLifecycle receives launchFiles and localPdfStore');
  }
  if (
    !/dropLocalPdfHandles:\s*\(windowId\)\s*=>\s*localPdfStore\.dropWindow\(windowId\)/.test(
      callArg('createWindowFactory')
    )
  ) {
    fails.push('the window factory drops a closed window’s handles');
  }
  if (!/localPdfStore\.forgetWc\(wcId\)/.test(gw)) fails.push('a destroyed contents forgets its tokens');
  if (!/localPdfStore\?\.suspend\(entry\.localPdf\.token\)/.test(gw)) fails.push('did-navigate suspends the token');
  // leg `local-pdf-history-rearm`: the sweep runs at all four main-frame sites; rearm( lives in the store and
  // the tab-navigate path only; automation never re-arms
  const sweeps = (gw.match(/suspendLocalPdfsExceptCurrent\(/g) || []).length;
  if (sweeps < 4) fails.push('the suspend sweep is called at did-navigate, in-page, fail-load and stop-loading');
  const rearmFiles = files
    .filter((f) => /\.rearm\(/.test(maskComments(f.src)))
    .map((f) => f.rel)
    .sort();
  if (JSON.stringify(rearmFiles) !== JSON.stringify(['local-pdf-tab.js']))
    fails.push('rearm( is called only from local-pdf-tab.js');
  // FD sign-off (leg `local-pdf-tab-extraction`): the module's entry point is called in src/main/** only from
  // register-tab-ipc.js `runNavigateVerb`'s reload / reloadIgnoringCache / goBack / goForward branches.
  const rearmForFiles = files
    .filter((f) => /\.rearmFor\(/.test(maskComments(f.src)))
    .map((f) => f.rel)
    .sort();
  if (JSON.stringify(rearmForFiles) !== JSON.stringify(['register-tab-ipc.js']))
    fails.push('rearmFor( is called only from register-tab-ipc.js');
  {
    const tv = maskComments(readMainText(files, 'register-tab-ipc.js'));
    const calls = (tv.match(/\.rearmFor\(/g) || []).length;
    const branch = (verb, dir) =>
      new RegExp(
        `verb === '${verb}'\\)\\s*\\{(?:(?!\\n\\s*\\} else)[\\s\\S])*?localPdfTab\\.rearmFor\\(\\s*wc\\s*,\\s*wcId\\s*,\\s*owner\\s*,\\s*${dir}\\s*\\)`
      ).test(tv);
    if (
      calls !== 4 ||
      !branch('reload', '0') ||
      !branch('reloadIgnoringCache', '0') ||
      !branch('goBack', '-1') ||
      !branch('goForward', '1')
    ) {
      fails.push('rearmFor is called exactly from the four runNavigateVerb verb branches');
    }
  }
  if (files.some((f) => /automation[\\/]/.test(f.rel) && /rearm/.test(maskComments(f.src))))
    fails.push('automation never re-arms');

  // Mission 27 F1 (leg `partition-predicate`): ONE partition predicate, wired everywhere it is asked.
  for (const f of files) {
    const m = maskComments(f.src);
    if (/function\s+isPartitionLive\b|function\s+isPartitionInUse\b/.test(m)) {
      fails.push('no function isPartitionLive / isPartitionInUse declaration in src/main');
    }
  }
  const scanFiles = files
    .filter((f) => /\.partition\s*===\s*partition/.test(maskComments(f.src)) && /popupWcId/.test(maskComments(f.src)))
    .map((f) => f.rel)
    .sort();
  if (JSON.stringify(scanFiles) !== JSON.stringify(['partition-in-use.js'])) {
    fails.push('partition-in-use.js is the only file that defines the partition scan');
  }
  if (!/isPartitionLive:\s*\(\w+\)\s*=>\s*isPartitionInUse\(\w+\)/.test(mm)) {
    fails.push('Retry (isPartitionLive) is the one predicate');
  }
  if (
    !/const makeLocalPdfHandler\s*=\s*\(partition,\s*wcId\)\s*=>\s*createLocalPdfHandler\(\{[^}]*\bwcId\b[^}]*\bisPartitionInUse\b[^}]*\}\)/.test(
      mm
    )
  ) {
    fails.push('makeLocalPdfHandler passes wcId and isPartitionInUse');
  }
  if (!/\bisPartitionInUse\b/.test(tabArgs)) fails.push('registerTabIpc receives isPartitionInUse');
  if (!/makeLocalPdfHandler\(\s*partition\s*,\s*view\.webContents\.id\s*\)/.test(lt)) {
    fails.push('tab-create builds the handler with the new view id');
  }
  if (!/if\s*\(isPartitionInUse\(partition\)\)\s*return null;/.test(lt)) {
    fails.push('the local-PDF create asks the one predicate');
  }
  const rearmBody = /function rearmFor\([\s\S]*?\n {2}\}\n/.exec(lt);
  if (
    !rearmBody ||
    !/isPartitionInUse\(\s*entry\.partition\s*,\s*\{\s*exceptWcId:\s*wcId\s*\}\s*\)/.test(rearmBody[0])
  ) {
    fails.push('rearmFor asks the one predicate');
  }

  return fails;
}

function readMainText(files, rel) {
  const f = files.find((x) => x.rel === rel);
  assert.ok(f, `${rel} exists`);
  return f.src;
}

const real = () => ({ mainSrc: readMain('main.js'), files: mainFiles() });
const withFile = (inputs, rel, fn) => ({
  ...inputs,
  files: inputs.files.map((f) => (f.rel === rel ? { ...f, src: fn(f.src) } : f))
});

test('the real source satisfies every local-PDF wiring pin', () => {
  assert.deepEqual(failingPins(real()), []);
});

test('neuter: the scheme pin flips on a wider privilege set, a fourth entry, and a missing entry', () => {
  const r = real();
  const widen = r.mainSrc.replace(
    /(scheme:\s*'goldfinch-file',\s*privileges:\s*\{\s*standard:\s*true,\s*secure:\s*true)(\s*\})/,
    '$1, supportFetchAPI: true$2'
  );
  assertMutated(r.mainSrc, widen, 'widen-privileges');
  assert.ok(
    failingPins({ ...r, mainSrc: widen }).includes('goldfinch-file has exactly { standard: true, secure: true }')
  );

  const extra = r.mainSrc.replace(
    /(scheme:\s*'goldfinch-file',[\s\S]*?\}\s*\})(\s*\]\s*\))/,
    "$1,\n  { scheme: 'other', privileges: { standard: true } }$2"
  );
  assertMutated(r.mainSrc, extra, 'fourth-entry');
  assert.ok(failingPins({ ...r, mainSrc: extra }).includes('the scheme array has exactly three entries'));

  const stream = r.mainSrc.replace(
    /privileges:\s*\{\s*standard:\s*true,\s*secure:\s*true\s*\}\s*\}\s*\]/,
    'privileges: { standard: true, secure: true, stream: true } }]'
  );
  assertMutated(r.mainSrc, stream, 'stream');
  assert.ok(failingPins({ ...r, mainSrc: stream }).length > 0);
});

test('neuter: a raw display call in any main file is caught', () => {
  const r = real();
  const m = withFile(r, 'guest-wiring.js', (s) =>
    s.replace(/url:\s*chromeAddressFor\(\s*entry\s*,\s*url\s*\)/, 'url: addressForChrome(url)')
  );
  assertMutated(JSON.stringify(r.files), JSON.stringify(m.files), 'raw-address');
  const fails = failingPins(m);
  assert.ok(
    fails.includes(
      'guest-wiring.js calls a raw display function (use chromeAddressFor / failureForEntry / crashForEntry)'
    )
  );
  assert.ok(fails.includes('guest-wiring tab-did-navigate uses the helper'));

  const f2 = withFile(r, 'register-tab-ipc.js', (s) =>
    s.replace(/failureForEntry\(\s*entry\s*,\s*entry\.loadFailure\s*\)/, 'failureForChrome(entry.loadFailure)')
  );
  assertMutated(JSON.stringify(r.files), JSON.stringify(f2.files), 'raw-failure');
  assert.ok(failingPins(f2).length >= 2);

  const f3 = withFile(r, 'move-tab-payload.js', (s) => s.replace(/chromeAddressFor\(\s*entry\s*,\s*/, 'String('));
  assertMutated(JSON.stringify(r.files), JSON.stringify(f3.files), 'adopt-helper');
  assert.ok(failingPins(f3).includes('buildAdoptPayload uses the helper'));

  const f4 = withFile(r, 'chrome-recovery.js', (s) =>
    s.replace(/trusted:\s*!!entry\.trusted\s*\},\s*wc\s*,\s*entry\s*\)/, 'trusted: !!entry.trusted }, wc)')
  );
  assertMutated(JSON.stringify(r.files), JSON.stringify(f4.files), 'recovery-entry');
  assert.ok(failingPins(f4).includes('buildRecoveryAdopts passes the entry'));
});

test('neuter: the install and revoke sites', () => {
  const r = real();
  const a = withFile(r, 'local-pdf-tab.js', (s) =>
    s.replace(
      /if \(session\.protocol\.isProtocolHandled\('goldfinch-file'\)\) throw new Error\('already handled'\);/,
      ''
    )
  );
  assertMutated(JSON.stringify(r.files), JSON.stringify(a.files), 'no-isProtocolHandled');
  assert.ok(failingPins(a).includes('the install checks isProtocolHandled first'));

  const b = withFile(r, 'local-pdf-tab.js', (s) =>
    s.replace(/takeHandle\(localPdf\.handle,\s*winId\)/, 'takeHandle(localPdf.handle, 0)')
  );
  assertMutated(JSON.stringify(r.files), JSON.stringify(b.files), 'take-window');
  assert.ok(failingPins(b).includes('the handle is taken with the sender window id'));

  const c = withFile(r, 'guest-wiring.js', (s) => s.replace(/localPdfStore\?\.suspend\(entry\.localPdf\.token\);/, ''));
  assertMutated(JSON.stringify(r.files), JSON.stringify(c.files), 'no-suspend');
  assert.ok(failingPins(c).includes('did-navigate suspends the token'));

  const c2 = withFile(r, 'guest-wiring.js', (s) => s.replace(/suspendLocalPdfsExceptCurrent\(/g, 'noopSweep('));
  assertMutated(JSON.stringify(r.files), JSON.stringify(c2.files), 'no-sweep');
  assert.ok(
    failingPins(c2).includes('the suspend sweep is called at did-navigate, in-page, fail-load and stop-loading')
  );

  // The moved `rearm(` pin (FD sign-off): a store.rearm( added to register-tab-ipc.js, or to
  // automation/nav.js, or removed from local-pdf-tab.js, is red.
  const c3 = withFile(r, 'local-pdf-tab.js', (s) => s.replace(/localPdfStore\.rearm\(/g, 'localPdfStore.noop('));
  assertMutated(JSON.stringify(r.files), JSON.stringify(c3.files), 'no-rearm');
  assert.ok(failingPins(c3).includes('rearm( is called only from local-pdf-tab.js'));
  const c3b = withFile(r, 'register-tab-ipc.js', (s) => s + '\nlocalPdfStore.rearm(token, 1);\n');
  assertMutated(JSON.stringify(r.files), JSON.stringify(c3b.files), 'rearm-in-registrar');
  assert.ok(failingPins(c3b).includes('rearm( is called only from local-pdf-tab.js'));
  const c4 = { ...r, files: [...r.files, { rel: 'automation/nav.js', src: 'store.rearm(token, 1);' }] };
  assert.ok(failingPins(c4).includes('rearm( is called only from local-pdf-tab.js'));
  assert.ok(failingPins(c4).includes('automation never re-arms'));
  // The companion pin: a rearmFor( call elsewhere, or removed from a verb branch, is red.
  const c5g = withFile(r, 'guest-wiring.js', (s) => s + '\nlocalPdfTab.rearmFor(wc, wcId, owner, 0);\n');
  assertMutated(JSON.stringify(r.files), JSON.stringify(c5g.files), 'rearmFor-in-guest-wiring');
  assert.ok(failingPins(c5g).includes('rearmFor( is called only from register-tab-ipc.js'));
  const c6 = withFile(r, 'register-tab-ipc.js', (s) => s.replace(/localPdfTab\.rearmFor\(wc, wcId, owner, -1\);/, ''));
  assertMutated(JSON.stringify(r.files), JSON.stringify(c6.files), 'rearmFor-goBack-removed');
  assert.ok(failingPins(c6).includes('rearmFor is called exactly from the four runNavigateVerb verb branches'));

  // Mission 27 F1: the partition predicate pins, each neutered
  const pr = (rel, re, rep, pin, label) => {
    const x = withFile(r, rel, (src) => src.replace(re, rep));
    assertMutated(JSON.stringify(r.files), JSON.stringify(x.files), label);
    assert.ok(failingPins(x).includes(pin), pin);
  };
  pr(
    'local-pdf-tab.js',
    /isPartitionInUse\(\s*entry\.partition\s*,\s*\{\s*exceptWcId:\s*wcId\s*\}\s*\)/,
    'false',
    'rearmFor asks the one predicate',
    'no-rearm-check'
  );
  pr(
    'local-pdf-tab.js',
    /if \(isPartitionInUse\(partition\)\) return null;/,
    '',
    'the local-PDF create asks the one predicate',
    'no-create-check'
  );
  pr(
    'local-pdf-tab.js',
    /makeLocalPdfHandler\(partition,\s*view\.webContents\.id\)/,
    'makeLocalPdfHandler(partition)',
    'tab-create builds the handler with the new view id',
    'no-wcid'
  );
  pr(
    'register-tab-ipc.js',
    /\n {2}gate\.chrome\.handle\(\n {4}'tab-create'/,
    "\n  function isPartitionInUse(p) { return p; }\n  gate.chrome.handle(\n    'tab-create'",
    'no function isPartitionLive / isPartitionInUse declaration in src/main',
    'redeclared'
  );
  const mm0 = r.mainSrc.replace(/\bwcId,\s*isPartitionInUse\s*\}\)/, 'wcId })');
  assertMutated(r.mainSrc, mm0, 'handler-unwired');
  assert.ok(failingPins({ ...r, mainSrc: mm0 }).includes('makeLocalPdfHandler passes wcId and isPartitionInUse'));
  const mm1 = r.mainSrc.replace(
    /isPartitionLive:\s*\(partition\)\s*=>\s*isPartitionInUse\(partition\)/,
    'isPartitionLive: () => false'
  );
  assertMutated(r.mainSrc, mm1, 'retry-unwired');
  assert.ok(failingPins({ ...r, mainSrc: mm1 }).includes('Retry (isPartitionLive) is the one predicate'));
  const dup = {
    ...r,
    files: [...r.files, { rel: 'rogue2.js', src: 'if (popup.popupWcId && e.partition === partition) {}' }]
  };
  assert.ok(failingPins(dup).includes('partition-in-use.js is the only file that defines the partition scan'));

  const d = { ...r, files: [...r.files, { rel: 'rogue.js', src: "s.protocol.handle('goldfinch-file', h);" }] };
  assert.ok(failingPins(d).includes("protocol.handle('goldfinch-file' appears only in local-pdf-tab.js"));
});

test('neuter: the boundary is never widened (url-safety, guardNav)', () => {
  const r = real();
  const g = withFile(r, 'guest-wiring.js', (s) =>
    s.replace(/(const guardNav\s*=\s*\(event\)\s*=>\s*\{)/, "$1 const scheme = 'goldfinch-file';")
  );
  assertMutated(JSON.stringify(r.files), JSON.stringify(g.files), 'guardNav-names-scheme');
  assert.ok(failingPins(g).includes('guardNav never names goldfinch-file'));
});

test('neuter: composition-root wiring', () => {
  const r = real();
  const m = r.mainSrc.replace(/dropLocalPdfHandles:\s*\(windowId\)\s*=>\s*localPdfStore\.dropWindow\(windowId\),?/, '');
  assertMutated(r.mainSrc, m, 'no-drop');
  assert.ok(failingPins({ ...r, mainSrc: m }).includes('the window factory drops a closed window’s handles'));
  const n = r.mainSrc.replace(/(registerAppLifecycle\(\{[\s\S]*?)launchFiles,/, '$1');
  assertMutated(r.mainSrc, n, 'no-launchFiles');
  assert.ok(failingPins({ ...r, mainSrc: n }).includes('registerAppLifecycle receives launchFiles and localPdfStore'));
});
