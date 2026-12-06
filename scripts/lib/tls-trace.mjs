// Pure helpers for the TLS post-quantum posture probe (scripts/tls-posture-probe.mjs).
// No I/O, no electron import: unit-tested under node --test.

/**
 * Read the tls, kex and http fields from a Cloudflare /cdn-cgi/trace body.
 * Never throws; a non-string input or a missing field gives null for that field.
 * @param {unknown} text
 * @returns {{ tls: string | null, kex: string | null, http: string | null }}
 */
export function parseTrace(text) {
  const out = { tls: null, kex: null, http: null };
  if (typeof text !== 'string') return out;
  for (const line of text.split(/\r?\n/)) {
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    const value = line.slice(eq + 1).trim();
    if ((key === 'tls' || key === 'kex' || key === 'http') && out[key] === null && value !== '') {
      out[key] = value;
    }
  }
  return out;
}

/**
 * True only for a named ML-KEM hybrid group (case-sensitive, as Cloudflare prints it).
 * @param {unknown} kex
 * @returns {boolean}
 */
export function isPqHybrid(kex) {
  return typeof kex === 'string' && kex.includes('MLKEM');
}

/**
 * Exit code for a probe run: 0 every result is a hybrid, 2 a fetch failed (or nothing
 * was measured), else 1. A failure outranks a classical result so an outage never
 * reads as a regression.
 * @param {Array<{ ok?: boolean, kex?: string | null }>} results
 * @returns {0 | 1 | 2}
 */
export function probeExitCode(results) {
  if (!Array.isArray(results) || results.length === 0) return 2;
  if (results.some((r) => !r || r.ok === false)) return 2;
  return results.every((r) => isPqHybrid(r.kex)) ? 0 : 1;
}
