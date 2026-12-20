'use strict';

// Mission 26 Flight 1 (leg `pdf-links-open`): the pure PDF / download policy. Every `decideDownload` row below is
// a measured case from Leg 1's decision table (flight log, Leg 01 entry), named by its row number and the DD3
// rule that decides it; the `rewritePdfResponse` matrix pins DD2's scope rule and header handling.

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  ACTIVATION_WINDOW_MS,
  isPdfLike,
  rewritePdfResponse,
  decideDownload
} = require('../../src/main/pdf-open-policy');

const ORIGIN = 'http://127.0.0.1:48311';
const PAGE = `${ORIGIN}/pdf-links.html`;

// --- isPdfLike (DD2a) ---

test('isPdfLike: application/pdf in any case, with parameters', () => {
  assert.equal(isPdfLike({ contentType: 'application/pdf' }), true);
  assert.equal(isPdfLike({ contentType: 'Application/PDF' }), true);
  assert.equal(isPdfLike({ contentType: 'application/pdf; charset=binary' }), true);
  assert.equal(isPdfLike({ contentType: ' application/pdf ;x=1' }), true);
});

test('isPdfLike: each generic binary type needs a .pdf name', () => {
  for (const type of [
    'application/octet-stream',
    'binary/octet-stream',
    'application/x-download',
    'application/force-download',
    ''
  ]) {
    assert.equal(isPdfLike({ contentType: type, filename: 'a.pdf' }), true, type);
    assert.equal(isPdfLike({ contentType: type, filename: 'a.txt' }), false, type);
    assert.equal(isPdfLike({ contentType: type, filename: 'a.PDF' }), true, `${type} upper-case extension`);
  }
  assert.equal(isPdfLike({ contentType: undefined, filename: 'a.pdf' }), true);
});

test('isPdfLike: a specific non-PDF type is never PDF-like, whatever the name', () => {
  assert.equal(isPdfLike({ contentType: 'text/plain', filename: 'a.pdf' }), false);
  assert.equal(isPdfLike({ contentType: 'application/zip', url: `${ORIGIN}/a.pdf` }), false);
});

test('isPdfLike: filename* (RFC 5987, quoted and unquoted) beats filename', () => {
  const t = 'application/octet-stream';
  assert.equal(
    isPdfLike({ contentType: t, contentDisposition: `attachment; filename="a.txt"; filename*=UTF-8''doc%20x.pdf` }),
    true
  );
  assert.equal(
    isPdfLike({ contentType: t, contentDisposition: `attachment; filename="a.pdf"; filename*="UTF-8''doc.txt"` }),
    false
  );
  assert.equal(isPdfLike({ contentType: t, contentDisposition: 'attachment; filename="a.pdf"' }), true);
  assert.equal(isPdfLike({ contentType: t, contentDisposition: 'attachment; filename=a.pdf' }), true);
});

test('isPdfLike: a quoted filename holding ; or , is read whole', () => {
  assert.equal(
    isPdfLike({ contentType: 'application/octet-stream', contentDisposition: 'attachment; filename="a;b,c.pdf"' }),
    true
  );
});

test('isPdfLike: the URL last segment is the fallback name', () => {
  assert.equal(isPdfLike({ contentType: 'application/octet-stream', url: `${ORIGIN}/dir/doc.pdf?x=1#f` }), true);
  assert.equal(isPdfLike({ contentType: 'application/octet-stream', url: `${ORIGIN}/dir/doc.bin` }), false);
  assert.equal(isPdfLike({ contentType: 'application/octet-stream', url: 'not a url' }), false);
});

test('isPdfLike: a header value array is accepted for the disposition', () => {
  assert.equal(
    isPdfLike({ contentType: 'application/octet-stream', contentDisposition: ['attachment; filename="a.pdf"'] }),
    true
  );
});

// --- rewritePdfResponse (DD2) ---

const WEB = (id) => id === 7;
const details = (over = {}) => ({
  resourceType: 'mainFrame',
  method: 'GET',
  statusCode: 200,
  webContentsId: 7,
  url: `${ORIGIN}/doc-attachment.pdf`,
  ...over
});
const run = (d, headers) => rewritePdfResponse(d, headers, { isWebGuestWcId: WEB });

