'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync, execFileSync } = require('node:child_process');
const {
  filterLaunchFiles,
  extractLaunchFiles,
  admitLaunchFile,
  displayNameOf,
  MAX_LAUNCH_FILES
} = require('../../src/main/launch-files');

const posix = { platform: 'linux', path };
const win = { platform: 'win32', path };
const mac = { platform: 'darwin', path };

test('admits absolute paths for THIS platform and keeps every name byte-for-byte (no trimming)', () => {
  assert.deepEqual(filterLaunchFiles(['/docs/a.pdf', '/docs/with space.pdf', '/docs/trailing .pdf '], posix), [
    '/docs/a.pdf',
    '/docs/with space.pdf',
    '/docs/trailing .pdf '
  ]);
  assert.deepEqual(filterLaunchFiles(['/Users/x/a.pdf'], mac), ['/Users/x/a.pdf']);
  assert.deepEqual(filterLaunchFiles(['C:\\docs\\a.pdf', 'd:/docs/b.pdf'], win), ['C:\\docs\\a.pdf', 'd:/docs/b.pdf']);
});

test('refuses flags, relative paths, "." and a drive path on a platform with no drives', () => {
  const bad = [
    '.',
    '..',
    '-x',
    '--flag',
    '--ozone-platform=wayland',
    'a.pdf',
    './a.pdf',
    '../a.pdf',
    'docs/a.pdf',
    'C:\\x\\a.pdf',
    ''
  ];
  assert.deepEqual(filterLaunchFiles(bad, posix), []);
  assert.deepEqual(filterLaunchFiles(['C:\\x\\a.pdf', 'D:/x/a.pdf'], mac), []);
  // a rooted path with no drive is not a Windows drive path either
  assert.deepEqual(filterLaunchFiles(['/docs/a.pdf', '\\docs\\a.pdf', 'docs\\a.pdf'], win), []);
});

test('refuses UNC paths and file:// URLs naming another host, before any filesystem call', () => {
  const unc = ['\\\\host\\share\\a.pdf', '//host/share/a.pdf', '\\\\?\\C:\\a.pdf', '\\\\.\\pipe\\x'];
  assert.deepEqual(filterLaunchFiles(unc, win), []);
  assert.deepEqual(filterLaunchFiles(['file://host/share/a.pdf', 'file://evil.example/a.pdf'], posix), []);
  assert.deepEqual(filterLaunchFiles(['file://host/share/a.pdf', 'file://192.168.1.2/a.pdf'], win), []);
  // `//host/x` on POSIX is just an absolute path with a doubled slash, never a network address
  assert.deepEqual(filterLaunchFiles(['//host/share/a.pdf'], posix), ['//host/share/a.pdf']);
});

test('refuses NUL and every control character, raw or percent-decoded', () => {
  for (const c of ['\u0000', '\n', '\r', '\t', '\u001b', '\u007f', '\u0085']) {
    assert.deepEqual(filterLaunchFiles([`/docs/a${c}b.pdf`], posix), [], JSON.stringify(c));
  }
  assert.deepEqual(filterLaunchFiles(['file:///docs/a%00b.pdf', 'file:///docs/a%0Ab.pdf'], posix), []);
  assert.deepEqual(filterLaunchFiles(['file:///docs/a%2Fb.pdf'], posix), [], 'an encoded slash is refused');
});

test('file: URLs with an empty or localhost host are converted and percent-decoded', () => {
  assert.deepEqual(
    filterLaunchFiles(
      [
        'file:///docs/a%20b.pdf',
        'file://localhost/docs/c.pdf',
        'FILE:///docs/d.pdf',
        'file:///docs/na%C3%AFve-%C3%BC.pdf'
      ],
      posix
    ),
    ['/docs/a b.pdf', '/docs/c.pdf', '/docs/d.pdf', '/docs/naïve-ü.pdf']
  );
  assert.deepEqual(filterLaunchFiles(['file:///C:/docs/a%20b.pdf', 'file://localhost/C:/x.pdf'], win), [
    'C:\\docs\\a b.pdf',
    'C:\\x.pdf'
  ]);
  assert.deepEqual(filterLaunchFiles(['file:///docs/a.pdf'], win), [], 'no drive on Windows');
  // `file://` alone is the root: it passes the filter and dies at admission (no .pdf name).
  assert.equal(admitLaunchFile('/', { fs, path, platform: 'linux' }), null);
});

