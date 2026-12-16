# Sortie: Site-scoped Cookies card in the privacy panel

**Status**: in-flight

## Charter

### Outcome
The privacy panel's Cookies card counts and clears only cookies that belong to the site in the tab, so pressing a button there can no longer sign the operator out of other sites in the same jar.

### Why Now
Operator report (2026-12-16): on https://center-label.com/ (a site that sets no cookies) the card read ~300 "third-party" cookies. Cause: `privacy-cookies` (`src/main/register-browser-ipc.js`, `gate.owningChrome.handle('privacy-cookies', …)` — "`const all = await wc.session.cookies.get({});`") reads every cookie in the tab's jar and labels any cookie whose registrable domain differs from the page's as third-party; those are other sites' ordinary first-party cookies. `privacy-clear-cookies` (same file) uses the same jar-wide query and predicate, so **Clear third-party** deletes every other site's cookies in the jar. Present since the first privacy panel (`70f666f`). Squawk 0131 (2026-10-06) relabeled the same symptom "Stored: …" on the diagnosis that the number was CHIPS partition copies, which missed the jar-wide query.

### Success Criteria
- [ ] On a site that sets no cookies, in a jar that holds other sites' cookies, the card's counts and list show none of those other sites' cookies.
- [ ] Pressing any clear button on site A leaves an unrelated site B's cookies in the same jar untouched.
- [ ] Each clear button removes exactly what the card counts for it, and is labelled that way (including **Clear all cookies**, today also jar-wide).
- [ ] The jar-wide view is still one step away (`goldfinch://jars` → Cookies), and the panel never presents a jar-wide figure as this site's.

### Constraints
- Never claim a cookie belongs to this site's partition when Electron cannot tell (DD8 of sortie 02: no partition key in the cookie API); showing less is acceptable, guessing is not.
- No cookie value in the panel (unchanged).
- Both channels keep their `owningChrome` gate class and act on the tab named in the request; no change to the boundary.
- The `goldfinch://jars` Cookies panel is unchanged.

---

## Pre-Flight

### Objective
Rescope the privacy panel's Cookies card from "the whole jar, split by whether a cookie's domain matches the page" to "this site's cookies": one count, one list and one clear button that share a single site predicate, evaluated in main. The third-party cookie figure and **Clear third-party** go (no honest per-page third-party cookie figure exists — DD2). A short note says what the card cannot show and opens this jar's full cookie list on `goldfinch://jars`. The two IPC channels (`privacy-cookies`, `privacy-clear-cookies`) keep their gate class and change their payload/response shapes; the panel, its typings and its tests follow.

### Open Questions
- [x] What does the card count? → DD1 (this site only), DD2 (no third-party figure)
- [x] What do the buttons clear? → DD3
- [x] What happens on a page with no registrable site (`about:blank`)? → DD4
- [x] Where does the jar-wide view live? → DD6
- [x] How is it verified live? → DD9

### Design Decisions

**DD1: One site predicate, in main, for count, list and clear.** A cookie belongs to the page's site iff the page has a non-empty registrable domain `site = registrableDomain(hostnameOf(url))` and `registrableDomain(cookie.domain.replace(/^\./, '')) === site`. One pure, Electron-free helper (main-side, CJS; e.g. `src/main/site-cookies.js` exporting `siteOf(url, deps)` and `isSiteCookie(cookie, site, deps)`, with `registrableDomain`/`hostnameOf` taken as **injected deps** — the same functions `main.js` already injects into `registerBrowserIpc` from `./trackers` (`register-browser-ipc.js:59-60`)) is called by BOTH handlers; neither handler carries its own copy of the comparison. `siteOf` answers a site only for an `http:`/`https:` URL (any other scheme, e.g. `goldfinch://jars` whose hostname is `jars`, or `about:blank`, answers `''`), and strips IPv6 brackets from the hostname (`[::1]` → `::1`, matching a host-only cookie's `domain`). Unit cases use the REAL `trackers.registrableDomain` (so `SUPPLEMENT_SUFFIX`, `trackers.js:64-79`, applies): same host, subdomain, leading-dot domain, sibling subdomain (`www.example.com` page counts `mail.example.com` cookies — "site" is eTLD+1, as the old predicate was), a PSL tenant (`a.github.io` vs `b.github.io` are different sites), distinct IP literals (`127.0.0.1` ≠ `127.0.0.2`, Architect-probed), `localhost`, IPv6, non-web schemes. Matching stays in JS over `wc.session.cookies.get({})` (the existing read), not Electron's `{ domain }` filter, so the count and the clear cannot diverge on Electron's own domain-matching rules.
- Rationale: the comparison is today's `isThird` inverted; the defect is not the comparison but the scope (everything not third-party was counted, and everything third-party cleared). One helper makes criterion 3 (clear exactly what is counted) structural.
- Trade-off: still reads the whole jar per panel open (as today); fine at observed jar sizes.

