'use strict';

// Mission 27 Flight 1 (leg `will-prevent-unload`) - source-scan invariants for the unload guard's wiring. A
// missing `noteAutomationVerb` at an engine site leaves an automation navigation silently cancelled by a page's
// `beforeunload` guard; a second `will-prevent-unload` listener would answer an event twice. Each pin runs on the
// real source AND on a mutation that must flip it (neuter-verified; `assertMutated` guards every mutation).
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
const engineCalls = (source) =>
  callArgs(maskComments(source), 'createEngine').filter((c) => /getChromeContents/.test(c));

function listFiles(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...listFiles(p));
    else if (e.name.endsWith('.js')) out.push(p);
  }
  return out;
}

/** @returns {string[]} the names of every pin that fails on these sources */
function failingPins({ mainSrc, lifecycleSrc, engineSrc, navSrc, wiringSrc, tabSrc, listeners }) {
  const fails = [];
  const mm = maskComments(mainSrc);

  // 1. noteAutomationVerb at BOTH production createEngine sites, from the one guard, and handed to app-lifecycle.
  const mainEngines = engineCalls(mainSrc);
  const lifeEngines = engineCalls(lifecycleSrc);
  if (mainEngines.length !== 1) fails.push('main.js constructs exactly one engine');
  if (lifeEngines.length !== 1) fails.push('app-lifecycle.js constructs exactly one engine');
  if (
    !mainEngines.every((c) => /noteAutomationVerb:\s*\(\w+\)\s*=>\s*unloadGuard\.noteAutomationVerb\(\w+\)/.test(c))
  ) {
    fails.push('main.js createEngine site injects noteAutomationVerb -> unloadGuard.noteAutomationVerb');
  }
  if (!lifeEngines.every((c) => /\bnoteAutomationVerb\b/.test(c))) {
    fails.push('app-lifecycle.js createEngine site injects noteAutomationVerb');
  }
  if (
    !/registerAppLifecycle\(\{[\s\S]{0,600}?noteAutomationVerb:\s*\(\w+\)\s*=>\s*unloadGuard\.noteAutomationVerb\(\w+\)/.test(
      mm
    )
  ) {
    fails.push('main.js passes registerAppLifecycle a noteAutomationVerb bound to the guard');
  }
  if (
    !/\.\.\.\(typeof noteAutomationVerb === 'function' \? \{ noteAutomationVerb \} : \{\}\)/.test(
      maskComments(engineSrc)
    )
  ) {
    fails.push('engine.js threads noteAutomationVerb by the conditional-spread idiom');
  }

  // 2. nav.js: each of the four ops notes AFTER resolve + internal check and BEFORE it navigates.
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
    const internal = body.indexOf('isInternalContents(');
    const note = body.indexOf('deps.noteAutomationVerb?.(wcId)');
    const go = body.indexOf(act);
    if (!(resolve >= 0 && internal > resolve && note > internal && go > note))
      fails.push(`nav.js ${op}: resolveContents -> internal check -> noteAutomationVerb -> navigate`);
  }

  // 3. Exactly ONE will-prevent-unload listener in src/main/**, in guest-wiring.js, skipped for internal contents.
  const hits = listeners.filter((l) => /['"]will-prevent-unload['"]/.test(maskComments(l.src)));
  if (hits.length !== 1 || hits[0].name !== 'guest-wiring.js')
    fails.push('will-prevent-unload is named in exactly one file: guest-wiring.js');
  const wm = maskComments(wiringSrc);
  const count = (wm.match(/['"]will-prevent-unload['"]/g) || []).length;
  if (count !== 1) fails.push('guest-wiring.js registers exactly one will-prevent-unload listener');
  if (!/if \(unloadGuard && !isInternalContents\(wc\)\) \{\s*wc\.on\('will-prevent-unload'/.test(wm))
    fails.push('the listener is skipped for internal contents');
  if (!/unloadGuard\.onWillPreventUnload\(event,/.test(wm)) fails.push('the listener delegates to onWillPreventUnload');
  if (!/suspendLocalPdfsExceptCurrent\(resolveEntry\(\)\);\s*\}\s*\} catch/.test(wm))
    fails.push('the listener runs the local-PDF sweep when it does not proceed, inside a try');
  for (const [ev, call] of [
    ['did-navigate', 'unloadGuard.settled(wcId)'],
    ['did-navigate', 'unloadGuard.committed(wcId)'],
    ['did-stop-loading', 'unloadGuard.settled(wcId)'],
    ['destroyed', 'unloadGuard.forget(wcId)']
  ]) {
    if (!new RegExp(`'${ev}',\\s*\\(\\) => ${call.replace(/[().]/g, '\\$&')}`).test(wm))
      fails.push(`${ev} calls ${call}`);
  }
  if (!/'did-fail-load',[\s\S]{0,120}?isMainFrame === true\) unloadGuard\.settled\(wcId\)/.test(wm))
    fails.push('main-frame did-fail-load calls settled');

  // 4. Every navigation verb of tab-navigate notes before its Electron call; stop clears; kill-reload does not.
  const tm = maskComments(tabSrc);
  const a = tm.indexOf('function runNavigateVerb(');
  const body = tm.slice(a, findMatchingBracket(tm, tm.indexOf('{', tm.indexOf(')', a)), '{', '}'));
  for (const verb of ['loadURL', 'reload', 'reloadIgnoringCache', 'goBack', 'goForward']) {
    const at = body.search(new RegExp(`verb === '${verb}'`));
    const next = body.indexOf('} else if', at + 1);
    const branch = body.slice(at, next < 0 ? undefined : next);
    const note = branch.indexOf('note();');
    const call = branch.search(/wc\.loadURL\(|reloadOrLoadEffective\(|goBack\(\)|goForward\(\)/);
    if (!(note >= 0 && call > note)) fails.push(`tab-navigate ${verb} notes before its Electron call`);
  }
  const kill = body.slice(body.indexOf("verb === 'kill-reload'"));
  if (/note\(\)/.test(kill)) fails.push('kill-reload does not note');
  if (!/verb === 'stop'\)\s*\{\s*unloadGuard\?\.clearPending\(wcId\)/.test(body))
    fails.push('stop clears the pending record');

  // 5. main.js builds the guard once, before the guest wiring, and hands it to both consumers.
  const guardAt = mm.search(/const unloadGuard = createUnloadGuard\(/);
  if (!(guardAt >= 0 && guardAt < mm.indexOf('createGuestWiring({')))
    fails.push('unloadGuard is constructed before createGuestWiring(');
  for (const fn of ['createGuestWiring', 'registerTabIpc']) {
    const calls = callArgs(mm, fn).filter((c) => c.startsWith('({'));
    if (calls.length !== 1 || !/\n\s*unloadGuard,/.test(calls[0])) fails.push(`main.js passes ${fn} the unloadGuard`);
  }
  return fails;
}

const REAL = {
  mainSrc: read('main.js'),
  lifecycleSrc: read('app-lifecycle.js'),
  engineSrc: read('automation', 'engine.js'),
  navSrc: read('automation', 'nav.js'),
  wiringSrc: read('guest-wiring.js'),
  tabSrc: read('register-tab-ipc.js'),
  listeners: listFiles(MAIN).map((p) => ({ name: path.basename(p), src: fs.readFileSync(p, 'utf8') }))
};

test('every unload-guard wiring pin holds on the real source', () => {
  assert.deepEqual(failingPins(REAL), []);
});

test('each pin flips when its wiring is removed (neuter-verified)', () => {
  const muts = [
    [
      'mainSrc',
      /\n\s*noteAutomationVerb: \(wcId\) => unloadGuard\.noteAutomationVerb\(wcId\),\n(\s*\/\/ Mission 26 Flight 1 \(DD16\): navigate)/,
      '\n$1',
      'main.js engine site'
    ],
    ['lifecycleSrc', /\n\s*noteAutomationVerb,\n(\s*chromeForTab,)/, '\n$1', 'app-lifecycle.js engine site'],
    [
      'mainSrc',
      /(registerAppLifecycle\(\{[\s\S]*?)\n\s*noteAutomationVerb: \(wcId\) => unloadGuard\.noteAutomationVerb\(wcId\),/,
      '$1',
      'registerAppLifecycle hand-off'
    ],
    [
      'engineSrc',
      /\.\.\.\(typeof noteAutomationVerb === 'function' \? \{ noteAutomationVerb \} : \{\}\),?/,
      '',
      'engine.js spread'
    ],
    [
      'wiringSrc',
      /\n\s*wc\.on\('did-stop-loading', \(\) => unloadGuard\.settled\(wcId\)\);/,
      '',
      'did-stop-loading settle'
    ],
    ['wiringSrc', /unloadGuard\.forget\(wcId\)/, '(void 0)', 'destroyed forget'],
    ['wiringSrc', /if \(unloadGuard && !isInternalContents\(wc\)\) \{/, 'if (unloadGuard) {', 'internal skip'],
    [
      'tabSrc',
      /\n\s*note\(\);\n(\s*downloadMarkers\?\.markOperatorNavigation\(wcId\);\n\s*localPdfTab\.rearmFor\(wc, wcId, owner, -1\))/,
      '\n$1',
      'goBack note'
    ],
    ['tabSrc', /unloadGuard\?\.clearPending\(wcId\);/, '', 'stop clear']
  ];
  for (const [key, re, to, what] of muts) {
    const after = REAL[key].replace(re, to);
    assertMutated(REAL[key], after, what);
    assert.ok(failingPins({ ...REAL, [key]: after }).length > 0, what);
  }
  for (const op of ['navigate', 'goBack', 'goForward', 'reload']) {
    const a = REAL.navSrc.indexOf(`function ${op}(`);
    const tail = REAL.navSrc.slice(a).replace('deps.noteAutomationVerb?.(wcId);', '');
    const mutated = REAL.navSrc.slice(0, a) + tail;
    assertMutated(REAL.navSrc, mutated, `nav.js ${op}`);
    assert.ok(failingPins({ ...REAL, navSrc: mutated }).length > 0, op);
  }
  // A second listener anywhere in src/main/** flips the single-listener pin.
  const second = REAL.listeners.concat([{ name: 'other.js', src: "wc.on('will-prevent-unload', () => {});" }]);
  assert.ok(failingPins({ ...REAL, listeners: second }).length > 0, 'second listener in another file');
  const twice = REAL.wiringSrc.replace(
    "wc.on('will-prevent-unload', (event) => {",
    "wc.on('will-prevent-unload', () => {});\n      wc.on('will-prevent-unload', (event) => {"
  );
  assertMutated(REAL.wiringSrc, twice, 'second listener in guest-wiring.js');
  assert.ok(failingPins({ ...REAL, wiringSrc: twice }).length > 0, 'second listener in guest-wiring.js');
});
