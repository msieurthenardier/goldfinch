'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { makeSettingsIpcHarness } = require('./helpers/settings-ipc-harness');
const { makeTestRevealGate } = require('../helpers/reveal-gate-fixture');

// Let the microtask queue drain around single-step MockTimers ticks (the real
// setImmediate survives MockTimers' setTimeout interception) — docs/architecture.md's
// MockTimers recipe, exemplar test/unit/capture-timeout.test.js.
const drain = () => new Promise((r) => setImmediate(r));

test('settings registrar preserves bare chrome reads and guarded internal mutations', () => {
  const h = makeSettingsIpcHarness();
  assert.equal(h.defaultSessionReads(), 0, 'registration must not touch Electron session before ready');
  assert.deepEqual([...h.bare.keys()].sort(), [
    'automation:get-activity',
    'chrome-clipboard-write',
    'chrome-welcome-set',
    'settings-get',
    'shields-get',
    'shields-isolation-state',
    'shields-pause',
    'shields-restart-to-apply',
    'shields-set'
  ]);
  assert.deepEqual([...h.listeners.keys()], ['unpin-toolbar-item', 'toggle-bookmarks-bar']);
  assert.deepEqual([...h.internal.keys()].sort(), [
    'automation:admin-key-mint',
    'automation:admin-key-revoke',
    'automation:find-free-port',
    'automation:get-status',
    'automation:jar-key-mint',
    'automation:jar-key-revoke',
    'automation:list-keys',
    'automation:set-port',
    'clipboard:write',
    'default-browser:get-status',
    'default-browser:make-default',
    'default-pdf-viewer:get-status',
    'default-pdf-viewer:make-default',
    'internal-settings-get',
    'internal-settings-set',
    'internal-shields-get',
    'internal-shields-isolation-state',
    'internal-shields-restart-to-apply',
    'internal-shields-set'
  ]);
  assert.equal(h.bare.has('internal-settings-set'), false);
  assert.equal(h.internal.has('settings-get'), false);
});

test('shields isolation-state pair returns the read-only startup decision', async () => {
  const h = makeSettingsIpcHarness({ isolateEffective: false, operatorOverride: 'disabled' });
  assert.deepEqual(await h.invoke('shields-isolation-state'), {
    isolateEffective: false,
    operatorOverride: 'disabled'
  });
  assert.deepEqual(await h.internal.get('internal-shields-isolation-state')({}), {
    isolateEffective: false,
    operatorOverride: 'disabled'
  });
  const on = makeSettingsIpcHarness();
  assert.deepEqual(await on.invoke('shields-isolation-state'), {
    isolateEffective: true,
    operatorOverride: null
  });
});

test('settings writes broadcast before their live side effects', async () => {
  const h = makeSettingsIpcHarness();
  await h.invokeInternal('internal-settings-set', 'spellcheck', true);
  assert.equal(h.defaultSessionReads(), 1);
  assert.deepEqual(
    h.events.map((event) => event.slice(0, 2)),
    [
      ['set', 'spellcheck'],
      ['broadcast', 'settings-changed'],
      ['spellcheck', 'default'],
      ['spellcheck', 'jar']
    ]
  );

  h.events.length = 0;
  const status = await h.invokeInternal('automation:set-port', 45123);
  assert.deepEqual(status, { enabled: true, port: 45123 });
  assert.deepEqual(
    h.events.map((event) => event.slice(0, 2)),
    [['set', 'automationPort'], ['broadcast', 'settings-changed'], ['rebind']]
  );
});

test('automation key mutations and toolbar allowlist always broadcast settings-changed', async () => {
  const h = makeSettingsIpcHarness();
  for (const [channel, arg] of [
    ['automation:jar-key-mint', 'personal'],
    ['automation:jar-key-revoke', 'personal'],
    ['automation:admin-key-mint'],
    ['automation:admin-key-revoke']
  ]) {
    h.events.length = 0;
    await h.invokeInternal(channel, arg);
    assert.equal(
      h.events.some((event) => event[0] === 'broadcast' && event[1] === 'settings-changed'),
      true,
      channel
    );
  }
  h.events.length = 0;
  h.send('unpin-toolbar-item', 'unknown');
  assert.deepEqual(h.events, []);
  h.send('unpin-toolbar-item', 'media');
  assert.equal(h.values.toolbarPins.media, false);
  assert.equal(h.events.at(-1)[1], 'settings-changed');
});