**DD2: No third-party cookie figure; Clear third-party is removed.** Option (b) (cookies of domains this tab contacted, from `session-runtime.js`'s per-tab `privacyByTab` aggregate) was considered and rejected: a page that embeds e.g. a video service would count the operator's own unpartitioned login cookies for that service, which isolation never sends from this page, and a clear scoped that way would still sign them out of it (fails criterion 2). The cookies an embed sets inside this page are CHIPS partition copies that Electron cannot tell from the same site's copies under other top-level sites (sortie 02 DD8). Third-party activity stays visible through the existing per-page **Third-party domains** stat (`serializeAggregate` `thirdPartyCount`/`thirdPartyList`), unchanged.
- Rationale: criterion 2 and the "never guess a partition" constraint.
- Trade-off: the card no longer says anything about third-party cookies; the note (DD6) says why.

**DD3: One cookie clear button, "Clear this site's cookies", same scope as the count.** `privacy-clear-cookies` takes `{ webContentsId, scope, site }`. It removes cookies only when `scope === 'site'` AND `site` is a non-empty string equal to `siteOf(wc.getURL())` — the site the card displayed (from the `privacy-cookies` response) must still be the tab's site, so a navigation between the count and the click clears nothing rather than another site's cookies. Any other `scope` (including the retired `'third'` and `'all'`, a non-string, an array or an object) or a missing / non-string / mismatched `site` removes nothing and answers `{ removed: 0 }`; type checks run BEFORE any comparison (project rule on IPC-supplied values), and the tests send an array and an object for both fields through the real gate fixture. Removal keeps today's per-cookie `cookies.remove(url, name)` loop and per-cookie `try`. **Clear site storage** (origin-scoped `clearStorageData({ origin })`) and **New identity** (labelled "Wipe this jar", jar-wide by design) are unchanged.
- Rationale: criteria 2 and 3; "Clear all cookies" was jar-wide under a per-site label.
- Trade-off: no one-click jar-wide cookie clear in the panel; it remains on `goldfinch://jars` (per jar) and via New identity.

**DD4: No site → nothing.** When `siteOf(url)` is empty (e.g. `about:blank`, an unparsable URL), `privacy-cookies` answers count 0 and an empty list, and `privacy-clear-cookies` removes nothing. Today an empty first party counts every cookie in the jar as first-party (`isThird = !!firstParty && …`) and `scope: 'all'` would clear the jar.
- Rationale: fail closed; criterion 1.

**DD5: Response and payload shapes; the site comes from main.** Both handlers take the site from `siteOf(wc.getURL())` — the committed URL of the tab's own webContents, authoritative in main — and ignore any `url` in the payload (the chrome's `tab.url` is the display form, cut at 8,192 characters and possibly behind a navigation). `privacy-cookies` answers `{ site, count, list }`: `count` is the full match count, `list` items `{ name, domain, secure, session }` (no `third`, no value — unchanged constraint) sorted by domain then name (the old sort key is gone), cap 300 unchanged. `EMPTY_COOKIES` / `EMPTY_COOKIES_REFUSAL` take the new shape (`site: ''`). `webContentsId` handling and the `owningChrome` registration (`webContentsIdOfPayload` extractor) are unchanged; the internal-session refusal stays. `renderer-globals.d.ts` types both methods as `any` (`:118-119`) — no typing change. Callers: only `privacy-controller.js` (`fetchCookies`, `clearCookies`) via `chrome-preload.js:48-49`; pinning tests `register-browser-ipc.test.js` (the empty-shape and `scope: 'all'` cases), `ipc-gate-invariant.test.js` (channel rows, unchanged) and the `privacy-controller.test.js` mocks.
- **Cache (`tab.privacy.cookies`, chrome)**: source of truth is main's live read of the jar; rebuilt by `fetchCookies` on panel open, tab switch and after a clear (existing triggers); dropped when `renderer.js` replaces `tab.privacy` on navigation (a late reply lands on the replaced object); maximum staleness is until the next trigger — cookies set while the panel stays open do not refresh it (unchanged, accepted). DD3's `site` echo makes a stale card's Clear a no-op instead of a wrong clear.
- Rationale: drop the field that no longer has a meaning; one authority for the site; keep the boundary.
- Trade-off: an IPC contract change; both ends and both test files move together in one leg.

