// Accessibility audit harness — injects axe-core into the running app over the
// loopback MCP automation surface and diffs violations against a curated baseline.
// (Origin: DD3 — the MCP `injectScript`/`evaluate` tools run in the guest MAIN
// WORLD via `webContents.executeJavaScript`, which is CSP-immune for direct eval,
// so we can inject axe into the running renderer without `<script>`-tag CSP.)
//
// Baseline-diff gate (DD7): rather than failing on ANY violation, the harness
// diffs each violation's per-node target selectors against a small, hand-curated
// committed ACCEPTED allowlist ({ id, selector, reason }, optional state). A
// violation node is "accepted" only when some ACCEPTED entry matches its rule id
// AND its node selector (state as an optional tiebreak); any unmatched
// (id, node-selector) pair is a NEW finding and fails the gate. The allowlist is
// curated and REVIEWED IN THE PR — it is never auto-dumped from raw axe output
// (a `--update` golden-dump would churn and get rubber-stamped, so there isn't
// one). Matching is per node, so an accepted selector never suppresses a
// different, unaccepted node of the same rule id.
//
// Usage:
//   npm run a11y                       # full rule set (verify-leg sweep)
//   npm run a11y -- --rules=button-name,aria-valid-attr-value
//   npm run a11y -- --tags=wcag2a,wcag2aa
//   npm run a11y -- --url=http://127.0.0.1:8000/   # media fixture to load
//   npm run a11y -- --restart-states              # ALSO audit the restart-pending and
//                                                  # restart-confirm privacy-panel states
//                                                  # (opt-in; mutates then restores isolate)
//   npm run a11y -- --target=goldfinch://settings  # audit a guest <webview>
//                                                  # target by URL substring
//                                                  # instead of the chrome
//   npm run a11y -- --target=goldfinch://automation # likewise, the Automation page
//
// Exit codes (squawk 0031 — apparatus failure must be distinguishable from a
// red run):
//   0 — clean: every violation node is in the ACCEPTED baseline
//   1 — NEW violations found (not in the ACCEPTED baseline)
//   2 — apparatus/setup failure (fail()): could not attach, target/tool not
//       found, admin key missing, etc. — the audit did not run to completion
//
// `nested-interactive` is ALWAYS disabled: the tab strip's role="tab" wrapping
// a focusable close <button> is an accepted, documented APG pattern (see
// missions/.../legs/01-tab-strip-a11y.md "Cross-Leg Note"). With no --rules /
// --tags filter the harness runs axe's full default rule set (minus that one),
// which is what the verify-a11y leg gates on.
//
// PREREQUISITES — the ATTACH + env-key model (the app is launched out-of-band;
// this script attaches to its loopback MCP server). This gate is
// real-environment / verify-only and is NOT part of headless CI.
//   1. Launch the app with the automation surface bound + a dev key minted:
//        GOLDFINCH_AUTOMATION_ADMIN=1 GOLDFINCH_AUTOMATION_DEV_MINT=1 npm run dev:automation
//      It prints ONE line:  AUTOMATION_DEV_MINT {"key":"<jarKey>","adminKey":"<adminKey>"}
//   2. Export the key the audit needs:
//        export GOLDFINCH_MCP_ADMIN_KEY=<adminKey>   # default chrome 6-state sweep (admin)
//        export GOLDFINCH_MCP_KEY=<jarKey>           # --target guest mode (jar)
//   3. Serve the media fixture (tests/behavior/fixtures/a11y-media/) on :8000:
//        python3 -m http.server 8000 --directory tests/behavior/fixtures/a11y-media
//   4. npm run a11y
//   (Endpoint override: GOLDFINCH_MCP_URL / GOLDFINCH_MCP_PORT, default :49707 —
//   same contract as scripts/mcp-example-client.mjs.)
//
// The default sweep audits the chrome states only (getChromeTarget is admin-only, so
// the ADMIN key is required); `--target` guest mode uses a jar key (or admin). The
// menu-overlay SHEET states are SKIPPED BY RULING (squawk 0045) — `evaluate`/
// `injectScript` are refused on any sheet wcId, unconditionally, at every tier
// (CLAUDE.md § MCP automation, M15 F3), so axe can never be injected into one; the
// script prints a notice listing the skipped labels instead of treating that refusal
// as an apparatus failure. NOTE: `goldfinch://settings` and `goldfinch://automation`
// are the INTERNAL session. They ARE auditable via `--target=goldfinch://settings` (or `…automation`) under
// the ADMIN key (admin's engine runs allowInternal, so `evaluate` reaches internal
// guests); a JAR key cannot — jar keys never see the internal session. The default
// chrome sweep — what this gate gates on — never depended on a settings-guest run.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { connectAutomation, callTool } from './lib/mcp-client.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DEFAULT_FIXTURE_URL = 'http://127.0.0.1:8000/';