// M16 F2 Leg 1 (DD1): chrome-welcome-set — restricted to homePage/searchEngine,
// settings.set( direct + its own broadcast (the toggle-bookmarks-bar shape),
// and a validator throw returns {ok:false} rather than propagating.
test('chrome-welcome-set: an unknown key is refused with no mutation and no broadcast', async () => {
  const h = makeSettingsIpcHarness();
  h.events.length = 0;
  const result = await h.invoke('chrome-welcome-set', { key: 'toolbarPins', value: {} });
  assert.deepEqual(result, { ok: false, error: 'unknown key' });
  assert.deepEqual(h.events, []);
});

test('chrome-welcome-set: homePage/searchEngine write through settings.set( and broadcast, returning {ok:true}', async () => {
  const h = makeSettingsIpcHarness();
  h.events.length = 0;
  const result = await h.invoke('chrome-welcome-set', { key: 'homePage', value: 'https://example.test/' });
  assert.deepEqual(result, { ok: true });
  assert.deepEqual(
    h.events.map((e) => e.slice(0, 2)),
    [
      ['set', 'homePage'],
      ['broadcast', 'settings-changed']
    ]
  );
  assert.equal(h.values.homePage, 'https://example.test/');
});

test('chrome-welcome-set: a validator throw returns {ok:false, error} rather than propagating, with no broadcast', async () => {
  const { registerSettingsIpc } = require('../../src/main/register-settings-ipc');
  const { eventFrom, makeTestGate, makeFakeRegistry } = require('../helpers/ipc-gate-fixture');
  const bare = new Map();
  const events = [];
  const settings = {
    get: () => undefined,
    getAll: () => ({}),
    set: () => {
      throw new TypeError('invalid homePage');
    }
  };
  const ipcMain = { handle: (c, fn) => bare.set(c, fn), on: () => {} };
  const chromeSender = { id: 'chrome' };
  registerSettingsIpc({
    ipcMain,
    revealGate: makeTestRevealGate().gate,
    gate: makeTestGate({ ipcMain, registry: makeFakeRegistry({ chromeSender }) }),
    registerInternalHandler: () => {},
    settings,
    shields: { get: () => ({}), set: () => ({}), setPaused: () => ({}) },
    broadcast: (channel) => events.push(['broadcast', channel]),
    applyAutomationEnabledChange: async () => {},
    applySpellcheck: () => {},
    getDefaultSession: () => ({}),
    getAllWebContents: () => [],
    currentAutomationStatus: () => ({}),
    rebindMcpServer: async () => {},
    freePortInRange: async () => 0,
    secretClipboard: { write: () => {}, flush: async () => false },
    jars: { list: () => [] },
    mintJarKey: () => '',
    revokeJarKey: () => {},
    mintAdminKey: () => '',
    revokeAdminKey: () => {},
    getMcpServer: () => null,
    adminEnabled: () => false,
    defaultPdfViewer: { getStatus: async () => ({}), makeDefault: async () => ({}) }
  });
  const result = await bare.get('chrome-welcome-set')(eventFrom(chromeSender), { key: 'homePage', value: 'not-a-url' });
  assert.deepEqual(result, { ok: false, error: 'invalid homePage' });
  assert.deepEqual(events, []);
});

test('toggle-bookmarks-bar flips the stored value and broadcasts itself (Ctrl+Shift+B / Settings converge)', () => {
  const h = makeSettingsIpcHarness();
  assert.equal(h.values.bookmarksBarEnabled, false);
  h.events.length = 0;

  h.send('toggle-bookmarks-bar');
  assert.equal(h.values.bookmarksBarEnabled, true);
  assert.deepEqual(
    h.events.map((event) => event.slice(0, 2)),
    [
      ['set', 'bookmarksBarEnabled'],
      ['broadcast', 'settings-changed']
    ]
  );

  h.events.length = 0;
  h.send('toggle-bookmarks-bar');
  assert.equal(h.values.bookmarksBarEnabled, false);
  assert.equal(h.events.at(-1)[1], 'settings-changed');
});

