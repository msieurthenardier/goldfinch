'use strict';
// Mission 25 Flight 2: pure core of the TLS post-quantum posture probe.
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseTrace, isPqHybrid, probeExitCode } = require('../../scripts/lib/tls-trace.mjs');

const TRACE = 'fl=1\nh=www.cloudflare.com\nhttp=http/3\ntls=TLSv1.3\nkex=X25519MLKEM768\nwarp=off\n';

test('parseTrace reads tls, kex and http', () => {
  assert.deepEqual(parseTrace(TRACE), { tls: 'TLSv1.3', kex: 'X25519MLKEM768', http: 'http/3' });
});

test('parseTrace: missing fields are null; CRLF tolerated', () => {
  assert.deepEqual(parseTrace('tls=TLSv1.2\r\nip=1.2.3.4\r\n'), { tls: 'TLSv1.2', kex: null, http: null });
  assert.deepEqual(parseTrace(''), { tls: null, kex: null, http: null });
  assert.deepEqual(parseTrace('kex=\n=x\nnoequals\n'), { tls: null, kex: null, http: null });
});

test('parseTrace: a non-string input yields all-null, no throw', () => {
  const nulls = { tls: null, kex: null, http: null };
  for (const bad of [null, undefined, {}, [], 42, { split() {} }]) {
    assert.deepEqual(parseTrace(bad), nulls);
  }
});

test('isPqHybrid: only a named ML-KEM hybrid', () => {
  assert.equal(isPqHybrid('X25519MLKEM768'), true);
  assert.equal(isPqHybrid('SecP256r1MLKEM768'), true);
  assert.equal(isPqHybrid('X25519'), false);
  assert.equal(isPqHybrid('P-256'), false);
  assert.equal(isPqHybrid('x25519mlkem768'), false);
  assert.equal(isPqHybrid(null), false);
  assert.equal(isPqHybrid(''), false);
  assert.equal(isPqHybrid(undefined), false);
  assert.equal(isPqHybrid({}), false);
});

test('probeExitCode: 0 all hybrid, 1 classical, 2 failure or nothing measured', () => {
  const ok = { ok: true, kex: 'X25519MLKEM768' };
  assert.equal(probeExitCode([ok, ok]), 0);
  assert.equal(probeExitCode([ok, { ok: true, kex: 'X25519' }]), 1);
  assert.equal(probeExitCode([ok, { ok: true, kex: null }]), 1);
  assert.equal(probeExitCode([ok, { ok: false, kex: null }]), 2);
  assert.equal(probeExitCode([{ ok: true, kex: 'X25519' }, { ok: false }]), 2, 'failure outranks classical');
  assert.equal(probeExitCode([]), 2);
  assert.equal(probeExitCode(null), 2);
  assert.equal(probeExitCode([null]), 2);
});

test('probe setup sits inside a try whose catch exits 2 (squawk 0235)', () => {
  const fs = require('node:fs');
  const src = fs.readFileSync(require('node:path').join(__dirname, '../../scripts/tls-posture-probe.mjs'), 'utf8');
  const m = src.match(
    /try\s*\{(?:(?!\n\}\s*catch)[\s\S])*?readdirSync\(os\.tmpdir\(\)\)(?:(?!\n\}\s*catch)[\s\S])*?mkdtempSync\((?:(?!\n\}\s*catch)[\s\S])*?app\.setPath\(\s*'userData'(?:(?!\n\}\s*catch)[\s\S])*?\n\}\s*catch\s*\(\w+\)\s*\{([\s\S]*?)\n\}/
  );
  assert.ok(m, 'setup (sweep, mkdtemp, setPath) must be inside try/catch');
  assert.match(m[1], /app\.exit\(\s*2\s*\)\s*;\s*process\.exit\(\s*2\s*\)/);
});
