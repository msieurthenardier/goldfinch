'use strict';

// Mission 26 Flight 1 (leg `pdf-links-open`, flight DD11 / DD12 / DD14 / DD16) - source-scan invariants for the
// download policy's wiring. Every fallback here is SILENT and points the unsafe way for one of the two halves:
// an absent `isWebGuestWcId` / marker store makes the no-click BLOCK inert (rule 2 saves, drive-by saves return),
// an absent `open-tab` FIFO push makes an operator-opened tab read UNCLICKED (its downloads blocked), an absent
// `markOperatorNavigation` blocks the operator's own address-bar download. So the production wiring is pinned the
// house way (see reveal-gate-wiring-invariant.test.js): each pin runs on the real source AND on a mutation that must
// flip it (neuter-verified; `assertMutated` guards each mutation so a stale `.replace()` cannot pass vacuously).
//
// NO TEST IN THIS REPO LOADS main.js (test/helpers/source-scan.js), so main.js is scanned, not executed.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { maskComments, findMatchingBracket } = require('../helpers/source-scan');

const MAIN = path.join(__dirname, '..', '..', 'src', 'main');
const read = (...p) => fs.readFileSync(path.join(MAIN, ...p), 'utf8');

function assertMutated(before, after, what) {
  assert.notEqual(after, before, `the ${what} mutation did not apply - the .replace() target is stale`);
}

/** The argument text of every `name({ ... })` call in a (comment-masked) source. */
function callArgs(masked, name) {
  const out = [];
  const re = new RegExp(`\\b${name}\\(`, 'g');
  let m;
  while ((m = re.exec(masked))) {
    const open = masked.indexOf('(', m.index);
    out.push(masked.slice(open, findMatchingBracket(masked, open, '(', ')') + 1));
  }
  return out;
}

/** The argument text of every `createEngine(getChromeContents ...)` call. */
const engineCalls = (source) =>
  callArgs(maskComments(source), 'createEngine').filter((c) => /getChromeContents/.test(c));

