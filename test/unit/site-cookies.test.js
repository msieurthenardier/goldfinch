'use strict';

const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const assert = require('node:assert/strict');
const { siteOf, isSiteCookie, SITE_COOKIE_LIST_CAP } = require('../../src/main/site-cookies');
const { registrableDomain, hostnameOf } = require('../../src/main/trackers');

const deps = { registrableDomain, hostnameOf };
const site = (url) => siteOf(url, deps);
const mine = (domain, s) => isSiteCookie({ domain }, s, deps);

test('siteOf answers a registrable domain for http(s) only', () => {
  assert.equal(site('https://example.com/x'), 'example.com');
  assert.equal(site('http://www.example.com/'), 'example.com');
  assert.equal(site('https://a.github.io/'), 'a.github.io');
  assert.equal(site('https://127.0.0.1:8443/'), '127.0.0.1');
  assert.equal(site('https://localhost:8443/'), 'localhost');
  assert.equal(site('https://[::1]/'), '::1', 'IPv6 brackets stripped');
  for (const bad of [
    'goldfinch://jars',
    'about:blank',
    'file:///x',
    '',
    null,
    undefined,
    5,
    {},
    ['https://a.test/'],
    'not a url'
  ]) {
    assert.equal(site(bad), '', String(bad));
  }
});

test('isSiteCookie compares the registrable domain of the cookie domain, leading dot removed', () => {
  assert.equal(mine('example.com', 'example.com'), true, 'same host');
  assert.equal(mine('.example.com', 'example.com'), true, 'leading-dot domain');
  assert.equal(mine('sub.example.com', 'example.com'), true, 'subdomain');
  assert.equal(mine('mail.example.com', site('https://www.example.com/')), true, 'sibling subdomain');
  assert.equal(mine('other.com', 'example.com'), false);
  assert.equal(mine('b.github.io', site('https://a.github.io/')), false, 'PSL tenants differ');
  assert.equal(mine('127.0.0.2', site('https://127.0.0.1/')), false, 'distinct IP literals');
  assert.equal(mine('127.0.0.1', site('https://127.0.0.1/')), true);
  assert.equal(mine('localhost', site('https://localhost/')), true);
  assert.equal(mine('127.0.0.1', site('https://localhost/')), false);
  assert.equal(mine('::1', site('https://[::1]/')), true);
});

test('isSiteCookie is false for an empty or non-string site and a malformed cookie', () => {
  for (const s of ['', null, undefined, 5, {}, ['example.com']]) assert.equal(mine('example.com', s), false, String(s));
  assert.equal(isSiteCookie(null, 'example.com', deps), false);
  assert.equal(isSiteCookie({ domain: 5 }, 'example.com', deps), false);
});

// Drift guard: main's list cap and the panel's render cap are separate constants; the panel's
// "showing the first N of M" text is only truthful while N <= the cap main sends, and only one
// literal may carry each number.
test('the panel render cap never exceeds main list cap and is the only source of the shown count', async () => {
  const root = path.join(__dirname, '../../src');
  const ctrlPath = path.join(root, 'renderer/chrome/privacy-controller.js');
  const { COOKIE_LIST_RENDER_CAP } = await import(pathToFileURL(ctrlPath).href);
  assert.ok(Number.isInteger(COOKIE_LIST_RENDER_CAP) && COOKIE_LIST_RENDER_CAP > 0);
  assert.ok(Number.isInteger(SITE_COOKIE_LIST_CAP) && SITE_COOKIE_LIST_CAP >= COOKIE_LIST_RENDER_CAP);
  const ctrl = fs.readFileSync(ctrlPath, 'utf8');
  assert.match(ctrl, /ckCount\s*>\s*COOKIE_LIST_RENDER_CAP/);
  assert.match(ctrl, /showing the first \$\{COOKIE_LIST_RENDER_CAP\} of/);
  assert.match(ctrl, /ckList\.slice\(\s*0\s*,\s*COOKIE_LIST_RENDER_CAP\s*\)/);
  assert.doesNotMatch(ctrl, /ckCount\s*>\s*\d|first \d+ of|ckList\.slice\(\s*0\s*,\s*\d/);
  const ipc = fs.readFileSync(path.join(root, 'main/register-browser-ipc.js'), 'utf8');
  assert.match(ipc, /list\.slice\(\s*0\s*,\s*SITE_COOKIE_LIST_CAP\s*\)/);
});
