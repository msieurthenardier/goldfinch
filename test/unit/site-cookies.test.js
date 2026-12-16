'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { siteOf, isSiteCookie } = require('../../src/main/site-cookies');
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