test('rewrite: an attachment PDF becomes inline, keeping filename and filename*', () => {
  const headers = {
    'Content-Type': ['application/pdf'],
    'Content-Disposition': [`attachment; filename="doc.pdf"; filename*=UTF-8''d%C3%B6c.pdf`]
  };
  const out = run(details(), headers);
  assert.equal(out.mark, false);
  assert.deepEqual(out.headers['Content-Disposition'], [`inline; filename="doc.pdf"; filename*=UTF-8''d%C3%B6c.pdf`]);
  assert.deepEqual(out.headers['Content-Type'], ['application/pdf']);
  assert.deepEqual(
    headers['Content-Disposition'],
    [`attachment; filename="doc.pdf"; filename*=UTF-8''d%C3%B6c.pdf`],
    'input untouched'
  );
});

test('rewrite: generic binary + .pdf name becomes application/pdf (and the attachment inline)', () => {
  const out = run(details({ url: `${ORIGIN}/doc-octet.pdf` }), {
    'content-type': ['application/octet-stream'],
    'content-disposition': ['attachment; filename="doc-octet.pdf"']
  });
  assert.deepEqual(out.headers['content-type'], ['application/pdf'], 'original key case kept');
  assert.deepEqual(out.headers['content-disposition'], ['inline; filename="doc-octet.pdf"']);
});

test('rewrite: the attachment token is matched in any case, in a string, an array and a comma-joined value', () => {
  const base = { 'Content-Type': ['application/pdf'] };
  for (const [value, expected] of [
    ['ATTACHMENT; filename="a.pdf"', 'inline; filename="a.pdf"'],
    ['Attachment', 'inline'],
    ['attachment, attachment; filename="a.pdf"', 'inline, inline; filename="a.pdf"']
  ]) {
    const asString = run(details(), { ...base, 'Content-Disposition': value });
    assert.equal(asString.headers['Content-Disposition'], expected);
    const asArray = run(details(), { ...base, 'Content-Disposition': [value] });
    assert.deepEqual(asArray.headers['Content-Disposition'], [expected]);
  }
});

test('rewrite: a generic binary type named .pdf by the URL alone is rewritten; one with no .pdf name is not', () => {
  assert.deepEqual(
    run(details({ url: `${ORIGIN}/x.pdf` }), { 'Content-Type': ['application/octet-stream'] }).headers['Content-Type'],
    ['application/pdf']
  );
  assert.equal(
    run(details({ url: `${ORIGIN}/x.bin` }), {
      'Content-Type': ['application/octet-stream'],
      'Content-Disposition': ['attachment']
    }),
    null
  );
});

test('rewrite: an inline application/pdf, or one with no disposition, is already fine (null)', () => {
  assert.equal(run(details(), { 'Content-Type': ['application/pdf'], 'Content-Disposition': ['inline'] }), null);
  assert.equal(run(details(), { 'Content-Type': ['application/pdf'] }), null);
});

test('rewrite: scope - only mainFrame + GET + 2xx + a web guest rewrites', () => {
  const headers = { 'Content-Type': ['application/pdf'], 'Content-Disposition': ['attachment; filename="a.pdf"'] };
  assert.ok(run(details({ statusCode: 200 }), headers).headers);
  assert.ok(run(details({ statusCode: 299 }), headers).headers);
  assert.equal(run(details({ statusCode: 404 }), headers), null);
  assert.equal(run(details({ statusCode: 302 }), headers), null);
  assert.equal(run(details({ statusCode: undefined }), headers), null);
  // not a web guest (chrome, internal tab, unknown id, non-number): untouched
  assert.equal(run(details({ webContentsId: 8 }), headers), null);
  assert.equal(run(details({ webContentsId: undefined }), headers), null);
  assert.equal(run(details({ webContentsId: '7' }), headers), null);
  // other resource types (the `<a download>` request is `other`, the viewer's own loads are subFrame/script/...)
  assert.equal(run(details({ resourceType: 'other' }), headers), null);
  assert.equal(run(details({ resourceType: 'script' }), headers), null);
  assert.equal(run(details({ resourceType: 'xhr' }), headers), null);
});

