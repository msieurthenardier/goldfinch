'use strict';
// Squawk 0243 pin: a disabled `.text-btn` must look disabled. Three buttons
// depend on it (privacy panel "Clear this site's cookies" at 0 cookies, "New
// identity" on internal tabs, media panel #media-download-selected with nothing
// selected). Source-scan of styles.css, wrap-insensitive; each check is also run
// against a mutated copy so the pin cannot pass vacuously.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const css = fs
  .readFileSync(path.join(__dirname, '../../src/renderer/styles.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '');

function assertMutated(before, after, what) {
  assert.notEqual(after, before, `the ${what} mutation did not apply — the .replace() target is stale`);
}

/** Bodies of every rule whose comma-separated selector list contains `sel` (whitespace-normalised). */
function rulesWith(src, sel) {
  const out = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(src))) {
    const list = m[1].split(',').map((s) => s.replace(/\s+/g, ' ').trim());
    if (list.includes(sel)) out.push(m[2]);
  }
  return out;
}

function checkDisabled(src) {
  const bodies = rulesWith(src, '.text-btn:disabled');
  assert.ok(bodies.length > 0, '.text-btn:disabled rule not found');
  assert.ok(
    bodies.some((b) => {
      const o = /(?:^|[;\s])opacity:\s*([0-9.]+)\s*(?:;|$)/.exec(b);
      return o && Number(o[1]) < 1;
    }),
    '.text-btn:disabled must set opacity below 1'
  );
  assert.ok(
    bodies.some((b) => /(?:^|[;\s])cursor:\s*default\s*(?:;|$)/.test(b)),
    '.text-btn:disabled must set cursor: default'
  );
}

function checkHover(src) {
  const bodies = rulesWith(src, '.text-btn:hover:not(:disabled)');
  assert.ok(
    bodies.some((b) => /(?:^|[;\s])background:\s*\S/.test(b)),
    '.text-btn hover background must be limited to :hover:not(:disabled)'
  );
  assert.equal(
    rulesWith(src, '.text-btn:hover').length,
    0,
    'a bare .text-btn:hover rule would style a disabled button'
  );
}

test('.text-btn:disabled dims (opacity < 1) and uses cursor: default', () => checkDisabled(css));

test('.text-btn hover background is limited to enabled buttons', () => checkHover(css));

test('neuter: removing the :disabled rule or the :not(:disabled) guard fails the pins', () => {
  const noDisabled = css.replace(/\.text-btn:disabled\s*\{[^{}]*\}/, '');
  assertMutated(css, noDisabled, ':disabled rule removal');
  assert.throws(() => checkDisabled(noDisabled));
  const dimless = css.replace(/(\.text-btn:disabled\s*\{[^{}]*?)opacity:\s*[0-9.]+/, '$1opacity: 1');
  assertMutated(css, dimless, 'opacity -> 1');
  assert.throws(() => checkDisabled(dimless));
  const bareHover = css.replace(/\.text-btn:hover:not\(:disabled\)/, '.text-btn:hover');
  assertMutated(css, bareHover, ':not(:disabled) removal');
  assert.throws(() => checkHover(bareHover));
});