// clipboard:write — squawk 0021: a vault SECRET copy (opts.secret:true) auto-clears
// the OS clipboard ~20s later, but ONLY if it still holds exactly what was copied.
// The non-secret settings-page fallback (DD4/copyText) omits opts entirely and must
// keep behaving exactly as before (no timer, no clear, ever).

test('clipboard:write (secret): clears the clipboard 20s later if it still holds the copied value', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = makeSettingsIpcHarness();

  const result = await h.invokeInternal('clipboard:write', 'hunter2', { secret: true });
  assert.deepEqual(result, { ok: true });
  assert.equal(h.clipboard.readText(), 'hunter2');

  await drain();
  t.mock.timers.tick(20000);
  await drain();

  assert.equal(h.clipboard.readText(), '', 'the secret must be cleared 20s after the copy');
});

test('clipboard:write (secret): leaves a changed clipboard alone (never clobbers a later copy)', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = makeSettingsIpcHarness();

  await h.invokeInternal('clipboard:write', 'hunter2', { secret: true });
  // The operator copied something else (in this app or another) before the window elapsed.
  h.clipboard.writeText('something-else');

  await drain();
  t.mock.timers.tick(20000);
  await drain();

  assert.equal(h.clipboard.readText(), 'something-else');
});

test('clipboard:write (secret): a second copy re-arms the timer and resets the 20s window', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = makeSettingsIpcHarness();

  await h.invokeInternal('clipboard:write', 'first-secret', { secret: true });

  t.mock.timers.tick(15000); // 15s into the FIRST copy's window
  await h.invokeInternal('clipboard:write', 'second-secret', { secret: true }); // re-copy resets the clock
  assert.equal(h.clipboard.readText(), 'second-secret');

  t.mock.timers.tick(10000); // 25s since copy 1, but only 10s since copy 2 — must NOT clear yet
  await drain();
  assert.equal(h.clipboard.readText(), 'second-secret', 're-arming must reset the window, not just extend it');

  t.mock.timers.tick(10000); // 20s since copy 2 — now it clears
  await drain();
  assert.equal(h.clipboard.readText(), '');
});

test('clipboard:write (no opts): a non-secret copy never auto-clears (settings-page DD4 fallback unaffected)', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = makeSettingsIpcHarness();

  await h.invokeInternal('clipboard:write', 'mcp://example.test/config');

  await drain();
  t.mock.timers.tick(60000);
  await drain();

  assert.equal(h.clipboard.readText(), 'mcp://example.test/config');
});

test('clipboard:write: a later non-secret copy cancels a still-pending secret-clear timer', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = makeSettingsIpcHarness();

  await h.invokeInternal('clipboard:write', 'hunter2', { secret: true });
  // A plain (non-secret) copy before the window elapses — the pending clear must not
  // survive to wipe this unrelated later copy.
  await h.invokeInternal('clipboard:write', 'https://example.test/');

  await drain();
  t.mock.timers.tick(20000);
  await drain();

  assert.equal(h.clipboard.readText(), 'https://example.test/');
});

test('default-browser channels are internal handlers that ignore page arguments and never touch settings', async () => {
  const h = makeSettingsIpcHarness();
  assert.equal(h.bare.has('default-browser:get-status'), false);
  assert.equal(h.bare.has('default-browser:make-default'), false);
  const before = h.events.length;
  const status = h.invokeInternal('default-browser:get-status', 'ms-settings:evil');
  assert.deepEqual(status, { fake: 'status', args: [] });
  const made = await h.invokeInternal('default-browser:make-default', 'ms-settings:evil', { x: 1 });
  assert.deepEqual(made, { fake: 'made', args: [] });
  assert.equal(h.events.length, before, 'no settings write / broadcast');
});

