'use strict';

// Mission 25 Flight 1, leg `admin-secret`, AC2: no production code can WRITE an X25519 admin lock.
// A source scan over `src/main/**` fails on any of `generateKeyPairSync(`, `diffieHellman(`,
// `createPublicKey(`, `sealToAdmin` or a quoted 'x25519' literal, except:
//   - inside the bodies of `openAdminSeal` and `importAdminPrivateKey` in vault-crypto.js (the
//     permanent READ path for an admin key minted before the symmetric admin secret), and
//   - the `TYPE_ADMIN` constant declaration (the read path still names the envelope type).
// Bodies are found by `function <name>(` plus bracket matching on comment-masked source. The scan's
// literal stays the QUOTED 'x25519': the store's identity string is the template `x25519:${...}`,
// which correctly does not match. Do not widen it to a bare x25519.
//
// The scan is a pure function of {path: text}, so the tests below also run it over MUTATED copies of
// the real sources (the neuter checks: an X25519 writer re-added anywhere but the read path turns it
// red), and a vacuity guard proves the read path is really present and really exempted.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { maskComments, findMatchingBracket, collectSources } = require('../helpers/source-scan');

const ROOT = path.join(__dirname, '..', '..');
const SRC_MAIN = path.join(ROOT, 'src', 'main');
const CRYPTO = path.join(SRC_MAIN, 'vault', 'vault-crypto.js');

const FORBIDDEN = [
  /generateKeyPairSync\(/g,
  /diffieHellman\(/g,
  /createPublicKey\(/g,
  /sealToAdmin/g,
  /(['"])x25519\1/g
];
const ALLOWED_FUNCTIONS = ['openAdminSeal', 'importAdminPrivateKey'];

/** [start, end) of `function <name>(...) { ... }` in masked source, or null. */
function bodyRange(masked, name) {
  const at = masked.indexOf(`function ${name}(`);
  if (at === -1) return null;
  const open = masked.indexOf('{', masked.indexOf(')', at));
  const close = findMatchingBracket(masked, open, '{', '}');
  return close === -1 ? null : [at, close + 1];
}

/** The `const TYPE_ADMIN = 'x25519'` declaration's range in masked source, or null. */
function typeAdminRange(masked) {
  const m = /const TYPE_ADMIN = (['"])x25519\1;?/.exec(masked);
  return m ? [m.index, m.index + m[0].length] : null;
}

/** @param {Record<string, string>} files  path -> source text. @returns {string[]} violations */
function scan(files) {
  const violations = [];
  for (const [file, text] of Object.entries(files)) {
    const masked = maskComments(text);
    const allowed = [];
    if (file === CRYPTO) {
      for (const name of ALLOWED_FUNCTIONS) {
        const r = bodyRange(masked, name);
        if (r) allowed.push(r);
      }
      const t = typeAdminRange(masked);
      if (t) allowed.push(t);
    }
    for (const re of FORBIDDEN) {
      for (const m of masked.matchAll(new RegExp(re.source, 'g'))) {
        if (allowed.some(([a, b]) => m.index >= a && m.index < b)) continue;
        const line = masked.slice(0, m.index).split('\n').length;
        violations.push(`${path.relative(ROOT, file)}:${line} ${m[0]}`);
      }
    }
  }
  return violations;
}

const realFiles = () => Object.fromEntries(collectSources(SRC_MAIN).map((f) => [f, fs.readFileSync(f, 'utf8')]));

test('no production code under src/main writes an X25519 lock (the read path and TYPE_ADMIN are the only exceptions)', () => {
  assert.deepEqual(scan(realFiles()), []);
});

test('vacuity guard: the read path and the constant are really present and really exempted', () => {
  const text = fs.readFileSync(CRYPTO, 'utf8');
  const masked = maskComments(text);
  for (const name of ALLOWED_FUNCTIONS) assert.ok(bodyRange(masked, name), `function ${name} found`);
  assert.ok(typeAdminRange(masked), 'TYPE_ADMIN declaration found');
  const [a, b] = bodyRange(masked, 'openAdminSeal');
  const inside = masked.slice(a, b);
  assert.match(inside, /diffieHellman\(/, 'the read path really calls diffieHellman');
  assert.match(inside, /createPublicKey\(/, 'the read path really calls createPublicKey');
  // Without the exemptions the same text WOULD be flagged — the exemption is doing work.
  const strippedExemptions = text
    .replace(/function openAdminSeal\(/, 'function openAdminSealRenamed(')
    .replace(/function importAdminPrivateKey\(/, 'function importAdminPrivateKeyRenamed(');
  assert.ok(scan({ [CRYPTO]: strippedExemptions }).length >= 1);
});

test('neuter: an X25519 writer re-added in vault-store.js turns the scan red', () => {
  const files = realFiles();
  const store = path.join(SRC_MAIN, 'vault', 'vault-store.js');
  files[store] = files[store].replace(
    /(async setup\([^)]*\)[^{]*\{)/,
    "$1\n    require('node:crypto').generateKeyPairSync('x25519');"
  );
  assert.notEqual(files[store], fs.readFileSync(store, 'utf8'), 'the mutation applied');
  const v = scan(files);
  assert.ok(v.length >= 1 && v.every((x) => x.includes('vault-store.js')), v.join('\n'));
});

test('neuter: an X25519 writer put in a non-allowed function of vault-crypto.js turns the scan red', () => {
  const files = realFiles();
  const before = files[CRYPTO];
  files[CRYPTO] = before.replace(
    /(function generateAdminSecret\(\) \{)/,
    "$1\n  crypto.generateKeyPairSync('x25519');"
  );
  assert.notEqual(files[CRYPTO], before, 'the mutation applied');
  const v = scan(files);
  assert.ok(v.length >= 1, 'flagged');
});

test('neuter: a sealToAdmin reference, or a quoted x25519 anywhere outside TYPE_ADMIN, is flagged; a comment is not', () => {
  const f = path.join(SRC_MAIN, 'x.js');
  assert.equal(scan({ [f]: 'const a = sealToAdmin(1);' }).length, 1);
  assert.equal(scan({ [f]: "const t = 'x25519';" }).length, 1);
  assert.equal(scan({ [f]: "// sealToAdmin and 'x25519' in a comment\nconst ok = `x25519:${1}`;" }).length, 0);
});
