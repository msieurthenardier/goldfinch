# Leg: site-scoped-cookies

**Status**: completed
**Flight**: [Site-scoped Cookies card in the privacy panel](../flight.md)

## Objective
Make the privacy panel's Cookies card count, list and clear only the tab's own site's cookies, through one main-side site predicate shared by `privacy-cookies` and `privacy-clear-cookies`. Remove the third-party figure and **Clear third-party**, and add a note plus an **All cookies in this jar** link to `goldfinch://jars`.

## Context
- Flight DDs in scope: all (DD1–DD9). Read `../flight.md` → Design Decisions in full before starting; this leg implements them, it does not re-decide them.
- The defect: `src/main/register-browser-ipc.js` `gate.owningChrome.handle('privacy-cookies', …)` — "`const all = await wc.session.cookies.get({});`" then "`const isThird = !!firstParty && domain !== firstParty;`". This counts every cookie in the jar, and calls every cookie not on the page's domain third-party. `privacy-clear-cookies` (same file, next registration) clears with the same query and predicate, so "Clear third-party" deletes every other site's cookies in the jar.
- `registrableDomain` / `hostnameOf` come from `src/main/trackers.js` and are injected into `registerBrowserIpc` by `src/main/main.js` (`const { registrableDomain, hostnameOf, classify } = require('./trackers');`, destructured at `register-browser-ipc.js:59-60`).
- The Architect probed the real `registrableDomain`:
  - `127.0.0.1`, `127.0.0.2` and `localhost` give three distinct sites.
  - `.example.com` gives `example.com`.
  - `about:blank` and `file:` give `''`.
  - `new URL('https://[::1]/').hostname` is `[::1]` (with brackets).
  - `new URL('goldfinch://jars').hostname` is `jars`.
- Jars-page panel id (`src/renderer/pages/jars-tabs.js` — "`const panelId = 'jar-' + row.id + '--' + panel.id;`"):
  - `row.id` is the raw container id, and the cookies panel id is `'cookies'`.
  - A fresh load's `trySelectHash` (`jars-section-controller.js`) selects that tab.
  - An unknown id is a silent no-op.
- `src/renderer/renderer.js` is at `RENDERER_LINE_BUDGET` (1448, counted as `split(/\r?\n/).length`; `test/helpers/renderer-line-budget.js`): zero headroom.
- This is the sortie's only autonomous leg. The HAT follows (Leg 2).

## Inputs
- Branch `sortie/12-site-scoped-cookie-card` from `main` @ `69ea2eb`, clean apart from the sortie directory.
- The sortie 02 fixture: `tests/behavior/fixtures/third-party-cookies/` (`serve.mjs`, `gen-certs.mjs`, `README.md`).

## Outputs
- New `src/main/site-cookies.js` (Electron-free CJS), exporting:
  - `siteOf(url, { registrableDomain, hostnameOf })`
  - `isSiteCookie(cookie, site, { registrableDomain })`
  - The exact names are up to the Developer. They must be pure and injected.
- New `test/unit/site-cookies.test.js`.
- `src/main/register-browser-ipc.js`: both handlers rewritten, and `EMPTY_COOKIES` / `EMPTY_COOKIES_REFUSAL` take the new shape.
- `src/renderer/chrome/privacy-controller.js`:
  - The Cookies section, `fetchCookies` and `clearCookies` change.
  - `isInternalPageUrl` becomes a direct import, and `openJarsPage` becomes a dep.
- `src/renderer/chrome/overlay-menus.js`: `openJarsPage(fragment?)`.
- `src/renderer/renderer.js`: one dep line swapped. The line count must not change.
- Tests: `test/unit/register-browser-ipc.test.js`, `test/unit/privacy-controller.test.js`, plus a drift guard for the jars panel id (in either file, or its own file).
- Docs: only the hits from the grep in step 7, plus one CLAUDE.md line.
- Flight log entry for this leg.

## Acceptance Criteria

