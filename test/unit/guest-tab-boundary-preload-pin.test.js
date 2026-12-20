'use strict';

// Source-pin (M17 Flight 1 Leg 1, AC1/AC8): both guest preloads —
// webview-preload.js (web branch, contextIsolation:false) and
// internal-preload.js (trusted branch, contextIsolation:true + sandbox:true)
// — register the SAME tab-boundary capturing keydown listener, via CAPTURED
// natives (addEventListener, Event.prototype.preventDefault), and require
// the shared src/shared/tab-boundary module. This is a grep-AC style pin
// (docs/architecture.md's "Grep-AC convention") over the two source files, not a
// behavior test — the behavior itself is exercised live via the behavior
// spec and via tab-boundary.test.js's pure logic.
//
// Neuter-verified: each assertion below was checked to go RED when its
// guarded line is removed/altered, then restored (see the flight log's
// neuter table).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const repoRoot = path.join(__dirname, '..', '..');
const webSrc = fs.readFileSync(path.join(repoRoot, 'src', 'preload', 'webview-preload.js'), 'utf8');
const internalSrc = fs.readFileSync(path.join(repoRoot, 'src', 'preload', 'internal-preload.js'), 'utf8');

for (const [label, src] of [
  ['webview-preload.js', webSrc],
  ['internal-preload.js', internalSrc]
]) {
  test(`${label}: requires the shared tab-boundary module`, () => {
    assert.match(src, /require\(['"]\.\.\/shared\/tab-boundary['"]\)/);
  });

  test(`${label}: registers a CAPTURING keydown listener (trailing \`true\`)`, () => {
    assert.match(src, /nativeAddEventListener\(\s*\n?\s*'keydown',[\s\S]{0,600}?,\s*\n?\s*true\s*\n?\s*\)/);
  });

  test(`${label}: captures addEventListener as a native reference before use`, () => {
    assert.match(src, /const nativeAddEventListener = window\.addEventListener\.bind\(window\);/);
  });

  test(`${label}: captures Event.prototype.preventDefault as a native reference before use`, () => {
    assert.match(src, /const nativePreventDefault = Event\.prototype\.preventDefault;/);
  });

  test(`${label}: calls the CAPTURED preventDefault at the boundary, not event.preventDefault()`, () => {
    assert.match(src, /nativePreventDefault\.call\(event\)/);
  });

  test(`${label}: sends the payload-minimal guest-tab-boundary IPC with only a direction`, () => {
    assert.match(src, /ipcRenderer\.send\('guest-tab-boundary',\s*\{\s*direction\s*\}\)/);
  });

  // Sortie 11 DD4: a held Tab at the edge is swallowed (preventDefault) WITHOUT a second handoff,
  // so native Tab cannot run past the boundary. The repeat return sits after preventDefault and
  // before the send; the early-return line no longer carries event.repeat.
  test(`${label}: a repeat at the boundary is prevented, then returns before the send`, () => {
    assert.doesNotMatch(src, /event\.altKey \|\| event\.repeat/);
    assert.match(
      src,
      /nativePreventDefault\.call\(event\);\s*(?:\/\/[^\n]*\n\s*)*if \(event\.repeat\) return;\s*ipcRenderer\.send\('guest-tab-boundary'/
    );
  });

  test(`${label}: tab-focus-edge listener type-checks the edge and focuses with a captured native inside a try`, () => {
    assert.match(src, /const nativeFocus = HTMLElement\.prototype\.focus;/);
    assert.match(src, /ipcRenderer\.on\('tab-focus-edge',/);
    assert.match(src, /edge !== 'first' && edge !== 'last'\) return;/);
    assert.match(src, /try \{\s*const seq = tabSequence\(document\);[\s\S]{0,200}?nativeFocus\.call\(/);
    assert.match(src, /\{ tabBoundary, tabSequence \} = require\('\.\.\/shared\/tab-boundary'\)/);
  });

  test(`${label}: ignores modified Tab (ctrl/meta/alt)`, () => {
    assert.match(src, /event\.ctrlKey \|\| event\.metaKey \|\| event\.altKey/);
  });
}
