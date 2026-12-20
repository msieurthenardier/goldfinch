// @ts-check
'use strict';

// Mission 26 Flight 2 (leg `local-pdf-open`): the `goldfinch-file` protocol.handle body. It is installed on
// ONE burner session (the local-PDF tab's own), closes over that session's partition, and serves exactly
// `goldfinch-file://<live token>/<file name>` - one file, chosen by main, never by anything the page supplies.
// Electron-free and injected-deps (`fs`, `store`) so the whole matrix runs under `node --test`.
//
// What it refuses (404, no body, never a file byte): a token that is not 48 lowercase hex characters (a
// wrong-case host included), an unknown, revoked, suspended or unbound token, another partition's token, a file name
// that is not the token's own, a path that is not a regular file when opened (directory, FIFO, device), a
// file that does not start with `%PDF-`, and anything that cannot be opened. The file is opened ONCE and every
// later decision reads that descriptor, so a path swapped after the check is not what is served. The
// descriptor is closed on every path: refusal, error, end and cancel.
//
// Custom-protocol responses bypass `onHeadersReceived` (CLAUDE.md, internal pages), so every header is set here.

const TOKEN_SHAPE = /^[0-9a-f]{48}$/;
const MAGIC = '%PDF-';
const CHUNK_BYTES = 64 * 1024;

/**
 * @typedef {{
 *   openSync: (path: string, flags: number) => number,
 *   fstatSync: (fd: number) => { isFile: () => boolean, size: number },
 *   readSync: (fd: number, buf: Buffer, off: number, len: number, pos: number) => number,
 *   read: (fd: number, buf: Buffer, off: number, len: number, pos: number, cb: (err: Error | null, n: number) => void) => void,
 *   closeSync: (fd: number) => void,
 *   constants: { O_RDONLY: number, O_NONBLOCK?: number }
 * }} HandlerFs
 */