**Site predicate (DD1, DD4)**
- [x] AC1: The helper answers a site only for an `http:`/`https:` URL. Any other scheme, or an unparsable or empty URL, gives `''`.
  - IPv6 brackets are stripped before `registrableDomain`.
  - `isSiteCookie` compares `registrableDomain(cookie.domain without its leading dot) === site`. It is false whenever `site` is `''` or not a string.
  - Unit cases use the REAL `registrableDomain`/`hostnameOf` from `src/main/trackers.js`:
    - same host
    - subdomain
    - leading-dot domain
    - sibling subdomain: a `www.example.com` page matches a `mail.example.com` cookie
    - PSL tenant: `a.github.io` ≠ `b.github.io`
    - `127.0.0.1` ≠ `127.0.0.2`
    - `localhost`
    - `https://[::1]/` against a cookie domain `::1`
    - `goldfinch://jars`, `about:blank`, `file:///x`, `''`, `null`, a number

**`privacy-cookies` (DD1, DD2, DD5)**
- [x] AC2: Both handlers take the site from `siteOf(wc.getURL())` and ignore any payload `url`. A test shows a payload `url` on another site changes nothing.
- [x] AC3: `privacy-cookies` answers `{ site, count, list }`.
  - `count` is the number of the jar's cookies for which `isSiteCookie` is true.
  - `list` holds only those cookies as `{ name, domain, secure, session }`, with no `third` and no `value` field, sorted by domain then name, and capped at 300.
  - The empty and refusal shape is `{ site: '', count: 0, list: [] }`.
  - The existing test "privacy channels retain their exact empty/no-tab return shapes" is **renamed** to state the new shape, not deleted and re-added. The gate-matrix assertions at `register-browser-ipc.test.js` ~1078-1084 are updated.
  - The internal-session refusal and the `owningChrome` registration are unchanged.
- [x] AC4: Scenario (charter criterion 1). A fake jar holds cookies of `a.test`, `.b.test` and `c.test`, and the tab's `getURL()` is `https://d.test/`. `privacy-cookies` answers `site: 'd.test'`, `count: 0`, `list: []`.
  - With `getURL()` `about:blank` it answers `site: ''`, `count: 0`, whereas today every cookie counts as first-party.

**`privacy-clear-cookies` (DD3, DD4)**
- [x] AC5: `privacy-clear-cookies` takes `{ webContentsId, scope, site }`. It removes cookies only when:
  - `typeof scope === 'string' && scope === 'site'`, and
  - `typeof site === 'string' && site !== '' && site === siteOf(wc.getURL())`.

  When that holds, it removes exactly the cookies `privacy-cookies` would count, and answers `{ removed: n }`.
- [x] AC6: Scenario (charter criteria 2 and 3), through the real gate fixture (`test/helpers/ipc-gate-fixture.js`).
  - Setup: a fake jar holds cookies of the page's site (`a.test`, including a `.a.test` and a `www.a.test` cookie) and of `b.test`. The page is `https://www.a.test/`.
  - Clearing with `{ scope: 'site', site: 'a.test' }` calls `cookies.remove` only for the `a.test` cookies. Afterwards every `b.test` cookie remains and `privacy-cookies` answers `count: 0`. The `removed` count equals the earlier `count`.
- [x] AC7: Each of the following removes nothing (zero `cookies.remove` calls) and answers `{ removed: 0 }`:
  - `scope` `'third'`, `'all'`, `['site']`, `{}` or missing
  - `site` missing, `''`, `['a.test']`, `{}`, a number, or `'b.test'` (a mismatch: the page has navigated)
  - a page at `about:blank`

  The array and object payloads go through the real gate fixture and handler, not a mock (CLAUDE.md planning rule).

**Panel (DD2, DD3, DD6, DD8)**
- [x] AC8: The Cookies section renders:
  - Main line: `This site (<site>): N cookies`, or `1 cookie` for one. When `site` is `''` it reads `No site` instead.
  - When `count` is greater than the rows rendered (50): `showing the first 50 of N`.
  - Rows read `<name> — <domain>`, with no `[1st]`/`[3rd]` prefix.
  - The fixed note: *"Cookies other sites set inside this page can't be told apart from their cookies elsewhere."*
  - All text is set with `textContent` (or the existing `escapeHtml` helpers). No page-supplied string reaches `innerHTML` unescaped.
