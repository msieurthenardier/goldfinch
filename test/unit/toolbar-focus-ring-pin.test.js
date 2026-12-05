'use strict';

// Squawk 0044 pin: #kebab ("More") and #bookmarks-overflow ("More bookmarks")
// must keep a visible keyboard focus ring. Both reach it through the shared
// `.icon-btn:focus-visible` rule (neither id carries its own outline reset), so
// the pin asserts (1) each element in index.html carries the `icon-btn` class,
// (2) `.icon-btn:focus-visible` declares a non-`none` outline, and (3) no
// id-level rule for either element resets the outline. Source-scan; throws
// rather than passing vacuously.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const css = fs
  .readFileSync(path.join(__dirname, '../../src/renderer/styles.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '');
const html = fs.readFileSync(path.join(__dirname, '../../src/renderer/index.html'), 'utf8');

const IDS = ['kebab', 'bookmarks-overflow'];

/** [selectorList, body] for every rule whose selector list contains `sel`. */
function rulesWith(sel) {
  const out = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(css))) {
    const list = m[1].split(',').map((s) => s.trim());
    if (list.includes(sel)) out.push(m[2]);
  }
  return out;
}

test('#kebab and #bookmarks-overflow carry the icon-btn class', () => {
  for (const id of IDS) {
    const tag = html.match(new RegExp(`<button[^>]*\\bid="${id}"[^>]*>`));
    assert.ok(tag, `button #${id} not found in index.html`);
    assert.match(tag[0], /\bclass="[^"]*\bicon-btn\b/, `#${id} lost its icon-btn class`);
  }
});

test('.icon-btn:focus-visible draws a non-none outline', () => {
  const bodies = rulesWith('.icon-btn:focus-visible');
  assert.ok(bodies.length > 0, '.icon-btn:focus-visible rule not found');
  assert.ok(
    bodies.some((b) => /outline:\s*(?![\s]|none)[^;]*\S/.test(b)),
    'no non-none outline on .icon-btn:focus-visible'
  );
});

test('no id-level rule resets the outline on #kebab / #bookmarks-overflow', () => {
  for (const id of IDS) {
    const bodies = [...rulesWith(`#${id}`), ...rulesWith(`#${id}:focus`), ...rulesWith(`#${id}:focus-visible`)];
    for (const b of bodies) assert.doesNotMatch(b, /outline:\s*(none|0)\b/, `#${id} resets its outline`);
  }
});

// Mission 25 F1 leg 2 (AC6): the vault indicator's retired-lock dot.
test('#vault-indicator.vault-retired-lock::before is a 7x7 round bottom-right dot, not the accent, with no outline rule and no box change', () => {
  const rules = rulesWith('#vault-indicator.vault-retired-lock::before');
  assert.equal(rules.length, 1, 'exactly one dot rule');
  const body = rules[0];
  assert.match(body, /position:\s*absolute/);
  assert.match(body, /bottom:\s*4px/);
  assert.match(body, /right:\s*4px/);
  assert.match(body, /width:\s*7px/);
  assert.match(body, /height:\s*7px/);
  assert.match(body, /border-radius:\s*50%/);
  assert.match(body, /pointer-events:\s*none/);
  assert.match(body, /background:\s*#f28b82/, 'the --lf-danger hue');
  assert.doesNotMatch(body, /accent/);
  assert.doesNotMatch(body, /outline/);
  assert.doesNotMatch(body, /(?:^|[;\s])(?:margin|padding|display|min-width|min-height)\s*:/);
  // 3:1 non-text contrast against --bg: #f28b82 on #1e1f25 = 6.88:1 (recorded in the flight log)
  const lum = (hex) => {
    const c = [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const bg = /--bg:\s*(#[0-9a-f]{6})/i.exec(css)[1];
  const [a, b] = [lum('#f28b82'), lum(bg)];
  const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  assert.ok(ratio >= 3, `contrast ${ratio.toFixed(2)}:1`);
  // the automation-held badge (::after, top-right) is a different rule, so both can show
  assert.equal(rulesWith('#vault-indicator.vault-automation-held::after').length, 1);
});
