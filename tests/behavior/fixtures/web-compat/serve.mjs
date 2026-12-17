#!/usr/bin/env node
// Zero-dependency fixture server for the Mission 14 web-compat behavior tests.
//
// This server (F1 L1 html-fullscreen + F1 L2 auth-challenges) serves:
//   GET /video.html — a page with an embedded <video>, a visible
//                     "Enter fullscreen" button calling video.requestFullscreen(),
//                     and a #fs-state element kept live by a fullscreenchange
//                     listener (the spec's observability seam).
//   GET /media.wav  — the video element's source, generated in memory at boot
//                     (WAV sine precedent from cross-jar-fetch; decoded video
//                     frames are not required for fullscreen mechanics).
//   GET /protected  — HTTP basic auth (F1 L2): 401 `WWW-Authenticate: Basic
//                     realm="fixture"` until a valid Authorization for
//                     fixtureuser/fixturepass arrives; then 200 HTML echoing the
//                     USERNAME ONLY. The JSONL log records Authorization
//                     PRESENCE/validity/match — never the header value itself
//                     (the log is committed-spec-adjacent evidence).
//   GET /doc.pdf    — (F1 L4) generated 3-page PDF, served inline
//                     (Content-Disposition: inline) — the pdf-inline spec's
//                     viewer-render + no-auto-download subject.
//   GET /doc-attachment.pdf — the SAME PDF bytes with
//                     `Content-Disposition: attachment` — must download, never
//                     render.
//   GET /redirect-302 — (F1 L4, mission-13 tab-scheme-guard carry-forward)
//                     302 whose Location is `?to=<url>` when given, defaulting
//                     to the PINNED cross-scheme target
//                     `data:text/html,redirected` (refused by isSafeTabUrl —
//                     exactly what the deferred spec re-run needs).
//   GET /oauth/opener.html — (F2 L2) OAuth-popup opener page: a button calling
//                     `window.open('/oauth/popup.html','oauth','width=420,
//                     height=520')` (features + named target + new-window
//                     disposition — the DD3-qualifying popup shape), a
//                     `#popup-state` line tracking the live handle
//                     (none/open/closed via `.closed` polling), and `#result`,
//                     which receives the popup's postMessage token (the spec's
//                     observability seam). Acks the token back so the popup
//                     self-closes. The handle is exposed as
//                     `window.__oauthPopup` for jar-runnable assertions.
//   GET /oauth/popup.html — (F2 L2) the popup, provider-shaped: HOLDS at
//                     `#status` awaiting-approval until its `#approve` button
//                     is clicked (giving the spec a live window to census/
//                     drive the popup by wcId), then posts
//                     `{type:'oauth-token', token}` to its opener (same-origin
//                     targeted, short retry), waits for `{type:'oauth-ack'}`,
//                     and `window.close()`s itself (the guest-shim self-close
//                     path). `#status`: awaiting-approval / delivering /
//                     acked / no-opener.
//
//   (Mission 26 F1 L1 — download/PDF premise spike endpoints; every one of
//   them is logged with method + cookie presence, see below.)
//   GET /doc-octet.pdf — the same PDF bytes as `application/octet-stream` with
//                     `Content-Disposition: attachment; filename="doc-octet.pdf"`.
//   GET /doc-cookie.pdf — the PDF as an attachment ONLY when the `gf_pdf=1`
//                     cookie is present (set by /pdf-links.html), else 403 text.
//   GET|POST /doc-post.pdf — POST -> attachment PDF; GET -> 405.
//   GET /file.txt   — `text/plain` attachment (non-PDF download).
//   GET /xframe.html — a page with an `<a id="dl" download href="/doc.pdf">`
//                     link (framed by ?sframe=1 same-origin / ?xframe=<port>
//                     cross-origin: run a second instance on another port and
//                     it is reached as http://localhost:<port>/xframe.html).
//   GET /pdf-links.html — sets the `gf_pdf=1` cookie; holds: `#dl-cookie`
//                     (`<a download>` -> /doc-cookie.pdf), `#post-form` +
//                     `#post-submit` (POST /doc-post.pdf), `#link-txt`
//                     (/file.txt), `#link-blank-txt` (target=_blank),
//                     `#btn-open-txt` (window.open('/file.txt')),
//                     `#link-redirect-txt` (/redirect-302?to=/file.txt),
//                     `#btn-blob` (blob: download, immediate),
//                     `#btn-blob-late` (blob: download after 6.5 s), `#link-attach`
//                     (/doc-attachment.pdf), `#link-octet` (/doc-octet.pdf), `#dl-txt`
//                     (`<a download>` -> /file.txt). Query switches:
//                     ?auto=pdf|txt (script-click #dl-cookie / #dl-txt 1 s after
//                     load, no gesture), ?auto=open (script window.open
//                     ('/file.txt') after 1 s), ?auto=nav (location.href =
//                     '/doc-attachment.pdf' after 1 s), ?refresh=1 (meta refresh
//                     to /file.txt), ?frame=1 (<iframe src=/doc-attachment.pdf>),
//                     ?frame=redirect (<iframe src=/redirect-302?to=
//                     /doc-attachment.pdf>), ?sframe=1 (<iframe src=
//                     /xframe.html>), ?xframe=<port> (<iframe src=
//                     http://localhost:<port>/xframe.html>); adding `xauto=1`
//                     makes the framed page script-click its own link after 1 s
//                     (no gesture; the apparatus cannot click into a cross-site frame).
//   (Mission 26 F1 L2) `#btn-popup-txt` opens /file.txt as a popup (window features);
//                     ?auto=popup does the same with no click after 1 s; ?auto=back calls
//                     history.back() after 1 s.
//   GET /flip?key=K&kind=txt|pdf[&auto=back|reload] — the FIRST request for K answers an HTML page
//                     (auto=back: navigates to /pdf-links.html?auto=back, which goes back; auto=reload:
//                     location.reload() after 1 s); every later request answers an attachment (txt or
//                     PDF). Use a fresh K per run (counts live in memory).
//   Every log line carries `method` and `cookie` (true when a `gf_pdf` cookie
//   arrived; the cookie value is never logged).
//
// Usage: node serve.mjs --port <port> [--log <path>]
// (--log is optional here, unlike the cross-jar-fetch precedent: the
// fullscreen spec asserts nothing about request arrival. The JSONL log format
// matches that precedent so the auth leg can rely on it.)