**DD6: Honest copy, a note and a link to the jar's full list.** The card's main line names the site it counted: *"This site (example.com): N cookies"* (singular "1 cookie"; `site` from the response; "No site" / no clear button when `site` is `''`), and *"showing the first 50 of N"* when `count` exceeds the 50 rows rendered. Under it, fixed copy (`textContent` only), e.g. *"Cookies other sites set inside this page can't be told apart from their cookies elsewhere."*, and a link-styled button **All cookies in this jar** that opens `goldfinch://jars#jar-<jarId>--cookies` through the chrome's trusted `createTab(url, null, { trusted: true })` path. Verified by the Architect: `isInternalPageUrl` ignores the fragment (`url-safety.js:105-122`), as do `createTab`'s trusted branch and `tab-create-validate.js`; the panel id is exactly `'jar-' + row.id + '--' + panel.id` (`jars-tabs.js:152-153`, raw container id, no `slug()`), the cookies panel id is `'cookies'`, and a fresh load's `trySelectHash` selects that tab (an unknown id is a silent no-op, so the jars page needs no change). The chrome reads the jar from `tab.container.id` / `.burner` (as `pJar()` does). A drift-guard test builds the id with the jars page's own template and compares it with the chrome's. Hidden for burner tabs (the jars page renders no tabs for Burner) and internal tabs. The `goldfinch://jars` page is not changed (constraint).
- **Route, `renderer.js` budget**: `renderer.js` is at `RENDERER_LINE_BUDGET` (1448, zero headroom). `privacy-controller.js` imports `isInternalPageUrl` directly from `../../shared/url-safety.js` (disk-relative, `file://` chrome) instead of taking it as a dep, and the freed dep line in the `createPrivacyController({…})` call (`renderer.js:582`) becomes `openJarsPage: (fragment) => pageActions.openJarsPage(fragment)` (`pageActions` is assigned at `renderer.js:504`, before the controller is built). `overlay-menus.js` `openJarsPage` gains an optional fragment argument (a string built by the caller from the container id; absent → today's `goldfinch://jars`); the kebab's call is unchanged. `renderer.js`'s line count is unchanged (AC); the 41-entry evaluate seam is untouched.
- Rationale: criterion 4.
- Trade-off: a new chrome → internal-page open path (trusted, chrome-initiated, fixed host; the fragment comes from the chrome's own container record, never from page data).

**DD7: Partitioned copies of this site.** Because the cookie API carries no partition key, the count includes this site's cookies stored as partition copies under OTHER top-level sites (e.g. center-label.com embedded on another site), and Clear removes them too (`cookies.remove` deletes every partition's copy — CLAUDE.md, cookie partition note). Accepted: they are still this site's cookies; no other site's cookies are affected.

**DD8: Shared mechanism — the privacy panel render.** `renderPrivacy` rebuilds every child of `#privacy-body` except the persistent Shields section (`chrome/shields-section.js`, patched in place). The leg touches only the Cookies section's builder and `clearCookies`; it must not change the Shields section's persistence, the Trackers / Third-party domains / Fingerprinting / Permissions sections, the Jar section's New identity button, or `fetchCookies`'s trigger points. The leg's ACs assert those are unaffected (existing `privacy-controller.test.js` cases stay green unchanged except where they pin the old Cookies copy).

**DD9: Verification apparatus.** Unit: the helper (DD1 — same-site, subdomain, leading-dot, different-site, empty site, IP host), both handlers through the real gate fixture (`test/helpers/ipc-gate-fixture.js`) with a fake session holding cookies of several sites (count/list/clear agree; site B untouched; `'third'`/`'all'`/array/object scope → `{ removed: 0 }`; non-string `url` → empty), and the panel (copy, one clear button, link present for a jar tab / absent for burner and internal). Live (leg smoke, Goldfinch dev mode per the operator's standing preference: `dev:automation` + `GOLDFINCH_AUTOMATION_DEV_MINT=1` + `GOLDFINCH_AUTOMATION_ADMIN=1`, `connectAutomation()` env-key scripts, launched with `--insecure-tls-fixtures`), on the sortie 02 fixture `tests/behavior/fixtures/third-party-cookies/` (three sites on one port): **act** — open `https://localhost:{fx}/b/set-fp` and `https://127.0.0.1:{fx}/a/set-fp` in one jar, then `https://127.0.0.2:{fx}/health` (sets no cookies) and press **Clear this site's cookies** there through admin chrome `evaluate`; **observe** — the Cookies section's text via admin chrome `readDom`/`evaluate` on the chrome target (the privacy panel is chrome DOM, not the sheet — observable), and site A/B survival via the fixture's JSONL log (`cookieNames` on a revisit of `/a/set-fp` and `/b/set-fp` still carry `a_*` / `b_fp`); then on site A, the count matches and Clear removes exactly A's cookies (B's still sent). The toast is unobservable (standing list) and not asserted. No behavior spec is authored: one card, covered by units, the leg smoke and the HAT.
- Rationale: the fixture already provides distinct registrable sites and a server-side read path for cookie survival.

### Prerequisites
- [x] Sortie 02 fixture present (`tests/behavior/fixtures/third-party-cookies/serve.mjs`, `gen-certs.mjs`; certs regenerated locally, 7-day validity, needs `openssl`).
- [x] Dev-mode launch path (`npm run dev:automation`, `docs/dev-testing.md`).
- [ ] Leg verifies a free fixture port and MCP port at smoke time (other Goldfinch instances may hold 49707/49708 — sortie 11 leg 1 note).

### Pre-Flight Checklist
- [x] All open questions resolved
- [x] Design decisions documented
- [x] Prerequisites verified (fixture/port check is a leg-time step)
- [x] Validation approach defined
- [x] Legs defined

---

## In-Flight

### Technical Approach
1. Add the Electron-free site helper (DD1) with its unit test.
2. Rewrite `privacy-cookies` and `privacy-clear-cookies` in `register-browser-ipc.js` on the helper (DD3–DD5); update `EMPTY_COOKIES*` and `register-browser-ipc.test.js` (preload method names unchanged; typings are `any`).
3. Rework the Cookies section in `privacy-controller.js`: the site-named count line, the note and the jars link (DD6), one clear button that echoes the response's `site`; the `isInternalPageUrl` dep → direct import and the `openJarsPage` dep in the same `renderer.js` line (line count unchanged); `overlay-menus.js` `openJarsPage(fragment?)`; update `privacy-controller.test.js` and add the jars-id drift guard.
4. Docs: grep CLAUDE.md and `docs/` for the card's copy and the channels (the Architect found no mention of `Stored:`, `Clear third-party` or `Clear all cookies`); edit only what a hit shows. Add one line to CLAUDE.md where the privacy panel is described if the site predicate / `site` echo is not otherwise recorded.
5. Live smoke on the fixture (DD9), exercising every existing apparatus primitive against the new state (project rule).

### Checkpoints
- [x] Helper + handlers green under unit tests (count, list and clear agree; other site untouched)
- [x] Panel shows site-scoped copy, one clear button, link only for persistent jars
- [x] Live smoke on the fixture passes
- [ ] HAT on center-label.com and a site the operator is signed into

### Adaptation Criteria

**Divert if**:
- The jars page's Cookies-tab hash does not select the tab live (the Architect verified it statically) — fall back to opening `goldfinch://jars` without a fragment and record it.
- The `renderer.js` route cannot be kept net zero (e.g. removing the `isInternalPageUrl` dep leaves an unused import that lint flags and the fix changes the count) — stop and ask; never compact other lines to fit.
- A second decision cluster appears (e.g. the operator wants a per-page third-party cookie figure after all) — escalate, don't widen.

**Acceptable variations**:
- Exact wording of the note and labels (settled at HAT).
- Helper file location/name.

### Legs

> **Note:** These are tentative suggestions, not commitments. Legs are planned and created one at a time as the flight progresses. This list will evolve based on discoveries during implementation.

- [x] `site-scoped-cookies` - Site predicate helper, both handlers, panel Cookies section, typings, tests, docs, live smoke on the fixture
- [ ] `hat-and-alignment` *(optional, operator opted in)* - Guided HAT: center-label.com in a jar holding other sites' cookies; a site the operator is signed into (count, clear, still signed in elsewhere); a burner tab (no link); the jars link landing on the Cookies tab

---

## Post-Flight

### Completion Checklist
- [ ] All legs completed
- [ ] Code merged
- [ ] Tests passing
- [ ] Documentation updated

### Verification
On center-label.com in a jar holding other sites' cookies, the Cookies card reads "This site: 0 cookies" with an empty list; pressing **Clear this site's cookies** on any site leaves other sites signed in; **All cookies in this jar** opens the jar's Cookies tab on `goldfinch://jars`.
