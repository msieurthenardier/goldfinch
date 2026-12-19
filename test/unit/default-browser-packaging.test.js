'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const nshRaw = fs.readFileSync(path.join(ROOT, 'build', 'installer.nsh'), 'utf8');
const nsh = nshRaw
  .split(/\r?\n/)
  .filter((l) => !/^\s*;/.test(l))
  .join('\n');

test('Linux packaging config: desktopName, protocols, syncDesktopName, appId stable', () => {
  assert.equal(pkg.desktopName, 'goldfinch.desktop');
  assert.deepEqual(pkg.build.protocols, [{ name: 'Web', schemes: ['http', 'https'] }]);
  assert.equal(pkg.build.linux.syncDesktopName, true);
  assert.equal(pkg.build.appId, 'com.goldfinch.browser');
});

test('nsis include is wired and both macros exist', () => {
  assert.equal(pkg.build.nsis.include, 'build/installer.nsh');
  assert.match(nsh, /!macro customInstall\b/);
  assert.match(nsh, /!macro customUnInstall\b/);
});

test('installer.nsh writes every registration key under SHELL_CONTEXT', () => {
  const keys = [
    'Software\\Classes\\GoldfinchHTML',
    'Software\\Classes\\GoldfinchHTML\\DefaultIcon',
    'Software\\Classes\\GoldfinchHTML\\shell\\open\\command',
    'Software\\Clients\\StartMenuInternet\\Goldfinch',
    'Software\\Clients\\StartMenuInternet\\Goldfinch\\DefaultIcon',
    'Software\\Clients\\StartMenuInternet\\Goldfinch\\shell\\open\\command',
    'Software\\Clients\\StartMenuInternet\\Goldfinch\\Capabilities',
    'Software\\Clients\\StartMenuInternet\\Goldfinch\\Capabilities\\StartMenu',
    'Software\\Clients\\StartMenuInternet\\Goldfinch\\Capabilities\\URLAssociations',
    'Software\\RegisteredApplications'
  ];
  for (const k of keys) assert.ok(nsh.includes(`SHELL_CONTEXT "${k}"`), `missing ${k}`);
  for (const v of [
    'ApplicationName',
    'ApplicationDescription',
    'ApplicationIcon',
    'FriendlyTypeName',
    'StartMenuInternet'
  ]) {
    assert.ok(nsh.includes(`"${v}"`), `missing value ${v}`);
  }
  assert.match(nsh, /URLAssociations" "http" "GoldfinchHTML"/);
  assert.match(nsh, /URLAssociations" "https" "GoldfinchHTML"/);
  assert.match(
    nsh,
    /"Software\\RegisteredApplications" "Goldfinch" "Software\\Clients\\StartMenuInternet\\Goldfinch\\Capabilities"/
  );
  assert.doesNotMatch(nsh, /URL Protocol/, 'ProgID must not set URL Protocol');
  assert.doesNotMatch(nsh, /\bHK(LM|CU)\b/, 'no hard-coded hive');
  assert.doesNotMatch(nsh, /CreateShortCut|AppUserModel/i);
});

test('APP_EXECUTABLE_FILENAME is the only exe reference and is defined by the installed template', () => {
  const exeRefs = nsh.match(/\.exe/gi) || [];
  assert.equal(exeRefs.length, 0, 'no literal .exe in the include');
  assert.ok(nsh.includes('${APP_EXECUTABLE_FILENAME}'));
  const common = fs.readFileSync(
    path.join(ROOT, 'node_modules', 'app-builder-lib', 'templates', 'nsis', 'common.nsh'),
    'utf8'
  );
  assert.match(common, /!define APP_EXECUTABLE_FILENAME\b/);
});

test('every delete is structurally inside the ${ifNot} ${isUpdated} block', () => {
  const lines = nsh.split('\n');
  let inUn = false;
  let guarded = false;
  let deletes = 0;
  for (const line of lines) {
    if (/!macro customUnInstall\b/.test(line)) inUn = true;
    else if (/!macroend/.test(line)) inUn = false;
    if (/\$\{ifNot\} \$\{isUpdated\}/.test(line)) guarded = true;
    else if (guarded && /\$\{endIf\}/.test(line)) guarded = false;
    if (/\b(DeleteRegKey|DeleteRegValue)\b/.test(line)) {
      deletes++;
      assert.ok(inUn && guarded, `unguarded delete: ${line.trim()}`);
    }
  }
  assert.equal(deletes, 5);
});

test('ms-settings registeredAppUser equals the RegisteredApplications value name (drift guard)', () => {
  const { WIN_DEFAULT_APPS_URL } = require('../../src/main/default-browser');
  const user = new URL(WIN_DEFAULT_APPS_URL).searchParams.get('registeredAppUser');
  assert.ok(user);
  assert.ok(nsh.includes(`"Software\\RegisteredApplications" "${user}" `));
});

// ---- Mission 26 F2 leg 5 (DD7): PDF — offer, never take over ----

const PDF_ASSOC = { ext: 'pdf', name: 'PDF Document', mimeType: 'application/pdf' };

test('fileAssociations: linux and mac declare the PDF entry; macOS ranks it Alternate', () => {
  assert.deepEqual(pkg.build.linux.fileAssociations, [PDF_ASSOC]);
  assert.deepEqual(pkg.build.mac.fileAssociations, [{ ...PDF_ASSOC, role: 'Viewer', rank: 'Alternate' }]);
  assert.equal(pkg.build.mac.fileAssociations[0].rank, 'Alternate', 'Default would be a claim, not an offer');
});

test('NO fileAssociations at the top level, under win, or under nsis (the NSIS association takes the .pdf default)', () => {
  assert.equal(Object.hasOwn(pkg.build, 'fileAssociations'), false);
  assert.equal(Object.hasOwn(pkg.build.win, 'fileAssociations'), false);
  assert.equal(Object.hasOwn(pkg.build.nsis, 'fileAssociations'), false);
  // dmg/deb/appImage blocks never carry one either: only linux and mac are allowed.
  const owners = Object.entries(pkg.build)
    .filter(([, v]) => v && typeof v === 'object' && Object.hasOwn(v, 'fileAssociations'))
    .map(([k]) => k)
    .sort();
  assert.deepEqual(owners, ['linux', 'mac']);
});

// Every WriteRegStr line as { key, name, value }, tolerant of quoting and a trailing backslash.
function writesOf(text) {
  const out = [];
  for (const line of text.split('\n')) {
    const m = /^\s*WriteRegStr\s+\S+\s+(["'])(.*?)\1\s+(["'])(.*?)\3\s+(?:(["'])(.*?)\5|(\S+))\s*$/.exec(line);
    if (m) out.push({ key: m[2].replace(/\\+$/, ''), name: m[4], value: m[6] ?? m[7] });
  }
  return out;
}
const writes = () => writesOf(nsh);
const pdfDefaultWrites = (all) => all.filter((w) => /^Software\\Classes\\\.pdf$/i.test(w.key) && w.name === '');

test('installer.nsh never writes the .pdf default value or a UserChoice', () => {
  const all = writes();
  assert.ok(all.length > 10, 'the write parser sees the include');
  assert.deepEqual(pdfDefaultWrites(all), []);
  assert.doesNotMatch(nsh, /UserChoice/i);
  // And the offer is really there: OpenWithProgids + Capabilities FileAssociations.
  assert.ok(all.some((w) => w.key === 'Software\\Classes\\.pdf\\OpenWithProgids' && w.name === 'GoldfinchPDF'));
  assert.ok(
    all.some(
      (w) =>
        w.key === 'Software\\Clients\\StartMenuInternet\\Goldfinch\\Capabilities\\FileAssociations' &&
        w.name === '.pdf' &&
        w.value === 'GoldfinchPDF'
    )
  );
});

test('the .pdf-default scan sees planted default writes (quoted, single-quoted, trailing backslash)', () => {
  for (const planted of [
    '  WriteRegStr SHELL_CONTEXT "Software\\Classes\\.pdf" "" "GoldfinchPDF"',
    "  WriteRegStr SHELL_CONTEXT 'Software\\Classes\\.pdf\\' '' 'GoldfinchPDF'",
    '  WriteRegStr HKCU "Software\\Classes\\.pdf" "" GoldfinchPDF'
  ]) {
    assert.equal(pdfDefaultWrites(writesOf(nsh + '\n' + planted + '\n')).length, 1, planted);
  }
});

test('GoldfinchPDF is the same ProgID across the writes, the Capabilities entry and the delete', () => {
  const progIdKeys = writes().filter((w) => /^Software\\Classes\\GoldfinchPDF(\\|$)/.test(w.key));
  assert.ok(progIdKeys.length >= 4);
  assert.match(
    nsh,
    /WriteRegStr SHELL_CONTEXT "Software\\Classes\\GoldfinchPDF\\shell\\open\\command" "" '"\$INSTDIR\\\$\{APP_EXECUTABLE_FILENAME\}" "%1"'/
  );
  const names = new Set(nsh.match(/Goldfinch[A-Za-z]*PDF|GoldfinchPDF[A-Za-z]*/g));
  assert.deepEqual([...names], ['GoldfinchPDF']);
  assert.match(nsh, /DeleteRegKey SHELL_CONTEXT "Software\\Classes\\GoldfinchPDF"/);
  assert.match(nsh, /DeleteRegValue SHELL_CONTEXT "Software\\Classes\\\.pdf\\OpenWithProgids" "GoldfinchPDF"/);
  // The Capabilities value names the ProgID the writes define.
  assert.match(nsh, /Capabilities\\FileAssociations" "\.pdf" "GoldfinchPDF"/);
});

test('the default-PDF-viewer module reuses the shared Windows Default apps URL (no second literal)', () => {
  const { WIN_DEFAULT_APPS_URL } = require('../../src/main/default-browser');
  const src = fs.readFileSync(path.join(ROOT, 'src', 'main', 'default-pdf-viewer.js'), 'utf8');
  assert.ok(src.includes("require('./default-browser')"));
  assert.doesNotMatch(src, /ms-settings:/);
  assert.ok(WIN_DEFAULT_APPS_URL.startsWith('ms-settings:'));
});
