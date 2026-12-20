'use strict';

// Grep-AC suite (M18 F3 Leg 3 / docs/architecture.md's "Grep-AC convention") for structural invariants
// this leg's acceptance criteria name literally, codified as a permanent regression net rather
// than a one-off manual check. Each test source-scans the relevant file(s) — no boot, no DOM.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { RENDERER_LINE_BUDGET } = require('../helpers/renderer-line-budget');

const REPO_ROOT = path.join(__dirname, '../..');
const MAIN_JS = fs.readFileSync(path.join(REPO_ROOT, 'src/main/main.js'), 'utf8');
const OVERLAY_IPC_JS = fs.readFileSync(path.join(REPO_ROOT, 'src/main/register-overlay-ipc.js'), 'utf8');
const VAULT_JS = fs.readFileSync(path.join(REPO_ROOT, 'src/renderer/pages/vault.js'), 'utf8');
// Flight 2 Leg 1 (DD4): the restore/export modal cluster (openMappingModal, buildColorSwatchGrid,
// openExportModal) moved out of vault.js into this sibling controller — the scans that used to
// read those functions BY NAME in vault.js now read this source instead (a mechanical retarget of
// the pins, not a deletion; render()/openModal stay on vault.js since neither function moved).
const VAULT_RESTORE_JS = fs.readFileSync(
  path.join(REPO_ROOT, 'src/renderer/pages/vault-restore-controller.js'),
  'utf8'
);
const VAULT_CSS = fs.readFileSync(path.join(REPO_ROOT, 'src/renderer/pages/vault.css'), 'utf8');
const RENDERER_JS_PATH = path.join(REPO_ROOT, 'src/renderer/renderer.js');
const JARS_SECTION_CONTROLLER_JS = fs.readFileSync(
  path.join(REPO_ROOT, 'src/renderer/pages/jars-section-controller.js'),
  'utf8'
);

