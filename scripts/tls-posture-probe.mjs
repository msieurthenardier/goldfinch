// Standing TLS post-quantum posture probe (Mission 25 Flight 2). Run: npm run tls-posture
// An Electron MAIN script (not the app): fetches Cloudflare's trace endpoints through
// Electron's own network stack and prints the negotiated key exchange.
// Exit codes: 0 every endpoint negotiated an ML-KEM hybrid, 1 a classical group, 2 a
// fetch failed (network). Needs network. See docs/post-quantum.md.
import { app, net, session } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseTrace, probeExitCode } from './lib/tls-trace.mjs';

const ENDPOINTS = ['www.cloudflare.com', 'pq.cloudflareresearch.com'];
const TIMEOUT_MS = 15_000;

// A fresh profile, set before ready, removed before exit.
const PREFIX = 'goldfinch-tls-posture-';
// Chromium writes a few state files after app.exit() returns control, so a finished run's
// directory can reappear with a handful of small files; sweep any such leftovers first.
// Any throw here is "cannot measure": exit 2, the contract's code, not Node's own.
let userData = null;
try {
  for (const name of fs.readdirSync(os.tmpdir())) {
    if (name.startsWith(PREFIX)) {
      fs.rmSync(path.join(os.tmpdir(), name), { recursive: true, force: true });
    }
  }
  userData = fs.mkdtempSync(path.join(os.tmpdir(), PREFIX));
  app.setPath('userData', userData);
} catch (err) {
  console.error(`probe setup error: ${err instanceof Error ? err.message : String(err)}`);
  app.exit(2);
  process.exit(2);
}

function removeUserData() {
  if (userData === null) return;
  try {
    fs.rmSync(userData, { recursive: true, force: true });
  } catch {
    // best effort
  }
}

function finish(code) {
  removeUserData();
  app.exit(code);
  process.exit(code);
}

async function probe(host) {
  try {
    const res = await net.fetch(`https://${host}/cdn-cgi/trace`, {
      credentials: 'omit',
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { tls, kex, http } = parseTrace(await res.text());
    console.log(`${host} tls=${tls} kex=${kex} http=${http}`);
    return { ok: true, host, kex };
  } catch (err) {
    console.log(`${host} FAILED ${err instanceof Error ? err.message : String(err)}`);
    return { ok: false, host, kex: null };
  }
}

// No top-level await on ready: an ESM main that awaits `ready` at the top level never
// sees it resolve under Electron 45 (measured), so this is a promise chain.
app
  .whenReady()
  .then(async () => {
    // No dictionary download from the default session (squawk 0233's mechanism).
    session.defaultSession.setSpellCheckerLanguages([]);
    const results = [];
    for (const host of ENDPOINTS) results.push(await probe(host));
    console.log(`electron=${process.versions.electron} chrome=${process.versions.chrome}`);
    finish(probeExitCode(results));
  })
  .catch((err) => {
    console.log(`probe error: ${err instanceof Error ? err.message : String(err)}`);
    finish(2);
  });