/** @returns {string[]} the names of every pin that fails on these sources */
function failingPins({ mainSrc, lifecycleSrc, engineSrc, navSrc, wiringSrc, browserSrc, overlaySrc }) {
  const fails = [];
  const mm = maskComments(mainSrc);

  // 1. main.js constructs the store and the predicate ONCE, before createGuestWiring(.
  const wiringAt = mm.indexOf('createGuestWiring({');
  const storeAt = mm.search(/const downloadMarkers = createDownloadMarkers\(/);
  const predicateAt = mm.search(/const isWebGuestWcId = \(/);
  const stampAt = mm.search(/const pageOpenStampOf = \(/);
  if (!(storeAt >= 0 && storeAt < wiringAt)) fails.push('downloadMarkers is constructed before createGuestWiring(');
  if (!(predicateAt >= 0 && predicateAt < wiringAt))
    fails.push('isWebGuestWcId is constructed before createGuestWiring(');
  if (!(stampAt >= 0 && stampAt < wiringAt)) fails.push('pageOpenStampOf is constructed before createGuestWiring(');
  if (!/popupRegistry\.isPopupWcId\(id\)/.test(mm) || !/entry\.trusted === false/.test(mm)) {
    fails.push('isWebGuestWcId is "an untrusted tabViews entry or a popup"');
  }

  // 2. The consumers receive them.
  const needs = [
    ['registerDownloadIpc', ['isWebGuestWcId', 'downloadMarkers', 'isSafeTabUrl', 'pageOpenStampOf']],
    ['createSessionRuntime', ['isWebGuestWcId', 'downloadMarkers']],
    ['createGuestWiring', ['downloadMarkers']],
    ['registerTabIpc', ['downloadMarkers']],
    ['registerBrowserIpc', ['downloadMarkers']],
    ['registerOverlayIpc', ['downloadMarkers']]
  ];
  for (const [fn, names] of needs) {
    const calls = callArgs(mm, fn).filter((c) => c.startsWith('({'));
    if (calls.length !== 1) {
      fails.push(`main.js calls ${fn}({ ... }) exactly once`);
      continue;
    }
    for (const name of names) {
      if (!new RegExp(`\\n\\s*${name},`).test(calls[0])) fails.push(`main.js passes ${name} to ${fn}`);
    }
  }

  // 3. markOperatorNavigation at BOTH production createEngine sites, from the one store, and handed to app-lifecycle.
  const mainEngines = engineCalls(mainSrc);
  const lifeEngines = engineCalls(lifecycleSrc);
  if (mainEngines.length !== 1) fails.push('main.js constructs exactly one engine');
  if (lifeEngines.length !== 1) fails.push('app-lifecycle.js constructs exactly one engine');
  if (
    !mainEngines.every((c) =>
      /markOperatorNavigation:\s*\(\w+\)\s*=>\s*downloadMarkers\.markOperatorNavigation\(\w+\)/.test(c)
    )
  ) {
    fails.push('main.js createEngine site injects markOperatorNavigation -> downloadMarkers.markOperatorNavigation');
  }
  if (!lifeEngines.every((c) => /\bmarkOperatorNavigation\b/.test(c))) {
    fails.push('app-lifecycle.js createEngine site injects markOperatorNavigation');
  }
  if (
    !/registerAppLifecycle\(\{[\s\S]{0,400}?markOperatorNavigation:\s*\(\w+\)\s*=>\s*downloadMarkers\.markOperatorNavigation\(\w+\)/.test(
      mm
    )
  ) {
    fails.push('main.js passes registerAppLifecycle a markOperatorNavigation bound to the shared store');
  }
  if (
    !/\.\.\.\(typeof markOperatorNavigation === 'function' \? \{ markOperatorNavigation \} : \{\}\)/.test(
      maskComments(engineSrc)
    )
  ) {
    fails.push('engine.js threads markOperatorNavigation by the conditional-spread idiom');
  }
  // 4. nav.js: each of the four ops marks AFTER resolve/guards and BEFORE it navigates.
  const nm = maskComments(navSrc);
  for (const [op, act] of [
    ['navigate', 'wc.loadURL('],
    ['goBack', 'wc.navigationHistory.goBack('],
    ['goForward', 'wc.navigationHistory.goForward('],
    ['reload', 'wc.reload']
  ]) {
    const a = nm.search(new RegExp(`function ${op}\\(`));
    const bodyOpen = nm.indexOf('{', nm.indexOf(')', a));
    const body = nm.slice(bodyOpen, findMatchingBracket(nm, bodyOpen, '{', '}'));
    const resolve = body.indexOf('resolveContents(');
    const mark = body.indexOf('deps.markOperatorNavigation?.(wcId)');
    const go = body.indexOf(act);
    if (!(resolve >= 0 && mark > resolve && go > mark))
      fails.push(`nav.js ${op}: resolveContents -> markOperatorNavigation -> navigate`);
  }

  // 4b. The certificate-error Proceed load marks the operator navigation immediately before its loadURL.
  const om = maskComments(overlaySrc);
  const markAt = om.search(/downloadMarkers\?\.markOperatorNavigation\(/);
  const loadAt = om.indexOf('wc.loadURL(entry.lastRequestedUrl)');
  const proceedAt = om.indexOf("'menu-overlay:cert-override-proceed'");
  if (!(proceedAt >= 0 && markAt > proceedAt && loadAt > markAt && loadAt - markAt < 200))
    fails.push('register-overlay-ipc.js cert-override-proceed marks the operator navigation right before loadURL');

  // 5. Every `open-tab` send in src/main/** is preceded, in its own statement run, by a page-open FIFO push.
  const sends = openTabSends({ 'guest-wiring.js': wiringSrc, 'register-browser-ipc.js': browserSrc });
  if (sends.total !== 3) fails.push(`exactly three open-tab senders exist (found ${sends.total})`);
  for (const unpushed of sends.unpushed) fails.push(`open-tab send without a preceding pushPageOpen: ${unpushed}`);
  return fails;
}

/** Count every `.send('open-tab'` in the given sources and name those with no `pushPageOpen(` right before them. */
function openTabSends(sources) {
  let total = 0;
  const unpushed = [];
  for (const [file, src] of Object.entries(sources)) {
    const masked = maskComments(src);
    const re = /\.send\(\s*'open-tab'/g;
    let m;
    while ((m = re.exec(masked))) {
      total++;
      const before = masked.slice(Math.max(0, m.index - 220), m.index);
      const push = before.lastIndexOf('pushPageOpen(');
      const between = push >= 0 ? before.slice(push) : '';
      if (push < 0 || /\.send\(/.test(between)) unpushed.push(`${file}@${m.index}`);
    }
  }
  return { total, unpushed };
}

/** Every `src/main/**` file's `open-tab` sends (so a fourth sender anywhere fails the count). */
function allMainSources(dir = MAIN, out = {}) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) allMainSources(full, out);
    else if (entry.name.endsWith('.js')) out[path.relative(MAIN, full)] = fs.readFileSync(full, 'utf8');
  }
  return out;
}

const REAL = {
  mainSrc: read('main.js'),
  lifecycleSrc: read('app-lifecycle.js'),
  engineSrc: read('automation', 'engine.js'),
  navSrc: read('automation', 'nav.js'),
  wiringSrc: read('guest-wiring.js'),
  browserSrc: read('register-browser-ipc.js'),
  overlaySrc: read('register-overlay-ipc.js')
};

test('every download-policy wiring pin holds on the real source', () => {
  assert.deepEqual(failingPins(REAL), []);
});

test('there are exactly three open-tab senders in src/main/** and each pushes a page-open entry first', () => {
  const all = allMainSources();
  const sends = openTabSends(all);
  assert.equal(sends.total, 3, 'a fourth sender fails here: it must push onto the page-open FIFO and be counted');
  assert.deepEqual(sends.unpushed, []);
  // the three, by file
  assert.deepEqual(
    Object.entries(all)
      .map(([f, s]) => [f, (maskComments(s).match(/\.send\(\s*'open-tab'/g) || []).length])
      .filter(([, n]) => n > 0),
    [
      ['guest-wiring.js', 2],
      ['register-browser-ipc.js', 1]
    ]
  );
});

test('neuter: removing a pushPageOpen from any open-tab sender flips the pin', () => {
  const g = REAL.wiringSrc.replace(
    /downloadMarkers\?\.pushPageOpen\(url, openedByClick\(\)\);\n(\s*)chromeForTab/,
    '\n$1chromeForTab'
  );
  assertMutated(REAL.wiringSrc, g, 'guest-wiring tab-branch push');
  assert.ok(failingPins({ ...REAL, wiringSrc: g }).length > 0);
  const p = REAL.wiringSrc.replace(
    /downloadMarkers\?\.pushPageOpen\(url, openedByClick\(\)\);\n(\s*)chrome\?\.send/,
    '\n$1chrome?.send'
  );
  assertMutated(REAL.wiringSrc, p, 'guest-wiring popup-branch push');
  assert.ok(failingPins({ ...REAL, wiringSrc: p }).length > 0);
  const b = REAL.browserSrc.replace(/downloadMarkers\?\.pushPageOpen\(payload\.url, true\);\n/, '');
  assertMutated(REAL.browserSrc, b, 'register-browser-ipc push');
  assert.ok(failingPins({ ...REAL, browserSrc: b }).length > 0);
});

test('neuter: an open-tab send with the push AFTER it (or none) is caught; a fourth sender is counted', () => {
  const fourth = `${REAL.browserSrc}\nfoo?.send('open-tab', { url });\n`;
  assert.ok(failingPins({ ...REAL, browserSrc: fourth }).length > 0);
});

test('neuter: dropping isWebGuestWcId or downloadMarkers from any consumer flips the pin', () => {
  for (const [fn, name] of [
    ['registerDownloadIpc', 'isWebGuestWcId'],
    ['registerDownloadIpc', 'downloadMarkers'],
    ['registerDownloadIpc', 'isSafeTabUrl'],
    ['createSessionRuntime', 'isWebGuestWcId'],
    ['createSessionRuntime', 'downloadMarkers'],
    ['createGuestWiring', 'downloadMarkers'],
    ['registerTabIpc', 'downloadMarkers'],
    ['registerBrowserIpc', 'downloadMarkers'],
    ['registerOverlayIpc', 'downloadMarkers']
  ]) {
    const start = REAL.mainSrc.indexOf(`${fn}({`);
    assert.ok(start >= 0, fn);
    const end = findMatchingBracket(maskComments(REAL.mainSrc), REAL.mainSrc.indexOf('(', start), '(', ')');
    const call = REAL.mainSrc.slice(start, end + 1);
    const mutatedCall = call.replace(new RegExp(`\\n\\s*${name},`), '\n');
    assertMutated(call, mutatedCall, `${fn} ${name}`);
    const mutated = REAL.mainSrc.slice(0, start) + mutatedCall + REAL.mainSrc.slice(end + 1);
    assert.ok(failingPins({ ...REAL, mainSrc: mutated }).length > 0, `${fn} without ${name}`);
  }
});

test('neuter: constructing the store or the predicate AFTER createGuestWiring( flips the pin', () => {
  const m = REAL.mainSrc.replace(
    /const downloadMarkers = createDownloadMarkers\(/,
    'const downloadMarkersMoved = createDownloadMarkers('
  );
  assertMutated(REAL.mainSrc, m, 'store rename');
  assert.ok(failingPins({ ...REAL, mainSrc: m }).length > 0);
  const p = REAL.mainSrc.replace(/const isWebGuestWcId = \(/, 'const isWebGuestWcIdMoved = (');
  assertMutated(REAL.mainSrc, p, 'predicate rename');
  assert.ok(failingPins({ ...REAL, mainSrc: p }).length > 0);
});

test('neuter: markOperatorNavigation missing at either createEngine site, the app-lifecycle hand-off, the spread or an op flips the pin', () => {
  const mainMut = REAL.mainSrc.replace(
    /markOperatorNavigation: \(wcId\) => downloadMarkers\.markOperatorNavigation\(wcId\),\n(\s*)\/\/ F7 DD6/,
    '$1// F7 DD6'
  );
  assertMutated(REAL.mainSrc, mainMut, 'main.js engine setter');
  assert.ok(failingPins({ ...REAL, mainSrc: mainMut }).length > 0);
  const lifeMut = REAL.lifecycleSrc.replace(/(injectedInput,\n(?:\s*\/\/[^\n]*\n)*)\s*markOperatorNavigation,\n/, '$1');
  assertMutated(REAL.lifecycleSrc, lifeMut, 'app-lifecycle.js engine setter');
  assert.ok(failingPins({ ...REAL, lifecycleSrc: lifeMut }).length > 0);
  const handoff = REAL.mainSrc.replace(
    /(registerAppLifecycle\(\{[\s\S]*?)markOperatorNavigation: \(wcId\) => downloadMarkers\.markOperatorNavigation\(wcId\),\n/,
    '$1'
  );
  assertMutated(REAL.mainSrc, handoff, 'registerAppLifecycle hand-off');
  assert.ok(failingPins({ ...REAL, mainSrc: handoff }).length > 0);
  const spread = REAL.engineSrc.replace(
    /\.\.\.\(typeof markOperatorNavigation === 'function' \? \{ markOperatorNavigation \} : \{\}\),?/,
    ''
  );
  assertMutated(REAL.engineSrc, spread, 'engine.js spread');
  assert.ok(failingPins({ ...REAL, engineSrc: spread }).length > 0);
  for (const op of ['navigate', 'goBack', 'goForward', 'reload']) {
    const a = REAL.navSrc.indexOf(`function ${op}(`);
    const tail = REAL.navSrc.slice(a).replace('deps.markOperatorNavigation?.(wcId);', '');
    const mutated = REAL.navSrc.slice(0, a) + tail;
    assertMutated(REAL.navSrc, mutated, `nav.js ${op}`);
    assert.ok(failingPins({ ...REAL, navSrc: mutated }).length > 0, op);
  }
});

test('neuter: removing the cert-override Proceed mark flips the pin', () => {
  const o = REAL.overlaySrc.replace(/\n\s*downloadMarkers\?\.markOperatorNavigation\([^)]*\);/, '');
  assertMutated(REAL.overlaySrc, o, 'register-overlay-ipc mark');
  assert.ok(failingPins({ ...REAL, overlaySrc: o }).length > 0);
});
