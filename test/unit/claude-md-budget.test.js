'use strict';

// CLAUDE.md is loaded into every session of this project, so its size is a budget.
// Flight 2 of Mission 27 (CLAUDE.md Slimming) lowered these per leg; the ceiling is
// 70,000 bytes and 1,500 bytes per line. Reference detail belongs in docs/, not here.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const CLAUDE_MD_BYTE_BUDGET = 70000;
const CLAUDE_MD_LINE_BYTES_MAX = 1500;

const file = path.join(__dirname, '..', '..', 'CLAUDE.md');
const bytes = fs.readFileSync(file);

test('CLAUDE.md stays within its byte budget', () => {
  assert.ok(
    bytes.length <= CLAUDE_MD_BYTE_BUDGET,
    `CLAUDE.md is ${bytes.length} bytes; budget is ${CLAUDE_MD_BYTE_BUDGET}. Move reference detail to docs/ and link it.`
  );
});

test('CLAUDE.md has no line over its per-line byte cap', () => {
  const lines = bytes.toString('utf8').split(/\r?\n/);
  let longest = { n: 0, len: 0 };
  lines.forEach((line, i) => {
    const len = Buffer.byteLength(line, 'utf8');
    if (len > longest.len) longest = { n: i + 1, len };
  });
  assert.ok(
    longest.len <= CLAUDE_MD_LINE_BYTES_MAX,
    `CLAUDE.md line ${longest.n} is ${longest.len} bytes; cap is ${CLAUDE_MD_LINE_BYTES_MAX}. Split it or move detail to docs/.`
  );
});
