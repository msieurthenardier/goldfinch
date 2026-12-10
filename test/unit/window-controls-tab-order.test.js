'use strict';

// Sortie 11 Leg 2 (DD6): the three window controls leave the Tab order (mouse still works).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'renderer', 'index.html'), 'utf8');

for (const id of ['win-min', 'win-max', 'win-close']) {
  test(`index.html: #${id} carries tabindex="-1"`, () => {
    const m = html.match(new RegExp(`<button\\s+id="${id}"[^>]*>`));
    assert.ok(m, `#${id} not found`);
    assert.match(m[0], /tabindex="-1"/);
  });
}