test('the rotate result `adminKey` in main.js/register-overlay-ipc.js: only the from-scratch/rotate-admin provision path, no live adopt send/reply', () => {
  // Every hit must sit within a small window of one of the provision-path markers — a bare
  // per-line match is too strict (a destructuring return two lines below its own derive call
  // carries no marker on its own line).
  const combinedLines = (MAIN_JS + '\n' + OVERLAY_IPC_JS).split('\n');
  // `adminKey` is a common token (automation keys use it elsewhere), so match the rotate result only.
  const ROTATE_RESULT = /res\.adminKey|\{ ok: true, adminKey\b|\{ adminKey \} = await/;
  const hitIndices = combinedLines.reduce((acc, line, i) => (ROTATE_RESULT.test(line) ? [...acc, i] : acc), []);
  assert.ok(hitIndices.length > 0, 'sanity: the provision path still references it');
  const MARKER = /rotateAdminKey|vaultSetup|adminkey-show|recoveryKeyDisplay|deferred to F4/i;
  for (const i of hitIndices) {
    const line = combinedLines[i].trim();
    if (line.startsWith('//') || line.startsWith('*')) continue; // a historical/explanatory comment.
    const window = combinedLines.slice(Math.max(0, i - 3), i + 1).join('\n');
    assert.ok(MARKER.test(window), `unexpected rotate-result adminKey reference outside the provision path: ${line}`);
  }
});

test('vault-adminkey-show: every live send/registration is the rotate-admin PROVISION path — the fresh-adopt chain is gone', () => {
  // The DELETED adopt chain used to send it from register-overlay-ipc.js's activated handler
  // AND stash/take an admin key alongside it (main.js). Neither exists any more: the ONLY live
  // `.send('vault-adminkey-show', ...)` site left is the rotate-admin-key delegate's own.
  const sendSites = [...OVERLAY_IPC_JS.matchAll(/\.send\('vault-adminkey-show'/g)];
  assert.equal(sendSites.length, 1, 'exactly one live vault-adminkey-show send (rotate-admin-key provision)');
  // The deleted admin-key map/functions may still be named in a HISTORICAL comment explaining
  // what was removed — assert no LIVE reference (a declaration, or a call on the map) remains.
  // The vault wiring moved to vault/vault-wiring.js (Mission 24 F3 leg 2): scan BOTH files.
  const WIRING_JS = fs.readFileSync(path.join(REPO_ROOT, 'src/main/vault/vault-wiring.js'), 'utf8');
  assert.ok(WIRING_JS.includes('createCompromiseRevealStore('), 'the scan target is the real wiring module');
  for (const [name, src] of [
    ['main.js', MAIN_JS],
    ['vault-wiring.js', WIRING_JS]
  ]) {
    assert.equal(
      /_pendingAdoptAdminKeys\s*=\s*new Map|_pendingAdoptAdminKeys\.(set|get|delete|has)\(/.test(src),
      false,
      `the deleted admin-key map has no live declaration or call in ${name}`
    );
  }
  assert.equal(/\btakeAdoptAdminKey\s*[:(]/.test(OVERLAY_IPC_JS), false, 'no live takeAdoptAdminKey reference remains');
  assert.equal(
    /\bstashAdoptAdminKey\s*[:(]/.test(OVERLAY_IPC_JS),
    false,
    'no live stashAdoptAdminKey reference remains'
  );
});

test('renderer.js is untouched by this leg (DD11: no renderer.js change, or a named bump)', () => {
  const lines = fs.readFileSync(RENDERER_JS_PATH, 'utf8').split(/\r?\n/).length;
  // Mirrors seam-contract.test.js's own RENDERER_LINE_BUDGET pin (the same split-array
  // counting convention) — this leg's OWN AC was that the budget needed no bump for ITS
  // scope; asserting the exact landed count kept that honest here too. Retargeted (Mission 20
  // F1 Leg 2, load-failure-surface-chrome): that leg legitimately grew renderer.js (1835 → 1857
  // by this same metric, RENDERER_LINE_BUDGET bumped in lockstep in seam-contract.test.js) —
  // this pin is source-scan maintenance for a THEN-current snapshot, not a standing guarantee
  // that no later leg ever touches renderer.js again; widened to the new landed count rather
  // than deleted, same discipline as squawk 0073's regex-target pin updates (flight-log-recorded).
  // Retargeted again (Mission 20 F1 post-acceptance fix pass, F1): 1857 → 1858, the single
  // `updateAddressChip` dep line added to loadFailureController's construction call — see
  // seam-contract.test.js's RENDERER_LINE_BUDGET comment for the full accounting.
  // Retargeted again (Mission 20 Flight 2 Leg 1): 1858 → 1792, the audit-hooks.js
  // extraction + site-security-controller.js seed (DD11) — LOWERED this time, a
  // behaviour-preserving move, not a growth; see seam-contract.test.js's
  // RENDERER_LINE_BUDGET comment for the full accounting.
  // Retargeted again (Mission 20 Flight 2 Leg 2, AC10): 1792 → 1794, the two
  // new `createSiteSecurityController` dependency keys (`bridge`,
  // `findTabByWcId`) — see seam-contract.test.js's RENDERER_LINE_BUDGET
  // comment for the full accounting.
  // Retargeted again (Mission 20 Flight 2 Leg 3, override-card-and-proceed):
  // 1794 → 1799, EXACTLY FIVE named glue lines (menu-state entry, `onAdvanced`
  // dep, `closeOverlayMenu` dep, the audit-hook destructure line, the
  // seam-tail republish line) — see seam-contract.test.js's
  // RENDERER_LINE_BUDGET comment for the full accounting.
  // Retargeted again (Mission 20 Flight 2 Leg 4, security-indicator-and-
  // certificate-viewer): 1799 → 1804, EXACTLY FIVE named glue lines
  // (menu-state entry, `onViewCertificate` dep, the audit-hook destructure
  // line, two seam-tail republish lines) — see seam-contract.test.js's
  // RENDERER_LINE_BUDGET comment for the full accounting.
  // Retargeted again (acceptance-run fix pass F3, tls-trust-surface
  // checkpoint 6): 1804 → 1806, TWO named glue lines — `createSiteSecurityController`'s
  // call gains `isActiveTab`/`updateAddressChip` deps so the `tab-security`
  // push can refresh the chip for the tab it landed on — see
  // seam-contract.test.js's RENDERER_LINE_BUDGET comment for the full
  // accounting.
  // Retargeted again (Mission 20 Flight 3 Leg 1, dispatch-extraction-and-
  // crash-spike, DD11): 1806 → 1532 — LOWERED, a behaviour-preserving move,
  // not a growth: the generic `dispatchOverlayActivation` switch +
  // `handleOverlayClosed` sink extracted verbatim into `src/renderer/chrome/
  // overlay-dispatch.js`'s `createOverlayDispatch(deps)` (the two names left
  // behind are hoisted function declarations, not `const` thunks — a `const`
  // is a TDZ ReferenceError at overlayMenuClient's earlier construction
  // site), and the five independent `updateAddressChip` call sites unified
  // behind one `refreshTabIndicators(tab, { force })` owned by
  // site-security-controller.js — see seam-contract.test.js's
  // RENDERER_LINE_BUDGET comment for the full accounting.
  // Retargeted again (Mission 20 Flight 3 Leg 2, guest-crash-and-hang-
  // surfaces): 1532 → 1577 — the crash-panel/hang-bar chrome glue (the
  // hang-notice-controller.js import + construction + subscription, the
  // `projectHangNotice` wrapper + dep line, and the two new
  // `showCrashPanelForAudit`/`showHangNoticeForAudit` seam hooks) — this
  // leg's OWN scope, not a foreign touch; see seam-contract.test.js's
  // RENDERER_LINE_BUDGET comment for the full accounting.
  // Retargeted again (Mission 21 Flight 3 Leg 1, sheet-type-dispatch, AC11.2 —
  // a second, independent copy of the fact RENDERER_LINE_BUDGET already tracks,
  // logged as squawk 0096 and deferred rather than fixed here): 1577 → 1550 —
  // LOWERED, a behaviour-preserving move, not a growth: the two M14 F1 auth/cert
  // challenge subscriptions + their two overlay-menu states extracted verbatim
  // into src/renderer/chrome/auth-challenge-controller.js — see
  // seam-contract.test.js's RENDERER_LINE_BUDGET comment for the full
  // accounting.
  //
  // Squawk 0096: this pin now reads test/helpers/renderer-line-budget.js's
  // RENDERER_LINE_BUDGET (imported above) instead of carrying its own literal — the
  // SAME constant seam-contract.test.js's `<=` ceiling test reads. This is sound
  // because renderer.js's own line-budget ruling is zero-headroom ("no slack banked
  // beyond the landed value" — see that file's comment), so the ceiling and the exact
  // landed count are the same number by policy. A future leg that legitimately
  // changes renderer.js retargets the ONE constant in the helper; both this test and
  // the seam-contract ceiling move together.
  assert.equal(
    lines,
    RENDERER_LINE_BUDGET,
    'renderer.js line count matches the current landed source (test/helpers/renderer-line-budget.js)'
  );
});

test('no inline VaultStore error-class check outside the vault-sheet-errors.js mapper (zero inline ladders)', () => {
  const inlineChecks = [...MAIN_JS.matchAll(/instanceof\s+(?:vs\.|vc\.)?Vault\w*Error/g)];
  assert.deepEqual(inlineChecks, [], 'every VaultStore error class check routes through mapVaultSheetError');
});

test('the vault page Export modal calls BOTH exportProfile (whole-profile, default) and exportVault (single-vault, the HAT-fix-1 veto restoration) — M18 F3 L4', () => {
  // Leg 3 (DD1 ruling 7) made this modal whole-profile-only and this test asserted NO
  // bridge.exportVault caller in vault.js at all. The operator vetoed ruling 7 at the HAT
  // (leg 4, HAT fix 1): the modal now offers a source choice again, so vault.js gains back a
  // bridge.exportVault caller — the jars page's delete-time offer is no longer the ONLY one,
  // just the one exempt from ever being retired.
  // Flight 2 Leg 1 (DD4): openExportModal itself moved to vault-restore-controller.js — this
  // scan retargets there (a citation the leg's own audit missed; caught getting this suite
  // green, same discipline as the browser-import invariants' AC13 retarget).
  assert.ok(
    /bridge\.exportVault\s*\(\s*select\.value/.test(VAULT_RESTORE_JS),
    'the Export modal calls exportVault(select.value, …) for a single-vault source'
  );
  assert.ok(
    /bridge\.exportProfile\s*\(/.test(VAULT_RESTORE_JS),
    'exportProfile is still called for the whole-profile (default) source'
  );
  assert.ok(
    JARS_SECTION_CONTROLLER_JS.includes('bridge.exportVault(id)'),
    'the jars page delete-time offer remains a separate, always-single-vault exportVault caller, untouched'
  );
});

// ---------------------------------------------------------------------------
// DD2 ruling 9 (broadcast-close + resume): a forced modal close (render()'s
// unconditional closeActivePageModal()) must NEVER drop the held import record —
// only an explicit onCancel does. Source-scan invariant: every clearPendingImport(
// call site, and every `pendingImportRecord = null` assignment, sits inside an
// onCancel/onSubmit handler body — never inside render()'s own top-level statements.
// ---------------------------------------------------------------------------

test("ruling 9: render()'s forced closeActivePageModal() never drops the held import record — clearPendingImport calls live only in onCancel bodies", () => {
  // Extract render()'s own function body (up to its matching top-level closing brace at the
  // function's own indent) and assert it contains neither a clearPendingImport call nor a
  // pendingImportRecord mutation — render() only ever REFRESHES the cache (via refresh()),
  // never drops the server-side record itself.
  const start = VAULT_JS.indexOf('function render(state) {');
  assert.ok(start !== -1, 'render(state) found');
  // render() is a single top-level function; its body ends at the next line that dedents back
  // to the same 2-space indent with a bare closing brace (mirrors this file's own formatting).
  const afterStart = VAULT_JS.slice(start);
  const endMatch = afterStart.match(/\n {2}\}\n/);
  assert.ok(endMatch, "render()'s closing brace found");
  const body = afterStart.slice(0, /** @type {number} */ (endMatch.index));
  assert.equal(body.includes('clearPendingImport'), false, 'render() never calls clearPendingImport');
  assert.equal(body.includes('pendingImportRecord ='), false, 'render() never assigns pendingImportRecord');
  assert.ok(body.includes('closeActivePageModal()'), 'sanity: render() still forces the modal closed unconditionally');
});

// ---------------------------------------------------------------------------
// M18 F3 L4, HAT fix 4: the restore mapping modal ("Choose destinations") gets visible field
// labels + row/field spacing per the page's existing modal conventions, and its new-jar color
// control becomes a dot-swatch picker (mirroring the jars page's own jar-creation idiom)
// instead of a native <input type=color>. Source-scan invariants — no DOM/jsdom harness exists
// for this page (this file's own house style above).
// ---------------------------------------------------------------------------

/** Extract openMappingModal's own function body (up to its matching 2-space-indent closing
 * brace) — the same technique the ruling-9 test above uses for render(). */
function openMappingModalBody() {
  const start = VAULT_RESTORE_JS.indexOf('function openMappingModal(record, existingVaults) {');
  assert.ok(start !== -1, 'openMappingModal(record, existingVaults) found');
  const afterStart = VAULT_RESTORE_JS.slice(start);
  const endMatch = afterStart.match(/\n {2}\}\n/);
  assert.ok(endMatch, "openMappingModal()'s closing brace found");
  return afterStart.slice(0, /** @type {number} */ (endMatch.index));
}

test('openMappingModal: every row control (action, jar name, jar color, destination, replace/merge) carries a visible .vault-field/.vault-field-label — not aria-label alone', () => {
  const body = openMappingModalBody();
  for (const labelText of ['Action', 'Jar name', 'Jar color', 'Destination', 'What to do']) {
    assert.ok(
      body.includes(`el('span', 'vault-field-label', '${labelText}')`),
      `a visible vault-field-label span reads "${labelText}"`
    );
  }
  // Each labeled control sits in a .vault-field group (the editor's own convention — HAT fix 4
  // reuses it rather than inventing a parallel one), never a bare unlabeled select/input.
  const fieldGroups = [...body.matchAll(/el\('(?:label|div)', 'vault-field'\)/g)];
  assert.equal(fieldGroups.length, 5, 'five .vault-field groups: action, jar name, jar color, destination, mode');
});

test('openMappingModal: the new-jar color control is a dot-swatch picker, not a native input[type=color]', () => {
  const body = openMappingModalBody();
  assert.equal(/type\s*=\s*['"]color['"]/.test(body), false, 'no native color <input> remains in the mapping modal');
  assert.equal(body.includes('colorInput'), false, 'the retired colorInput variable is fully gone');
  assert.ok(body.includes('buildColorSwatchGrid('), 'the row builds a dot-swatch grid for the new-jar color');
});

test('openMappingModal: the color swatch grid prefills the bundle identity color and mirrors the jars page editColors idiom (append-as-custom-swatch, never a nearest-color guess)', () => {
  const body = openMappingModalBody();
  assert.ok(
    /identity\.kind === 'jar'\s*&&\s*isSafeColor\(identity\.color\)\s*\?\s*identity\.color\s*:\s*NEW_JAR_FALLBACK_COLOR/.test(
      body
    ),
    'initialColor prefers the bundle identity color, validated with isSafeColor (M18 F3 L5 rename)'
  );
  assert.ok(
    /PALETTE\.includes\(initialColor\)\s*\?\s*PALETTE\s*:\s*\[\s*\.\.\.PALETTE,\s*initialColor\s*\]/.test(body),
    'a non-preset bundle color is appended as a trailing custom swatch — mirrors jars-section-controller.js editColors'
  );
});

test('buildColorSwatchGrid: a radiogroup of role=radio dot buttons — the jars-page swatch-grid idiom, reimplemented locally (goldfinch://vault has no route to jars-create-controller.js)', () => {
  assert.ok(
    /function buildColorSwatchGrid\(colors, initialColor, ariaLabel, onSelect\) \{/.test(VAULT_RESTORE_JS),
    'buildColorSwatchGrid helper defined'
  );
  const start = VAULT_RESTORE_JS.indexOf('function buildColorSwatchGrid(colors, initialColor, ariaLabel, onSelect) {');
  const afterStart = VAULT_RESTORE_JS.slice(start);
  const endMatch = afterStart.match(/\n {2}\}\n/);
  assert.ok(endMatch, "buildColorSwatchGrid()'s closing brace found");
  const body = afterStart.slice(0, /** @type {number} */ (endMatch.index));
  assert.ok(body.includes(`setAttribute('role', 'radiogroup')`), 'the grid is a radiogroup');
  assert.ok(body.includes(`setAttribute('role', 'radio')`), 'each swatch is a radio');
  assert.ok(body.includes('vault-swatch-btn'), 'swatches use the vault-swatch-btn class (styled in vault.css)');
});

// ---------------------------------------------------------------------------
// M18 F3 L4, HAT fix 5 (live-walk operator feedback on the mapping modal): (1) a
// per-row conditional block that is `.hidden` in JS but never actually hidden on screen,
// because an unconditional author-origin `display` declaration always beats the UA
// stylesheet's `[hidden] { display: none }` regardless of specificity; (2) the Action
// select's DISPLAYED value must reflect the row's prefilled directive, never "Choose…";
// (3) the new-jar color control collapses to a single dot by default.
// ---------------------------------------------------------------------------

test('vault.css gates every mapping-row conditional block behind its own [hidden] override — the author-origin `display` rules alone can never defeat JS-toggled .hidden', () => {
  for (const cls of ['vault-mapping-newjar-row', 'vault-mapping-dest-row', 'vault-mapping-mode-row']) {
    assert.ok(
      new RegExp(`\\.${cls}\\[hidden\\]`).test(VAULT_CSS),
      `.${cls}[hidden] { display: none } exists — otherwise .hidden has zero visual effect`
    );
  }
});

test('vault.css gates the collapsible color swatch grid behind its own [hidden] override', () => {
  assert.ok(
    /\.vault-swatch-grid\[hidden\]/.test(VAULT_CSS),
    '.vault-swatch-grid[hidden] { display: none } exists (same author-origin-beats-UA gotcha, avoided from the start)'
  );
});

test('vault.css pins .vault-modal-body as the sole scroll region of the generic modal card, with title/status/actions fixed (M18 F3 L4, HAT fix 6) — the mapping modal keeps Cancel/Commit visible no matter how many bundle vaults it lists', () => {
  const cardBlock = /\.vault-modal-card\s*{[^}]*}/.exec(VAULT_CSS)?.[0] ?? '';
  assert.match(cardBlock, /flex-direction:\s*column/, '.vault-modal-card is a flex column so header/body/footer stack');
  const bodyBlock = /\.vault-modal-body\s*{[^}]*}/.exec(VAULT_CSS)?.[0] ?? '';
  assert.match(bodyBlock, /flex:\s*1 1 auto/, '.vault-modal-body is the flexible member that absorbs extra height');
  assert.match(
    bodyBlock,
    /overflow-y:\s*auto/,
    '.vault-modal-body scrolls its own overflow rather than growing the card'
  );
  for (const cls of ['vault-modal-title', 'vault-modal-status', 'vault-modal-actions']) {
    const block = new RegExp(`\\.${cls}\\s*{[^}]*}`).exec(VAULT_CSS)?.[0] ?? '';
    assert.match(
      block,
      /flex-shrink:\s*0/,
      `.${cls} is pinned (flex-shrink: 0) — never squeezed by the scrolling body`
    );
  }
});

test('openMappingModal: every row prefills a directive — the Action select is never left on the disabled "Choose…" placeholder', () => {
  const body = openMappingModalBody();
  assert.ok(
    /directiveSelect\.value\s*=\s*isGlobalSource\s*\?\s*'existing'\s*:\s*matchedExisting\s*\?\s*'existing'\s*:\s*'new'/.test(
      body
    ),
    "directiveSelect.value is set to the row's prefilled directive (global→existing, jar→new UNLESS a" +
      ' name-matched residue jar exists, in which case existing→that jar — HAT fix 7/DD3 rerun-recovery)'
  );
  assert.ok(
    /destSelect\s*&&\s*isGlobalSource\s*\)\s*destSelect\.value\s*=\s*GLOBAL_VAULT_ID/.test(body),
    "the global row's destination select is defaulted to GLOBAL_VAULT_ID (buildVaultSelect otherwise defaults to its first option, not necessarily Global)"
  );
  assert.ok(
    /else if\s*\(destSelect\s*&&\s*matchedExisting\)\s*destSelect\.value\s*=\s*matchedExisting\.vaultId/.test(body),
    "a name-matched jar row's destination select is defaulted to that residue jar's vaultId (HAT fix 7)"
  );
});

// ---------------------------------------------------------------------------
// M18 F3 L4, HAT fix 8: a jar row's "existing" destinations (and HAT-fix-7's rerun-recovery
// match) now source from jarRows + jarVaultPresence via the pure restoreDestinationOptions
// (src/shared/vault-page-model.js) — NOT from existingVaults, which DD2 ruling 3 forces empty
// on a fresh (not-set-up) adopt. The matching semantics themselves (trimmed/case-insensitive,
// first-hit-wins) are unit-tested at the pure-function level (vault-page-model.test.js); this
// suite only pins that openMappingModal actually delegates to it, for both rows it drives.
// ---------------------------------------------------------------------------

test('openMappingModal: a jar-sourced row builds its destination options AND rerun-recovery match via restoreDestinationOptions(jarRows, jarVaultPresence, …) — never existingVaults', () => {
  const body = openMappingModalBody();
  assert.ok(
    /const jarDest =\s*identity\.kind === 'jar'\s*\?\s*restoreDestinationOptions\(jarRows, jarVaultPresence, identity\.name\)\s*:\s*null/.test(
      body
    ),
    'jarDest is computed via restoreDestinationOptions against jarRows + jarVaultPresence, for jar rows only'
  );
  assert.ok(/:\s*jarDest\.options;/.test(body), "a jar row's destinationOptions come from jarDest.options");
  assert.ok(
    /const matchedExisting = isGlobalSource \? undefined : jarDest\.matched;/.test(body),
    'matchedExisting is jarDest.matched for a jar row, and is never computed for the global row'
  );
  assert.equal(/existingVaults\.find\(/.test(body), false, 'the old existingVaults.find() name-match is fully gone');
});

test('openMappingModal: a stale hasVault probe reply can never overwrite a row that has since moved on to a different directive/destination', () => {
  const body = openMappingModalBody();
  assert.ok(/let probeGeneration = 0/.test(body), 'a per-row generation counter exists');
  assert.ok(
    /probeGeneration\+\+/.test(body),
    'recompute() bumps the generation on every call, superseding any in-flight probe'
  );
  const staleGuards = [...body.matchAll(/if \(stale\(\)\) return;/g)];
  assert.equal(
    staleGuards.length,
    2,
    'both the resolve and reject branches of the hasVault probe drop a superseded reply'
  );
});

test('buildColorSwatchGrid: collapsed by default behind a dot toggle button with aria-expanded, expanding the radiogroup on click', () => {
  const start = VAULT_RESTORE_JS.indexOf('function buildColorSwatchGrid(colors, initialColor, ariaLabel, onSelect) {');
  const afterStart = VAULT_RESTORE_JS.slice(start);
  const endMatch = afterStart.match(/\n {2}\}\n/);
  assert.ok(endMatch, "buildColorSwatchGrid()'s closing brace found");
  const body = afterStart.slice(0, /** @type {number} */ (endMatch.index));
  assert.ok(body.includes('vault-swatch-toggle'), 'a toggle button renders the collapsed single-dot state');
  assert.ok(body.includes('vault-swatch-dot'), 'the toggle shows the selected color as a dot');
  assert.ok(body.includes(`setAttribute('aria-expanded', 'false')`), 'the toggle starts collapsed');
  assert.ok(body.includes(`grid.hidden = true`), 'the swatch grid starts hidden behind the toggle');
  assert.ok(body.includes(`grid.hidden = false`), 'clicking the toggle expands the grid');
  assert.ok(
    /ev\.key === 'Escape'.*close\(true\)/s.test(body),
    'Escape collapses the grid back to the dot (and does not also close the enclosing modal)'
  );
  assert.ok(/onSelect\(color\);\s*close\(true\);/.test(body), 'selecting a swatch collapses the grid back to the dot');
});

// ---------------------------------------------------------------------------
// M18 F3 L6 (smoke polish 2): the single-vault Export branch surfaces its own on-page notice
// (it used to close bare, no notice — the whole-profile branch was the only one that told the
// operator anything happened), and the page notice gets a dismiss control so it doesn't have to
// wait for the next render() to go away.
// ---------------------------------------------------------------------------

test('openExportModal: a successful single-vault export sets a notice naming the exported vault, mirroring the whole-profile branch', () => {
  // Flight 2 Leg 1 (DD4): openExportModal moved to vault-restore-controller.js, and its
  // former bare `pendingNotice = …` writes now go through the injected setNotice(text)
  // callback (design review HIGH — the second state coupling vault.js's render() reads).
  const start = VAULT_RESTORE_JS.indexOf('function openExportModal(vaults) {');
  assert.ok(start !== -1, 'openExportModal(vaults) found');
  const afterStart = VAULT_RESTORE_JS.slice(start);
  const endMatch = afterStart.match(/\n {2}\}\n/);
  assert.ok(endMatch, "openExportModal()'s closing brace found");
  const body = afterStart.slice(0, /** @type {number} */ (endMatch.index));
  assert.ok(
    /setNotice\(`Exported \$\{select\.selectedOptions\[0\]\.textContent\}\.`\)/.test(body),
    "the single-vault success branch calls setNotice naming the selected option's own label"
  );
  assert.equal(
    /Single-vault result keeps its OLD/.test(body),
    false,
    'the old bare-close-no-notice branch comment is gone'
  );
});

// M18 F3 L6 (smoke polish 3): the single-vault pendingNotice above was being set but never
// painted — the whole-profile branch called handle.close(); refresh(); itself, but the
// single-vault branch only called handle.close(), so refresh() (which triggers the render()
// that paints pendingNotice) never ran for it. Fixed by hoisting a single shared
// handle.close(); refresh(); out of the if/else so both success paths reach it exactly once.
test('openExportModal: both export success branches reach a single shared handle.close()+refresh(), not their own', () => {
  const start = VAULT_RESTORE_JS.indexOf('function openExportModal(vaults) {');
  assert.ok(start !== -1, 'openExportModal(vaults) found');
  const afterStart = VAULT_RESTORE_JS.slice(start);
  const endMatch = afterStart.match(/\n {2}\}\n/);
  assert.ok(endMatch, "openExportModal()'s closing brace found");
  const body = afterStart.slice(0, /** @type {number} */ (endMatch.index));

  const okStart = body.indexOf('if (res && res.ok) {');
  assert.ok(okStart !== -1, 'the res.ok success block is found');
  const okBlock = body.slice(okStart);

  assert.ok(
    /\} else \{\s*setNotice\(`Exported \$\{select\.selectedOptions\[0\]\.textContent\}\.`\);.*\n\s*\}\n\s*\/\/[^\n]*\n\s*handle\.close\(\);\s*\n\s*refresh\(\);\s*\n\s*return;/s.test(
      okBlock
    ),
    'after the if/else, a single shared handle.close(); refresh(); runs before the return — the ' +
      'single-vault branch no longer ends with its own bare handle.close()'
  );

  // The res.ok block itself must contain exactly one handle.close()+refresh() pair (the shared
  // one above) — the earlier `res.locked` branch's own close+refresh lives outside this block
  // and returns early, so it can never double-close alongside the shared call.
  assert.equal((okBlock.match(/handle\.close\(\);/g) || []).length, 1, 'the res.ok block closes exactly once');
  assert.equal((okBlock.match(/refresh\(\);/g) || []).length, 1, 'the res.ok block refreshes exactly once');

  const lockedMatch = body.match(/res\.locked[\s\S]*?handle\.close\(\);\s*refresh\(\);\s*return;/);
  assert.ok(lockedMatch, 'the res.locked branch keeps its own separate close+refresh+early-return');
});

test('render(): the pending page notice renders a dismiss control (the "close" icon button, aria-label Dismiss) alongside the role=status message', () => {
  const start = VAULT_JS.indexOf('function render(state) {');
  const afterStart = VAULT_JS.slice(start);
  const endMatch = afterStart.match(/\n {2}\}\n/);
  const body = afterStart.slice(0, /** @type {number} */ (endMatch.index));
  assert.ok(
    /el\('span', undefined, pendingNotice\)\)\.setAttribute\('role', 'status'\)/.test(body),
    'the message span keeps role=status'
  );
  assert.ok(
    /iconButton\('close', 'Dismiss', \(\) => notice\.remove\(\)\)/.test(body),
    'a dismiss icon button (aria-label Dismiss, via iconButton) removes the notice element on click'
  );
});