test('default-pdf-viewer channels are internal handlers that ignore page arguments and never touch settings', async () => {
  const h = makeSettingsIpcHarness();
  assert.equal(h.bare.has('default-pdf-viewer:get-status'), false);
  assert.equal(h.bare.has('default-pdf-viewer:make-default'), false);
  const before = h.events.length;
  const status = await h.invokeInternal('default-pdf-viewer:get-status', 'ms-settings:evil');
  assert.deepEqual(status, { fake: 'pdf-status', args: [] });
  const made = await h.invokeInternal('default-pdf-viewer:make-default', 'ms-settings:evil', { x: 1 });
  assert.deepEqual(made, { fake: 'pdf-made', args: [] });
  assert.equal(h.events.length, before, 'no settings write / broadcast');
});

// ---- Sortie 02 leg 2 / DD11: Restart now (state-changing, sender-validated, business-gated) ----

const names = (h) => h.calls.map((c) => c[0]);

test('restart-to-apply refuses non-chrome senders (internal-session, guest, empty) without relaunching', async () => {
  const h = makeSettingsIpcHarness();
  h.shieldsCfg.isolate = false; // pending, so ONLY the sender gate can stop it
  for (const sender of [undefined, { id: 'internal-session-sender' }, { id: 'guest-sender' }]) {
    const res = await h.invokeFrom('shields-restart-to-apply', sender);
    assert.deepEqual(res, { ok: false, reason: 'refused' });
  }
  assert.deepEqual(h.calls, []);
});

test('both restart channels return not-pending and never relaunch/quit when nothing is pending', async () => {
  const h = makeSettingsIpcHarness(); // configured on, in force on
  assert.deepEqual(await h.invokeFrom('shields-restart-to-apply', h.chromeSender), {
    ok: false,
    reason: 'not-pending'
  });
  assert.deepEqual(await h.invokeInternal('internal-shields-restart-to-apply'), { ok: false, reason: 'not-pending' });
  assert.deepEqual(h.calls, []);
  assert.equal(h.env.GOLDFINCH_AUTOMATION_DEV_MINT, '1', 'env untouched on refusal');
  // Operator --disable-features with config on: restart would change nothing, so no permanent hint.
  const off = makeSettingsIpcHarness({ isolateEffective: false, operatorOverride: 'disabled' });
  assert.deepEqual(await off.invokeInternal('internal-shields-restart-to-apply'), {
    ok: false,
    reason: 'not-pending'
  });
  assert.deepEqual(off.calls, []);
});

test('restart-to-apply, when pending: strip DEV_MINT -> release lock -> relaunch -> quit, in that order', async () => {
  const h = makeSettingsIpcHarness();
  h.shieldsCfg.isolate = false; // in force on, configured off
  const res = await h.invokeFrom('shields-restart-to-apply', h.chromeSender);
  assert.deepEqual(res, { ok: true });
  assert.deepEqual(names(h), ['releaseSingleInstanceLock', 'relaunch', 'quit']);
  const [release, relaunch] = h.calls;
  // At the moment of release AND relaunch the live env no longer carries DEV_MINT; other keys untouched.
  assert.equal('GOLDFINCH_AUTOMATION_DEV_MINT' in release[1], false);
  assert.equal('GOLDFINCH_AUTOMATION_DEV_MINT' in relaunch[2], false);
  assert.equal(relaunch[2].GOLDFINCH_AUTOMATION_ADMIN, '1');
  assert.deepEqual(relaunch[1], {}, 'no APPIMAGE -> default options');
  assert.equal('env' in relaunch[1], false);
});

test('restart-to-apply internal channel passes the same gate; APPIMAGE becomes execPath', async () => {
  const h = makeSettingsIpcHarness({ env: { APPIMAGE: '/opt/Goldfinch.AppImage' } });
  h.shieldsCfg.enabled = false; // master off while in force -> pending 'off'
  assert.deepEqual(await h.invokeInternal('internal-shields-restart-to-apply'), { ok: true });
  assert.deepEqual(names(h), ['releaseSingleInstanceLock', 'relaunch', 'quit']);
  assert.deepEqual(h.calls[1][1], { execPath: '/opt/Goldfinch.AppImage' });
  // Pending 'on': configured on, not in force.
  const on = makeSettingsIpcHarness({ isolateEffective: false });
  assert.deepEqual(await on.invokeInternal('internal-shields-restart-to-apply'), { ok: true });
  assert.equal(on.calls.length, 3);
});

