import { createShieldsSection } from './shields-section.js';
import { isInternalPageUrl } from '../../shared/url-safety.js';

/** @typedef {any} Tab */

/**
 * Rows the Cookies card renders and the "showing the first N of M" text names. Main caps the
 * list it sends at `SITE_COOKIE_LIST_CAP` (src/main/site-cookies.js); drift-guarded by
 * test/unit/site-cookies.test.js.
 */
export const COOKIE_LIST_RENDER_CAP = 50;

/** @param {any} deps */
export function createPrivacyController(deps) {
  const {
    window,
    document,
    ctx,
    els,
    activeTab,
    findTabByWcId,
    isInternalTab,
    isWebTab,
    togglePanel,
    sendActiveBounds,
    openToolbarContextMenu,
    toast,
    jarsClient,
    buildAutomationIndicatorModel,
    isSafeColor,
    escapeHtml,
    openJarsPage
  } = deps;
  /* --------------------------------------------------------- privacy panel */

  function blankPrivacy() {
    return { net: null, fp: { canvas: 0, webgl: 0, audio: 0 }, permissions: [], cookies: null, reloadStale: false };
  }

  function closePrivacyPanel() {
    shieldsSection.resetConfirm();
    els.privacyPanel.classList.add('collapsed');
    els.togglePrivacy.classList.remove('active');
    // Opening the media panel calls this directly, so sync aria-expanded here too
    // or the privacy toggle would keep a stale "true" after being collapsed.
    els.togglePrivacy.setAttribute('aria-expanded', 'false');
  }

  function togglePrivacy(force) {
    const collapsed = els.privacyPanel.classList.contains('collapsed');
    const show = force != null ? force : collapsed;
    if (!show) shieldsSection.resetConfirm();
    els.privacyPanel.classList.toggle('collapsed', !show);
    els.togglePrivacy.classList.toggle('active', show);
    els.togglePrivacy.setAttribute('aria-expanded', String(show));
    if (show) {
      togglePanel(false); // close the media panel
      fetchCookies(); // cookies are fetched on demand
      renderPrivacy();
      els.privacyClose.focus(); // only move focus when actually opening
    } else if (els.privacyPanel.contains(document.activeElement)) {
      // Closing while focus is inside the (now zero-width) panel would strand it:
      // restore focus to the toggle. Guard avoids stealing focus on programmatic closes.
      // Focus-restoration guard: if the button is unpinned (hidden), .focus() is a
      // silent no-op that strands focus on <body> — fall back to the address bar.
      if (!els.togglePrivacy.classList.contains('hidden')) els.togglePrivacy.focus();
      else els.address.focus();
    }
  }

  els.togglePrivacy.addEventListener('click', () => {
    togglePrivacy();
    sendActiveBounds();
  });
  els.togglePrivacy.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    openToolbarContextMenu('shields', els.togglePrivacy);
  });

  /* ------------------------------------------------------------------ devtools toggle */

  // The #toggle-devtools button is a toggle reflecting the active web tab's DevTools
  // open state (aria-pressed + .active styling — NOT aria-expanded; it controls no
  // in-page panel). Open state's source of truth is wc.isDevToolsOpened() main-side
  // (DD3); the pressed state is driven by (a) the post-toggle return of toggleDevtools,
  // (b) the devtools-state-changed event, and (c) the isDevtoolsOpen reconcile on tab
  // activation. Never cached.

  /** @param {boolean} open */
  function setDevtoolsPressed(open) {
    els.toggleDevtools.setAttribute('aria-pressed', String(open));
    els.toggleDevtools.classList.toggle('active', open);
  }

  els.toggleDevtools.addEventListener('click', async () => {
    const t = activeTab();
    // Inert on internal / no-wcId tabs (DD5) — never opens DevTools on goldfinch:// chrome.
    if (!t || isInternalTab(t) || t.wcId == null) return;
    const open = await window.goldfinch.toggleDevtools({ webContentsId: t.wcId });
    setDevtoolsPressed(!!open);
  });
  els.toggleDevtools.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    openToolbarContextMenu('devtools', els.toggleDevtools);
  });

  // Live update from the Leg-1 devtools-state-changed event (catches a DevTools-window-
  // initiated close). Apply only when the change targets the currently-active tab.
  window.goldfinch.onDevtoolsStateChanged(({ wcId, open }) => {
    const t = activeTab();
    if (t && t.wcId === wcId) setDevtoolsPressed(!!open);
  });
  els.privacyClose.addEventListener('click', () => {
    togglePrivacy(false);
    sendActiveBounds();
  });
  // Non-modal: Escape closes the privacy panel; togglePrivacy restores focus to the toggle.
  els.privacyPanel.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      togglePrivacy(false);
      sendActiveBounds();
    }
  });
  els.privacyRefresh.addEventListener('click', () => {
    fetchCookies();
    renderPrivacy();
  });

  window.goldfinch.onPrivacyNet((d) => {
    const tab = findTabByWcId(d.webContentsId);
    if (!tab) return;
    tab.privacy.net = d.agg;
    if (tab.id === ctx.activeTabId) renderPrivacy();
    updatePrivacyBadge();
  });

  window.goldfinch.onPrivacyPermission((d) => {
    const tab = findTabByWcId(d.webContentsId);
    if (!tab) return;
    const existing = tab.privacy.permissions.find((p) => p.permission === d.permission);
    if (existing) existing.granted = d.granted;
    else tab.privacy.permissions.push({ permission: d.permission, granted: d.granted });
    if (tab.id === ctx.activeTabId) renderPrivacy();
  });

  async function fetchCookies() {
    const tab = activeTab();
    if (!tab || tab.wcId == null) return;
    try {
      tab.privacy.cookies = await window.goldfinch.privacyCookies({ webContentsId: tab.wcId });
      if (tab.id === ctx.activeTabId) renderPrivacy();
    } catch {
      /* ignore */
    }
  }

  // Clears this site's cookies only. The `site` echoed to main is the one the card
  // rendered; main refuses it when the tab has since moved to another site (sortie 12, DD3).
  async function clearCookies() {
    const tab = activeTab();
    if (!tab || tab.wcId == null) return;
    const site = tab.privacy && tab.privacy.cookies && tab.privacy.cookies.site;
    if (!site) return;
    const res = await window.goldfinch.privacyClearCookies({ webContentsId: tab.wcId, scope: 'site', site });
    toast('Cookies cleared', `${res.removed} cookie(s) removed`);
    fetchCookies();
  }

  async function clearStorage() {
    const tab = activeTab();
    if (!tab) return;
    const res = await window.goldfinch.privacyClearStorage({ url: tab.url, webContentsId: tab.wcId });
    toast(res.ok ? 'Site storage cleared' : 'Clear failed', res.ok ? res.origin : res.error || '');
  }

  function updatePrivacyBadge() {
    const tab = activeTab();
    const n = tab && tab.privacy.net ? tab.privacy.net.trackers.count : 0;
    // The badge count is the non-color cue (WCAG 1.4.1): the red `.alert` styling
    // is reinforced by the visible tracker count (badge + aria-label) so state isn't
    // conveyed by color alone.
    els.privacyCount.textContent = n ? String(n) : '';
    els.privacyCount.classList.toggle('hidden', !n);
    els.togglePrivacy.setAttribute('aria-label', n ? 'Shields, ' + n + ' blocked' : 'Shields');
    els.togglePrivacy.classList.toggle('alert', n > 0);
  }

  /* ---- Shields config (active protection toggles) ---- */

  let shieldsConfig = null;
  // Process-constant startup decision (what is IN FORCE vs configured): fetched once at init,
  // re-fetched only on document load (the staleness contract). null until it resolves — the
  // section then falls back to the configured value.
  let isolationState = /** @type {{ isolateEffective: boolean, operatorOverride: any } | null} */ (null);
  // Restart-confirm copy input; default true. Guarded `!== undefined`, never truthiness.
  let restoreSession = true;
  const RELOAD_KEYS = ['enabled', 'block', 'strip', 'farble'];
  const sortedKey = (/** @type {any} */ a) => JSON.stringify([...(Array.isArray(a) ? a : [])].sort());
  /**
   * The ONE assignment site for shieldsConfig. A change in a reload-affecting key (never isolate,
   * which is restart-to-apply) marks every eligible web tab `privacy.reloadStale` (cleared when
   * renderer.js replaces tab.privacy on navigation). A null previous config (boot) never marks;
   * an identical re-arrival (local result + broadcast) is a no-op.
   */
  function applyShieldsConfig(/** @type {any} */ next) {
    const prev = shieldsConfig;
    if (prev && next) {
      const changed =
        RELOAD_KEYS.some((k) => prev[k] !== next[k]) || sortedKey(prev.pausedSites) !== sortedKey(next.pausedSites);
      if (changed && ctx.tabs) {
        for (const t of ctx.tabs.values()) {
          if (isWebTab(t) && t.wcId != null && t.privacy) t.privacy.reloadStale = true;
        }
      }
    }
    shieldsConfig = next;
  }
  window.goldfinch.shieldsGet().then((c) => {
    applyShieldsConfig(c);
    renderPrivacy();
  });
  window.goldfinch
    .shieldsIsolationState()
    .then((st) => {
      isolationState = st;
      renderPrivacy();
    })
    .catch(() => {});
  window.goldfinch.onSettingsChanged((all) => {
    if (all && all.restoreSession !== undefined) {
      restoreSession = all.restoreSession;
      renderPrivacy();
    }
  });
  window.goldfinch.onShieldsChanged((c) => {
    applyShieldsConfig(c);
    renderPrivacy();
  });

  /* ---- Automation activity indicator (SC10 / DD6) ---- */

  // The last activity snapshot received, cached so the jarsList() resolve can re-run
  // the render with friendly jar names / jar colors once `containers` is populated
  // (the snapshot can arrive first).
  let lastSnap = /** @type {{ sessions?: any[], port?: { configured?: any, bound?: any } }} */ ({ sessions: [] });

  // The last automation KEY state (F7, Flight 3 Leg 6 HAT — distinct from the activity
  // snapshot above: this is which keys are ENABLED, not which connections are live).
  // Populated from the settings object (settings-get at boot, settings-changed live). The chrome
  // never receives the key HASHES (Mission 23 Flight 1, DD13); main sends a derived, non-secret
  // `automationKeyState` ({ jarIdsWithKey, adminKeyEnabled }) in their place, so no new IPC
  // channel is needed.
  let lastKeyState = { enabledJarKeyCount: 0, adminKeyEnabled: false };

  /**
   * Map a jarId to its display name via the loaded `containers`, falling back to the raw
   * jarId when the jar isn't (yet) known. jarId is operator-controlled, so the result is
   * only ever used via textContent / title — never innerHTML.
   * @param {string|null} jarId
   * @returns {string}
   */
  function jarDisplayName(jarId) {
    const c = jarsClient.containers.find((x) => x.id === jarId);
    return c ? c.name : jarId || 'jar';
  }

  /**
   * Derive { enabledJarKeyCount, adminKeyEnabled } from a settings payload's main-computed
   * `automationKeyState`. Defensive against a missing/malformed field (never throws).
   * @param {{ automationKeyState?: any }} all
   * @returns {{ enabledJarKeyCount: number, adminKeyEnabled: boolean }}
   */
  function computeAutomationKeyState(all) {
    const state =
      all && all.automationKeyState && typeof all.automationKeyState === 'object' ? all.automationKeyState : {};
    return {
      enabledJarKeyCount: Array.isArray(state.jarIdsWithKey) ? state.jarIdsWithKey.length : 0,
      adminKeyEnabled: state.adminKeyEnabled === true
    };
  }

  /**
   * Render the toolbar automation ("robot") indicator (F7, Flight 3 Leg 6 HAT —
   * operator ruling). Pulls the enabled-key state (lastKeyState) and the live-activity
   * snapshot (lastSnap) through the pure buildAutomationIndicatorModel and applies the
   * result to the DOM: hidden when no key is enabled; otherwise grayed out (idle),
   * tinted with the single active jar's color (jar), a neutral accent for
   * multiple-simultaneous-active-jars (multi), or an animated rainbow when the admin
   * key is enabled AND currently active (admin — trumps any concurrent jar activity).
   * The count badge always shows the ENABLED JAR key count (never the admin key, never
   * the live-connection count) — hidden at 0, matching the pre-F7 hidden-at-zero UX.
   */
  function renderAutomationIndicator() {
    const sessions = (lastSnap && lastSnap.sessions) || [];
    const activeJarIds = sessions.filter((s) => s && s.kind === 'jar').map((s) => s.jarId);
    const adminActive = sessions.some((s) => s && s.kind === 'admin');
    const model = buildAutomationIndicatorModel({
      enabledJarKeyCount: lastKeyState.enabledJarKeyCount,
      adminKeyEnabled: lastKeyState.adminKeyEnabled,
      activeJarIds,
      adminActive,
      containers: jarsClient.containers,
      port: lastSnap && lastSnap.port
    });

    els.automationIndicator.classList.toggle('hidden', !model.visible);
    els.automationIndicator.classList.remove(
      'automation-idle',
      'automation-jar',
      'automation-multi',
      'automation-admin'
    );

    if (!model.visible) {
      els.automationIndicatorBadge.textContent = '';
      els.automationIndicatorBadge.classList.add('hidden');
      els.automationIndicator.style.color = '';
      els.automationIndicator.title = '';
      els.automationIndicator.setAttribute('aria-label', 'Automation sessions');
      return;
    }

    els.automationIndicator.classList.add('automation-' + model.mode);
    // Defense in depth (F7 spec): re-validate before ever writing to an inline style,
    // even though buildAutomationIndicatorModel already gated `color` on isSafeColor.
    els.automationIndicator.style.color =
      model.mode === 'jar' && model.color && isSafeColor(model.color) ? model.color : '';

    if (model.count > 0) {
      els.automationIndicatorBadge.textContent = String(model.count);
      els.automationIndicatorBadge.classList.remove('hidden');
    } else {
      els.automationIndicatorBadge.textContent = '';
      els.automationIndicatorBadge.classList.add('hidden');
    }

    const jarWord = model.count === 1 ? 'jar' : 'jars';
    const enabledPart = model.count > 0 ? model.count + ' ' + jarWord + ' automation-enabled' : 'automation enabled';
    const connectedNames = sessions.map((s) => (s.kind === 'admin' ? 'admin' : jarDisplayName(s.jarId)));
    // "connected" names the live transport(s) (DD6 wording — never "authorized");
    // "enabled" (above) names the persisted key state — kept as two distinct concepts.
    // Flight 2 DD5: the moved-port note rides the same tooltip / label (the indicator is hidden when no key is
    // enabled; the automation page shows the note then).
    const label =
      enabledPart +
      (connectedNames.length ? ' — connected: ' + connectedNames.join(', ') : '') +
      (model.portLine ? ' — ' + model.portLine : '');
    els.automationIndicator.title = label;
    els.automationIndicator.setAttribute('aria-label', label);
  }

  /**
   * Update the cached activity snapshot (live connections) and re-render.
   * @param {{ sessions?: any[], port?: { configured?: any, bound?: any } }} snap
   */
  function updateAutomationIndicator(snap) {
    lastSnap = snap || { sessions: [] };
    renderAutomationIndicator();
  }

  /**
   * Update the cached automation KEY state (enabled jar-key count / admin-key
   * enabled) from a settings payload carrying `automationKeyState` and re-render.
   * @param {{ automationKeyState?: any }} all
   */
  function updateAutomationKeyState(all) {
    lastKeyState = computeAutomationKeyState(all);
    renderAutomationIndicator();
  }

  // Initial snapshot (catches sessions attached before the chrome loaded) + live updates.
  window.goldfinch
    .automationGetActivity()
    .then(updateAutomationIndicator)
    .catch(() => {});
  window.goldfinch.onAutomationActivity(updateAutomationIndicator);
  // Initial key state — settingsGet() with no key returns the full settings object
  // (settings-get: (_e, key) => key ? settings.get(key) : settings.getAll()).
  window.goldfinch
    .settingsGet()
    .then((all) => {
      if (all && all.restoreSession !== undefined) restoreSession = all.restoreSession;
      updateAutomationKeyState(all);
    })
    .catch(() => {});

  function currentSite() {
    const tab = activeTab();
    // A local-PDF tab has no site (leg `local-pdf-chrome`): its `tab.url` is a file PATH, which must never be
    // parsed as a URL (`C:\x.pdf` parses as scheme `c:`). An explicit guard, so "Active on" hides on purpose.
    if (tab && tab.localPdf) return '';
    if (tab && tab.privacy.net && tab.privacy.net.firstParty) return tab.privacy.net.firstParty;
    try {
      const h = new URL(tab.url).hostname.split('.');
      return h.length <= 2 ? h.join('.') : h.slice(-2).join('.');
    } catch {
      return '';
    }
  }

  async function setShield(key, value) {
    applyShieldsConfig(await window.goldfinch.shieldsSet({ [key]: value }));
    renderPrivacy();
  }

  async function toggleSitePause() {
    const site = currentSite();
    if (!site) return;
    const paused = shieldsConfig && shieldsConfig.pausedSites.includes(site);
    applyShieldsConfig(await window.goldfinch.shieldsPause({ site, paused: !paused }));
    renderPrivacy();
  }

  // The persistent, patched-in-place Shields section (see shields-section.js). Created once;
  // renderPrivacy keeps it as #privacy-body's first child and never rebuilds it.
  const shieldsSection = createShieldsSection({
    document,
    onSetShield: (key, value) => setShield(key, value),
    onTogglePause: () => toggleSitePause(),
    onReload: () => {
      const t = activeTab();
      if (!t) return;
      // Internal tabs are excluded by disabled button state; only web tabs reach here.
      if (isWebTab(t) && t.wcId != null) {
        window.goldfinch.tabNavigate({ wcId: t.wcId, verb: 'reload', args: [] });
        if (t.privacy) t.privacy.reloadStale = false;
        renderPrivacy();
      }
    },
    // Restart now: the chrome channel is sender-validated and business-gated main-side; it
    // takes no arguments. Not an MCP op (admin chrome `evaluate` can reach it, like appQuit).
    onRestart: () => window.goldfinch.shieldsRestartToApply(),
    onRestartFailed: (reason) =>
      toast('Restart failed', reason === 'not-pending' ? 'No restart is needed.' : "Couldn't restart Goldfinch.")
  });

  function patchShields() {
    const tab = activeTab();
    const cfg = shieldsConfig || {};
    const site = tab ? currentSite() : '';
    const paused = !!(cfg.pausedSites && site && cfg.pausedSites.includes(site));
    const net = (tab && tab.privacy.net) || {};
    // Counts are distinct DOMAINS so they line up with the lists below
    // (block -> Trackers "N blocked", isolate/strip -> distinct domains affected).
    shieldsSection.patch({
      cfg,
      site,
      paused,
      effects: {
        block: [(net.trackers && net.trackers.blocked) || 0, 'blocked'],
        strip: [net.stripped, 'cleaned'],
        isolate: [net.cookiesBlocked, 'isolated']
      },
      isolation: isolationState,
      restoreSession,
      reloadStale: !!(tab && isWebTab(tab) && tab.wcId != null && tab.privacy && tab.privacy.reloadStale === true)
    });
  }

  function pJar() {
    const tab = activeTab();
    const c = tab && tab.container;
    const s = document.createElement('div');
    s.className = 'privacy-section';
    // Every tab now always carries a real container (createTab always resolves one),
    // so the no-tab/no-container branch is defensive-only — never fabricate a jar,
    // just render a neutral placeholder. pJar()'s only call site appends its return
    // value directly, so this must always return an HTMLElement.
    if (!c) {
      s.innerHTML = `<div class="ps-title">Jar</div><div class="ps-main">—</div>`;
      return s;
    }
    // isSafeColor-guarded like every other jar-color sink (peer idiom: pages/settings.js,
    // pages/jars-section-controller.js, pages/vault.js, menu-overlay.js) — c.color rides
    // straight into an innerHTML style attribute, so an unsafe value falls back to neutral
    // rather than breaking out of the attribute.
    const dotColor = isSafeColor(c.color) ? c.color : '#9aa0ac';
    s.innerHTML =
      `<div class="ps-title">Jar</div>` +
      `<div class="ps-main"><span class="cm-dot" style="background:${dotColor}"></span> ${escapeHtml(c.name)}${c.burner ? ' · burner (evaporates on close)' : ''}</div>`;
    const row = document.createElement('div');
    row.className = 'privacy-buttons';
    const btn = document.createElement('button');
    btn.className = 'text-btn small';
    btn.textContent = 'New identity';
    btn.title = 'Wipe this jar (cookies + storage) and reroll the fingerprint';
    // Tab-scoped disable: the privacy panel can stay open across a switch to an
    // internal goldfinch:// tab — never offer a wipe of the privileged partition.
    // (Main's identity-new handler also refuses __goldfinchInternal as defense-in-depth.)
    btn.disabled = isInternalTab(tab);
    btn.addEventListener('click', newIdentity);
    row.appendChild(btn);
    s.appendChild(row);
    return s;
  }

  async function newIdentity() {
    const tab = activeTab();
    // Belt-and-suspenders with pJar()'s disabled state + main's internal-session guard.
    if (!tab || isInternalTab(tab)) return;
    const res = await window.goldfinch.identityNew({ partition: tab.container.partition });
    if (res && res.ok) {
      toast('New identity', 'Jar wiped + fingerprint rerolled');
      if (isWebTab(tab) && tab.wcId != null) window.goldfinch.tabNavigate({ wcId: tab.wcId, verb: 'reload', args: [] });
    } else {
      toast('New identity failed', (res && res.error) || '');
    }
  }

  let lastRenderedTabId = /** @type {any} */ (undefined);
  function renderPrivacy() {
    updatePrivacyBadge();
    if (els.privacyPanel.classList.contains('collapsed')) {
      shieldsSection.resetConfirm();
      return;
    }
    const tab = activeTab();
    // A tab switch re-renders; the restart-confirm state must not survive it.
    const tabId = tab ? tab.id : null;
    if (tabId !== lastRenderedTabId) shieldsSection.resetConfirm();
    lastRenderedTabId = tabId;
    const p = tab ? tab.privacy : null;
    const net = p && p.net;
    const body = els.privacyBody;
    // Rebuild everything EXCEPT the persistent Shields node (patched in place so focus on its
    // controls survives a network push). Focus loss in the other sections is pre-existing.
    const shieldsNode = shieldsSection.node;
    for (const child of Array.from(body.children)) {
      if (child !== shieldsNode) body.removeChild(child);
    }
    if (shieldsNode.parentNode !== body) body.appendChild(shieldsNode);
    patchShields();

    // Jar / identity
    body.appendChild(pJar());

    // Connection
    // A local-PDF tab has no connection: "Local file" with NO tone class (the neutral variant `pSection` already
    // has - the tone is optional), never `ok` or `bad`.
    const local = !!(tab && tab.localPdf);
    const internal = !local && !!(tab && isInternalPageUrl(tab.url || ''));
    const secure = !local && (internal || (tab && /^https:/i.test(tab.url || '')));
    body.appendChild(
      pSection(
        'Connection',
        local ? '' : secure ? 'ok' : 'bad',
        local ? 'Local file' : internal ? 'Secure — Goldfinch page' : secure ? 'Secure — HTTPS' : 'Not secure — HTTP',
        net && net.mixedContent ? `${net.mixedContent} insecure (mixed-content) request(s)` : ''
      )
    );

    // Trackers — blocked vs allowed
    const trk = net
      ? net.trackers
      : { ads: [], analytics: [], social: [], other: [], count: 0, blocked: 0, allowed: 0 };
    const tLabel = trk.count ? `${trk.blocked} blocked · ${trk.allowed} allowed` : 'no trackers detected';
    const tSec = pBigStat('Trackers', trk.count, tLabel);
    for (const cat of ['ads', 'analytics', 'social', 'other']) {
      if (trk[cat] && trk[cat].length) tSec.appendChild(pGroupStatus(cat, trk[cat]));
    }
    body.appendChild(tSec);

    // Third-party domains
    const tpCount = net ? net.thirdPartyCount : 0;
    const tpSec = pBigStat('Third-party domains', tpCount, 'distinct domains contacted');
    if (net && net.thirdPartyList.length)
      tpSec.appendChild(pList(net.thirdPartyList.map((x) => `${x.domain} (${x.count})`)));
    body.appendChild(tpSec);

    // Cookies + storage (this site only; sortie 12)
    const ck = p && p.cookies;
    const ckSite = ck && typeof ck.site === 'string' ? ck.site : '';
    const ckCount = ck && Number.isFinite(ck.count) ? ck.count : 0;
    const ckList = ck && Array.isArray(ck.list) ? ck.list : [];
    const cSec = pSection(
      'Cookies',
      '',
      !ck
        ? 'Loading…'
        : ckSite
          ? `This site (${ckSite}): ${ckCount} ${ckCount === 1 ? 'cookie' : 'cookies'}`
          : 'No site',
      ''
    );
    if (ck && ckCount > COOKIE_LIST_RENDER_CAP && ckList.length) {
      const more = document.createElement('div');
      more.className = 'ps-sub';
      more.textContent = `showing the first ${COOKIE_LIST_RENDER_CAP} of ${ckCount}`;
      cSec.appendChild(more);
    }
    const note = document.createElement('div');
    note.className = 'ps-sub';
    note.textContent = "Cookies other sites set inside this page can't be told apart from their cookies elsewhere.";
    cSec.appendChild(note);
    const cBtns = document.createElement('div');
    cBtns.className = 'privacy-buttons';
    if (ckSite) {
      const clearBtn = pButton("Clear this site's cookies", () => clearCookies());
      clearBtn.disabled = ckCount === 0;
      cBtns.appendChild(clearBtn);
    }
    cBtns.appendChild(pButton('Clear site storage', clearStorage));
    cSec.appendChild(cBtns);
    const jar = tab && tab.container;
    if (tab && isWebTab(tab) && jar && typeof jar.id === 'string' && jar.id && !jar.burner) {
      const jarBtns = document.createElement('div');
      jarBtns.className = 'privacy-buttons';
      // Must equal jars-tabs.js's `'jar-' + row.id + '--' + panel.id` (drift-guarded in a test).
      jarBtns.appendChild(pButton('All cookies in this jar', () => openJarsPage('jar-' + jar.id + '--cookies')));
      cSec.appendChild(jarBtns);
    }
    if (ckList.length)
      cSec.appendChild(pList(ckList.slice(0, COOKIE_LIST_RENDER_CAP).map((c) => `${c.name} — ${c.domain}`)));
    body.appendChild(cSec);

    // Fingerprinting
    const fp = p ? p.fp : { canvas: 0, webgl: 0, audio: 0 };
    const fpTotal = fp.canvas + fp.webgl + fp.audio;
    const fpSec = pBigStat('Fingerprinting', fpTotal, fpTotal ? 'fingerprinting API calls' : 'none detected');
    if (fpTotal) {
      fpSec.appendChild(
        pList(
          [
            fp.canvas ? `Canvas reads: ${fp.canvas}` : null,
            fp.webgl ? `WebGL GPU probe: ${fp.webgl}` : null,
            fp.audio ? `AudioContext: ${fp.audio}` : null
          ].filter(Boolean)
        )
      );
    }
    body.appendChild(fpSec);

    // Permissions
    const perms = p ? p.permissions : [];
    const permSec = pSection('Permissions', '', perms.length ? `${perms.length} requested` : 'none requested', '');
    if (perms.length)
      permSec.appendChild(pList(perms.map((x) => `${x.granted ? 'granted' : 'denied'} — ${x.permission}`)));
    body.appendChild(permSec);
  }

  function pSection(title, tone, main, sub) {
    const s = document.createElement('div');
    s.className = 'privacy-section';
    s.innerHTML =
      `<div class="ps-title">${escapeHtml(title)}</div>` +
      `<div class="ps-main ${tone || ''}">${escapeHtml(main)}</div>` +
      (sub ? `<div class="ps-sub warn">${escapeHtml(sub)}</div>` : '');
    return s;
  }
  function pBigStat(title, num, label) {
    const s = document.createElement('div');
    s.className = 'privacy-section';
    s.innerHTML =
      `<div class="ps-title">${escapeHtml(title)}</div>` +
      `<div class="ps-big ${num ? 'hot' : ''}">${escapeHtml(num)}</div><div class="ps-sub">${escapeHtml(label)}</div>`;
    return s;
  }
  // Tracker list with a blocked/allowed status tag per domain.
  function pGroupStatus(cat, entries) {
    const d = document.createElement('div');
    d.className = 'ps-group';
    d.innerHTML = `<div class="ps-cat">${escapeHtml(cat)} (${entries.length})</div>`;
    const list = document.createElement('div');
    list.className = 'ps-list';
    list.tabIndex = 0; // scrollable region must be keyboard-focusable so it can be arrow-scrolled (a11y)
    for (const e of entries) {
      const item = document.createElement('div');
      item.className = 'ps-item status';
      item.innerHTML =
        `<span class="tag ${e.blocked ? 'blk' : 'allow'}">${e.blocked ? 'blocked' : 'allowed'}</span>` +
        `<span class="dom${e.blocked ? ' struck' : ''}">${escapeHtml(e.domain)}</span>`;
      list.appendChild(item);
    }
    d.appendChild(list);
    return d;
  }
  function pList(items) {
    const l = document.createElement('div');
    l.className = 'ps-list';
    l.tabIndex = 0; // scrollable region must be keyboard-focusable so it can be arrow-scrolled (a11y)
    l.innerHTML = items.map((i) => `<div class="ps-item">${escapeHtml(i)}</div>`).join('');
    return l;
  }
  function pButton(label, fn) {
    const b = document.createElement('button');
    b.className = 'text-btn small';
    b.textContent = label;
    b.addEventListener('click', fn);
    return b;
  }

  return {
    blankPrivacy,
    closePrivacyPanel,
    togglePrivacy,
    setDevtoolsPressed,
    fetchCookies,
    clearCookies,
    clearStorage,
    updatePrivacyBadge,
    updateAutomationIndicator,
    updateAutomationKeyState,
    renderAutomationIndicator,
    getAutomationSnapshot: () => lastSnap,
    setShield,
    toggleSitePause,
    newIdentity,
    renderPrivacy
  };
}
