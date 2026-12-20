'use strict';

// CLAUDE.md points into docs/ in two forms: real Markdown links `[t](path#anchor)` and
// the rule sheet's own convention, a backticked path optionally followed by a section
// name in italics: `docs/vault.md` -> *The upgrade*. Both are checked: the target file
// exists (from the repo root) and the anchor / section name matches a heading there.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');

// GitHub's rules: lowercase, strip backticks/emphasis, drop punctuation except - and _,
// each space becomes '-', repeated hyphens are kept.
function slug(text) {
  return text
    .toLowerCase()
    .replace(/[`*]/g, '')
    .replace(/[^\p{L}\p{N}\p{M} _-]/gu, '')
    .replace(/ /g, '-');
}

function headingSlugs(markdown) {
  const out = new Set();
  let fence = false;
  for (const line of markdown.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    if (fence) continue;
    const m = /^#{1,6}\s+(.*?)\s*#*\s*$/.exec(line);
    if (m) out.add(slug(m[1]));
  }
  return out;
}

// Returns [{ line, target, anchor }] for every checkable reference in the text.
function extractLinks(text) {
  const links = [];
  text.split(/\r?\n/).forEach((lineText, i) => {
    const line = i + 1;
    for (const m of lineText.matchAll(/\]\(([^)\s]+)\)/g)) {
      const href = m[1];
      if (/^(https?:|mailto:)/i.test(href)) continue;
      const [target, anchor] = href.split('#');
      if (!target) continue;
      links.push({ line, target, anchor: anchor || null });
    }
    // `docs/x.md`, optionally followed by " -> *Section*" or " *Section*".
    for (const m of lineText.matchAll(/`(docs\/[\w./-]+\.md)`(?:\s*(?:→|->)?\s*\*([^*]+)\*)?/g)) {
      if (/vX\.Y\.Z/.test(m[1])) continue; // a name pattern, not a file
      links.push({ line, target: m[1], anchor: m[2] ? slug(m[2]) : null, loose: true });
    }
  });
  return links;
}

function firstBroken(text, readFile = (p) => fs.readFileSync(p, 'utf8')) {
  for (const { line, target, anchor, loose } of extractLinks(text)) {
    const abs = path.join(ROOT, target);
    if (!fs.existsSync(abs)) return `CLAUDE.md line ${line}: ${target} does not exist`;
    // A prose section name may be the lead words of a longer heading; a real #anchor is exact.
    const has = (set) => set.has(anchor) || (loose && [...set].some((h) => h.startsWith(anchor + '-')));
    if (anchor && !has(headingSlugs(readFile(abs)))) {
      return `CLAUDE.md line ${line}: no heading in ${target} slugs to #${anchor}`;
    }
  }
  return null;
}

const text = fs.readFileSync(path.join(ROOT, 'CLAUDE.md'), 'utf8');

test('CLAUDE.md links resolve to files and headings', () => {
  assert.ok(extractLinks(text).length > 0, 'found no links to check');
  const broken = firstBroken(text);
  assert.equal(broken, null, String(broken));
});

test('a renamed anchor is caught', () => {
  const mutated = text.replace('*The upgrade*', '*The upgrade, renamed*');
  assert.notEqual(mutated, text, 'mutation did not apply');
  assert.match(firstBroken(mutated) || '', /line \d+: no heading in docs\/vault\.md/);
});