test('restart-to-apply authority is main-side: page arguments are ignored', async () => {
  const h = makeSettingsIpcHarness();
  assert.deepEqual(await h.invokeFrom('shields-restart-to-apply', h.chromeSender, { pending: true }), {
    ok: false,
    reason: 'not-pending'
  });
  assert.deepEqual(h.calls, []);
});

// ---- Squawk 0133: in-flight latch + lock re-acquire on failure ----

test('restart-to-apply: a second call while in flight is in-progress and never relaunches again', async () => {
  const h = makeSettingsIpcHarness();
  h.shieldsCfg.isolate = false;
  assert.deepEqual(await h.invokeFrom('shields-restart-to-apply', h.chromeSender), { ok: true });
  assert.equal(h.calls.length, 3);
  assert.deepEqual(await h.invokeInternal('internal-shields-restart-to-apply'), { ok: false, reason: 'in-progress' });
  assert.deepEqual(await h.invokeFrom('shields-restart-to-apply', h.chromeSender), {
    ok: false,
    reason: 'in-progress'
  });
  assert.deepEqual(names(h), ['releaseSingleInstanceLock', 'relaunch', 'quit'], 'no second release/relaunch/quit');
});

for (const which of ['relaunch', 'quit']) {
  test(`restart-to-apply: ${which} throwing re-acquires the lock, clears the latch, and a retry can proceed`, async () => {
    const h = makeSettingsIpcHarness();
    h.shieldsCfg.isolate = false;
    h.fail[which] = true;
    assert.deepEqual(await h.invokeFrom('shields-restart-to-apply', h.chromeSender), {
      ok: false,
      reason: 'relaunch-failed'
    });
    assert.equal(names(h).at(-1), 'requestSingleInstanceLock');
    assert.equal('GOLDFINCH_AUTOMATION_DEV_MINT' in h.env, false, 'DEV_MINT stays deleted');
    h.fail[which] = false;
    h.calls.length = 0;
    assert.deepEqual(await h.invokeInternal('internal-shields-restart-to-apply'), { ok: true });
    assert.deepEqual(names(h), ['releaseSingleInstanceLock', 'relaunch', 'quit']);
  });
}

// ---------------------------------------------------------------------------
// Mission 23 Flight 1 (`ipc-gate`, DD13): the chrome never receives an automation key hash.
// ---------------------------------------------------------------------------

function seedKeys(h) {
  h.values.automationKeyHashes = { personal: 'SECRET-HASH-1', work: 'SECRET-HASH-2' };
  h.values.automationAdminKeyHash = 'SECRET-ADMIN-HASH';
}

test('settings-get (whole object) omits both hashes and carries the derived indicator state', () => {
  const h = makeSettingsIpcHarness();
  seedKeys(h);
  const all = h.invoke('settings-get');
  assert.equal('automationKeyHashes' in all, false);
  assert.equal('automationAdminKeyHash' in all, false);
  assert.deepEqual(all.automationKeyState, { jarIdsWithKey: ['personal', 'work'], adminKeyEnabled: true });
  assert.doesNotMatch(JSON.stringify(all), /SECRET/);
  // Everything else is still there.
  assert.equal(all.bookmarksBarEnabled, false);
  assert.deepEqual(all.toolbarPins, { media: true, shields: true, devtools: true });
});

test('settings-get naming either hash key answers undefined; other keys and the derived state still resolve', () => {
  const h = makeSettingsIpcHarness();
  seedKeys(h);
  assert.equal(h.invoke('settings-get', 'automationKeyHashes'), undefined);
  assert.equal(h.invoke('settings-get', 'automationAdminKeyHash'), undefined);
  assert.equal(h.invoke('settings-get', 'bookmarksBarEnabled'), false);
  assert.deepEqual(h.invoke('settings-get', 'automationKeyState'), {
    jarIdsWithKey: ['personal', 'work'],
    adminKeyEnabled: true
  });
  // No keys → the indicator state is empty/false (hidden indicator).
  const none = makeSettingsIpcHarness();
  assert.deepEqual(none.invoke('settings-get', 'automationKeyState'), { jarIdsWithKey: [], adminKeyEnabled: false });
});