- [x] AC9: Exactly one cookie-clear button, labelled **Clear this site's cookies**.
  - It is absent when `site` is `''`, and disabled when `count` is 0.
  - On click it sends `privacyClearCookies({ webContentsId: tab.wcId, scope: 'site', site: <the site from the response this card rendered> })`, then re-fetches (as today).
  - No **Clear third-party** or **Clear all cookies** button exists.
  - **Clear site storage** is unchanged.
- [x] AC10: An **All cookies in this jar** link-styled button is present for a web tab whose `tab.container` is not a burner. It is absent for burner tabs, internal tabs and tabs with no container.
  - Clicking it calls the injected `openJarsPage('jar-' + container.id + '--cookies')`.
  - `overlay-menus.js` `openJarsPage(fragment)` calls `createTab('goldfinch://jars#' + fragment, null, { trusted: true })` when `fragment` is a non-empty string, and `createTab('goldfinch://jars', null, { trusted: true })` otherwise. The kebab's existing call is unchanged.
- [x] AC11: Drift guard. A test builds the cookies panel id with the jars page's own rule and asserts it equals the chrome's fragment for the same container id. It either calls an exported helper, or makes a source-scan of `jars-tabs.js` that throws rather than passing vacuously when the template is not found (CLAUDE.md drift-guard pattern).
  - It also asserts that `isInternalPageUrl('goldfinch://jars#jar-x--cookies')` is true.
- [x] AC12: `renderer.js`:
  - Its line count (`split(/\r?\n/).length`) is **unchanged** at 1448.
  - The one changed line is the `createPrivacyController({…})` dep `isInternalPageUrl`, which becomes `openJarsPage: (fragment) => pageActions.openJarsPage(fragment)`.
  - `privacy-controller.js` imports `isInternalPageUrl` from `../../shared/url-safety.js` directly.
  - The 41-entry evaluate seam is untouched, and `seam-contract.test.js` / `vault-restore-workflow-invariants.test.js` pass unchanged.