/** @param {string} fileName */
function contentDisposition(fileName) {
  // A header value is Latin-1: keep a printable ASCII fallback and add the RFC 5987 form when it differs.
  const ascii = fileName.replace(/[^\x20-\x7e]|["\\]/g, '_');
  const base = `inline; filename="${ascii}"`;
  return ascii === fileName ? base : `${base}; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

/**
 * Parse a single-range `Range: bytes=...` header against a known size.
 * @param {string | null} header
 * @param {number} size
 * @returns {{ kind: 'none' } | { kind: 'ok', start: number, end: number } | { kind: 'unsatisfiable' }}
 */
function parseRange(header, size) {
  if (typeof header !== 'string' || header === '') return { kind: 'none' };
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  // Anything else (a multi-range, another unit, junk) is served whole, as the specification allows.
  if (!m) return { kind: 'none' };
  const [, a, b] = m;
  if (a === '' && b === '') return { kind: 'none' };
  if (a === '') {
    const suffix = Number(b);
    if (!Number.isSafeInteger(suffix) || suffix === 0) return { kind: 'unsatisfiable' };
    return { kind: 'ok', start: Math.max(0, size - suffix), end: size - 1 };
  }
  const start = Number(a);
  if (!Number.isSafeInteger(start) || start >= size) return { kind: 'unsatisfiable' };
  let end = b === '' ? size - 1 : Number(b);
  if (!Number.isSafeInteger(end) || end < start) return { kind: 'unsatisfiable' };
  if (end > size - 1) end = size - 1;
  return { kind: 'ok', start, end };
}

/**
 * A pull stream over `[start, end]` of an open descriptor. Closes the descriptor exactly once, on end, on a
 * read error and on cancel; a cancel that lands while a read is in flight closes when that read settles, so a
 * descriptor is never closed under a pending read.
 * @param {HandlerFs} fs
 * @param {number} fd
 * @param {number} start
 * @param {number} end
 */
function streamRange(fs, fd, start, end) {
  let pos = start;
  let closed = false;
  let inflight = false;
  let cancelled = false;
  const close = () => {
    if (closed) return;
    closed = true;
    try {
      fs.closeSync(fd);
    } catch {
      /* already closed */
    }
  };
  return new ReadableStream({
    pull(controller) {
      if (pos > end || cancelled) {
        close();
        controller.close();
        return;
      }
      const len = Math.min(CHUNK_BYTES, end - pos + 1);
      const buf = Buffer.allocUnsafe(len);
      inflight = true;
      return new Promise((resolve) => {
        fs.read(fd, buf, 0, len, pos, (err, n) => {
          inflight = false;
          if (cancelled) {
            close();
            resolve(undefined);
            return;
          }
          if (err || n === 0) {
            close();
            if (err) controller.error(err);
            else controller.close();
            resolve(undefined);
            return;
          }
          pos += n;
          controller.enqueue(new Uint8Array(buf.buffer, buf.byteOffset, n));
          if (pos > end) {
            close();
            controller.close();
          }
          resolve(undefined);
        });
      });
    },
    cancel() {
      cancelled = true;
      if (!inflight) close();
    }
  });
}

/**
 * @param {{
 *   fs: HandlerFs,
 *   store: { resolve: (token: unknown, partition: unknown) => { path: string, fileName: string } | null },
 *   partition: string,
 *   wcId?: number,
 *   isPartitionInUse?: (partition: string, opts?: { exceptWcId?: unknown }) => boolean
 * }} deps
 * @returns {(request: Request) => Promise<Response>}
 */
function createLocalPdfHandler({ fs, store, partition, wcId, isPartitionInUse }) {
  const notFound = () => new Response(null, { status: 404 });

  return async function handleLocalPdf(request) {
    try {
      if (!request || (request.method !== 'GET' && request.method !== 'HEAD')) {
        return new Response(null, { status: 405 });
      }
      let parsed;
      try {
        parsed = new URL(request.url);
      } catch {
        return notFound();
      }
      if (parsed.protocol !== 'goldfinch-file:') return notFound();
      const token = parsed.hostname;
      // Case-SENSITIVE shape test on the raw host: a wrong-case token never reaches the store.
      if (!TOKEN_SHAPE.test(token)) return notFound();
      const target = store.resolve(token, partition);
      if (!target) return notFound();
      // Mission 27 F1 (PR1, B3): while another tab or popup shares this partition the token serves nothing.
      // Synchronous, after the shape and store checks (a probe costs no scan), before any `fs` call. Absent
      // predicate = unchecked; production wiring is pinned in `local-pdf-wiring-invariant.test.js`.
      if (typeof isPartitionInUse === 'function' && isPartitionInUse(partition, { exceptWcId: wcId }))
        return notFound();
      // The address names the file too; a different name is not this token's address.
      let requestedName;
      try {
        requestedName = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
      } catch {
        return notFound();
      }
      if (requestedName !== target.fileName) return notFound();

      let fd;
      try {
        fd = fs.openSync(target.path, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK || 0));
      } catch {
        return notFound();
      }
      let handedOff = false;
      try {
        const stat = fs.fstatSync(fd);
        if (!stat.isFile()) return notFound();
        const size = stat.size;
        if (!Number.isSafeInteger(size) || size < MAGIC.length) return notFound();
        const head = Buffer.alloc(MAGIC.length);
        const got = fs.readSync(fd, head, 0, MAGIC.length, 0);
        if (got !== MAGIC.length || head.toString('latin1') !== MAGIC) return notFound();

        const range = parseRange(request.headers ? request.headers.get('range') : null, size);
        /** @type {Record<string, string>} */
        const headers = {
          'Content-Type': 'application/pdf',
          'Content-Disposition': contentDisposition(target.fileName),
          'Accept-Ranges': 'bytes'
        };
        if (range.kind === 'unsatisfiable') {
          headers['Content-Range'] = `bytes */${size}`;
          return new Response(null, { status: 416, headers });
        }
        let status = 200;
        let start = 0;
        let end = size - 1;
        if (range.kind === 'ok') {
          status = 206;
          start = range.start;
          end = range.end;
          headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
        }
        headers['Content-Length'] = String(end - start + 1);
        if (request.method === 'HEAD') return new Response(null, { status, headers });
        const body = streamRange(fs, fd, start, end);
        handedOff = true;
        return new Response(body, { status, headers });
      } finally {
        if (!handedOff) {
          try {
            fs.closeSync(fd);
          } catch {
            /* nothing to close */
          }
        }
      }
    } catch {
      // Never throw out of a protocol handler: an unhandled throw is a failed load with no diagnostics.
      return notFound();
    }
  };
}

module.exports = { createLocalPdfHandler, parseRange, contentDisposition };