test('rewrite: a POST mainFrame and a subFrame PDF-like response are marked, not rewritten', () => {
  const headers = { 'Content-Type': ['application/pdf'], 'Content-Disposition': ['attachment; filename="a.pdf"'] };
  assert.deepEqual(run(details({ method: 'POST' }), headers), { headers: null, mark: true });
  assert.deepEqual(run(details({ resourceType: 'subFrame' }), headers), { headers: null, mark: true });
  // a non-PDF in those positions is neither
  assert.equal(
    run(details({ method: 'POST' }), { 'Content-Type': ['text/plain'], 'Content-Disposition': ['attachment'] }),
    null
  );
  assert.equal(run(details({ resourceType: 'subFrame' }), { 'Content-Type': ['text/html'] }), null);
  // not a web guest -> no mark either
  assert.equal(run(details({ resourceType: 'subFrame', webContentsId: 8 }), headers), null);
});

test('rewrite: a non-PDF mainFrame response returns null (the listener passes the SAME headers through)', () => {
  const headers = {
    'Content-Type': ['text/plain'],
    'Content-Disposition': ['attachment; filename="file.txt"'],
    'Set-Cookie': ['a=b']
  };
  const snapshot = JSON.parse(JSON.stringify(headers));
  assert.equal(run(details({ url: `${ORIGIN}/file.txt` }), headers), null);
  assert.deepEqual(headers, snapshot);
});

test('rewrite: X-Content-Type-Options and every other header are untouched; nothing becomes another type', () => {
  const headers = {
    'Content-Type': ['application/octet-stream'],
    'Content-Disposition': ['attachment; filename="x.pdf"'],
    'X-Content-Type-Options': ['nosniff'],
    'Set-Cookie': ['a=b; Secure']
  };
  const out = run(details({ url: `${ORIGIN}/x.pdf` }), headers);
  assert.deepEqual(out.headers['X-Content-Type-Options'], ['nosniff']);
  assert.deepEqual(out.headers['Set-Cookie'], ['a=b; Secure']);
  for (const k of ['Content-Type']) assert.ok(['application/pdf'].includes(out.headers[k][0]));
  for (const type of ['text/html', 'image/png', 'application/zip', 'application/javascript']) {
    assert.equal(
      run(details({ url: `${ORIGIN}/x.pdf` }), {
        'Content-Type': [type],
        'Content-Disposition': ['attachment; filename="x.pdf"']
      }),
      null,
      type
    );
  }
});

test('rewrite: absent predicate, bad inputs -> null (fail closed to today)', () => {
  const headers = { 'Content-Type': ['application/pdf'], 'Content-Disposition': ['attachment'] };
  assert.equal(rewritePdfResponse(details(), headers, {}), null);
  assert.equal(rewritePdfResponse(details(), headers, undefined), null);
  assert.equal(rewritePdfResponse(null, headers, { isWebGuestWcId: WEB }), null);
  assert.equal(rewritePdfResponse(details(), null, { isWebGuestWcId: WEB }), null);
});

// --- decideDownload (DD3) - one test per Leg 1 row that has a will-download ---

/** A browser tab already showing PAGE; the download is the page's own `download` link. */
const pageFacts = (over = {}) => ({
  contentsKind: 'web',
  gesture: true,
  initiator: ORIGIN,
  contentsUrl: PAGE,
  url: `${ORIGIN}/doc-cookie.pdf`,
  chain0: `${ORIGIN}/doc-cookie.pdf`,
  mime: 'application/pdf',
  filename: 'doc-cookie.pdf',
  contentDisposition: 'attachment; filename="doc-cookie.pdf"',
  markerLeftAsDownload: false,
  pageOpenStamp: null,
  operatorNavMark: false,
  loopGuardHit: false,
  isSafeUrl: true,
  ...over
});
const txtFacts = (over = {}) =>
  pageFacts({
    url: `${ORIGIN}/file.txt`,
    chain0: `${ORIGIN}/file.txt`,
    mime: 'text/plain',
    filename: 'file.txt',
    contentDisposition: 'attachment; filename="file.txt"',
    ...over
  });
const expectDecision = (facts, verdict, reason) => {
  const d = decideDownload(facts);
  assert.equal(d.verdict, verdict);
  assert.equal(d.reason, reason);
  return d;
};

test('row 4 - clicked <a download> PDF in the page: rule 12 divert', () => {
  expectDecision(pageFacts(), 'divert', 'pdf-link');
});

test('row 5 - script-clicked download PDF, no gesture, page initiator: rule 5a block', () => {
  expectDecision(pageFacts({ gesture: false }), 'block', 'no-click-page');
});

