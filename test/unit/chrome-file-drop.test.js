'use strict';

// Mission 26 Flight 2 (leg `local-pdf-drop`, DD5): the chrome's OS file-drop intake, preload half.
// The pure helper runs against fake events with an injected `getPathForFile`; the source-scan pins
// (the one literal send, the table row, no bridge method, the MIME drift guard) each run on the real
// source AND on a mutation that must flip them (`assertMutated` guards every mutation).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { maskComments } = require('../helpers/source-scan');
const { CHANNEL_CLASS } = require('../../src/main/ipc-channel-table');
const {
  TAB_DND_MIME,
  BOOKMARK_DND_MIME,
  MAX_DROP_FILES,
  isFileDrag,
  pathsOf,
  createFileDropHandlers
} = require('../../src/preload/chrome-file-drop');

const ROOT = path.join(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function fakeEvent(types, files = []) {
  return {
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
    dataTransfer: { types, files, dropEffect: 'none' }
  };
}
const fileOf = (name) => ({ name });

function harness(getPathForFile = (f) => `/docs/${f.name}`) {
  const sent = [];
  const handlers = createFileDropHandlers({ getPathForFile, send: (payload) => sent.push(payload) });
  return { handlers, sent };
}

// ---------------------------------------------------------------------------
// the type gate
// ---------------------------------------------------------------------------

test('isFileDrag: Files alone passes; everything else, including a mixed drag, does not', () => {
  assert.equal(isFileDrag(['Files']), true);
  assert.equal(isFileDrag(['text/uri-list', 'Files']), true);
  assert.equal(isFileDrag([TAB_DND_MIME]), false);
  assert.equal(isFileDrag([BOOKMARK_DND_MIME]), false);
  assert.equal(isFileDrag(['text/uri-list', 'text/plain']), false);
  assert.equal(isFileDrag(['Files', TAB_DND_MIME]), false);
  assert.equal(isFileDrag(['Files', BOOKMARK_DND_MIME]), false);
  assert.equal(isFileDrag([]), false);
  assert.equal(isFileDrag(null), false);
  assert.equal(isFileDrag(undefined), false);
  assert.equal(isFileDrag({ length: 'x' }), false);
  // a hostile `types` that throws on iteration is a non-file drag, not an exception
  const hostile = {
    length: 1,
    get 0() {
      throw new Error('x');
    }
  };
  assert.equal(isFileDrag(hostile), false);
});

test('dragover: a Files drag is cancelled and set to copy', () => {
  const { handlers } = harness();
  const e = fakeEvent(['Files']);
  handlers.onDragOver(e);
  assert.equal(e.defaultPrevented, true);
  assert.equal(e.dataTransfer.dropEffect, 'copy');
});

test('non-interference: tab, bookmark, link/text and mixed drags are left entirely alone', () => {
  for (const types of [
    [TAB_DND_MIME],
    [BOOKMARK_DND_MIME],
    ['text/uri-list', 'text/plain'],
    ['text/plain'],
    ['Files', TAB_DND_MIME],
    ['Files', BOOKMARK_DND_MIME]
  ]) {
    const { handlers, sent } = harness();
    const over = fakeEvent(types, [fileOf('a.pdf')]);
    const drop = fakeEvent(types, [fileOf('a.pdf')]);
    handlers.onDragOver(over);
    handlers.onDrop(drop);
    assert.equal(over.defaultPrevented, false, `dragover ${types}`);
    assert.equal(over.dataTransfer.dropEffect, 'none', `dropEffect ${types}`);
    assert.equal(drop.defaultPrevented, false, `drop ${types}`);
    assert.equal(sent.length, 0, `no send ${types}`);
  }
});

test('an event with no dataTransfer is ignored', () => {
  const { handlers, sent } = harness();
  assert.doesNotThrow(() => handlers.onDragOver({ preventDefault() {} }));
  assert.doesNotThrow(() => handlers.onDrop({ preventDefault() {} }));
  assert.doesNotThrow(() => handlers.onDrop(null));
  assert.equal(sent.length, 0);
});

// ---------------------------------------------------------------------------
// drop: path extraction
// ---------------------------------------------------------------------------

test('drop: cancels the default (a file: navigation), sends one { paths } payload', () => {
  const { handlers, sent } = harness();
  const e = fakeEvent(['Files'], [fileOf('a.pdf'), fileOf('b.pdf')]);
  handlers.onDrop(e);
  assert.equal(e.defaultPrevented, true);
  assert.deepEqual(sent, [{ paths: ['/docs/a.pdf', '/docs/b.pdf'] }]);
});

test('drop: only the first 20 files reach the native call', () => {
  const calls = [];
  const { handlers, sent } = harness((f) => {
    calls.push(f.name);
    return `/docs/${f.name}`;
  });
  const files = Array.from({ length: 25 }, (_, i) => fileOf(`f${i}.pdf`));
  handlers.onDrop(fakeEvent(['Files'], files));
  assert.equal(MAX_DROP_FILES, 20);
  assert.equal(calls.length, 20, 'capped BEFORE any native call');
  assert.equal(sent[0].paths.length, 20);
});

test('drop: one getPathForFile throw among three skips that file only', () => {
  const { handlers, sent } = harness((f) => {
    if (f.name === 'b.pdf') throw new Error('boom');
    return `/docs/${f.name}`;
  });
  handlers.onDrop(fakeEvent(['Files'], [fileOf('a.pdf'), fileOf('b.pdf'), fileOf('c.pdf')]));
  assert.deepEqual(sent, [{ paths: ['/docs/a.pdf', '/docs/c.pdf'] }]);
});

test('drop: empty, non-string and script-built (path-less) results are dropped; nothing remaining sends nothing', () => {
  const results = ['', null, 42, undefined, {}, ['/x.pdf']];
  let i = 0;
  const { handlers, sent } = harness(() => results[i++]);
  const e = fakeEvent(
    ['Files'],
    results.map((_, n) => fileOf(`f${n}`))
  );
  handlers.onDrop(e);
  assert.equal(e.defaultPrevented, true, 'still cancelled so the chrome cannot navigate');
  assert.equal(sent.length, 0);
});

test('drop: a files list that throws is survived', () => {
  const { handlers, sent } = harness();
  const e = fakeEvent(['Files']);
  Object.defineProperty(e.dataTransfer, 'files', {
    get() {
      throw new Error('x');
    }
  });
  assert.doesNotThrow(() => handlers.onDrop(e));
  assert.equal(sent.length, 0);
  assert.deepEqual(
    pathsOf({ length: 1, 0: fileOf('a') }, () => '/a.pdf'),
    ['/a.pdf'],
    'array-likes work'
  );
});

// ---------------------------------------------------------------------------
// source-scan pins (each with a flipping mutation)
// ---------------------------------------------------------------------------

function assertMutated(before, after, what) {
  assert.notEqual(after, before, `the ${what} mutation did not apply - the .replace() target is stale`);
}

const SEND_LITERAL_RE = /ipcRenderer\s*\.\s*send\(\s*'([^']+)'\s*,\s*payload\s*\)/g;