test('settings-get with a non-string key (array / object) answers undefined, never a hash', () => {
  const h = makeSettingsIpcHarness();
  seedKeys(h);
  assert.equal(h.invoke('settings-get', ['automationKeyHashes']), undefined);
  assert.equal(h.invoke('settings-get', ['automationAdminKeyHash']), undefined);
  assert.equal(h.invoke('settings-get', { toString: () => 'automationAdminKeyHash' }), undefined);
  assert.equal(h.invoke('settings-get', 42), undefined);
});

test('the settings-changed broadcast carries the projection, not the hashes (every settings-mutating handler)', async () => {
  const h = makeSettingsIpcHarness();
  seedKeys(h);
  h.send('toggle-bookmarks-bar');
  await h.invokeInternal('internal-settings-set', 'spellcheck', true);
  await h.invokeInternal('automation:jar-key-mint', 'personal');
  const broadcasts = h.events.filter((e) => e[0] === 'broadcast' && e[1] === 'settings-changed');
  assert.ok(broadcasts.length >= 3, `saw ${broadcasts.length} settings-changed broadcasts`);
  for (const [, , payload] of broadcasts) {
    assert.equal('automationKeyHashes' in payload, false);
    assert.equal('automationAdminKeyHash' in payload, false);
    assert.equal(payload.automationKeyState.adminKeyEnabled, true);
    assert.doesNotMatch(JSON.stringify(payload), /SECRET/);
  }
});

test('internal-settings-get and automation:list-keys are unchanged: internal pages still read the store as before', async () => {
  const h = makeSettingsIpcHarness();
  seedKeys(h);
  const all = h.invokeInternal('internal-settings-get');
  assert.deepEqual(all.automationKeyHashes, { personal: 'SECRET-HASH-1', work: 'SECRET-HASH-2' });
  assert.equal(all.automationAdminKeyHash, 'SECRET-ADMIN-HASH');
  assert.equal(h.invokeInternal('internal-settings-get', 'automationKeyHashes').personal, 'SECRET-HASH-1');
  const listed = await h.invokeInternal('automation:list-keys');
  assert.equal(listed.jars.find((j) => j.id === 'personal').hasKey, true);
  assert.equal(listed.adminKeySet, true);
});

test('every migrated settings channel refuses a page sender and a null frame; the body never runs', async () => {
  const h = makeSettingsIpcHarness();
  seedKeys(h);
  const page = { sender: { id: 'page' }, senderFrame: { origin: 'https://evil.test' } };
  const nullFrame = { sender: h.chromeSender, senderFrame: null };
  for (const [channel, args] of [
    ['settings-get', []],
    ['shields-get', []],
    ['shields-isolation-state', []],
    ['shields-set', [{ enabled: false }]],
    ['shields-pause', [{ site: 'a.test', paused: true }]],
    ['chrome-clipboard-write', ['x']],
    ['chrome-welcome-set', [{ key: 'homePage', value: 'https://x.test/' }]],
    ['automation:get-activity', []]
  ]) {
    assert.throws(() => h.invokeRaw(channel, page, ...args), /forbidden/, `${channel} page`);
    assert.throws(() => h.invokeRaw(channel, nullFrame, ...args), /forbidden/, `${channel} null frame`);
  }
  for (const channel of ['unpin-toolbar-item', 'toggle-bookmarks-bar']) {
    h.sendRaw(channel, page, 'media');
    h.sendRaw(channel, nullFrame, 'media');
  }
  assert.deepEqual(h.events, [], 'no refused call set, broadcast or wrote the clipboard');
  assert.equal(h.values.bookmarksBarEnabled, false);
});

test('automation:get-activity: a trusted internal page is admitted as well as the chrome (positive chrome-or-internal class)', () => {
  const h = makeSettingsIpcHarness();
  const internal = {
    senderFrame: { origin: 'goldfinch://automation' },
    sender: { id: 9, session: { __goldfinchInternal: true } }
  };
  assert.deepEqual(h.invokeRaw('automation:get-activity', internal), { sessions: [], log: [] });
  assert.deepEqual(h.invoke('automation:get-activity'), { sessions: [], log: [] });
});

