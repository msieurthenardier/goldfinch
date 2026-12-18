'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  displayUrl,
  capDisplayUrl,
  addressForChrome,
  ADDRESS_DISPLAY_MAX_CHARS
} = require('../../src/shared/display-url.js');

test('displayUrl: unchanged when there is nothing to remove', () => {
  for (const u of [
    'http://example.com/',
    'https://example.com:8443/a?b=c#d',
    'http://[::1]:8080/x',
    'about:blank',
    'not a url @ at all',
    'blob:https://example.com/abc',
    'data:text/plain,a@b',
    'goldfinch://settings',
    'http://example.com/path@with-at?x=y@z#f@g',
    'http://@example.com/'
  ]) {
    assert.equal(displayUrl(u), u, u);
  }
});

test('displayUrl: removes username, password, both, empty-username password, percent-encoded', () => {
  const table = [
    ['http://user@example.com/', 'http://example.com/'],
    ['http://user:pass@example.com/p?q=1#h', 'http://example.com/p?q=1#h'],
    ['https://trusted.example@evil.example/login', 'https://evil.example/login'],
    ['http://:pw@example.com/', 'http://example.com/'],
    ['http://us%40er:p%3Ass@example.com:8080/x', 'http://example.com:8080/x'],
    ['http://probeuser:probepass@127.0.0.1:8231/userinfo-target.html', 'http://127.0.0.1:8231/userinfo-target.html'],
    ['http://u:p@[::1]:8080/x', 'http://[::1]:8080/x'],
    ['http://a:b@c@example.com/', 'http://example.com/']
  ];
  for (const [input, want] of table) assert.equal(displayUrl(input), want, input);
});

test('failureForChrome: copies with a clean url and leaves the stored record alone', () => {
  const { failureForChrome } = require('../../src/shared/display-url.js');
  const stored = { code: -105, name: 'ERR_NAME_NOT_RESOLVED', url: 'http://u:p@nope.invalid/' };
  const shown = failureForChrome(stored);
  assert.equal(shown.url, 'http://nope.invalid/');
  assert.equal(stored.url, 'http://u:p@nope.invalid/');
  assert.equal(failureForChrome(null), null);
});

test('displayUrl: an unparseable string and non-strings come back unchanged', () => {
  assert.equal(displayUrl('http://a@'), 'http://a@');
  assert.equal(displayUrl(''), '');
  assert.equal(displayUrl(undefined), undefined);
});

test('capTitle: caps at 512, keeps shorter titles, never splits a surrogate pair', () => {
  const { capTitle, TITLE_MAX_CHARS } = require('../../src/shared/display-url.js');
  assert.equal(TITLE_MAX_CHARS, 512);
  assert.equal(capTitle('short'), 'short');
  assert.equal(capTitle('x'.repeat(100 * 1024)).length, 512);
  assert.equal(capTitle('a'.repeat(511) + '\u{1F600}').length, 511);
  assert.equal(capTitle(undefined), undefined);
});

test('displayUrl is applied only to what is displayed or stored (source-scan pin)', () => {
  const read = (p) => fs.readFileSync(path.join(__dirname, '..', '..', p), 'utf8');
  const gw = read('src/main/guest-wiring.js');
  // Mission 26 Flight 2: every pushed address goes through the ONE entry-aware helper, which for any
  // entry that is not a local-PDF tab is `addressForChrome` byte for byte.
  assert.match(gw, /sendToChrome\('tab-did-navigate',\s*\{[^}]*?url:\s*chromeAddressFor\(entry,\s*url\)/s);
  assert.match(
    gw,
    /sendToChrome\('tab-did-navigate-in-page',\s*\{\s*wcId,\s*url:\s*chromeAddressFor\(inPageEntry,\s*wc\.getURL\(\)\)\s*\}\)/
  );
  // It must never wrap a URL handed to navigation, the snapshot or credential code.
  for (const f of ['src/main/session-snapshot.js', 'src/main/auth-challenges.js', 'src/main/closed-tab-capture.js']) {
    assert.doesNotMatch(read(f), /displayUrl/, f);
  }
  assert.doesNotMatch(read('src/main/register-tab-ipc.js'), /displayUrl\(/);
  // Leg `local-pdf-chrome`: a local-PDF entry's 404 document titles itself with the token address.
  assert.match(
    gw,
    /sendToChrome\('tab-title',\s*\{\s*wcId,\s*title:\s*capTitle\(\s*titleForEntry\(\s*resolveEntry\(\),\s*title\s*\)\s*\)\s*\}\)/
  );
  assert.match(gw, /failure:\s*failureForEntry\(entry,\s*entry\.loadFailure\)/);
  assert.match(read('src/main/register-tab-ipc.js'), /failure:\s*failureForEntry\(entry,\s*entry\.loadFailure\)/);
  assert.match(read('src/main/history-recorder.js'), /displayUrl/);
  // Review fix C4: the crash push (both sites) and the window-move / recovery adopt payload.
  assert.match(gw, /sendToChrome\('tab-crash',\s*\{\s*wcId,\s*crash:\s*crashForEntry\(entry,\s*entry\.crash\)\s*\}\)/);
  assert.match(read('src/main/register-tab-ipc.js'), /crash:\s*crashForEntry\(entry,\s*entry\.crash\)/);
  assert.match(
    read('src/main/move-tab-payload.js'),
    /url:\s*chromeAddressFor\(entry,\s*\(live && live\.getURL\(\)\) \|\| p\.url\)/
  );
});

test('capDisplayUrl: under, at and over the limit; ends in an ellipsis; never splits a surrogate pair', () => {
  const max = ADDRESS_DISPLAY_MAX_CHARS;
  assert.equal(max, 8192);
  const under = 'https://e.test/' + 'a'.repeat(max - 20);
  assert.equal(capDisplayUrl(under), under);
  const at = 'a'.repeat(max);
  assert.equal(capDisplayUrl(at), at);
  const over = 'a'.repeat(max + 1);
  const cut = capDisplayUrl(over);
  assert.equal(cut.length, max);
  assert.equal(cut, 'a'.repeat(max - 1) + '\u2026');
  assert.equal(capDisplayUrl('x'.repeat(400000)).length, max);
  // A pair straddling the cut point is dropped whole, not halved.
  const pair = 'a'.repeat(max - 2) + '\u{1F600}' + 'bbb';
  const cutPair = capDisplayUrl(pair);
  assert.equal(cutPair, 'a'.repeat(max - 2) + '\u2026');
  assert.doesNotMatch(cutPair, /[\ud800-\udbff](?![\udc00-\udfff])/);
  assert.equal(capDisplayUrl(undefined), undefined);
});

test('addressForChrome removes credentials and cuts; crashForChrome cuts, failureForChrome does not', () => {
  const { crashForChrome, failureForChrome } = require('../../src/shared/display-url.js');
  const long = 'https://u:p@e.test/' + 'a'.repeat(9000);
  const shown = addressForChrome(long);
  assert.equal(shown.length, ADDRESS_DISPLAY_MAX_CHARS);
  assert.ok(shown.startsWith('https://e.test/') && shown.endsWith('\u2026'));
  assert.equal(crashForChrome({ url: long }).url, shown);
  // Retry compares the chrome's address with displayUrl(recorded); the load-failure copy stays whole.
  assert.equal(failureForChrome({ url: long }).url, displayUrl(long));
});