/** The chrome preload's drop send: exactly one literal-channel send inside the drop block. */
function dropSendChannels(preload) {
  const masked = maskComments(preload);
  const block = /createFileDropHandlers\(\{[\s\S]*?\}\);/.exec(masked);
  if (!block) return [];
  return [...block[0].matchAll(SEND_LITERAL_RE)].map((m) => m[1]);
}

test('the chrome preload sends the drop on ONE string literal equal to a chrome-class table row', () => {
  const preload = read('src/preload/chrome-preload.js');
  const channels = dropSendChannels(preload);
  assert.equal(channels.length, 1);
  assert.equal(CHANNEL_CLASS[channels[0]], 'chrome');
  // mutation: a computed channel flips it
  const mutated = preload.replace(/ipcRenderer\.send\('chrome-drop-files'/, 'ipcRenderer.send(CHANNEL');
  assertMutated(preload, mutated, 'literal send');
  assert.equal(dropSendChannels(mutated).length, 0);
  // mutation: a channel name that is not a table row
  const renamed = preload.replace(/'chrome-drop-files'/, "'chrome-drop-filez'");
  assertMutated(preload, renamed, 'renamed channel');
  assert.notEqual(CHANNEL_CLASS[dropSendChannels(renamed)[0]], 'chrome');
});

test('the chrome preload registers exactly the dragover and drop document listeners', () => {
  const masked = maskComments(read('src/preload/chrome-preload.js'));
  const events = [...masked.matchAll(/document\s*\.\s*addEventListener\(\s*'(\w+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual(events, ['dragover', 'drop']);
});

const BRIDGE_LEAK_RE = /webUtils|getPathForFile|chrome-drop-files|chrome-file-drop|DropFiles/;

function bridgeBody(preload) {
  const masked = maskComments(preload);
  const start = masked.indexOf("exposeInMainWorld('goldfinch'");
  return start === -1 ? '' : masked.slice(start);
}

test('the contextBridge object carries no path, File, webUtils or drop method', () => {
  const preload = read('src/preload/chrome-preload.js');
  const body = bridgeBody(preload);
  assert.ok(body.length > 1000, 'the bridge body was found');
  assert.equal(BRIDGE_LEAK_RE.test(body), false);
  // mutation: a bridge method naming the channel flips it
  const mutated = preload.replace(
    '  platform: process.platform,\n',
    "  platform: process.platform,\n  dropFiles: (p) => ipcRenderer.send('chrome-drop-files', p),\n"
  );
  assertMutated(preload, mutated, 'bridge leak');
  assert.equal(BRIDGE_LEAK_RE.test(bridgeBody(mutated)), true);
});

/** Drift guard: the helper's two MIME literals equal the controllers' own constants. */
function mimeDrift({ tab, bookmark }) {
  const tabMime = /const\s+TAB_DND_MIME\s*=\s*'([^']+)'/.exec(tab);
  const bookmarkMime = /export\s+const\s+BOOKMARK_DND_MIME\s*=\s*'([^']+)'/.exec(bookmark);
  return Boolean(tabMime && bookmarkMime && tabMime[1] === TAB_DND_MIME && bookmarkMime[1] === BOOKMARK_DND_MIME);
}

