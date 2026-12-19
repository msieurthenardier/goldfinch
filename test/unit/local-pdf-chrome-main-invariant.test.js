'use strict';

// Mission 26 Flight 2 (leg `local-pdf-chrome`, AC 2) - source-scan pins for "a token is never displayed".
// Each pin runs on the real source AND on a mutation that must flip it (neuter-verified; `assertMutated`
// guards each mutation so a stale `.replace()` cannot pass vacuously). Wrap-insensitive regexes throughout.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const MAIN_DIR = path.join(__dirname, '..', '..', 'src', 'main');
const read = (f) => fs.readFileSync(path.join(MAIN_DIR, f), 'utf8');

function assertMutated(before, after, what) {
  assert.notEqual(after, before, `the ${what} mutation did not apply - the .replace() target is stale`);
}

/** @returns {string[]} the names of every pin that fails on these sources */
function failingPins({ guest, entryUrl, create, move, recovery }) {
  const failing = [];
  const pin = (name, ok) => {
    if (!ok) failing.push(name);
  };
  // (1) the tab-title push goes through titleForEntry
  pin('tab-title helper', /sendToChrome\(\s*'tab-title'\s*,\s*\{[^}]*titleForEntry\(/.test(guest));
  // (2) the leave check suspends only a string token
  pin(
    'suspend string guard',
    /typeof\s+entry\.localPdf\.token\s*===\s*'string'\s*\)\s*localPdfStore\?\.suspend\(\s*entry\.localPdf\.token\s*\)/.test(
      guest
    )
  );
  // (3) the restore sits AFTER the leave check
  const leave = guest.search(/isSameLocalPdfAddress\(\s*committed/);
  const restore = guest.search(/entry\.localPdf\s*=\s*\{\s*displayPath:\s*seenPath/);
  pin('restore after leave', leave !== -1 && restore !== -1 && leave < restore);
  // leg `local-pdf-history-rearm`: leave check -> suspendLocalPdfsExceptCurrent -> restore, in that order
  const sweep = guest.search(/suspendLocalPdfsExceptCurrent\(\s*entry\s*\);\s*\n\s*\/\/ Leg `local-pdf-chrome`/);
  pin(
    'suspend sweep between leave and restore',
    leave !== -1 && sweep !== -1 && restore !== -1 && leave < sweep && sweep < restore
  );
  // (4) tab-security none for ANY goldfinch-file commit
  pin(
    'security none for the scheme',
    /entry\.localPdf\s*\|\|\s*\/\^goldfinch-file:\/i\.test\(\s*rawUrl\s*\)/.test(guest)
  );
  // (5) failure and crash helpers guard on the scheme as well as the flag
  pin(
    'failure scheme guard',
    /function failureForEntry[\s\S]*?entry\.localPdf\)\s*\|\|\s*isLocalPdfScheme\(\s*failure\.url\s*\)/.test(entryUrl)
  );
  pin(
    'crash scheme guard',
    /function crashForEntry[\s\S]*?entry\.localPdf\)\s*\|\|\s*isLocalPdfScheme\(\s*crash\.url\s*\)/.test(entryUrl)
  );
  // (6) the create records the seen host
  pin(
    'seen map at create',
    /localPdfSeen:\s*new Map\(\s*\[\s*\[\s*localPdfEntry\.token\s*,\s*localPdfEntry\.displayPath/.test(create)
  );
  // (7) every push site goes through the helper (no raw address helper in the six sites)
  pin('no raw addressForChrome in guest-wiring', !/[^.\w]addressForChrome\(/.test(guest));
  pin('no raw failure/crash helper in register-tab-ipc', !/[^.\w](failureForChrome|crashForChrome)\(/.test(create));
  pin('adopt uses the helper', /chromeAddressFor\(\s*entry\s*,/.test(move));
  pin('recovery passes the entry', /buildAdoptPayload\([^)]*entry/.test(recovery));
  return failing;
}

const real = {
  guest: read('guest-wiring.js'),
  entryUrl: read('tab-entry-url.js'),
  create: read('register-tab-ipc.js'),
  move: read('move-tab-payload.js'),
  recovery: read('chrome-recovery.js')
};

test('the real sources satisfy every no-token-displayed pin', () => {
  assert.deepEqual(failingPins(real), []);
});

const mutations = [
  ['tab-title helper', 'guest', /titleForEntry\(\s*resolveEntry\(\)\s*,\s*title\s*\)/, 'title'],
  ['suspend string guard', 'guest', /typeof\s+entry\.localPdf\.token\s*===\s*'string'/, 'true'],
  [
    'suspend sweep between leave and restore',
    'guest',
    /suspendLocalPdfsExceptCurrent\(\s*entry\s*\);(\s*\n\s*\/\/ Leg `local-pdf-chrome`)/,
    '$1'
  ],
  ['security none for the scheme', 'guest', /\|\|\s*\/\^goldfinch-file:\/i\.test\(\s*rawUrl\s*\)/, ''],
  ['failure scheme guard', 'entryUrl', /\|\|\s*isLocalPdfScheme\(\s*failure\.url\s*\)/, ''],
  ['crash scheme guard', 'entryUrl', /\|\|\s*isLocalPdfScheme\(\s*crash\.url\s*\)/, ''],
  ['seen map at create', 'create', /localPdfSeen:\s*new Map\(/, 'localPdfSeenX: new Map('],
  ['no raw addressForChrome in guest-wiring', 'guest', /chromeAddressFor\(inPageEntry/, 'addressForChrome(inPage']
];
for (const [pinName, key, target, replacement] of mutations) {
  test(`neuter: ${pinName} flips when its source is broken`, () => {
    const mutated = { ...real, [key]: real[key].replace(target, replacement) };
    assertMutated(real[key], mutated[key], pinName);
    assert.ok(failingPins(mutated).includes(pinName), `${pinName} should fail`);
  });
}

test('neuter: the restore moved before the leave check flips the order pin', () => {
  const g = real.guest;
  const m = g.replace(/entry\.localPdf\s*=\s*\{\s*displayPath:\s*seenPath/, 'entry.localPdf = { displayPath: seenPath');
  // an order mutation: swap the two anchors by renaming the leave anchor to after the restore
  const mutated = {
    ...real,
    guest: m.replace(/isSameLocalPdfAddress\(\s*committed/, 'noop(committed') + '\nisSameLocalPdfAddress(committed'
  };
  assertMutated(g, mutated.guest, 'order');
  assert.ok(failingPins(mutated).includes('restore after leave'));
});