test('ICON_PATHS defines a "close" glyph for the page notice\'s dismiss button', () => {
  assert.ok(/close:\s*\[/.test(VAULT_JS), 'a close icon entry exists in ICON_PATHS');
});

// ---------------------------------------------------------------------------
// Leg 3 HAT fix 3: openModal moves focus INTO the dialog on open (APG: a dialog receives
// focus when it opens). Before this fix, document.activeElement stayed on the invoking
// button — which lives OUTSIDE `backdrop` in #vault-root — so the Escape/Tab-trap keydown
// handler (bound on `backdrop`) never received the keypress until focus happened to land
// inside by some other means. The operator hit this live on the browser-import modals
// (Escape did nothing; Cancel worked). Source-scan invariant — no DOM/jsdom harness exists
// for this page (this file's own house style above).
// ---------------------------------------------------------------------------

/** Extract openModal's own function body (up to its matching 2-space-indent closing brace) —
 * the same technique the ruling-9/openMappingModal tests above use. */
function openModalBody() {
  const start = VAULT_JS.indexOf('function openModal(opts) {');
  assert.ok(start !== -1, 'openModal(opts) found');
  const afterStart = VAULT_JS.slice(start);
  const endMatch = afterStart.match(/\n {2}\}\n/);
  assert.ok(endMatch, "openModal()'s closing brace found");
  return afterStart.slice(0, /** @type {number} */ (endMatch.index));
}