import http from 'node:http';
import fs from 'node:fs';

function parseArgs(argv) {
  const args = { port: null, log: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--port') args.port = Number(argv[++i]);
    else if (argv[i] === '--log') args.log = argv[++i];
  }
  if (!args.port) {
    console.error('Usage: node serve.mjs --port <port> [--log <path>]');
    process.exit(1);
  }
  return args;
}

const { port, log: logPath } = parseArgs(process.argv.slice(2));

// Truncate the log at boot so each run starts from a clean slate (only when
// logging was requested).
if (logPath) fs.writeFileSync(logPath, '');

function appendLog(entry) {
  if (logPath) fs.appendFileSync(logPath, JSON.stringify(entry) + '\n');
}

// --- Fixture assets, generated in-memory at boot (no committed binaries) ---

function buildWavSine({ seconds = 30, sampleRate = 44100, freq = 440, amplitude = 0.2 } = {}) {
  const numSamples = Math.floor(seconds * sampleRate);
  const bytesPerSample = 2; // 16-bit PCM
  const numChannels = 1;
  const dataSize = numSamples * bytesPerSample * numChannels;
  const buffer = Buffer.alloc(44 + dataSize);

  // RIFF chunk descriptor
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8, 'ascii');

  // fmt subchunk
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16); // Subchunk1Size (PCM)
  buffer.writeUInt16LE(1, 20); // AudioFormat (1 = PCM)
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * numChannels * bytesPerSample, 28); // ByteRate
  buffer.writeUInt16LE(numChannels * bytesPerSample, 32); // BlockAlign
  buffer.writeUInt16LE(16, 34); // BitsPerSample

  // data subchunk
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const sample = Math.sin(2 * Math.PI * freq * t) * amplitude * 32767;
    buffer.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(sample))), 44 + i * bytesPerSample);
  }

  return buffer;
}

const MEDIA_WAV = buildWavSine();