test('caps at 20 and does not de-duplicate; non-arrays and non-strings are ignored', () => {
  const many = Array.from({ length: 30 }, () => '/docs/a.pdf');
  assert.equal(MAX_LAUNCH_FILES, 20);
  assert.equal(filterLaunchFiles(many, posix).length, 20);
  assert.deepEqual(filterLaunchFiles('/docs/a.pdf', posix), []);
  assert.deepEqual(
    filterLaunchFiles([['/docs/a.pdf'], { toString: () => '/docs/a.pdf' }, 5, null, undefined], posix),
    []
  );
});

test('extractLaunchFiles ignores argv[0] and drops the dev argv’s switches and "."', () => {
  const argv = [
    '/usr/lib/electron',
    '--ozone-platform=wayland',
    '--allow-file-access-from-files',
    '--secure-schemes=goldfinch',
    '.',
    '/docs/a.pdf',
    'https://example.com/x.pdf'
  ];
  assert.deepEqual(extractLaunchFiles(argv, posix), ['/docs/a.pdf']);
  assert.deepEqual(extractLaunchFiles('nope', posix), []);
  assert.deepEqual(extractLaunchFiles(['/docs/exe.pdf'], posix), [], 'argv[0] is the executable');
});

// ---- admission, against Leg 1's fixture generator ----

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-launch-files-'));
const gen = spawnSync(
  process.execPath,
  [path.join(__dirname, '..', '..', 'tests', 'behavior', 'fixtures', 'local-pdf', 'make-fixtures.mjs'), dir],
  { encoding: 'utf8' }
);
assert.equal(gen.status, 0, gen.stderr);
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
const admit = (name) => admitLaunchFile(path.join(dir, name), { fs, path, platform: process.platform });

test('admits a regular file with a case-insensitive .pdf extension', () => {
  const a = admit('real.pdf');
  assert.equal(a.fileName, 'real.pdf');
  assert.equal(a.path, fs.realpathSync(path.join(dir, 'real.pdf')));
  assert.equal(a.displayPath, path.join(dir, 'real.pdf'));
  assert.equal(admit('UPPER.PDF').fileName, 'UPPER.PDF');
  assert.equal(admit('with space.pdf').fileName, 'with space.pdf');
  assert.equal(admit('naïve-ü.pdf').fileName, 'naïve-ü.pdf');
});

test('refuses a directory, a non-.pdf name, a missing file and a FIFO', () => {
  execFileSync('mkfifo', [path.join(dir, 'pipe.pdf')]);
  assert.equal(admit('folder.pdf'), null);
  assert.equal(admit('report.txt'), null);
  assert.equal(admit('missing.pdf'), null);
  assert.equal(admit('pipe.pdf'), null);
});

test('DD12 probe 6: a symlink to a regular PDF is admitted and served from its resolved target; a dangling one is refused', () => {
  const link = admit('link.pdf');
  assert.equal(link.fileName, 'link.pdf', 'the name as given');
  assert.equal(link.path, fs.realpathSync(path.join(dir, 'real.pdf')), 'the resolved target');
  assert.equal(link.displayPath, path.join(dir, 'link.pdf'), 'the path as given');
  assert.equal(admit('dangling.pdf'), null);
});