// ---------- argv ----------
function argValue(flag) {
  const hit = process.argv.find((a) => a.startsWith(`${flag}=`));
  return hit ? hit.slice(flag.length + 1) : null;
}
const rulesArg = argValue('--rules');
const tagsArg = argValue('--tags');
const fixtureUrl = argValue('--url') || DEFAULT_FIXTURE_URL;
// A reasonable image path inside the fixture, used to force the lightbox open.
const fixtureImageUrl = new URL('bird.png', fixtureUrl).href;
// --target=<url-substring>: audit an already-loaded guest page/<webview> target
// (e.g. goldfinch://settings, goldfinch://automation) instead of the chrome index.html renderer (DD7).
const targetArg = argValue('--target');
// Mission 20 Flight 2 Leg 4 (DD15): --tls-url=<https url> drives the
// `cert-blocked` chrome state (a TLS fixture navigation, e.g. `serve-tls.mjs`
// with no --insecure-tls-fixtures) — a SECOND process the default sweep
// cannot assume is running, so it is opt-in and skipped with a printed
// notice when absent (never an apparatus failure).
const tlsUrlArg = argValue('--tls-url');
// Sortie 02 leg 2 (R2-3): --restart-states audits the privacy panel in the restart-pending and
// restart-confirm states. Opt-in because it TEMPORARILY flips the live profile's isolate setting
// (restored in a finally); the default sweep is unchanged.
const restartStatesArg = process.argv.includes('--restart-states');

// axe `runOnly` selector: rules take precedence over tags; omit for the full set.
let runOnly = null;
if (rulesArg) {
  runOnly = {
    type: 'rule',
    values: rulesArg
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  };
} else if (tagsArg) {
  runOnly = {
    type: 'tag',
    values: tagsArg
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  };
}

// Apparatus/setup failure — attach, target discovery, missing key, etc. Exit 2,
// distinct from the violations-found exit (1), so a caller can tell "not run"
// from "red" (squawk 0031).
function fail(msg) {
  console.error(`a11y-audit: ${msg}`);
  process.exit(2);
}

// ---------- curated a11y baseline (DD7) ----------
// Hand-curated allowlist of accepted, pre-existing violations. A violation node
// is suppressed ONLY when an entry matches the rule `id` AND the node `selector`
// (with `state` as an optional tiebreak — when set, the entry only matches that
// UI state). Curated + reviewed in the PR — never auto-dumped.
//
// Reconciled against the live `npm run a11y` run on 2026-06-07 (Flight 4, leg
// verify-integration). The 5 structural app-shell entries were CONFIRMED present
// in the live run (16 matching nodes across base-chrome/media-panel/privacy-panel/
// lightbox). The 2 scrollable-region-focusable entries did NOT fire in the gate's
// states — they only trigger when the scroll region actually overflows, which the
// gate's empty privacy/lightbox states don't; they are kept PRE-ACCEPTED (mission
// Known Issue stands) so they don't surface as NEW if a future overflow state is
// audited. Curated + reviewed in the PR — never auto-dumped. Unused entries are
// harmless (an entry that matches nothing never suppresses anything).
const ACCEPTED = [
  // ~8 moderate structural app-shell findings: the browser chrome is an app shell,
  // not a document, so it has landmark/heading/region advisories that are accepted
  // exceptions (cf. the committed nested-interactive disable). Confirmed live
  // 2026-06-07; targets verified against src/renderer/index.html ids.
  { id: 'region', selector: '#tabs', reason: 'app-shell tab strip sits outside a landmark; accepted chrome exception' },
  {
    id: 'region',
    selector: '#brand',
    reason: 'app-shell brand pill sits outside a landmark; accepted chrome exception'
  },
  {
    id: 'region',
    selector: '#address-wrap',
    reason: 'app-shell address bar sits outside a landmark; accepted chrome exception'
  },
  // Mission 15's bookmarks bar was never reconciled into this allowlist when it
  // shipped, leaving every chrome-mode run red (squawk 0074). Same app-shell
  // exception class as #tabs/#brand/#address-wrap above — role="group" is not a
  // landmark, and the bar sits outside one by the same frozen-chrome-shell
  // rationale.
  {
    id: 'region',
    selector: '#bookmarks-bar',
    reason: 'app-shell bookmarks bar sits outside a landmark; accepted chrome exception'
  },
  // Mission 25 Flight 1: the sr-only description beside the vault indicator has
  // text only while a retired admin lock exists (an empty #kebab-update-note
  // raises nothing, which is why that sibling needs no entry). Same app-shell
  // exception class as #tabs/#brand/#address-wrap above.
  {
    id: 'region',
    selector: '#vault-indicator-note',
    reason: 'app-shell sr-only description beside the vault indicator; accepted chrome exception'
  },
  // NOTE (M05 F8 cutover): the old chrome `#page-context-menu` region entry was
  // retired with the chrome-DOM menus — the page-context state now audits the
  // menu-overlay SHEET document. The three state-scoped `#sheet-menu` entries
  // below are its successors, confirmed live 2026-07-02 (Leg 5 CP4 run): the
  // sheet's `menu`-template states fire the same region advisory the chrome
  // menu did — a transient role="menu" popup overlay is not document content
  // requiring a landmark (the same accepted-chrome-exception class as
  // #tabs/#brand). The `info-popup` (site-info) and `input-dialog`
  // (new-container) templates raise NO findings (role="dialog" content is
  // outside the region rule's scope) — no entries needed for them.
  {
    id: 'region',
    selector: '#sheet-menu',
    state: 'sheet:kebab',
    reason:
      'transient role="menu" sheet overlay (kebab); floating menu needs no landmark — chrome #page-context-menu precedent. Menuitem roles/names/keyboard nav raise no violations.'
  },
  {
    id: 'region',
    selector: '#sheet-menu',
    state: 'sheet:container',
    reason:
      'transient role="menu" sheet overlay (container picker); floating menu needs no landmark — chrome #page-context-menu precedent.'
  },
  {
    id: 'region',
    selector: '#sheet-menu',
    state: 'sheet:page-context',
    reason:
      'transient role="menu" sheet overlay (page context); floating menu needs no landmark — direct successor of the retired chrome #page-context-menu entry.'
  },
  {
    id: 'region',
    selector: '#sheet-menu',
    state: 'sheet:tab-context',
    reason:
      'transient role="menu" sheet overlay (tab context menu, M09 Flight 5 Leg 1); same accepted-chrome-exception class as the other menu-template sheet states.'
  },
  // The two `html` entries below are deliberately STATE-UNSCOPED: they match the
  // chrome document in every chrome state AND the sheet document in the sheet
  // states (the sheet is a transient popup layer, not a document with main/h1).
  {
    id: 'landmark-one-main',
    selector: 'html',
    reason: 'browser chrome shell has no single <main> landmark; accepted app-shell exception'
  },
  {
    id: 'page-has-heading-one',
    selector: 'html',
    reason: 'browser chrome shell has no document <h1>; accepted app-shell exception'
  },
  // 2× serious scrollable-region-focusable (WCAG 2.1.1) — mission Known Issue: a
  // scroll container that isn't keyboard-focusable. Not reproduced by the gate's
  // current (no-overflow) privacy-panel/lightbox states as of 2026-06-07; kept
  // pre-accepted so a future overflow-state audit doesn't flag them as NEW.
  {
    id: 'scrollable-region-focusable',
    selector: '#privacy-body',
    state: 'privacy-panel',
    reason:
      'privacy-panel scroll body not keyboard-focusable; mission Known Issue (not gate-reproduced w/o overflow content)'
  },
  {
    id: 'scrollable-region-focusable',
    selector: '#lightbox-stage',
    state: 'lightbox',
    reason:
      'lightbox scroll stage not keyboard-focusable; mission Known Issue (not gate-reproduced w/o overflow content)'
  }
];