test('openModal: a focus-on-open statement exists, positioned AFTER document.body.appendChild(backdrop)', () => {
  const body = openModalBody();
  const appendIndex = body.indexOf('document.body.appendChild(backdrop);');
  assert.ok(appendIndex !== -1, 'sanity: the backdrop append call is found');

  // The on-open move: focus the first FOCUSABLES_SELECTOR match inside `card`, else (nothing
  // focusable at all) the card itself — never left on the invoker / <body>.
  const focusOnOpen = /focusables\[0\]\.focus\(\);\s*\}\s*else\s*\{\s*card\.tabIndex\s*=\s*-1;\s*card\.focus\(\);/;
  const match = focusOnOpen.exec(body);
  assert.ok(match, 'a focus-on-open statement (first focusable in card, else the card itself) is present');
  assert.ok(
    /** @type {number} */ (match.index) > appendIndex,
    'the focus-on-open statement runs AFTER document.body.appendChild(backdrop) — the dialog must already be in the tree'
  );

  // Non-vacuous: the pre-fix body ends its own default-focus logic differently (bodyWrap /
  // firstBody / cancelBtn.focus()) — assert that shape is fully gone, so this test cannot pass
  // against the old defect.
  assert.equal(body.includes('firstBody'), false, 'the old bodyWrap-scoped default-focus variable is gone');
  assert.equal(
    /else cancelBtn\.focus\(\);/.test(body),
    false,
    'the old "first-in-body-else-Cancel" fallback shape is gone'
  );
});

test('openModal: the on-open focus move and the Tab-trap query the SAME FOCUSABLES_SELECTOR — one shared definition, no drift', () => {
  const body = openModalBody();
  const selectorDecls = [...body.matchAll(/const FOCUSABLES_SELECTOR =/g)];
  assert.equal(selectorDecls.length, 1, 'exactly one FOCUSABLES_SELECTOR declaration');
  assert.ok(
    /'button:not\(\[disabled\]\), select:not\(\[disabled\]\), input:not\(\[disabled\]\), textarea:not\(\[disabled\]\), a\[href\]'/.test(
      body
    ),
    'the shared selector excludes disabled controls and includes real links, matching the APG focusables set'
  );
  const queriesOfShared = [...body.matchAll(/card\.querySelectorAll\(FOCUSABLES_SELECTOR\)/g)];
  assert.equal(
    queriesOfShared.length,
    2,
    'both the Tab-trap and the on-open focus move query card.querySelectorAll(FOCUSABLES_SELECTOR)'
  );
});