test('a .pdf-named text file and a zero-byte .pdf are REFUSED at intake (the magic check)', () => {
  assert.equal(admit('fake.pdf'), null);
  fs.writeFileSync(path.join(dir, 'empty.pdf'), '');
  assert.equal(admit('empty.pdf'), null);
  fs.writeFileSync(path.join(dir, 'short.pdf'), '%PDF');
  assert.equal(admit('short.pdf'), null, 'four bytes is not the five-byte magic');
  fs.writeFileSync(path.join(dir, 'lead.pdf'), ' %PDF-1.4');
  assert.equal(admit('lead.pdf'), null, 'the magic is at offset 0');
});

test('a read error refuses, and the descriptor is closed on every path', () => {
  const closed = [];
  const base = {
    statSync: () => ({ isFile: () => true }),
    realpathSync: (p) => p,
    constants: fs.constants,
    closeSync: (fd) => closed.push(fd)
  };
  const okFs = { ...base, openSync: () => 41, readSync: (fd, buf) => buf.write('%PDF-') };
  assert.notEqual(admitLaunchFile('/docs/a.pdf', { fs: okFs, path, platform: 'linux' }), null);
  const badRead = {
    ...base,
    openSync: () => 42,
    readSync: () => {
      throw new Error('EIO');
    }
  };
  assert.equal(admitLaunchFile('/docs/a.pdf', { fs: badRead, path, platform: 'linux' }), null);
  const badOpen = {
    ...base,
    openSync: () => {
      throw new Error('EACCES');
    }
  };
  assert.equal(admitLaunchFile('/docs/a.pdf', { fs: badOpen, path, platform: 'linux' }), null);
  assert.deepEqual(closed, [41, 42]);
});

test('a FIFO swapped in AFTER the isFile check cannot hang intake (opened non-blocking)', () => {
  const fifo = path.join(dir, 'swapped.pdf');
  execFileSync('mkfifo', [fifo]);
  // `statSync` is made to report a regular file, as if the swap happened between the stat and the open.
  const racy = { ...fs, statSync: () => ({ isFile: () => true }), realpathSync: (p) => p, constants: fs.constants };
  // A blocking open of a FIFO with no writer would never return; the test runner's timeout is the proof.
  assert.equal(admitLaunchFile(fifo, { fs: racy, path, platform: 'linux' }), null);
  // Pin that the open really asks for O_NONBLOCK.
  let flags = null;
  const spy = {
    statSync: () => ({ isFile: () => true }),
    realpathSync: (p) => p,
    constants: fs.constants,
    openSync: (p, f) => {
      flags = f;
      throw new Error('stop');
    },
    readSync: () => 0,
    closeSync: () => {}
  };
  admitLaunchFile('/docs/a.pdf', { fs: spy, path, platform: 'linux' });
  assert.ok((flags & fs.constants.O_NONBLOCK) !== 0);
});

test('admission never throws and refuses non-strings', () => {
  for (const bad of [undefined, null, 5, ['/a.pdf'], {}, '']) {
    assert.equal(admitLaunchFile(bad, { fs, path, platform: 'linux' }), null);
  }
  const boom = {
    statSync: () => {
      throw new Error('x');
    },
    realpathSync: () => ''
  };
  assert.equal(admitLaunchFile('/docs/a.pdf', { fs: boom, path, platform: 'linux' }), null);
});

test('display strings are cleaned and capped; the real path is untouched', () => {
  const nasty = path.join(dir, 'a\u202eb\u200bc.pdf');
  fs.copyFileSync(path.join(dir, 'real.pdf'), nasty);
  const a = admitLaunchFile(nasty, { fs, path, platform: 'linux' });
  assert.equal(a.displayPath, path.join(dir, 'abc.pdf'));
  assert.ok(a.path.endsWith('a\u202eb\u200bc.pdf'), 'the real path still carries the characters');
  assert.equal(displayNameOf('x'.repeat(1000)).length, 255);
  assert.equal(displayNameOf('a\u202eb.pdf'), 'ab.pdf');
  const long = path.join(dir, `${'n'.repeat(200)}.pdf`);
  fs.copyFileSync(path.join(dir, 'real.pdf'), long);
  assert.ok(admitLaunchFile(long, { fs, path, platform: 'linux' }).displayPath.length <= 8192);
});