// ---------- pick the renderer target (chrome mode, admin) ----------
// The chrome+sheet sweep drives the app shell, which is reachable only via the
// admin-only getChromeTarget tool — it returns { wcId, kind: 'chrome', url }.
async function getChromeWcId(client) {
  const { value, isError } = await callTool(client, 'getChromeTarget', {});
  if (isError || !value || typeof value.wcId !== 'number') {
    fail(
      'getChromeTarget did not return a chrome wcId' +
        (isError ? ` (isError: ${JSON.stringify(value)})` : '') +
        ' — getChromeTarget is ADMIN ONLY, so set GOLDFINCH_MCP_ADMIN_KEY (and launch with ' +
        'GOLDFINCH_AUTOMATION_ADMIN=1) for the chrome sweep.'
    );
  }
  return value.wcId;
}

// ---------- pick a guest target by URL substring (DD7, --target mode) ----------
// Selects a guest tab whose URL contains `substring` (e.g. a fixture host)
// instead of the chrome. Assumes the guest is ALREADY loaded — this mode does no
// fixture navigate and drives none of the chrome's state functions (a guest has
// no togglePanel/togglePrivacy/openLightbox).
//
// NOTE (internal session): with the ADMIN key, `--target=goldfinch://settings` (or `goldfinch://automation`) works
// (admin enumerateTabs lists the internal tab and `evaluate` reaches it via
// allowInternal). With a JAR key the internal session is invisible and unreachable,
// so an internal-page target cannot be found; use the admin key for those.
async function getGuestWcId(client, substring) {
  const { value: tabs, isError } = await callTool(client, 'enumerateTabs', {});
  if (isError || !Array.isArray(tabs)) {
    fail(`enumerateTabs failed${isError ? ` (isError: ${JSON.stringify(tabs)})` : ''}.`);
  }
  const tab = tabs.find((t) => t && typeof t.url === 'string' && t.url.includes(substring));
  if (!tab || typeof tab.wcId !== 'number') {
    fail(
      `no guest tab with a url containing "${substring}" found via enumerateTabs — is it loaded? ` +
        '(internal goldfinch:// pages are visible only under the ADMIN key — a jar key never sees the ' +
        'internal session; see the getGuestWcId note.)'
    );
  }
  return tab.wcId;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- sheet discovery/dismissal machinery — REMOVED (squawk 0045) ----------
// This script used to discover the menu-overlay sheet's wcId (via `enumerateWindows`)
// and dismiss each sheet state with a synthesized Escape keydown evaluated IN the
// sheet document (SHEET_NODE_IDS / SHEET_DISMISS_EXPR / SHEET_CLOSED_EXPR). Both are
// gone: `evaluate`/`injectScript` are refused on ANY sheet wcId, UNCONDITIONALLY, at
// every tier (`src/main/automation/resolve.js`'s `isSheetContents` guard — CLAUDE.md
// § MCP automation, "READABLE BUT NOT SCRIPTABLE since M15 F3"), so axe could never be
// injected into a sheet state and the sheet-side dismiss/close-check expressions could
// never run either. Driving the discovery/dismiss machinery only to hit that refusal
// killed the whole run (exit 2) before the chrome states' results were even reported —
// see the SHEET_STATES skip notice below, which is what replaced this.

// Evaluate an expression in the target tab's main world via the eval tool. The
// MCP `evaluate` tool runs `webContents.executeJavaScript` (no CDP), natively
// awaits a returned Promise, and brings the JSON-serializable result back as JSON
// text (unwrapped here). An in-page throw surfaces as isError.
async function evaluate(client, wcId, expression) {
  const { value, isError } = await callTool(client, 'evaluate', { wcId, expression });
  if (isError) {
    throw new Error(`evaluate failed: ${typeof value === 'string' ? value : JSON.stringify(value)}`);
  }
  return value;
}

// ---------- run axe in the current DOM state ----------
async function runAxe(client, wcId, axeSource, stateLabel) {
  // (Re)inject axe per state — injectScript makes NO persistence guarantee
  // (mcp-tools.js), so the inject-then-run pair (DD2) must be re-done each state
  // exactly as the old CDP path re-evaluated axeSource every state. Pair the
  // inject IMMEDIATELY with the run; do not assume window.axe survives a gap.
  const { isError: injectErr, value: injectVal } = await callTool(client, 'injectScript', {
    wcId,
    script: axeSource
  });
  if (injectErr) {
    throw new Error(
      `injectScript(axe) failed for state "${stateLabel}": ${
        typeof injectVal === 'string' ? injectVal : JSON.stringify(injectVal)
      }`
    );
  }
  const opts = { rules: { 'nested-interactive': { enabled: false } } };
  if (runOnly) opts.runOnly = runOnly;
  // Capture each node's target SELECTORS (not just a count) so allowlist matching
  // is by id + selector, per node. axe `target` is a CrossTreeSelector[] and
  // shadow-DOM entries are themselves arrays (arrays-of-arrays), so flatten
  // before join or a shadow target collapses into a malformed "#a #b,#c".
  const expr = `axe.run(document, ${JSON.stringify(opts)}).then(r => r.violations.map(v => ({
    id: v.id, impact: v.impact, help: v.help,
    count: v.nodes.length,
    nodes: v.nodes.map(n => n.target.flat(Infinity).join(' '))
  })))`;
  const violations = await evaluate(client, wcId, expr);
  return (violations || []).map((v) => ({ ...v, state: stateLabel }));
}

// ---------- drive the UI into each state, audit, aggregate ----------
async function main() {
  let client;
  try {
    client = await connectAutomation();
  } catch (e) {
    fail(
      `${e.message} — is the app running with the automation surface? Launch ` +
        '`GOLDFINCH_AUTOMATION_ADMIN=1 GOLDFINCH_AUTOMATION_DEV_MINT=1 npm run dev:automation` and ' +
        'export the printed key (this gate needs the live GUI).'
    );
  }

  const axeSource = readFileSync(join(__dirname, '..', 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');

  const allViolations = [];

  try {
    if (targetArg) {
      // Guest mode (DD7): the target is an already-loaded guest tab (e.g. a
      // fixture page). It has none of the chrome's state-driving functions, so we
      // skip the multi-state chrome sweep entirely — just inject axe and audit its current
      // DOM once (no fixture navigate, no UI driving).
      const wcId = await getGuestWcId(client, targetArg);
      allViolations.push(...(await runAxe(client, wcId, axeSource, `guest:${targetArg}`)));
    } else {
      // Chrome mode: acquire the chrome renderer's wcId (admin-only), load the
      // media fixture so the media panel has something to catalog, then drive the
      // renderer into each state and audit. Navigation MUST go through the chrome
      // renderer's own `navigate()` global (which opens a guest tab from the
      // chrome shell) and then audit the CHROME wcId — NOT the `navigate` MCP
      // drive tool, which navigates a guest tab by wcId (different semantics).
      const wcId = await getChromeWcId(client);

      await evaluate(client, wcId, `navigate(${JSON.stringify(fixtureUrl)})`);
      await sleep(2500); // let the guest load + the media scan populate

      // The media & privacy panels are mutually exclusive (togglePrivacy(true)
      // closes the media panel) and renderPrivacy() early-returns while collapsed,
      // so each state must be opened and audited separately — NOT by toggling the
      // .collapsed class directly. Drive the renderer's own functions through the
      // explicit evaluate-reachable seam (the `Object.assign(globalThis, {...})`
      // block at the bottom of src/renderer/renderer.js — a module's top-level
      // fns are NOT page globals; the seam publishes the closed set this script
      // calls, reachable in the main world by executeJavaScript).

      // 1) Base chrome.
      allViolations.push(...(await runAxe(client, wcId, axeSource, 'base-chrome')));

      // 2) Media panel open (media cards / iconBtn / media-pick controls render).
      await evaluate(client, wcId, 'togglePanel(true)');
      await sleep(400);
      allViolations.push(...(await runAxe(client, wcId, axeSource, 'media-panel')));

      // 3) Privacy panel open (pShields() renders the Shields switches).
      await evaluate(client, wcId, 'togglePrivacy(true)');
      await sleep(400);
      allViolations.push(...(await runAxe(client, wcId, axeSource, 'privacy-panel')));

      // 4) Lightbox open on a fixture image (dialog + transport controls render).
      await evaluate(
        client,
        wcId,
        `openLightbox({ url: ${JSON.stringify(fixtureImageUrl)}, name: 'fixture', label: 'fixture' })`
      );
      await sleep(400);
      allViolations.push(...(await runAxe(client, wcId, axeSource, 'lightbox')));

      // NOTE (M05 F7 cutover): the former find-bar state was REMOVED. The find UI now
      // lives in a main-owned overlay WebContentsView (find-overlay.html), which is not
      // MCP-addressable by construction (never in tabViews; getChromeTarget returns only
      // the chrome), so axe cannot be injected into it through this apparatus. Overlay
      // a11y conformance rests on the DD12 verbatim attribute carry-over from the audited
      // chrome bar (role="search", aria-live/aria-atomic count, button labels) + the HAT
      // keyboard/focus pass. The chrome sweep stays green and meaningful on the chrome.

      // 5) DevTools button visible (pin it; default is unpinned so the toolbar button is .hidden).
      // Audits the button's static a11y — accessible name + valid aria-pressed (NOT aria-expanded).
      // The lightbox state (state 4) leaves the lightbox OPEN; close it so unrelated nodes
      // don't pollute this state. applyToolbarPins is a top-level renderer fn
      // (window global, like togglePanel/closeLightbox) and toggles .hidden on
      // els.toggleDevtools per pins.devtools (Leg 2), so pinning un-hides the button for axe.
      // We do NOT open DevTools (no detached window in the gate) — the unpressed static a11y is
      // the target. This state mutates live toolbar visibility and does not restore the
      // default pin map afterward — harmless, since the client closes immediately below.
      await evaluate(client, wcId, 'closeLightbox()');
      await sleep(200);
      await evaluate(client, wcId, 'applyToolbarPins({ media: true, shields: true, devtools: true })');
      await sleep(400);
      allViolations.push(...(await runAxe(client, wcId, axeSource, 'devtools-button')));

      // 5b) Downloads indicator button visible (M11 F1 Leg 3). The button is
      // .hidden until a download is in-flight/recent; showDownloadsIndicatorForAudit()
      // injects a synthetic completed entry (the forceShowForAudit seam, mirroring
      // the devtools-button pin above) so axe can exercise the button's static a11y:
      // accessible name + aria-haspopup="dialog" + aria-expanded="false".
      await evaluate(client, wcId, 'showDownloadsIndicatorForAudit()');
      await sleep(200);
      allViolations.push(...(await runAxe(client, wcId, axeSource, 'downloads-button')));

      // 5c) Load-failure surface (Mission 20 F1 Leg 2, DD13/AC11). Navigating
      // to a restricted port is instant and deterministic (no port probing,
      // no network dependency) — ERR_UNSAFE_PORT fires synchronously.  Placed
      // LAST in the chrome-mode sequence (design review): nothing after it
      // needs a loaded guest, so no navigate-back and no media re-scan timing
      // risk.
      await evaluate(client, wcId, `navigate(${JSON.stringify('http://127.0.0.1:1/')})`);
      await sleep(1000);
      allViolations.push(...(await runAxe(client, wcId, axeSource, 'load-failure')));

      // 5d) Cert-blocked interstitial (Mission 20 F2 Leg 4, DD15). Opt-in:
      // needs a SECOND process (a TLS fixture the app was launched WITHOUT
      // --insecure-tls-fixtures against, e.g.
      // `node tests/behavior/fixtures/web-compat/serve-tls.mjs --port <T>`)
      // — skipped with a printed notice, never an apparatus failure, when
      // --tls-url= is not given. Audits the same panel as 5c) but on the
      // MORE SPECIFIC cert-blocked classification (#load-failure-view-cert /
      // -advanced included).
      if (tlsUrlArg) {
        await evaluate(client, wcId, `navigate(${JSON.stringify(tlsUrlArg)})`);
        await sleep(1000);
        allViolations.push(...(await runAxe(client, wcId, axeSource, 'cert-blocked')));
      } else {
        console.log('\na11y-audit: skipping cert-blocked state — no --tls-url=<https url> given.');
      }

      // 5e) Crashed-guest surface (Mission 20 F3 Leg 2/4, DD1/DD11). The active
      // tab is whichever tab 5c)/5d) left active (a real failed load) —
      // harmless, since showCrashPanelForAudit() stamps a synthetic crash
      // record over whatever state that tab was already in (the same
      // forceShowForAudit-style precedent as the downloads-button/load-failure
      // states above) and renders the panel's crash branch directly, with no
      // real process signal or navigation needed.
      await evaluate(client, wcId, 'showCrashPanelForAudit()');
      await sleep(400);
      allViolations.push(...(await runAxe(client, wcId, axeSource, 'crashed')));

      // 5f) Hung-tab notice bar (Mission 20 F3 Leg 2/4, DD3/DD11).
      // showHangNoticeForAudit() stamps the active tab's synthetic hung flag
      // and projects the bar directly — no real renderer hang needed.
      await evaluate(client, wcId, 'showHangNoticeForAudit()');
      await sleep(400);
      allViolations.push(...(await runAxe(client, wcId, axeSource, 'hung')));

      // 5g) Restart-to-apply privacy-panel states (sortie 02 leg 2, R2-3). OPT-IN via
      // --restart-states; runs LAST among the chrome states so a failure can't disturb the rest.
      // Needs isolation IN FORCE (isolateEffective === true) so that switching the configured
      // value off creates a genuine restart-pending state; skipped with a message otherwise.
      // The mutation is wrapped in try/finally that restores isolate:true and closes the panel.
      // The first activation of Restart now ONLY opens the confirm state (the second would
      // relaunch the app) — this script never performs the second activation.
      if (restartStatesArg) {
        const st = await evaluate(client, wcId, 'window.goldfinch.shieldsIsolationState()');
        if (!st || st.isolateEffective !== true) {
          console.log(
            '\na11y-audit: skipping --restart-states — isolateEffective is not true ' +
              `(got ${JSON.stringify(st)}); launch with isolation in force (default Shields, no operator override).`
          );
        } else {
          try {
            await evaluate(client, wcId, `navigate(${JSON.stringify(fixtureUrl)})`);
            await sleep(2500);
            await evaluate(client, wcId, 'window.goldfinch.shieldsSet({ isolate: false }).then(() => true)');
            await evaluate(client, wcId, 'togglePrivacy(true)');
            await sleep(500);
            allViolations.push(...(await runAxe(client, wcId, axeSource, 'privacy-panel-restart-pending')));

            await evaluate(client, wcId, "document.getElementById('shields-restart').click()");
            await sleep(300);
            allViolations.push(...(await runAxe(client, wcId, axeSource, 'privacy-panel-restart-confirm')));
          } finally {
            try {
              await evaluate(client, wcId, 'window.goldfinch.shieldsSet({ isolate: true }).then(() => true)');
              await evaluate(client, wcId, 'togglePrivacy(false)');
            } catch (e) {
              console.error(`a11y-audit: WARNING — could not restore isolate:true / close the panel: ${e.message}`);
            }
          }
        }
      }

      // 6-10) Menu-overlay SHEET states — SKIPPED BY RULING, not run (squawk 0045).
      // Every popup menu renders in the transparent sheet WebContentsView. This
      // array is kept as the RECORD of what is not covered (each state's would-be
      // open path, for reference) — the loop that used to open a state from the
      // chrome, inject axe into the sheet, and dismiss it sheet-side no longer
      // runs. `evaluate`/`injectScript` are refused on ANY sheet wcId,
      // UNCONDITIONALLY, at every tier (`src/main/automation/resolve.js`'s
      // `isSheetContents` guard — CLAUDE.md § MCP automation, "READABLE BUT NOT
      // SCRIPTABLE since M15 F3"), so axe can never be injected into a sheet
      // state. Treating that refusal as an apparatus failure used to kill the
      // whole run (exit 2) before the chrome states' results were even reported;
      // see the skip notice below instead.
      const SHEET_STATES = [
        // M15 F1 Leg 3 FD ruling (flight-log-recorded): the two bookmark sheet
        // states are placed FIRST — BEFORE sheet:kebab — so this flight's new
        // surfaces get real audit coverage instead of being masked by the
        // pre-existing sheet:kebab secret-sheet refusal (legs 1/2 both
        // recorded that `resolve.js`'s `isSheetContents` guard throws on the
        // very first sheet-wcId read, which halts this whole loop and was
        // never this flight's to fix — see the flight log). Both bookmark
        // states raise no chrome-side trigger element in this audit path.
        // sheet:bookmark-edit (M15 F1 Leg 2, flight DD4): the quick-edit
        // popover — the FIRST-EVER anchored modal card. Dialog-style,
        // Escape-dismissible; labeled name/url fields + Remove/Done. Opens
        // with a synthetic NON-SECRET bookmark row (id/name/url are all this
        // leg's own, already-public data — nothing sensitive rides this state).
        { label: 'sheet:bookmark-edit', open: 'openBookmarkEditOverlayForAudit()' },
        // sheet:bookmarks-overflow (M15 F1 Leg 3, DD9): the bar's overflow
        // chevron menu — 'menu' template family (shares menuNode with
        // kebab/container/page-context/tab-context). Opens with a synthetic
        // NON-SECRET row (this leg's own already-public data shape) so the
        // roving item list renders.
        { label: 'sheet:bookmarks-overflow', open: 'openBookmarksOverflowOverlayForAudit()' },
        { label: 'sheet:kebab', open: 'openKebabOverlay(0)' },
        { label: 'sheet:container', open: 'openContainerOverlay(0)' },
        { label: 'sheet:site-info', open: 'openSiteInfoOverlay()' },
        { label: 'sheet:new-container', open: 'openNewContainerOverlay()' },
        // The audit hook builds a representative full-section synthetic params
        // payload (link + selection + editable + spelling-suggestions + Inspect).
        { label: 'sheet:page-context', open: 'openPageContextMenuForAudit()' },
        // M09 Flight 5 Leg 1: the tab context menu. The audit hook builds a
        // representative synthetic model (items-to-right + non-empty stack) so
        // all five items render, mirroring the page-context hook's synthetic params.
        { label: 'sheet:tab-context', open: 'openTabContextMenuForAudit()' },
        // M12 F3 Leg 4 (first-run-setup, DD9): the two new setup sheets. vault-set is the
        // master-password entry (dialog-style, Escape-dismissible); vault-recovery-show is
        // the read-only, DISMISS-DISABLED one-time key display (only its explicit
        // acknowledge closes it). Both raise no chrome-side trigger element — the audit hooks
        // open them directly (openVault*OverlayForAudit, the evaluate-seam additions).
        { label: 'sheet:vault-set', open: 'openVaultSetOverlayForAudit()' },
        { label: 'sheet:vault-recovery-show', open: 'openVaultRecoveryShowOverlayForAudit()' },
        // M12 F3 Leg 5 (access-keys, DD9): the two new access-key sheets. vault-stepup is the
        // step-up master-password re-auth (dialog-style, Escape-dismissible); vault-accesskey-
        // show is the read-only, DISMISS-DISABLED one-time minted-secret display
        // (only its explicit acknowledge closes it). Both raise no chrome-side trigger — the
        // audit hooks open them directly (openVault*OverlayForAudit, the evaluate-seam additions).
        { label: 'sheet:vault-stepup', open: 'openVaultStepupOverlayForAudit()' },
        { label: 'sheet:vault-accesskey-show', open: 'openVaultAccessKeyShowOverlayForAudit()' },
        // M12 F4 Leg 1 (export-import, DD9): the import-bundle secret entry. Dialog-style,
        // Escape-dismissible; secretKind radios + a secret field + Import/Cancel. Raises no
        // chrome-side trigger element — the audit hook opens it directly.
        { label: 'sheet:vault-import-unlock', open: 'openVaultImportUnlockOverlayForAudit()' },
        // M12 F4 Leg 2 (key-rotation, DD9): the two new rotation sheets. vault-change-master is
        // the old + new master-password entry; vault-recover is the recovery-key + new-master
        // entry. Both dialog-style, Escape-dismissible; three password fields + submit/cancel.
        // Recovery rotation's step-up reuses vault-stepup (already covered above). Raise no
        // chrome-side trigger — the audit hooks open them directly.
        { label: 'sheet:vault-change-master', open: 'openVaultChangeMasterOverlayForAudit()' },
        { label: 'sheet:vault-recover', open: 'openVaultRecoverOverlayForAudit()' },
        // M18 F2 L4 (compromise-mode rotation, DD4/DD9): the two compromise credential
        // sheets. vault-compromise is the master branch (current + new + confirm + the
        // recovery switch link); vault-compromise-recover is the recovery branch
        // (recovery key + new + confirm). Both dialog-style, Escape-dismissible, with a
        // danger-styled "Rotate everything" submit and an aria-live pending note. Raise
        // no chrome-side trigger — the audit hooks open them directly.
        { label: 'sheet:vault-compromise', open: 'openVaultCompromiseOverlayForAudit()' },
        { label: 'sheet:vault-compromise-recover', open: 'openVaultCompromiseRecoverOverlayForAudit()' },
        // M12 F4 Leg 3 (admin-key-provision, DD9): the one-time admin-key display. Read-only,
        // DISMISS-DISABLED (only its explicit acknowledge closes it); the master-password step-up
        // reuses vault-stepup (already covered above). Raises no chrome-side trigger — the audit hook
        // opens it directly.
        { label: 'sheet:vault-adminkey-show', open: 'openVaultAdminKeyShowOverlayForAudit()' },
        // M14 F1 L2 (auth-challenges): the HTTP basic-auth credential prompt.
        // Dialog-style, Escape-dismissible; host/realm context line + labeled
        // username/password fields + Sign in/Cancel (modal-card contract). Raises
        // no chrome-side trigger — the audit hook opens it directly with a
        // synthetic NON-SECRET host/realm model.
        { label: 'sheet:auth-basic', open: 'openAuthBasicOverlayForAudit()' },
        // M14 F1 L3 (client-cert): the TLS client-certificate chooser. A roving
        // role="menu" list (vault-picker shape: labeled subject/issuer rows + a
        // separated Cancel row), Escape-dismissible. Raises no chrome-side
        // trigger — the audit hook opens it with a synthetic display-string row.
        { label: 'sheet:cert-picker', open: 'openCertPickerOverlayForAudit()' },
        // M20 F2 L3 (TLS trust override, DD11/DD3): the proceed-despite-a-cert-
        // error card — the flight's one security-decision channel. Dialog-style,
        // Escape-dismissible; heading/body/error line + Back to safety/Proceed
        // (modal-card contract). Raises no chrome-side trigger — the audit hook
        // opens it with a synthetic NON-SECRET host/error/title/body model.
        // RECORDED FOR THE SKIP LIST, NOT COVERAGE: the card itself is refused to
        // every automation op at every tier (DD3/DD10 — cert-override never joins
        // AUTOMATABLE_MENU_TYPES), so this entry is skipped like every other
        // secret-sheet state below.
        { label: 'sheet:cert-override', open: 'openCertOverrideOverlayForAudit()' },
        // M20 F2 L4 (DD9/DD10): the read-only certificate summary card. Fixed
        // layout (status line + scrollable rows + Close), Escape-dismissible.
        // Raises no chrome-side trigger — the audit hook opens it with a
        // synthetic, already-public-shaped certificate-summary model.
        // RECORDED FOR THE SKIP LIST LIKE EVERY SHEET STATE HERE (squawk 0045
        // — evaluate/injectScript, which axe injection needs, stay refused on
        // ANY sheet wcId unconditionally, even though DD10 admits cert-viewer
        // for readDom/readAxTree/captureScreenshot): axe-core auditing of any
        // sheet state stays out of reach regardless of the (menuType × op)
        // gate — see CLAUDE.md's "readable but not scriptable" note.
        { label: 'sheet:cert-viewer', open: 'openCertViewerOverlayForAudit()' },
        // M11 Flight 1 Leg 3: the downloads popup. openDownloadsOverlayForAudit()
        // force-shows a capped synthetic completed list then opens the role="dialog"
        // popup (filename-open + folder buttons, a keyboard-scrollable overflow
        // region, and the footer).
        // role="dialog" content raises no region advisory (info-popup/input-dialog
        // precedent), so no ACCEPTED entry is expected.
        { label: 'sheet:downloads', open: 'openDownloadsOverlayForAudit()' }
      ];
      // Skip notice (squawk 0045): print once, list every skipped label, and do NOT
      // call state.open / findSheetWcId / runAxe / evaluate on a sheet wcId — the
      // sheet loop never runs in the live path. The chrome states above already ran
      // to completion; their results are reported normally below.
      console.log(
        `\na11y-audit: skipping ${SHEET_STATES.length} sheet state(s) — unauditable by axe per ` +
          'ruling (CLAUDE.md § MCP automation, M15 F3: evaluate/injectScript refused on any ' +
          `sheet wcId, unconditionally, at every tier): ${SHEET_STATES.map((s) => s.label).join(', ')}`
      );
    }
  } finally {
    await client.close();
  }

  // ---------- partition: accepted (baseline) vs NEW, PER NODE (DD7) ----------
  // Explode every violation into per-node (id, selector, state) pairs and match
  // each pair independently against ACCEPTED. A pair is accepted iff some entry
  // shares the same id AND selector (and, when the entry sets `state`, the same
  // state). Per-node matching means an accepted selector NEVER suppresses a
  // different, unaccepted node of the same rule id.
  const accepted = [];
  const newPairs = [];
  for (const v of allViolations) {
    for (const selector of v.nodes) {
      const pair = { id: v.id, selector, state: v.state, impact: v.impact, help: v.help };
      const isAccepted = ACCEPTED.some(
        (e) => e.id === v.id && e.selector === selector && (e.state === undefined || e.state === v.state)
      );
      (isAccepted ? accepted : newPairs).push(pair);
    }
  }

  // ---------- report ----------
  console.log(
    `\na11y-audit — ${runOnly ? `${runOnly.type}s: ${runOnly.values.join(',')}` : 'full rule set'} (nested-interactive disabled)` +
      (targetArg ? ` — guest target containing "${targetArg}"` : '')
  );

  if (accepted.length > 0) {
    console.log(`\n${accepted.length} accepted (baseline) violation node(s) — informational:`);
    for (const p of accepted) {
      console.log(`  [${p.state}] ${p.id} — ${p.impact || 'n/a'} — ${p.selector}`);
    }
  }

  if (newPairs.length === 0) {
    console.log('\nNo NEW violations — every violation node is in the ACCEPTED baseline. ✅');
    process.exit(0);
  }

  console.log(`\n${newPairs.length} NEW violation node(s) — not in the ACCEPTED baseline:`);
  for (const p of newPairs) {
    console.log(`  [${p.state}] ${p.id} — ${p.impact || 'n/a'} — ${p.selector} — ${p.help}`);
  }
  process.exit(1);
}

main().catch((e) => fail(e.message));