- [x] AC13: Shared mechanism (DD8). These are unchanged:
  - the persistent Shields section (`shields-section.js`, patched in place, `#privacy-body`'s first child)
  - the Trackers, Third-party domains, Fingerprinting, Permissions and Jar (New identity) sections
  - `fetchCookies`'s trigger points

  Every existing `privacy-controller.test.js` and `shields-section` test passes, except the cookie-shape mocks (`privacy-controller.test.js` ~185, ~193) and any assertion of the old Cookies copy, which are updated, not deleted.

**Gates, docs, live**
- [x] AC14: On the STAGED tree (`git add` first), these are all green: `npm test`, `npm run typecheck`, `npm run lint`, `npm run format:check`.
- [x] AC15: Docs:
  - `grep -rn -i "privacy-cookies\|privacy-clear-cookies\|Clear third-party\|Clear all cookies\|Stored:" CLAUDE.md docs/ README.md`, and each hit is updated or judged unrelated in the flight log.
  - CLAUDE.md gains one sentence where the privacy panel's cookie behaviour fits (e.g. the DD8 partition note under cross-cutting facts). It states that the Cookies card is site-scoped through one main-side predicate (`site-cookies.js`), that the site comes from `wc.getURL()`, and that the clear echoes the displayed `site`.
- [x] AC16: Live smoke (DD9) in Goldfinch dev mode, with results recorded in the flight log. Every existing apparatus primitive is exercised against the new state (project rule).

## Verification Steps
- AC1–AC13: `node --test test/unit/site-cookies.test.js test/unit/register-browser-ipc.test.js test/unit/privacy-controller.test.js test/unit/seam-contract.test.js`, then the full `npm test`.
- AC12: `node -e "console.log(require('fs').readFileSync('src/renderer/renderer.js','utf8').split(/\r?\n/).length)"` prints 1448, and `git diff --stat src/renderer/renderer.js` shows `1 insertion(+), 1 deletion(-)`.
- AC14: `git add -A && npm test && npm run typecheck && npm run lint && npm run format:check`.
- AC16: the live smoke below.

### Live smoke (AC16)

**Launch.** Goldfinch dev mode, per the operator's standing preference:
- `npm run dev:automation` with `GOLDFINCH_AUTOMATION_DEV_MINT=1` and `GOLDFINCH_AUTOMATION_ADMIN=1`.
- Capture the printed keys and attach with `connectAutomation()` env-key scripts (`scripts/lib/mcp-client.mjs`). **Never** use the registered `goldfinch-dev` MCP server.
- Launch with the fixture's TLS flag (`--insecure-tls-fixtures`; see the fixture README and `docs/dev-testing.md`).
- Pick a free MCP port and a free fixture port first. Other Goldfinch instances may hold 49707/49708.
- Run `gen-certs.mjs` if the certs are missing or expired.
- Start `serve.mjs --port {fx} --log <session-scratch>/fx.jsonl`.

**Steps,** all in one persistent jar:
1. Open `https://localhost:{fx}/b/set-fp`, then `https://127.0.0.1:{fx}/a/set-fp`.
2. Open `https://127.0.0.2:{fx}/health`, then open the privacy panel through admin chrome `evaluate` (click the toolbar's privacy button).
3. **Observe** the Cookies section's text through admin chrome `readDom`/`evaluate`. It reads `This site (127.0.0.2): 0 cookies`, the clear button is disabled, and no other site's cookies are listed.
4. Switch to the `127.0.0.1` tab. The card reads `This site (127.0.0.1): 3 cookies`, listing `a_lax`, `a_none` and `a_strict`.
5. Press **Clear this site's cookies** (chrome `evaluate` click). The card then reads 0.
6. Revisit `https://localhost:{fx}/b/set-fp`. The fixture log's `cookieNames` for that request still includes `b_fp`, so site B survived.
7. Revisit `https://127.0.0.1:{fx}/a/set-fp`. Its `cookieNames` is empty, so site A was cleared.
8. Click **All cookies in this jar**. A new `goldfinch://jars` tab opens, and in it (admin `readDom`/`readAxTree` on the internal tab) the jar's Cookies tab button `jar-<id>--cookies-tab` is `aria-selected="true"`.
9. Open a burner tab (any fixture URL) and confirm that the link is absent there.

**Exercise every primitive at least once against this state:**
- `enumerateWindows` (record `keyboardFocus`) and `enumerateTabs`
- `openTab`, `navigate`, `activateTab`
- `evaluate` and `readDom` (chrome and a tab)
- `readAxTree`
- `captureScreenshot` (a tab) and `captureWindow` (the panel visible)
- `findInPage` / `stopFindInPage` on a fixture page
- `scroll`, `click`, `typeText`/`pressKey` on a fixture page
- `getZoom`, `getHistory`, `closeTab`

The toast is unobservable (standing list) and is not asserted.

**Hygiene.**
- Shut down the app and the fixture you started (by your own PIDs).
- Redact any `AUTOMATION_DEV_MINT` key lines from any log you keep.
- Keep evidence under `<session-scratch>`, never in the repo.

## Implementation Guidance

0. **Design-review incorporations (Developer review, 2026-12-16 — read first; these refine the ACs above).**
   - **Harness for AC4/AC6/AC7 (was high).** `register-browser-ipc.test.js` `makeHarness` injects an identity `registrableDomain: (host) => host` (~line 162), and its fake session's `cookies.get` / `remove` are hard-wired (`async () => []` and a no-op), with a constant `getURL` (~lines 16-26). Extend `makeHarness` with options, leaving defaults unchanged so no other test moves:
     - `cookies` (a mutable array that `get` reads; `remove(url, name)` splices the matching entry out and records `[url, name]`);
     - `url` (a mutable value `getURL()` reads, so a test can "navigate");
     - `registrableDomain` / `hostnameOf` (the new cookie tests pass the REAL ones from `src/main/trackers.js`).
     The NF7 gate-matrix test (~1078, which passes a payload `url` and asserts `firstParty`) is rewritten around `site`; it can serve AC2. AC4 also includes a `.d.test` cookie that IS counted, so the scenario is not only zeros. The real-gate refusals (another window's chrome, a page sender) are asserted for `privacy-clear-cookies` in its new payload shape.
   - **Link styling.** The **All cookies in this jar** control reuses `pButton` (`button.text-btn.small`). There is no new CSS and `styles.css` is not touched. Read "link-styled" in AC10 as this.
   - **Disabled clear.** `pButton` has no disabled argument. Set `b.disabled = true` on the returned button when `count` is 0.
   - **Escaping (AC8).** `pSection`, `pBigStat` and `pList` write through `escapeHtml` into `innerHTML` (`privacy-controller.js` ~604-637). The site line goes through `pSection`'s `main` (escaped) and the rows through `pList` (escaped). The note and the buttons use `textContent`. One panel test injects the REAL `escapeHtml` (from wherever `renderer.js` imports it) and renders a cookie whose `name` and `domain` contain `<img src=x onerror=alert(1)>`, then asserts no `img` element / unescaped `<` in the rendered HTML. Other tests keep the pass-through stub.
   - **Panel harness (AC9/AC10).** In `privacy-controller.test.js`:
     - `deps` gains `openJarsPage: (f) => calls.push(['openJarsPage', f])` and drops `isInternalPageUrl` (~248).
     - `privacyCookies` becomes configurable and returns `{ site, count, list }`. The fixtures at ~214 (`tabA.privacy.cookies`) and ~287 (`fullCookies`) move to the new shape.
     - The `controller.clearCookies('site')` test (~337, asserting `url: h.tabA.url`) becomes a test that **clicks the rendered Clear button** and asserts the payload is exactly `{ webContentsId, scope: 'site', site }`. That is the user's trigger for the DD3 echo. A direct `clearCookies()` call does not satisfy AC9.
     - A test **clicks the rendered link** and asserts `['openJarsPage', 'jar-jar-a--cookies']`. There are fixtures for a persistent jar, a burner (`container.burner`), an internal tab and `container: null`.
     - The render predicate is `isWebTab(tab) && tab.container && typeof tab.container.id === 'string' && tab.container.id && !tab.container.burner`. With no container the link is **not rendered** (ruling; not rendered disabled).
     - Assert that `fetchCookies` sends exactly `{ webContentsId }`, and that a render after Clear shows the re-fetched count.
   - **Drift guard (AC11).** `jars-tabs.js` exports only `createJarTabs` and builds the id inline, and the sortie does not change the jars page, so use a source-scan that throws when the `'jar-' + row.id + '--' + panel.id` template is not found (in `privacy-controller.test.js` or its own small file). Do not use `encodeURIComponent` on the fragment, because jar ids are slugs. Record that in a one-line code comment.
   - **IPv6 (AC1, step 2).** The real `hostnameOf('https://[::1]/')` and `registrableDomain('[::1]')` both keep the brackets, so `siteOf` strips `[`/`]` from the hostname BEFORE `registrableDomain`. The removal-URL bracket test asserts the exact URL string passed to `remove` (`https://[::1]/`).
   - **Live smoke (AC16) specifics.**
     - Launch: `npm run dev:automation -- --insecure-tls-fixtures` (`scripts/dev-launch.mjs` translates it).
     - Every `openTab` in steps 1-8 passes an explicit **persistent** `jarId`. `openTab` with no `jarId` opens the current default jar, which may be Burner (`docs/mcp-automation.md` ~650). The dev profile restores earlier tabs (`docs/dev-testing.md` ~159).
     - The burner tab in step 9: `openTab` with no `jarId` only if Burner is the default; otherwise use admin chrome `evaluate` of the seam's `makeBurner`.
     - Chrome actions go through admin `evaluate` on the `getChromeTarget` wcId. The privacy toggle is `#toggle-privacy`. The Clear and All-cookies buttons are found by their text (no new ids; the panel's DOM is not a frozen contract, but adding ids is out of scope).

1. **Helper.**
   - Write `src/main/site-cookies.js` (CJS, Electron-free, injected `registrableDomain`/`hostnameOf`) and its tests (AC1).
   - `siteOf`: parse with `new URL`, inside a `try`. Require protocol `http:` or `https:`, strip `[`/`]` from the hostname, then `registrableDomain(hostname)`. Return `''` on anything else.
2. **Handlers** (`register-browser-ipc.js`):
   - Replace both bodies (AC2–AC7) and the `EMPTY_COOKIES` constants. Keep the `owningChrome` registrations, `webContentsIdOfPayload`, the refusal values (in the new shape), the internal-session check and the per-cookie `try` in the removal loop.
   - The removal URL construction (`${cookie.secure ? 'https' : 'http'}://${host}${cookie.path || '/'}`) is unchanged. IPv6 host-only cookies may need brackets in that URL: add them when `host` contains `:` (and cover it with one test).
3. **Panel** (`privacy-controller.js`):
   - `fetchCookies` drops the `url` field.
   - `clearCookies()` takes no scope argument. It reads `tab.privacy.cookies.site`, and returns without a call when that is falsy.
   - Rebuild the Cookies section builder (AC8–AC10), and add `openJarsPage` to the controller's deps.
   - `isInternalPageUrl` becomes `import { isInternalPageUrl } from '../../shared/url-safety.js';`. Check the controller's existing imports for the right specifier shape: this is a `file://` chrome module, so it uses disk-relative paths.
4. **`overlay-menus.js`**: `openJarsPage(fragment)`, per AC10.
5. **`renderer.js`**: the one-line swap (AC12).
   - If lint then flags `isInternalPageUrl` as unused in `renderer.js`: it is still used at lines 182, 511 and 532, so it should not be. If it does, **stop and report `[BLOCKED:renderer-budget]`** rather than compacting other lines.
6. **Tests:**
   - Update and rename per AC3/AC13.
   - Add AC4/AC6/AC7 through the real gate fixture, and the AC11 drift guard.
   - Panel tests: link present / absent (persistent jar, burner, internal, no container), the button's payload, the copy strings, `No site`, singular/plural and the 50-row note.
7. **Docs** (AC15).
8. **Gates** on the staged tree (AC14), then **live smoke** (AC16). Record the results in the flight log's Leg 1 entry.

## Edge Cases
- **Page at `about:blank` / an internal page / `data:`**: `site: ''`, count 0, no clear button. The internal session is refused earlier anyway.
- **Navigation between render and click**: the clear's `site` no longer matches `siteOf(wc.getURL())`, so it removes nothing. Then `fetchCookies` re-renders.
- **Partition copies of this site under other top-level sites** (DD7): counted and cleared. This is accepted, and the tests do not try to tell them apart.
- **Host-only vs domain cookies**: `cookie.domain` is `a.test` for host-only cookies and `.a.test` for domain cookies. Both match after stripping the leading dot.
- **Cookie on a public suffix itself** (e.g. a domain of `github.io`): `registrableDomain` decides. Do not special-case it.
- **More than 300 matches**: `count` is the full number, `list` is capped at 300 and the panel renders 50, with the "showing the first 50 of N" line.
- **Legacy Default jar** (`container.id === 'default'`): the link's fragment is `jar-default--cookies`, which is valid.

## Files Affected
- `src/main/site-cookies.js` - new pure helper
- `src/main/register-browser-ipc.js` - two handlers, `EMPTY_COOKIES*`
- `src/renderer/chrome/privacy-controller.js` - Cookies section, `fetchCookies`, `clearCookies`, deps and imports
- `src/renderer/chrome/overlay-menus.js` - `openJarsPage(fragment?)`
- `src/renderer/renderer.js` - one dep line swapped (count unchanged)
- `test/unit/site-cookies.test.js` - new
- `test/unit/register-browser-ipc.test.js` - shapes, scenarios, refusals
- `test/unit/privacy-controller.test.js` - mocks, copy, button, link; drift guard (here or own file)
- `CLAUDE.md` (+ any doc hits) - one sentence

## Citation Audit
Checked against `main` @ `69ea2eb` on 2026-12-16:
- `register-browser-ipc.js`: `EMPTY_COOKIES` at line 15; deps at 59-60; `privacy-cookies` at ~827 and `privacy-clear-cookies` just after.
- `privacy-controller.js`: `fetchCookies` ~138, `clearCookies` ~149, the Cookies section ~553-568, the `isInternalPageUrl` use at 523.
- `renderer.js`: the `createPrivacyController({` dep `isInternalPageUrl` at 582, `pageActions =` at 504; `isInternalPageUrl` is also used at 182, 511 and 532.
- `overlay-menus.js`: `openJarsPage` at 201-203.
- `jars-tabs.js`: the `panelId` template at ~153.
- `main.js`: the `./trackers` require at 23.
- Tests: `register-browser-ipc.test.js` empty-shape test ~822, gate matrix ~1078; `privacy-controller.test.js` mocks ~185 and ~193.

All present; no drift.
