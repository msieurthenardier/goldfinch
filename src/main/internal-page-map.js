'use strict';

// Exact host/path allowlist for goldfinch:// assets. URL pathnames are never
// used for filesystem arithmetic; adding a subresource requires an entry here.
// This is the three-point internal-module onboarding seam: map entry, module
// tag/import, and script-contract test. There is deliberately no directory
// passthrough, including in packaged asar:false builds.
function createInternalPageMap({ baseDir, path }) {
  const rendererPage = (file) => path.join(baseDir, '..', 'renderer', 'pages', file);
  const shared = (file) => path.join(baseDir, '..', 'shared', file);
  return {
    settings: {
      '/': rendererPage('settings.html'),
      '/settings.css': rendererPage('settings.css'),
      '/settings.js': rendererPage('settings.js'),
      // Same-origin shared modules must be explicitly served: disk-relative
      // ../shared imports have no route in the custom scheme.
      // Sortie 05: the scroll-spy is shared with the automation page.
      '/section-scroll-spy.js': rendererPage('section-scroll-spy.js'),
      // M16 F1 Leg 2 (DD7): the settings page renders its search-engine radio
      // group from this single source table — no engine data is ever
      // duplicated in markup or page script.
      '/search-engines.js': shared('search-engines.js'),
      // Sortie 01 leg 2: pure copy model for the Default browser row.
      '/default-browser-row-model.js': shared('default-browser-row-model.js'),
      // Mission 26 F2 leg 5: the Default PDF viewer row's pure model and its controller (injected deps).
      '/default-pdf-viewer-row-model.js': shared('default-pdf-viewer-row-model.js'),
      '/settings-default-pdf-controller.js': rendererPage('settings-default-pdf-controller.js'),
      // Sortie 02 leg 2: pure model for the restart-to-apply Shields notes + Restart now.
      '/shields-isolation-model.js': shared('shields-isolation-model.js'),
      // Mission 23 F3 leg `update-notice`: the About section's notice model, and the
      // `update-version.js` it imports (a shared module's own import needs its own route).
      '/update-notice-model.js': shared('update-notice-model.js'),
      // Sortie 09 leg `about-controller-and-dot`: the About controller, extracted from settings.js
      // (injected deps, no static import of its own, so it needs only this route).
      '/settings-about-controller.js': rendererPage('settings-about-controller.js'),
      '/update-version.js': shared('update-version.js')
    },
    // Sortie 05: the MCP automation surface (moved out of Settings). Shares settings.css
    // for the sidebar shell + shared controls (DD3).
    automation: {
      '/': rendererPage('automation.html'),
      '/automation.css': rendererPage('automation.css'),
      '/automation.js': rendererPage('automation.js'),
      // Mission 23 Flight 2 (leg `admin-reach`): the mint flow, extracted so a refused mint is unit-tested.
      '/automation-key-flow.js': rendererPage('automation-key-flow.js'),
      '/settings.css': rendererPage('settings.css'),
      '/section-scroll-spy.js': rendererPage('section-scroll-spy.js'),
      '/audit-paging.js': shared('audit-paging.js'),
      '/safe-color.js': shared('safe-color.js'),
      // Mission 23 Flight 2 (leg `port-and-permissions`): the moved-port line, one sentence shared with the chrome.
      '/automation-port-note.js': shared('automation-port-note.js'),
      '/automation-port-moved.js': rendererPage('automation-port-moved.js'),
      '/automation-session-row.js': rendererPage('automation-session-row.js')
    },
    // App-level downloads surface; save-path authority remains main-side.
    downloads: {
      '/': rendererPage('downloads.html'),
      '/downloads.css': rendererPage('downloads.css'),
      '/downloads.js': rendererPage('downloads.js')
    },
    // Jar management plus its shared decisions and page-local controllers.
    jars: {
      '/': rendererPage('jars.html'),
      '/jars.css': rendererPage('jars.css'),
      '/jars.js': rendererPage('jars.js'),
      '/jars-page-state.js': rendererPage('jars-page-state.js'),
      '/jars-nav-controller.js': rendererPage('jars-nav-controller.js'),
      '/jars-section-controller.js': rendererPage('jars-section-controller.js'),
      '/jars-create-controller.js': rendererPage('jars-create-controller.js'),
      '/jar-page-model.js': shared('jar-page-model.js'),
      '/safe-color.js': shared('safe-color.js'),
      '/burner.js': shared('burner.js'),
      '/jar-data-classes.js': shared('jar-data-classes.js'),
      '/jar-panel-model.js': shared('jar-panel-model.js'),
      '/jars-history-panel.js': rendererPage('jars-history-panel.js'),
      '/jars-tabs.js': rendererPage('jars-tabs.js'),
      '/jars-confirm-modal.js': rendererPage('jars-confirm-modal.js'),
      '/jars-cookies-panel.js': rendererPage('jars-cookies-panel.js'),
      '/jars-sitedata-panel.js': rendererPage('jars-sitedata-panel.js')
    },
    // Password-vault management page (M12 Flight 3). The strict internal CSP has no
    // directory passthrough, so every shared module the page imports needs its own
    // exact entry here (the three-point onboarding seam). Leg 1 imports only the pure
    // state model; later legs add the editor/generator/totp modules with their routes.
    vault: {
      '/': rendererPage('vault.html'),
      '/vault.css': rendererPage('vault.css'),
      '/vault.js': rendererPage('vault.js'),
      '/vault-page-model.js': shared('vault-page-model.js'),
      // Squawk 0063: the swatch-grid palette dedup — vault.js imports the SAME
      // PALETTE the jars page already loads instead of a hand-duplicated copy.
      '/jar-page-model.js': shared('jar-page-model.js'),
      // jar-page-model.js's own transitive import (BURNER) — squawk-class fix:
      // every route serving a module must also route that module's relative
      // imports, or the page's ES-module graph 404s and the page blanks.
      '/burner.js': shared('burner.js'),
      // Leg 2: the pure editor logic (unchanged-secret assembly + mask/reveal state
      // + http/https origin-link guard) the page imports as a flat ESM specifier.
      '/vault-editor-model.js': shared('vault-editor-model.js'),
      // Leg 3: the pure password generator (DD7) the editor imports as a flat specifier.
      '/password-generator.js': shared('password-generator.js'),
      // M12 F5 HAT hat-page-sidebar (nav+main restructure): the pure nav-entry model lives in
      // vault-page-model.js (already routed above); the page also imports the injection-safe
      // color validator (for jar-dot colors) and the mirrored nav controller.
      '/safe-color.js': shared('safe-color.js'),
      '/vault-nav-controller.js': rendererPage('vault-nav-controller.js'),
      // M19 F1 Leg 2: the browser-CSV-import page UI, its own controller module
      // (DD10 — built outside vault.js from day one).
      '/vault-browser-import-controller.js': rendererPage('vault-browser-import-controller.js'),
      // Flight 2 Leg 1 (DD4): the portable-bundle restore + export modal cluster, extracted
      // out of vault.js to pay down the M18 F3 line-budget debt.
      '/vault-restore-controller.js': rendererPage('vault-restore-controller.js'),
      // Mission 22, Flight 1: the page-wide item filter — a controller module with no
      // bridge/IPC access of its own (the vault-nav-controller.js precedent).
      '/vault-filter-controller.js': rendererPage('vault-filter-controller.js'),
      // Sortie 04: the row-action modals (delete / revoke confirms + Copy-to…) — an injected-deps
      // controller with no static src/shared import, so it needs no shared route of its own.
      '/vault-item-actions-controller.js': rendererPage('vault-item-actions-controller.js'),
      // Mission 23 Flight 2 (leg `admin-reach`): the per-field Reveal / Copy and the one-time-code
      // widget, extracted so a refused read is handled (and unit-tested) in one place. Injected deps, no
      // static src/shared import, so no shared route of its own.
      '/vault-secret-reads-controller.js': rendererPage('vault-secret-reads-controller.js')
    }
  };
}

module.exports = { createInternalPageMap };