test('row 6 - script-clicked text download, no gesture: rule 5a block', () => {
  expectDecision(txtFacts({ gesture: false }), 'block', 'no-click-page');
});

test('row 7 - clicked same-origin frame <a download> (reports the TOP tab; initiator = the top origin): rule 12 divert', () => {
  expectDecision(
    pageFacts({
      url: `${ORIGIN}/doc.pdf`,
      chain0: `${ORIGIN}/doc.pdf`,
      mime: 'application/pdf',
      filename: 'doc.pdf',
      contentDisposition: 'inline; filename="doc.pdf"'
    }),
    'divert',
    'pdf-link'
  );
});

test('row 7b - scripted same-origin frame download: rule 5a block', () => {
  expectDecision(
    pageFacts({ gesture: false, url: `${ORIGIN}/doc.pdf`, chain0: `${ORIGIN}/doc.pdf` }),
    'block',
    'no-click-page'
  );
});

test('row 8b - scripted cross-origin frame download (initiator = the FRAME origin, no gesture): rule 5a block', () => {
  expectDecision(pageFacts({ gesture: false, initiator: 'http://localhost:48312' }), 'block', 'no-click-page');
});

test('row 8 (clicked cross-origin frame, gesture true assumed): rule 10 save - the initiator is not the tab origin', () => {
  expectDecision(pageFacts({ initiator: 'http://localhost:48312' }), 'save', 'cross-origin-frame');
});

test('row 9 - clicked POST form (marker left by the header pass, keyed on the final hop): rule 6 save, spends the mark', () => {
  const d = expectDecision(
    pageFacts({ url: `${ORIGIN}/doc-post.pdf`, chain0: `${ORIGIN}/doc-post.pdf`, markerLeftAsDownload: true }),
    'save',
    'left-as-download'
  );
  assert.deepEqual(d.consume, ['left-as-download']);
});

test('row 9 without the mark would divert (why the marker store is the baseline)', () => {
  expectDecision(pageFacts({ url: `${ORIGIN}/doc-post.pdf`, chain0: `${ORIGIN}/doc-post.pdf` }), 'divert', 'pdf-link');
});

test('rows 10/11 - framed attachment, no gesture: rule 5a block; the mark is never spent by a block', () => {
  const d = expectDecision(pageFacts({ gesture: false, markerLeftAsDownload: true }), 'block', 'no-click-page');
  assert.equal(d.consume, undefined);
});

test('row 11 clicked - a redirected framed attachment: the mark keyed on the FINAL hop saves (chain[0] differs)', () => {
  expectDecision(
    pageFacts({
      chain0: `${ORIGIN}/redirect-302?to=/doc-attachment.pdf`,
      url: `${ORIGIN}/doc-attachment.pdf`,
      markerLeftAsDownload: true
    }),
    'save',
    'left-as-download'
  );
});

test('rows 12/13 - clicked text attachment (also through a 302): rule 8 save', () => {
  expectDecision(txtFacts(), 'save', 'not-pdf');
  expectDecision(txtFacts({ chain0: `${ORIGIN}/redirect-302?to=/file.txt` }), 'save', 'not-pdf');
});

test('row 14 - clicked target=_blank text download (new tab, empty URL and initiator, gesture false, stamped clicked): save', () => {
  expectDecision(
    txtFacts({ gesture: false, initiator: '', contentsUrl: '', pageOpenStamp: { clicked: true } }),
    'save',
    'not-pdf'
  );
});

test('row 15 - clicked window.open button (same facts as 14): save', () => {
  expectDecision(
    txtFacts({ gesture: false, initiator: '', contentsUrl: '', pageOpenStamp: { clicked: true } }),
    'save',
    'not-pdf'
  );
});

test('row 16 - script window.open with no click (stamped unclicked): rule 5b block', () => {
  expectDecision(
    txtFacts({ gesture: false, initiator: '', contentsUrl: '', pageOpenStamp: { clicked: false } }),
    'block',
    'no-click-opened-tab'
  );
});

test('rule 5b - a popup whose URL is about:blank is treated as "no committed URL"', () => {
  expectDecision(
    txtFacts({ gesture: false, initiator: '', contentsUrl: 'about:blank', pageOpenStamp: { clicked: false } }),
    'block',
    'no-click-opened-tab'
  );
  expectDecision(
    txtFacts({ gesture: false, initiator: '', contentsUrl: 'about:blank', pageOpenStamp: { clicked: true } }),
    'save',
    'not-pdf'
  );
});