test('drift guard: the helper MIME literals equal the tab and bookmark controllers constants', () => {
  const sources = {
    tab: read('src/renderer/chrome/tab-controller.js'),
    bookmark: read('src/shared/bookmark-drag.js')
  };
  assert.equal(mimeDrift(sources), true);
  const tabMutated = sources.tab.replace(
    /(const\s+TAB_DND_MIME\s*=\s*')application\/x-goldfinch-tab'/,
    "$1application/x-goldfinch-tabz'"
  );
  assertMutated(sources.tab, tabMutated, 'tab mime');
  assert.equal(mimeDrift({ ...sources, tab: tabMutated }), false);
  const bmMutated = sources.bookmark.replace(
    /(export\s+const\s+BOOKMARK_DND_MIME\s*=\s*')application\/x-goldfinch-bookmark'/,
    "$1application/x-goldfinch-bookmarkz'"
  );
  assertMutated(sources.bookmark, bmMutated, 'bookmark mime');
  assert.equal(mimeDrift({ ...sources, bookmark: bmMutated }), false);
});

test('main registers the drop channel in app-lifecycle.js under the chrome class', () => {
  const main = read('src/main/app-lifecycle.js');
  assert.match(main, /gate\.chrome\.on\(\s*'chrome-drop-files'/);
  assert.equal(CHANNEL_CLASS['chrome-drop-files'], 'chrome');
});