// Minimal 3-page PDF generated in memory at boot (no committed binary). Each
// page draws large, distinctive base-14 Helvetica text — page identity is
// legible in a capture and scrolling between pages is a real observable (the
// pdf-inline spec's step 3). Pure ASCII: byte offsets equal string offsets, so
// the xref table can be computed by simple accumulation.
function buildFixturePdf() {
  const pageTexts = [
    ['GOLDFINCH FIXTURE PDF', 'PAGE ONE OF THREE'],
    ['GOLDFINCH FIXTURE PDF', 'PAGE TWO OF THREE'],
    ['GOLDFINCH FIXTURE PDF', 'PAGE THREE OF THREE'],
  ];
  // Object numbering: 1 Catalog, 2 Pages, 3..8 alternating Page/Contents, 9 Font.
  const pageObjNums = [3, 5, 7];
  const objects = [];
  objects.push({ num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' });
  objects.push({
    num: 2,
    body: `<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pageObjNums.length} >>`,
  });
  pageTexts.forEach((lines, i) => {
    const pageNum = pageObjNums[i];
    const contentNum = pageNum + 1;
    objects.push({
      num: pageNum,
      body: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 9 0 R >> >> /Contents ${contentNum} 0 R >>`,
    });
    const stream = `BT /F1 40 Tf 60 660 Td (${lines[0]}) Tj 0 -120 Td (${lines[1]}) Tj ET`;
    objects.push({ num: contentNum, stream });
  });
  objects.push({ num: 9, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>' });

  let out = '%PDF-1.4\n';
  const offsets = new Map();
  for (const obj of objects) {
    offsets.set(obj.num, out.length);
    if (obj.stream !== undefined) {
      out += `${obj.num} 0 obj\n<< /Length ${obj.stream.length} >>\nstream\n${obj.stream}\nendstream\nendobj\n`;
    } else {
      out += `${obj.num} 0 obj\n${obj.body}\nendobj\n`;
    }
  }
  const xrefStart = out.length;
  const maxNum = 9;
  out += `xref\n0 ${maxNum + 1}\n`;
  out += '0000000000 65535 f \n';
  for (let n = 1; n <= maxNum; n++) {
    out += `${String(offsets.get(n)).padStart(10, '0')} 00000 n \n`;
  }
  out += `trailer\n<< /Size ${maxNum + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(out, 'ascii');
}

const DOC_PDF = buildFixturePdf();

// Pinned default 302 target: cross-scheme, refused by isSafeTabUrl — the
// mission-13 tab-scheme-guard re-run depends on this exact literal.
const REDIRECT_302_DEFAULT = 'data:text/html,redirected';

const VIDEO_PAGE = `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <title>web-compat fullscreen fixture</title>
  <style>
    body { font-family: sans-serif; margin: 16px; background: #f5f5f5; }
    video { display: block; width: 480px; height: 270px; background: #000; }
    #enter-fs { font-size: 18px; padding: 8px 16px; margin: 12px 0; }
    #fs-state { font-weight: bold; }
  </style>
</head>
<body>
  <h1>Fullscreen fixture</h1>
  <video id="vid" src="/media.wav" controls></video>
  <button id="enter-fs">Enter fullscreen</button>
  <p>Fullscreen state: <span id="fs-state">inactive</span></p>
  <script>
    const video = document.getElementById('vid');
    // Real user gesture required: requestFullscreen from a click handler.
    document.getElementById('enter-fs').addEventListener('click', () => {
      video.requestFullscreen().catch((err) => {
        document.getElementById('fs-state').textContent = 'error: ' + err.name;
      });
    });
    // The observability seam the behavior spec reads via evaluate/readDom.
    document.addEventListener('fullscreenchange', () => {
      document.getElementById('fs-state').textContent =
        document.fullscreenElement ? 'active' : 'inactive';
    });
  </script>
</body>
</html>
`;

// --- OAuth popup fixture pages (F2 L2) ---
// Same-origin pair. The opener's listener is installed before the popup ever
// exists; the popup retries delivery briefly (belt-and-suspenders against a
// slow opener turn) and self-closes only after the ack round-trip completes —
// so a token in `#result` plus a closed popup proves the FULL opener-handle
// postMessage loop, not a lucky one-way send.

const OAUTH_OPENER_PAGE = `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <title>web-compat oauth opener fixture</title>
  <style>
    body { font-family: sans-serif; margin: 16px; background: #f5f5f5; }
    #open-popup { font-size: 18px; padding: 8px 16px; margin: 12px 0; }
    #result, #popup-state { font-weight: bold; }
  </style>
</head>
<body>
  <h1>OAuth opener fixture</h1>
  <button id="open-popup">Sign in with popup</button>
  <p>Popup state: <span id="popup-state">none</span></p>
  <p>Result: <span id="result"></span></p>
  <script>
    let popup = null;
    let pollTimer = null;
    // The opener-side message listener is installed BEFORE any popup exists.
    window.addEventListener('message', (e) => {
      if (e.origin !== location.origin) return;
      if (!e.data || e.data.type !== 'oauth-token') return;
      document.getElementById('result').textContent = String(e.data.token || '');
      // Ack back to the popup — it self-closes on receipt.
      if (e.source) e.source.postMessage({ type: 'oauth-ack' }, e.origin);
    });
    document.getElementById('open-popup').addEventListener('click', () => {
      // Features + named non-_blank target => Chromium classifies this
      // disposition 'new-window' — the qualifying popup shape.
      popup = window.open('/oauth/popup.html', 'oauth', 'width=420,height=520');
      window.__oauthPopup = popup; // exposed for jar-runnable spec assertions
      document.getElementById('popup-state').textContent = popup ? 'open' : 'blocked';
      if (pollTimer) clearInterval(pollTimer);
      pollTimer = setInterval(() => {
        if (popup && popup.closed) {
          document.getElementById('popup-state').textContent = 'closed';
          clearInterval(pollTimer);
        }
      }, 100);
    });
  </script>
</body>
</html>
`;

const OAUTH_POPUP_PAGE = `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <title>web-compat oauth popup fixture</title>
  <style>
    body { font-family: sans-serif; margin: 16px; background: #eef2ff; }
    #approve { font-size: 18px; padding: 8px 16px; margin: 12px 0; }
    #status { font-weight: bold; }
  </style>
</head>
<body>
  <h1>OAuth popup fixture</h1>
  <p>Status: <span id="status">awaiting-approval</span></p>
  <button id="approve">Approve sign-in</button>
  <script>
    // Provider-shaped flow: the popup HOLDS until Approve is clicked (a real
    // OAuth popup waits on the provider page), which also gives the behavior
    // spec a live window to census/drive the popup by wcId. Approve delivers
    // {type:'oauth-token', token} to the opener (same-origin targeted, brief
    // retry); the opener's {type:'oauth-ack'} triggers the self-close.
    const token = 'fixture-oauth-token-' + Math.random().toString(36).slice(2, 8);
    let acked = false;
    window.addEventListener('message', (e) => {
      if (e.origin !== location.origin) return;
      if (e.data && e.data.type === 'oauth-ack') {
        acked = true;
        document.getElementById('status').textContent = 'acked';
        window.close(); // the guest-shim self-close path (M14 F2 L1 AC5)
      }
    });
    const deliver = () => {
      if (!window.opener || window.opener.closed) {
        document.getElementById('status').textContent = 'no-opener';
        return false;
      }
      window.opener.postMessage({ type: 'oauth-token', token }, location.origin);
      return true;
    };
    document.getElementById('approve').addEventListener('click', () => {
      document.getElementById('status').textContent = 'delivering';
      if (!deliver()) return;
      let tries = 0;
      const retry = setInterval(() => {
        tries += 1;
        if (acked || tries > 50 || !deliver()) clearInterval(retry);
      }, 100);
    });
  </script>
</body>
</html>
`;

// --- Range parsing (single-range only, per fixture contract) ---

function parseRange(rangeHeader, totalLength) {
  if (!rangeHeader) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
  if (!match) return null;
  const [, startStr, endStr] = match;
  if (startStr === '' && endStr === '') return null;

  let start;
  let end;
  if (startStr === '') {
    // suffix range: last N bytes
    const suffixLength = Number(endStr);
    start = Math.max(0, totalLength - suffixLength);
    end = totalLength - 1;
  } else {
    start = Number(startStr);
    end = endStr === '' ? totalLength - 1 : Number(endStr);
  }

  if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= totalLength) {
    return null;
  }
  end = Math.min(end, totalLength - 1);
  return { start, end };
}

// --- Mission 26 F1 L1: download / PDF premise-spike pages ---

const XFRAME_PAGE = `<!doctype html>
<html><head><meta charset="utf-8"><title>xframe fixture</title>
<style>body{font-family:sans-serif;margin:8px;background:#fff7e0}a{display:block;font-size:20px;padding:12px}</style></head>
<body><a id="dl" download href="/doc.pdf">framed download link (/doc.pdf)</a>
<script>if (location.search.includes('auto=1')) setTimeout(() => document.getElementById('dl').click(), 1000);</script>
</body></html>
`;

function buildLinksPage(query) {
  const auto = query.get('auto');
  const frames = [];
  const frame = query.get('frame');
  if (frame === '1') frames.push('<iframe id="f-attach" src="/doc-attachment.pdf" width="400" height="120"></iframe>');
  if (frame === 'redirect') {
    frames.push('<iframe id="f-redirect" src="/redirect-302?to=/doc-attachment.pdf" width="400" height="120"></iframe>');
  }
  const xq = query.get('xauto') === '1' ? '?auto=1' : '';
  if (query.get('sframe') === '1') frames.push(`<iframe id="f-same" src="/xframe.html${xq}" width="500" height="80"></iframe>`);
  const xf = query.get('xframe');
  if (xf && /^\d{2,5}$/.test(xf)) {
    frames.push(`<iframe id="f-cross" src="http://localhost:${xf}/xframe.html${xq}" width="500" height="80"></iframe>`);
  }
  const refresh = query.get('refresh') === '1' ? '<meta http-equiv="refresh" content="1;url=/file.txt">' : '';
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>pdf-links fixture</title>${refresh}
<style>
  body{font-family:sans-serif;margin:12px;background:#f5f5f5}
  a,button,input{display:block;font-size:18px;padding:8px 12px;margin:6px 0}
  form{margin:6px 0}
</style></head>
<body>
<h1>PDF links fixture</h1>
<a id="link-attach" href="/doc-attachment.pdf">link: /doc-attachment.pdf</a>
<a id="link-octet" href="/doc-octet.pdf">link: /doc-octet.pdf</a>
<a id="dl-cookie" download href="/doc-cookie.pdf">download link: /doc-cookie.pdf (needs cookie)</a>
<form id="post-form" method="POST" action="/doc-post.pdf"><input id="post-submit" type="submit" value="POST /doc-post.pdf"></form>
<a id="link-txt" href="/file.txt">link: /file.txt</a>
<a id="dl-txt" download href="/file.txt">download link: /file.txt</a>
<a id="link-blank-txt" target="_blank" href="/file.txt">target=_blank: /file.txt</a>
<button id="btn-open-txt" type="button">window.open('/file.txt')</button>
<button id="btn-popup-txt" type="button">window.open('/file.txt') as a popup (window features)</button>
<a id="link-redirect-txt" href="/redirect-302?to=/file.txt">link: /redirect-302?to=/file.txt</a>
<button id="btn-blob" type="button">blob: download (immediate)</button>
<button id="btn-blob-late" type="button">blob: download (after 6.5 s)</button>
${frames.join('\n')}
<script>
  function blobDownload(name) {
    const b = new Blob(['gf-blob-text'], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(b);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  document.getElementById('btn-open-txt').addEventListener('click', () => window.open('/file.txt'));
  document.getElementById('btn-popup-txt').addEventListener('click', () => {
    window.open('/file.txt', 'gf-popup', 'width=420,height=360');
  });
  document.getElementById('btn-blob').addEventListener('click', () => blobDownload('gf-blob.txt'));
  document.getElementById('btn-blob-late').addEventListener('click', () => {
    setTimeout(() => blobDownload('gf-blob-late.txt'), 6500);
  });
  const auto = ${JSON.stringify(auto)};
  if (auto === 'pdf') setTimeout(() => document.getElementById('dl-cookie').click(), 1000);
  else if (auto === 'txt') setTimeout(() => document.getElementById('dl-txt').click(), 1000);
  else if (auto === 'open') setTimeout(() => window.open('/file.txt'), 1000);
  else if (auto === 'nav') setTimeout(() => { location.href = '/doc-attachment.pdf'; }, 1000);
  else if (auto === 'popup') setTimeout(() => window.open('/file.txt', 'gf-popup', 'width=420,height=360'), 1000);
  else if (auto === 'back') setTimeout(() => history.back(), 1000);
</script>
</body></html>
`;
}

const flipCounts = new Map();

// --- Request handling ---

// --- Basic-auth checking for /protected (F1 L2) ---
// Returns { present, valid, matched, username }: `present` = an Authorization
// header arrived at all; `valid` = it is a syntactically well-formed
// `Basic <base64(user:pass)>`; `matched` = the credentials are the fixture pair.
// NEVER returns or logs the raw header/password (spec-adjacent evidence rule).
const FIXTURE_USER = 'fixtureuser';
const FIXTURE_PASS = 'fixturepass';

function checkBasicAuth(authHeader) {
  if (!authHeader) return { present: false, valid: false, matched: false, username: null };
  const m = /^Basic\s+([A-Za-z0-9+/]+={0,2})$/.exec(String(authHeader).trim());
  if (!m) return { present: true, valid: false, matched: false, username: null };
  let decoded;
  try {
    decoded = Buffer.from(m[1], 'base64').toString('utf8');
  } catch {
    return { present: true, valid: false, matched: false, username: null };
  }
  const sep = decoded.indexOf(':');
  if (sep === -1) return { present: true, valid: false, matched: false, username: null };
  const username = decoded.slice(0, sep);
  const password = decoded.slice(sep + 1);
  return {
    present: true,
    valid: true,
    matched: username === FIXTURE_USER && password === FIXTURE_PASS,
    username,
  };
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const pathname = url.pathname;
  const rangeHeader = req.headers['range'] ?? null;

  // /protected's auth disposition is computed BEFORE the log line so each
  // request's entry carries it (presence/validity/match only — never the value).
  const hasPdfCookie = /(?:^|;\s*)gf_pdf=/.test(req.headers['cookie'] || '');
  const auth = pathname === '/protected' ? checkBasicAuth(req.headers['authorization']) : null;

  appendLog({
    ts: new Date().toISOString(),
    method: req.method,
    path: pathname + url.search,
    cookie: hasPdfCookie,
    range: rangeHeader,
    ...(auth ? { authPresent: auth.present, authValid: auth.valid, authMatched: auth.matched } : {}),
  });

  if (pathname === '/protected') {
    // Cache-Control: no-store (matching the other endpoints) so repeat
    // navigations reliably re-challenge instead of serving from cache.
    if (auth && auth.matched) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      // Echo the USERNAME only — the behavior spec's step 5 asserts the
      // password appears nowhere in the page DOM beyond what the server echoes.
      res.end(
        '<!doctype html><html><head><meta charset="utf-8"><title>protected fixture</title></head>'
          + '<body><h1 id="protected-content">Protected content</h1>'
          + `<p id="auth-user">Welcome, ${auth.username === FIXTURE_USER ? FIXTURE_USER : ''}</p></body></html>`
      );
      return;
    }
    res.writeHead(401, {
      'Content-Type': 'text/plain',
      'WWW-Authenticate': 'Basic realm="fixture"',
      'Cache-Control': 'no-store',
    });
    res.end('unauthorized');
    return;
  }

  if (pathname === '/video.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(VIDEO_PAGE);
    return;
  }

  if (pathname === '/oauth/opener.html' || pathname === '/oauth/popup.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(pathname === '/oauth/opener.html' ? OAUTH_OPENER_PAGE : OAUTH_POPUP_PAGE);
    return;
  }

  if (pathname === '/media.wav') {
    const total = MEDIA_WAV.length;
    const range = parseRange(rangeHeader, total);
    const baseHeaders = {
      'Content-Type': 'audio/wav',
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
    };

    if (range) {
      const { start, end } = range;
      res.writeHead(206, {
        ...baseHeaders,
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Content-Length': end - start + 1,
      });
      res.end(MEDIA_WAV.subarray(start, end + 1));
      return;
    }

    res.writeHead(200, { ...baseHeaders, 'Content-Length': total });
    res.end(MEDIA_WAV);
    return;
  }

  if (pathname === '/doc.pdf' || pathname === '/doc-attachment.pdf') {
    // Same bytes both ways — only the disposition differs, so any behavioral
    // divergence in the app is attributable to the header alone.
    res.writeHead(200, {
      'Content-Type': 'application/pdf',
      'Content-Length': DOC_PDF.length,
      'Content-Disposition': pathname === '/doc-attachment.pdf'
        ? 'attachment; filename="doc-attachment.pdf"'
        : 'inline; filename="doc.pdf"',
      'Cache-Control': 'no-store',
    });
    res.end(DOC_PDF);
    return;
  }

  if (pathname === '/doc-octet.pdf') {
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Length': DOC_PDF.length,
      'Content-Disposition': 'attachment; filename="doc-octet.pdf"',
      'Cache-Control': 'no-store',
    });
    res.end(DOC_PDF);
    return;
  }

  if (pathname === '/doc-cookie.pdf') {
    if (!hasPdfCookie) {
      res.writeHead(403, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
      res.end('forbidden: no gf_pdf cookie');
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'application/pdf',
      'Content-Length': DOC_PDF.length,
      'Content-Disposition': 'attachment; filename="doc-cookie.pdf"',
      'Cache-Control': 'no-store',
    });
    res.end(DOC_PDF);
    return;
  }

  if (pathname === '/doc-post.pdf') {
    if (req.method !== 'POST') {
      res.writeHead(405, { 'Content-Type': 'text/plain', Allow: 'POST', 'Cache-Control': 'no-store' });
      res.end('method not allowed');
      return;
    }
    req.resume();
    res.writeHead(200, {
      'Content-Type': 'application/pdf',
      'Content-Length': DOC_PDF.length,
      'Content-Disposition': 'attachment; filename="doc-post.pdf"',
      'Cache-Control': 'no-store',
    });
    res.end(DOC_PDF);
    return;
  }

  if (pathname === '/file.txt') {
    const body = 'goldfinch fixture text file\n';
    res.writeHead(200, {
      'Content-Type': 'text/plain',
      'Content-Length': Buffer.byteLength(body),
      'Content-Disposition': 'attachment; filename="file.txt"',
      'Cache-Control': 'no-store',
    });
    res.end(body);
    return;
  }

  if (pathname === '/xframe.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(XFRAME_PAGE);
    return;
  }

  if (pathname === '/pdf-links.html') {
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Set-Cookie': 'gf_pdf=1; Path=/',
      'Cache-Control': 'no-store',
    });
    res.end(buildLinksPage(url.searchParams));
    return;
  }

  // Mission 26 F1 L2 (DD16): the first request for a key answers an HTML page, every later one answers
  // an attachment, so a page's own history.back() / location.reload() lands on an attachment.
  if (pathname === '/flip') {
    const key = url.searchParams.get('key') || 'k';
    const kind = url.searchParams.get('kind') === 'pdf' ? 'pdf' : 'txt';
    const auto = url.searchParams.get('auto');
    const n = (flipCounts.get(key) || 0) + 1;
    flipCounts.set(key, n);
    if (n === 1) {
      const step =
        auto === 'back'
          ? "setTimeout(() => { location.href = '/pdf-links.html?auto=back'; }, 1000);"
          : auto === 'reload'
            ? 'setTimeout(() => location.reload(), 1000);'
            : '';
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(`<!doctype html><html><head><meta charset="utf-8"><title>flip first</title></head><body><h1>flip first answer (${kind})</h1><script>${step}</script></body></html>`);
      return;
    }
    const isPdf = kind === 'pdf';
    res.writeHead(200, {
      'Content-Type': isPdf ? 'application/pdf' : 'text/plain',
      'Content-Length': isPdf ? DOC_PDF.length : 7,
      'Content-Disposition': `attachment; filename="flip.${isPdf ? 'pdf' : 'txt'}"`,
      'Cache-Control': 'no-store',
    });
    res.end(isPdf ? DOC_PDF : 'flipped');
    return;
  }

  if (pathname === '/redirect-302') {
    const to = url.searchParams.get('to') || REDIRECT_302_DEFAULT;
    res.writeHead(302, { Location: to, 'Cache-Control': 'no-store' });
    res.end();
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('not found');
});

server.listen(port, '127.0.0.1', () => {
  console.log(`web-compat fixture server listening on http://127.0.0.1:${port}`);
});
