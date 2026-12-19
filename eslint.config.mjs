import js from '@eslint/js';
import globals from 'globals';
import eslintConfigPrettier from 'eslint-config-prettier';
export default [
  {
    ignores: [
      'node_modules/**',
      'dist/**',
      'build/**',
      'tests/behavior/fixtures/**',
      'eslint.config.mjs',
      'src/preload/webview-preload.bundle.js',
      'src/preload/internal-preload.bundle.js',
      'src/preload/vault-entry-observer-bundle.generated.js'
    ]
  }, // standalone — ONLY the ignores key
  js.configs.recommended,
  {
    // find-overlay-preload.js and menu-overlay-preload.js are chrome-class (M05 F7 DD1 /
    // F8 DD8) — they stay in this node-globals block alongside chrome-preload.js.
    // The four named src/shared/ files are the CJS-by-design carve-outs from the
    // M07 Flight 2 ESM conversion (automation-dev.js + internal-page.js are
    // preload-reachable — preload require graphs must stay ESM-free; dev-profile.js
    // + guest-forward-allowlist.js by zero-benefit ruling). They bind commonjs HERE;
    // the src/shared/** module block below ignores them so this binding survives
    // later-wins — that keeps the lint parse guard (an `export` in a preload-reachable
    // file must FAIL lint, the leg-1 blocker class).
    files: [
      'src/main/**',
      'src/shared/automation-dev.js',
      'src/shared/internal-page.js',
      'src/shared/dev-profile.js',
      'src/shared/guest-forward-allowlist.js',
      'src/shared/reserved-ids.js',
      'src/shared/vault-item-schema.js',
      'src/shared/origin-match.js',
      'src/preload/chrome-preload.js',
      'src/preload/find-overlay-preload.js',
      'src/preload/save-prompt-preload.js',
      'src/preload/menu-overlay-preload.js',
      'test/**',
      '*.config.{js,mjs}'
    ],
    languageOptions: { sourceType: 'commonjs', globals: { ...globals.node } },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }],
      // M09 F7 DD8 — destroyed-window rule (CLAUDE.md), complementing onWindowClosed
      // and test/unit/window-closed-invariant.test.js. A BaseWindow `closed` handler
      // must never read through the window: property access on a destroyed BaseWindow
      // THROWS, and an uncaught throw inside the native `closed` emission aborts the
      // listener chain AND permanently wedges the Wayland close path with zero error
      // output (the F6 leg-4 fix-cycle root cause).
      //
      // The `>` CHILD COMBINATOR IS LOAD-BEARING (recon S5): as a bare descendant
      // match the trailing MemberExpression also matches the `win.on` CALLEE itself,
      // firing on EVERY registration including correct ones — verified empirically on
      // a 14-case fixture via Linter.verify (7 findings, 4 false positives). Do not
      // "simplify" this selector; copy it verbatim.
      //
      // Scope note: this matches Electron's `'closed'` ONLY. Node's stream/server
      // `'close'` (used throughout automation/mcp-server.js) is a DIFFERENT event that
      // differs by exactly one character — do NOT widen the value to `'close'`.
      //
      // Known limits (which is why the WRAPPER is the primary net, not this rule):
      // defeated by aliasing (`const w = win`), indirection (`helper(win)`), and
      // MemberExpression objects (`this.win`, `rec.win`).
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "CallExpression[callee.property.name=/^(on|once)$/][arguments.0.value='closed'] > :matches(ArrowFunctionExpression, FunctionExpression) MemberExpression[object.name='win']",
          message:
            'Destroyed-window rule (CLAUDE.md): a `closed` handler must not read through `win` — a destroyed BaseWindow property access throws and wedges the native close path. Capture what you need at registration time; use onWindowClosed(win, handler) (main.js), which passes the captured winId.'
        }
      ]
    }
  },
  {
    // M07 Flight 2 end-state: src/shared/ is real ESM. This block no longer
    // inherits from the commonjs block above (src/shared/** left its files),
    // so it carries the node globals and the house no-unused-vars rule itself.
    // The `ignores` entry is LOAD-BEARING: without it, later-wins would silently
    // re-bind the four CJS-by-design files to module and lose the parse guard
    // on exactly the preload-constrained files.
    files: ['src/shared/**'],
    ignores: [
      'src/shared/automation-dev.js',
      'src/shared/internal-page.js',
      'src/shared/dev-profile.js',
      'src/shared/guest-forward-allowlist.js',
      // reserved-ids.js is the DD8 SSOT constant, consumed only main-side (vault-store,
      // jars, register-vault-ipc) and deliberately plain CJS (never coupled to app-db) —
      // it binds commonjs in the src/main/** block above; this entry keeps that binding.
      'src/shared/reserved-ids.js',
      // vault-item-schema.js is the M12 F3 Leg 2 secret/non-secret SSOT, consumed
      // main-side (vault-store, register-vault-ipc) as plain CJS (the reserved-ids
      // precedent — main-only, no require(esm) at app boot). Keep its commonjs binding.
      'src/shared/vault-item-schema.js',
      // origin-match.js is the M12 F4 Leg 4 fill matcher, consumed main-side ONLY
      // (vault-context, vault-human, vault-store) as plain CJS — it require()s the
      // main-side psl.js (which reads the vendored .dat), so it can never be a page
      // module. The guest-forward-allowlist.js precedent; keep its commonjs binding.
      'src/shared/origin-match.js'
    ],
    languageOptions: { sourceType: 'module', globals: { ...globals.node } },
    rules: { 'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }] }
  },
  {
    // internal-preload.js runs in a sandbox:true + contextIsolation:true preload context:
    // it can require('electron') (contextBridge/ipcRenderer) AND has browser globals
    // (location, window, etc.) available at preload inject time.
    files: ['src/preload/internal-preload.js'],
    languageOptions: { sourceType: 'commonjs', globals: { ...globals.node, ...globals.browser } },
    rules: { 'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }] }
  },
  {
    files: ['scripts/**'], // Node ESM scripts (CI helpers)
    languageOptions: { sourceType: 'module', globals: { ...globals.node } },
    rules: { 'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }] }
  },
  {
    // webview-preload.js runs in the page main world (node ipcRenderer AND DOM);
    // vault-fill-fields.js is its pure, testable field-selection/fill core (M12 F1
    // Leg 4) and vault-fill-icon.js its testable decorative-icon core (M12 F2 / F5
    // HAT) — same main-world context (uses window/document/Event/timers), CJS-required
    // by the preload, so they carry the identical globals.
    // guest-bookmark-drop.js (M15 F3 Leg 4) is its drag-onto-page core — same
    // main-world context, CJS-required by the preload, same globals. Its one
    // require() edge onto src/shared/ (an ESM module, for BOOKMARK_DND_MIME) is
    // safe ONLY because this preload is BUNDLED by esbuild ahead of load
    // (scripts/build-preload.mjs) — the preload-graph-ESM-free invariant
    // (test/unit/preload-graph-esm-free.test.js) governs the NON-bundled
    // chrome-preload graph, which this file is not part of.
    // vault-card-fields.js (issue #152) is the payment-card twin of
    // vault-fill-fields.js — same main-world context, same CJS-required-by-the-preload
    // shape, so it carries the identical globals.
    // vault-entry-observer.js / vault-entry-tracker.js / vault-entry-observer-handle.js
    // (M21 F1 Leg 3 — entry-tracker, DD3f/DD3g/DD3h) are the DD3f/DD3g hybrid's
    // testable cores — same CJS-required-by-the-preload shape (vault-entry-observer.js
    // is ALSO bundled standalone into the isolated-world install script by
    // scripts/build-preload.mjs, but its SOURCE is identical either way).
    // vault-entry-observer-bootstrap.js is the isolated-world entry point esbuild
    // bundles — never required directly by webview-preload.js or by `node --test`,
    // but it shares the same globals/sourceType so lint still runs over it.
    // vault-gesture-policy.js (M21 F1 Leg 5 — broadened-capture) is the main-world
    // gesture-classification/ordinal-resolution pure core — same
    // CJS-required-by-the-preload shape.
    // field-tokenizer.js (M21 F2 Leg 1 — squawks 0090/0091) is the family-agnostic
    // tokenizing primitive vault-card-fields.js requires — same
    // CJS-required-by-the-preload shape, no DOM globals of its own but grouped
    // here so its require graph stays uniform with its one consumer.
    // vault-identity-fields.js (M21 F2 Leg 2 — identity-boundary) is the identity
    // twin of vault-card-fields.js — same main-world context, same
    // CJS-required-by-the-preload shape; it additionally requires
    // vault-fill-fields.js (for LD3's isClaimedByLogin), already in this group.
    // field-setters.js (M21 F3 Leg 3 — identity-fill, LD1) holds the two field
    // setters extracted out of vault-card-fields.js, shared by card and identity
    // — same CJS-required-by-the-preload shape; there is no `src/preload/**`
    // wildcard, so an unlisted CJS module here fails lint with
    // "'module' is not defined" (Leg 2's AC13b lesson).
    // vault-capture-plan.js (M21 F3 Leg 6 — gesture-holds-every-family, AC2b) is
    // the pure per-family capture planner `webview-preload.js` calls — same
    // CJS-required-by-the-preload shape, same "no src/preload/** wildcard"
    // lesson as field-setters.js above.
    // password-field-roles.js (Mission 21, Flight 4, Leg 2 — password-field-roles)
    // is the pure password-field-role classifier `vault-capture-plan.js` calls —
    // same CJS-required-by-the-preload shape, same "no src/preload/** wildcard"
    // lesson.
    files: [
      'src/preload/webview-preload.js',
      'src/preload/vault-fill-fields.js',
      'src/preload/vault-card-fields.js',
      'src/preload/field-tokenizer.js',
      'src/preload/field-setters.js',
      'src/preload/vault-identity-fields.js',
      'src/preload/vault-fill-icon.js',
      'src/preload/vault-entry-observer.js',
      'src/preload/vault-entry-tracker.js',
      'src/preload/vault-entry-observer-handle.js',
      'src/preload/vault-entry-observer-bootstrap.js',
      'src/preload/vault-gesture-policy.js',
      'src/preload/vault-gesture-detach-watch.js',
      'src/preload/vault-capture-plan.js',
      'src/preload/guest-bookmark-drop.js',
      'src/preload/chrome-file-drop.js',
      'src/preload/password-field-roles.js'
    ],
    languageOptions: { sourceType: 'commonjs', globals: { ...globals.node, ...globals.browser } },
    rules: { 'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }] }
  },
  {
    // Dual-export module that DEFINES menuController/focusItem: CJS export (module)
    // for the test runner + globalThis branch for the renderer. Matched before the
    // generic renderer block so it is NOT given menuController/focusItem as injected
    // globals (it owns the definitions — those would trip no-redeclare).
    files: ['src/renderer/menu-controller.js'],
    languageOptions: { sourceType: 'script', globals: { ...globals.browser, ...globals.node } }
  },
  {
    files: ['src/renderer/**/*.js'], // plain browser script + injected globals
    ignores: ['src/renderer/menu-controller.js'], // it DEFINES the menu globals (own block above)
    languageOptions: {
      sourceType: 'script',
      // Only the menu-controller globals remain injected (DD6 carve-out — the
      // provider stays a classic script). The shared-module globals were retired
      // with the M07 Flight 2 ESM conversion: pages import what they use.
      globals: { ...globals.browser, menuController: 'readonly', focusItem: 'readonly' }
    }
  },
  {
    // M07 Flight 2 leg 5: the page controllers are ES modules now (import
    // their shared dependencies; renderer.js additionally publishes the
    // explicit evaluate-reachable seam). Later-wins over the renderer
    // script block above — sourceType flips to module; globals/rules merge,
    // so the browser globals (and the injected menu-controller globals)
    // persist. menu-controller.js is untouched — the product's one remaining
    // classic script (DD6 carve-out). jars-history-panel.js (M08 Flight 3,
    // Leg 2) is jars.js's panel-content module; jars-tabs.js (H4, M08
    // Flight 6, Leg 3) is jars.js's per-jar tab-widget module; jars-confirm-
    // modal.js (H7, M08 Flight 6, Leg 5) is jars.js's page-level confirm
    // modal module; jars-cookies-panel.js / jars-sitedata-panel.js (M10
    // Flight 2, Leg 2) are jars.js's Cookies / Other-site-data panel-content
    // modules — also real ES modules, the jars-history-panel.js precedent.
    files: [
      'src/renderer/renderer.js',
      'src/renderer/chrome/**/*.js',
      'src/renderer/pages/jars.js',
      'src/renderer/pages/jars-page-state.js',
      'src/renderer/pages/jars-nav-controller.js',
      'src/renderer/pages/jars-section-controller.js',
      'src/renderer/pages/jars-create-controller.js',
      'src/renderer/pages/jars-history-panel.js',
      'src/renderer/pages/jars-cookies-panel.js',
      'src/renderer/pages/jars-sitedata-panel.js',
      'src/renderer/pages/jars-tabs.js',
      'src/renderer/pages/jars-confirm-modal.js',
      'src/renderer/pages/settings.js',
      // settings-about-controller.js (sortie 09) is the About controller extracted from settings.js —
      // the same real-ES-module shape (`export function` needs sourceType: module).
      'src/renderer/pages/settings-about-controller.js',
      // Mission 26 F2 leg 5: the Default PDF viewer row's controller, extracted the same way.
      'src/renderer/pages/settings-default-pdf-controller.js',
      // Sortie 05: goldfinch://automation's controller + the scroll-spy shared with settings.js.
      'src/renderer/pages/automation.js',
      'src/renderer/pages/automation-key-flow.js',
      'src/renderer/pages/automation-port-moved.js',
      'src/renderer/pages/automation-session-row.js',
      'src/renderer/pages/section-scroll-spy.js',
      // vault.js (M12 Flight 3, Leg 1) is the goldfinch://vault page controller — a
      // real ES module importing its pure state-model via a flat serving-path specifier.
      'src/renderer/pages/vault.js',
      // vault-nav-controller.js (M12 F5 HAT hat-page-sidebar) is vault.js's mirrored
      // master-detail nav rail — a real ES module, the jars-nav-controller.js precedent.
      'src/renderer/pages/vault-nav-controller.js',
      // vault-browser-import-controller.js (M19 F1 Leg 2 / DD10) is the browser-CSV-import
      // page UI, built outside vault.js from day one — the same real-ES-module shape.
      'src/renderer/pages/vault-browser-import-controller.js',
      // vault-restore-controller.js (Flight 2 Leg 1 / DD4) is the restore/export modal
      // cluster extracted out of vault.js — the same real-ES-module shape.
      'src/renderer/pages/vault-restore-controller.js',
      // vault-filter-controller.js (Mission 22, Flight 1) is the page-wide item filter —
      // the same real-ES-module shape (its `export function createVaultFilter` needs
      // sourceType: module even though it carries no static import of its own).
      'src/renderer/pages/vault-filter-controller.js',
      // vault-item-actions-controller.js (Sortie 04) owns the row-action modals (delete / revoke
      // confirms + Copy-to…) — the same real-ES-module shape (`export function` needs
      // sourceType: module).
      'src/renderer/pages/vault-item-actions-controller.js',
      // vault-secret-reads-controller.js (Mission 23 Flight 2) owns the per-field Reveal / Copy and the
      // one-time-code poller - the same real-ES-module shape.
      'src/renderer/pages/vault-secret-reads-controller.js',
      'src/renderer/menu-overlay.js',
      // save-prompt.js (Sortie 06) is the corner save-prompt page controller - a real ES module
      // (static import of the shared vault-capture-template builders).
      'src/renderer/save-prompt.js'
    ],
    languageOptions: { sourceType: 'module' }
  },
  eslintConfigPrettier // last — Prettier owns formatting
];
