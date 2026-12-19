'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createResolver } = require('../../src/main/internal-assets');
const { createInternalPageMap } = require('../../src/main/internal-page-map');

const joinPath = { join: (...parts) => parts.join('/') };

test('createInternalPageMap returns the exact current host/path allowlist', () => {
  const map = createInternalPageMap({ baseDir: '/app/src/main', path: joinPath });
  assert.deepEqual(Object.keys(map).sort(), ['automation', 'downloads', 'jars', 'settings', 'vault']);
  assert.deepEqual(Object.keys(map.settings).sort(), [
    '/',
    '/default-browser-row-model.js',
    '/default-pdf-viewer-row-model.js',
    '/search-engines.js',
    '/section-scroll-spy.js',
    '/settings-about-controller.js',
    '/settings-default-pdf-controller.js',
    '/settings.css',
    '/settings.js',
    '/shields-isolation-model.js',
    '/update-notice-model.js',
    '/update-version.js'
  ]);
  assert.deepEqual(Object.keys(map.automation).sort(), [
    '/',
    '/audit-paging.js',
    '/automation-key-flow.js',
    '/automation-port-moved.js',
    '/automation-port-note.js',
    '/automation-session-row.js',
    '/automation.css',
    '/automation.js',
    '/safe-color.js',
    '/section-scroll-spy.js',
    '/settings.css'
  ]);
  assert.deepEqual(Object.keys(map.downloads).sort(), ['/', '/downloads.css', '/downloads.js']);
  assert.deepEqual(Object.keys(map.jars).sort(), [
    '/',
    '/burner.js',
    '/jar-data-classes.js',
    '/jar-page-model.js',
    '/jar-panel-model.js',
    '/jars-confirm-modal.js',
    '/jars-cookies-panel.js',
    '/jars-create-controller.js',
    '/jars-history-panel.js',
    '/jars-nav-controller.js',
    '/jars-page-state.js',
    '/jars-section-controller.js',
    '/jars-sitedata-panel.js',
    '/jars-tabs.js',
    '/jars.css',
    '/jars.js',
    '/safe-color.js'
  ]);
  assert.deepEqual(Object.keys(map.vault).sort(), [
    '/',
    '/burner.js',
    '/jar-page-model.js',
    '/password-generator.js',
    '/safe-color.js',
    '/vault-browser-import-controller.js',
    '/vault-editor-model.js',
    '/vault-filter-controller.js',
    '/vault-item-actions-controller.js',
    '/vault-nav-controller.js',
    '/vault-page-model.js',
    '/vault-restore-controller.js',
    '/vault-secret-reads-controller.js',
    '/vault.css',
    '/vault.js'
  ]);
  assert.equal(map.settings['/'], '/app/src/main/../renderer/pages/settings.html');
  assert.equal(map.settings['/search-engines.js'], '/app/src/main/../shared/search-engines.js');
  assert.equal(map.automation['/'], '/app/src/main/../renderer/pages/automation.html');
  assert.equal(map.automation['/audit-paging.js'], '/app/src/main/../shared/audit-paging.js');
  assert.equal(map.automation['/safe-color.js'], '/app/src/main/../shared/safe-color.js');
  assert.equal(map.automation['/section-scroll-spy.js'], '/app/src/main/../renderer/pages/section-scroll-spy.js');
  assert.equal(map.automation['/settings.css'], '/app/src/main/../renderer/pages/settings.css');
  assert.equal(map.jars['/jar-page-model.js'], '/app/src/main/../shared/jar-page-model.js');
  assert.equal(map.vault['/'], '/app/src/main/../renderer/pages/vault.html');
  assert.equal(map.vault['/vault-page-model.js'], '/app/src/main/../shared/vault-page-model.js');
  assert.equal(map.vault['/vault-editor-model.js'], '/app/src/main/../shared/vault-editor-model.js');
  assert.equal(map.vault['/password-generator.js'], '/app/src/main/../shared/password-generator.js');
  assert.equal(map.vault['/safe-color.js'], '/app/src/main/../shared/safe-color.js');
  assert.equal(map.vault['/vault-nav-controller.js'], '/app/src/main/../renderer/pages/vault-nav-controller.js');
  // Squawk 0063: the jars page's shared PALETTE, allowlisted onto the vault route too.
  assert.equal(map.vault['/jar-page-model.js'], '/app/src/main/../shared/jar-page-model.js');
  // jar-page-model.js's own transitive import — omitting this blanked goldfinch://vault
  // (squawk-class fix; see the route-closure regression test in this directory).
  assert.equal(map.vault['/burner.js'], '/app/src/main/../shared/burner.js');
  // M19 F1 Leg 2: the browser-CSV-import page UI, its own controller module.
  assert.equal(
    map.vault['/vault-browser-import-controller.js'],
    '/app/src/main/../renderer/pages/vault-browser-import-controller.js'
  );
  // Flight 2 Leg 1 (DD4): the restore/export modal cluster, extracted out of vault.js.
  assert.equal(
    map.vault['/vault-restore-controller.js'],
    '/app/src/main/../renderer/pages/vault-restore-controller.js'
  );
  // Mission 22, Flight 1: the page-wide item filter's own controller module.
  assert.equal(map.vault['/vault-filter-controller.js'], '/app/src/main/../renderer/pages/vault-filter-controller.js');
  // Sortie 04: the row-action modals' controller module.
  assert.equal(
    map.vault['/vault-item-actions-controller.js'],
    '/app/src/main/../renderer/pages/vault-item-actions-controller.js'
  );
});

test('the existing resolver serves exact map entries and rejects traversal/wrong paths', () => {
  const resolve = createResolver(createInternalPageMap({ baseDir: '/app/src/main', path: joinPath }));
  assert.match(resolve('jars', '/jars.js').file, /renderer\/pages\/jars\.js$/);
  assert.equal(resolve('jars', '/../main.js'), null);
  assert.equal(resolve('jars', '/jars.js/../main.js'), null);
  assert.equal(resolve('jars', '/not-allowlisted.js'), null);
  assert.equal(resolve('unknown', '/'), null);
});

test('the resolver serves the automation page shared modules and no longer serves them on settings (sortie 05)', () => {
  const resolve = createResolver(createInternalPageMap({ baseDir: '/app/src/main', path: joinPath }));
  assert.match(resolve('automation', '/audit-paging.js').file, /shared\/audit-paging\.js$/);
  assert.match(resolve('automation', '/safe-color.js').file, /shared\/safe-color\.js$/);
  assert.match(resolve('automation', '/automation.js').file, /renderer\/pages\/automation\.js$/);
  assert.equal(resolve('settings', '/audit-paging.js'), null);
  assert.equal(resolve('settings', '/safe-color.js'), null);
});