test('rule 5b - a new tab with NO stamp (bookmark middle-click, MCP openTab, OS link): continues, saves', () => {
  expectDecision(txtFacts({ gesture: false, initiator: '', contentsUrl: '', pageOpenStamp: null }), 'save', 'not-pdf');
});

test('row 17 - clicked blob: download: rule 7 save', () => {
  expectDecision(
    txtFacts({ chain0: 'blob:http://127.0.0.1:48311/abc', url: 'blob:http://127.0.0.1:48311/abc', isSafeUrl: false }),
    'save',
    'not-http'
  );
  expectDecision(
    txtFacts({ chain0: 'data:text/plain,x', url: 'data:text/plain,x', isSafeUrl: false }),
    'save',
    'not-http'
  );
});

test('row 18 - blob: download long after the click (gesture expired, page initiator): rule 5a block', () => {
  expectDecision(
    txtFacts({
      gesture: false,
      chain0: 'blob:http://127.0.0.1:48311/abc',
      url: 'blob:http://127.0.0.1:48311/abc',
      isSafeUrl: false
    }),
    'block',
    'no-click-page'
  );
});

test('row 19 - meta refresh to a text attachment (no gesture, page initiator): rule 5a block', () => {
  expectDecision(txtFacts({ gesture: false }), 'block', 'no-click-page');
});

test('rows 21/22 - typed address / MCP navigate to a text attachment: save only WITH the operator-navigation mark (DD16)', () => {
  const d = expectDecision(txtFacts({ gesture: false, initiator: '', operatorNavMark: true }), 'save', 'not-pdf');
  assert.deepEqual(d.consume, ['operator-navigation']);
  expectDecision(txtFacts({ gesture: false, initiator: '' }), 'block', 'no-click-unmarked-load');
});

test('rule 5c - a history/reload navigation by a PAGE with an empty initiator on a committed tab and no mark: block (DD16)', () => {
  expectDecision(txtFacts({ gesture: false, initiator: '' }), 'block', 'no-click-unmarked-load');
  expectDecision(pageFacts({ gesture: false, initiator: '' }), 'block', 'no-click-unmarked-load');
});

test("row 23 - the viewer's own Save: empty initiator, gesture false, the tab already shows the PDF: rule 5c exempt, rule 9 save", () => {
  const pdf = `${ORIGIN}/doc.pdf`;
  expectDecision(
    {
      contentsKind: 'web',
      gesture: false,
      initiator: '',
      contentsUrl: pdf,
      url: pdf,
      chain0: pdf,
      mime: 'application/pdf',
      filename: 'doc.pdf',
      contentDisposition: 'inline; filename="doc.pdf"',
      isSafeUrl: true
    },
    'save',
    'already-showing'
  );
});

test("row 23 negative - a tab showing a DIFFERENT page, or a non-PDF, is not the viewer's Save", () => {
  const pdf = `${ORIGIN}/doc.pdf`;
  const base = {
    contentsKind: 'web',
    gesture: false,
    initiator: '',
    url: pdf,
    chain0: pdf,
    mime: 'application/pdf',
    filename: 'doc.pdf',
    isSafeUrl: true
  };
  expectDecision({ ...base, contentsUrl: PAGE }, 'block', 'no-click-unmarked-load');
  expectDecision(
    {
      ...base,
      contentsUrl: `${ORIGIN}/file.txt`,
      url: `${ORIGIN}/file.txt`,
      chain0: `${ORIGIN}/file.txt`,
      mime: 'text/plain',
      filename: 'file.txt'
    },
    'block',
    'no-click-unmarked-load'
  );
});

test('row 24 - a media-panel download (pending record matched) wins over everything: rule 1 save', () => {
  expectDecision(pageFacts({ pendingMatched: true, gesture: false }), 'save', 'pending-media');
  expectDecision({ pendingMatched: true, contentsKind: 'none' }, 'save', 'pending-media');
});

test('rows 25/26 - Retry and the installer report no web guest: rule 2 save', () => {
  expectDecision(
    { contentsKind: 'none', url: `${ORIGIN}/file.txt`, chain0: `${ORIGIN}/file.txt` },
    'save',
    'not-web-guest'
  );
  expectDecision({}, 'save', 'not-web-guest');
  expectDecision(pageFacts({ contentsKind: 'other', gesture: false }), 'save', 'not-web-guest');
  expectDecision(undefined, 'save', 'not-web-guest');
});