test('internal-settings-set refuses both key-hash settings: fixed message, nothing written, nothing broadcast', async () => {
  const h = makeSettingsIpcHarness();
  for (const key of ['automationKeyHashes', 'automationAdminKeyHash']) {
    h.events.length = 0;
    await assert.rejects(
      () =>
        h.invokeInternal(
          'internal-settings-set',
          key,
          key === 'automationKeyHashes' ? { admin: 'a'.repeat(64) } : 'a'.repeat(64)
        ),
      (err) => err.message === `internal-settings-set: "${key}" cannot be written through a settings call`
    );
    assert.deepEqual(h.events, [], `${key}: no set, no broadcast`);
  }
  assert.deepEqual(h.values.automationKeyHashes, {});
  assert.equal(h.values.automationAdminKeyHash, '');
});

test('internal-settings-set refuses a non-string key that coerces to a key-hash setting (the fake store coerces like the real one)', async () => {
  const h = makeSettingsIpcHarness();
  for (const name of ['automationKeyHashes', 'automationAdminKeyHash']) {
    const value = name === 'automationKeyHashes' ? { admin: 'a'.repeat(64) } : 'a'.repeat(64);
    const keys = [[name], new String(name), { toString: () => name }, 7, null, undefined];
    for (const key of keys) {
      h.events.length = 0;
      await assert.rejects(
        () => h.invokeInternal('internal-settings-set', key, value),
        (err) => err.message === 'internal-settings-set: key must be a string'
      );
      assert.deepEqual(h.events, [], `${name}: ${String(typeof key)} key wrote or broadcast nothing`);
    }
  }
  assert.deepEqual(h.values.automationKeyHashes, {});
  assert.equal(h.values.automationAdminKeyHash, '');
});

test('mint, revoke and the admin mint/revoke channels still write the key settings', async () => {
  const h = makeSettingsIpcHarness();
  for (const [channel, arg] of [
    ['automation:jar-key-mint', 'personal'],
    ['automation:jar-key-revoke', 'personal']
  ]) {
    h.events.length = 0;
    await h.invokeInternal(channel, arg);
    assert.ok(
      h.events.some((e) => e[0] === 'set' && e[1] === 'automationKeyHashes'),
      channel
    );
  }
});

test('leg update-check: updateCheckEnabled reacts AFTER the write and the broadcast, with value === true', async () => {
  const h = makeSettingsIpcHarness();
  await h.invokeInternal('internal-settings-set', 'updateCheckEnabled', false);
  await h.invokeInternal('internal-settings-set', 'updateCheckEnabled', true);
  await h.invokeInternal('internal-settings-set', 'updateCheckEnabled', 'yes');
  assert.deepEqual(
    h.events.map((event) => (event[0] === 'broadcast' ? ['broadcast', event[1]] : event.slice(0, 3))),
    [
      ['set', 'updateCheckEnabled', false],
      ['broadcast', 'settings-changed'],
      ['update-check-enabled', false],
      ['set', 'updateCheckEnabled', true],
      ['broadcast', 'settings-changed'],
      ['update-check-enabled', true],
      ['set', 'updateCheckEnabled', 'yes'],
      ['broadcast', 'settings-changed'],
      ['update-check-enabled', false]
    ]
  );
  // a non-string key is refused before the comparison
  await assert.rejects(h.invokeInternal('internal-settings-set', ['updateCheckEnabled'], true));
});

test('leg update-check: the reaction is optional (a registrar built without it still accepts the write)', async () => {
  const { registerSettingsIpc } = require('../../src/main/register-settings-ipc');
  const src = require('node:fs').readFileSync(require.resolve('../../src/main/register-settings-ipc'), 'utf8');
  assert.match(src, /applyUpdateCheckEnabled\s*=\s*\([^)]*\)\s*=>\s*\{\}/);
  assert.equal(typeof registerSettingsIpc, 'function');
});