test('unknown gesture saves immediately: never blocked, never diverted', () => {
  expectDecision(pageFacts({ gesture: undefined }), 'save', 'gesture-unknown');
  expectDecision(txtFacts({ gesture: undefined, initiator: ORIGIN }), 'save', 'gesture-unknown');
  expectDecision(pageFacts({ gesture: 'false' }), 'save', 'gesture-unknown');
});

test('unknown initiator does not block (it is not "empty" either)', () => {
  expectDecision(txtFacts({ gesture: false, initiator: undefined }), 'save', 'not-pdf');
  expectDecision(pageFacts({ gesture: false, initiator: undefined }), 'save', 'cross-origin-frame');
});

test('unknown committed URL with an empty initiator does not block', () => {
  expectDecision(txtFacts({ gesture: false, initiator: '', contentsUrl: undefined }), 'save', 'not-pdf');
});

test('an unknown MIME type (the accessor threw) is never PDF-like: it saves, it does not divert', () => {
  expectDecision(pageFacts({ mime: undefined }), 'save', 'not-pdf');
});

test('rule 8 - not PDF-like saves; PDF-like by octet-stream + .pdf name diverts', () => {
  expectDecision(txtFacts(), 'save', 'not-pdf');
  expectDecision(
    pageFacts({
      mime: 'application/octet-stream',
      filename: 'x.pdf',
      contentDisposition: 'attachment; filename="x.pdf"'
    }),
    'divert',
    'pdf-link'
  );
  expectDecision(
    pageFacts({
      mime: 'application/octet-stream',
      filename: 'x.bin',
      contentDisposition: undefined,
      url: `${ORIGIN}/x.bin`,
      chain0: `${ORIGIN}/x.bin`
    }),
    'save',
    'not-pdf'
  );
});

test('rule 9 - the tab already showing the address saves', () => {
  expectDecision(pageFacts({ contentsUrl: `${ORIGIN}/doc-cookie.pdf` }), 'save', 'already-showing');
});

test("rule 10 - initiator empty, opaque, or another origin saves (a cross-origin frame's link)", () => {
  expectDecision(pageFacts({ initiator: '' }), 'save', 'cross-origin-frame');
  expectDecision(pageFacts({ initiator: 'null' }), 'save', 'cross-origin-frame');
  expectDecision(pageFacts({ initiator: 'https://evil.example' }), 'save', 'cross-origin-frame');
  expectDecision(pageFacts({ contentsUrl: 'about:blank' }), 'save', 'cross-origin-frame');
});

test('rule 11 - the loop guard saves the second arrival, divert again once it has aged out', () => {
  expectDecision(pageFacts({ loopGuardHit: true }), 'save', 'loop-guard');
  expectDecision(pageFacts({ loopGuardHit: false }), 'divert', 'pdf-link');
});

test('rule 7 - an address that fails isSafeTabUrl never diverts (and absent safety means not safe)', () => {
  expectDecision(pageFacts({ isSafeUrl: false }), 'save', 'not-http');
  expectDecision(pageFacts({ isSafeUrl: undefined }), 'save', 'not-http');
  expectDecision(pageFacts({ chain0: 'file:///etc/x.pdf', isSafeUrl: true }), 'save', 'not-http');
});

test("the viewer's own Save on a local-PDF tab (goldfinch-file address) saves as not-http", () => {
  const addr = `goldfinch-file://${'ab'.repeat(24)}/doc.pdf`;
  expectDecision(
    pageFacts({
      gesture: false,
      initiator: '',
      contentsUrl: addr,
      url: addr,
      chain0: addr,
      filename: 'doc.pdf',
      isSafeUrl: false
    }),
    'save',
    'not-http'
  );
});

test('rule order: a pending media record beats the no-click block; the no-click block beats the marker', () => {
  expectDecision(
    pageFacts({ pendingMatched: true, gesture: false, markerLeftAsDownload: true }),
    'save',
    'pending-media'
  );
  expectDecision(pageFacts({ gesture: false, markerLeftAsDownload: true }), 'block', 'no-click-page');
});

test('ACTIVATION_WINDOW_MS is five seconds', () => {
  assert.equal(ACTIVATION_WINDOW_MS, 5000);
});
