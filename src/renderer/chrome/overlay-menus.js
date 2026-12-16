import { VAULT_BLUR_SURVIVAL_MENU_TYPES } from '../../shared/vault-blur-survival.js';
import { updateNoticeModel } from '../../shared/update-notice-model.js';

const BLUR_REOPEN_SUPPRESS_MS = 300;

// Update-notice state for the kebab (Mission 23 F3 leg `update-notice`). Held here, not in
// renderer.js (which is at its line budget); fed by createChromePageActions' boot wiring.
// `buildKebabModel()` stays parameterless and reads this.
/** @type {any} */
let updateState = null;
let updatePushed = false;

/** Set the latest update state (a state the model rejects clears it). @param {any} state */
export function setKebabUpdateState(state) {
  updateState = updateNoticeModel(state).showNotice ? state : null;
}

/** Back to no notice and no applied push (test hygiene). */
export function resetKebabUpdateState() {
  updateState = null;
  updatePushed = false;
}

/**
 * The kebab BUTTON's update dot (sortie 09). Lives here, not in renderer.js (at its line budget), and is
 * called only from createChromePageActions' two closures (push and boot read) — never from the setter.
 * Decides from the same model as the menu item; the title and the note's text are written only when they
 * change; `aria-label` stays "More". Tolerates a window with no document or no #kebab.
 * @param {any} window
 * @param {any} state
 */
export function applyKebabDot(window, state) {
  const doc = window?.document;
  const kebab = doc?.getElementById?.('kebab');
  if (!kebab) return;
  const on = updateNoticeModel(state).showNotice;
  const title = on ? 'More — update available' : 'More';
  if (kebab.title !== title) kebab.title = title;
  kebab.classList.toggle('update-waiting', on);
  kebab.setAttribute('aria-describedby', 'kebab-update-note');
  const note = doc.getElementById('kebab-update-note');
  if (note) {
    const text = on ? 'Update available' : '';
    if (note.textContent !== text) note.textContent = text;
  }
}

export function buildKebabModel() {
  // Two separators group the menu into three bands: window-scoped (New window) /
  // internal-page destinations (Settings, Downloads, Cookie jars, Automation, Vault) /
  // app actions (Print, Exit).
  // The sheet renders `type:'separator'` as role="separator" (menu-overlay.js) and
  // the roving-tabindex/arrow-nav skips it for free (no role="menuitem"), the same
  // idiom the page-context menu uses.
  const notice = updateNoticeModel(updateState);
  const updateRows = notice.showNotice ? [{ id: 'update', label: notice.kebabLabel }, { type: 'separator' }] : [];
  return [
    ...updateRows,
    { id: 'new-window', label: 'New window' },
    { type: 'separator' },
    { id: 'settings', label: 'Settings' },
    { id: 'downloads', label: 'Downloads' },
    { id: 'jars', label: 'Cookie jars' },
    { id: 'automation', label: 'Automation' },
    { id: 'vault', label: 'Vault' },
    { type: 'separator' },
    { id: 'print', label: 'Print…' },
    { id: 'exit', label: 'Exit' }
  ];
}

export function chromePointToSheet(webviewsRect, x, y) {
  return {
    x: Math.round(x - webviewsRect.left),
    y: Math.max(0, Math.round(y - webviewsRect.top))
  };
}

export function rightSheetAnchor(webviewsRect, triggerRect) {
  return { alignRight: Math.round(triggerRect.right - webviewsRect.left), y: 0 };
}

export function leftSheetAnchor(webviewsRect, triggerRect) {
  return { alignLeft: Math.max(0, Math.round(triggerRect.left - webviewsRect.left)), y: 0 };
}

export function fixedTriggerMenu(trigger) {
  return {
    open: false,
    token: 0,
    blurClosedAt: -Infinity,
    ariaTarget: trigger,
    refocus(reason) {
      if (reason === 'escape' || reason === 'activated') trigger().focus();
    }
  };
}

// `measureSlot` (squawk 0057): optional — the chrome's #webviews slot-rect
// measurer (tab-controller.js's measureWebviewsSlotDIP, injected by
// renderer.js). When present, every open rides the current slot rect on the
// Ch1 payload as `slotBounds`, so main can place the sheet even when the
// active tab is a VIEWLESS welcome record: main's own bounds source is the
// active guest view, and a fresh-install window whose only tab is the welcome
// surface has never had one — the sheet stayed at its default zero bounds and
// every menu (kebab/container/site-info) opened invisible. Main prefers the
// live guest bounds and reads slotBounds only as the viewless fallback
// (register-overlay-ipc.js) — same chrome-measured-geometry authority as
// tabSetBounds/tabSetActive, no new trust surface.
export function createOverlayMenus({ bridge, states, now, onActivated, onClosed, measureSlot }) {
  let token = 0;

  function open(menuType, model, anchor, startIndex, options = {}) {
    const state = states[menuType];
    if (!state) return false;
    state.token = ++token;
    state.open = true;
    /** @type {any} */
    const payload = { menuType, model, anchor, startIndex, token: state.token, ...options };
    // M18 F3 L1 (DD8): the blur-survival flag, applied HERE — after the ...options spread,
    // and UNCONDITIONALLY (both true and false) — so no caller-supplied option can ever
    // override the shared allowlist's verdict in EITHER direction. This is the ONE funnel
    // every vault sheet open passes through (including the *ForAudit a11y duplicates in
    // vault-controller.js), so membership can never drift per call site.
    payload.survivesBlur = VAULT_BLUR_SURVIVAL_MENU_TYPES.has(menuType);
    if (measureSlot) payload.slotBounds = measureSlot(); // squawk 0057 — after the spread: measurement always wins
    bridge.menuOverlayOpen(payload);
    state.ariaTarget()?.setAttribute('aria-expanded', 'true');
    return true;
  }

  function close(reason) {
    bridge.menuOverlayClose({ reason });
  }

  function trigger(menuType, openMenu) {
    const state = states[menuType];
    if (!state) return;
    if (state.open) {
      close('toggle');
      return;
    }
    if (now() - state.blurClosedAt < BLUR_REOPEN_SUPPRESS_MS) return;
    openMenu();
  }

  bridge.onMenuOverlayActivated((payload) => {
    if (!payload || !states[payload.menuType] || typeof payload.id !== 'string') return;
    onActivated(payload);
  });

  bridge.onMenuOverlayClosed((payload) => {
    const { menuType, reason, token: closedToken } = payload || {};
    const state = states[menuType];
    if (!state || closedToken !== state.token) return;
    state.open = false;
    state.ariaTarget()?.setAttribute('aria-expanded', 'false');
    if (reason === 'blur') state.blurClosedAt = now();
    state.refocus(reason);
    onClosed(payload);
  });

  return { states, open, close, trigger };
}

/** Internal-page and site-info action bodies shared by overlay menu dispatch. */
export function createChromePageActions({
  window,
  tabs,
  createTab,
  activateTab,
  activeTab,
  isInternalTab,
  isInternalPageUrl,
  deriveSiteInfo,
  openNewTab
}) {
  // Boot wiring for the kebab's update item: subscribe first, then one read; a read that
  // resolves after a push is dropped. Guarded so harnesses with `window: { goldfinch: {} }` work.
  if (typeof window?.goldfinch?.onUpdateStateChanged === 'function') {
    window.goldfinch.onUpdateStateChanged((state) => {
      updatePushed = true;
      setKebabUpdateState(state);
      applyKebabDot(window, state);
    });
  }
  if (typeof window?.goldfinch?.updateGetState === 'function') {
    Promise.resolve(window.goldfinch.updateGetState())
      .then((state) => {
        if (updatePushed) return;
        setKebabUpdateState(state);
        applyKebabDot(window, state);
      })
      .catch(() => {});
  }

  function openDownloads() {
    createTab('goldfinch://downloads', null, { trusted: true });
  }

  // `fragment` (optional) is built by the chrome from its own container id (jar ids are
  // slugs, so no encoding); a non-string or empty value opens the bare page.
  function openJarsPage(fragment) {
    createTab(
      typeof fragment === 'string' && fragment !== '' ? 'goldfinch://jars#' + fragment : 'goldfinch://jars',
      null,
      { trusted: true }
    );
  }

  function openVaultPage() {
    createTab('goldfinch://vault', null, { trusted: true });
  }

  function openAutomationPage() {
    createTab('goldfinch://automation', null, { trusted: true });
  }

  // Kebab item actions, keyed by buildKebabModel() id (drift-guarded in overlay-menus.test.js);
  // consumed by the sheet's channel-6 activation via createOverlayDispatch.
  /** @type {{ [id: string]: () => void }} */
  const kebabActions = {
    update: () => {
      window.goldfinch.updateOpenReleasePage();
    },
    'new-window': () => {
      window.goldfinch.windowCreate();
    },
    settings: () => {
      createTab('goldfinch://settings', null, { trusted: true });
    },
    downloads: () => {
      openDownloads();
    },
    jars: () => {
      openJarsPage();
    },
    automation: () => {
      openAutomationPage();
    },
    vault: () => {
      openVaultPage();
    },
    print: () => {
      const t = activeTab();
      if (t && !isInternalTab(t) && t.wcId != null) window.goldfinch.print({ webContentsId: t.wcId });
    },
    exit: () => {
      window.goldfinch.appQuit();
    }
  };

  function siteInfoInternalFlag(tab) {
    return !!tab && (isInternalTab(tab) || isInternalPageUrl(tab.url));
  }

  // isSettingsUrl (M16 F2 Leg 1, DD10): host-only match, fragment- and
  // path-blind ON PURPOSE — every path that creates or navigates the Settings
  // tab sets tab.url to 'goldfinch://settings/#privacy' (this function's own
  // createTab call below, the reuse branch's loadURL, and in-page hash
  // navigation), so a fragment-free/exact-match predicate would never match
  // an existing Settings tab and would create a duplicate tab on every call
  // (design review, high). Never any other internal tab (Downloads/Jars/
  // Vault/welcome) — the old `.find(isInternalTab)` predicate would grab any
  // of those.
  function isSettingsUrl(url) {
    try {
      const parsed = new URL(url);
      return parsed.protocol === 'goldfinch:' && parsed.host === 'settings';
    } catch {
      return false;
    }
  }

  function openSiteSettingsTab() {
    const existing = [...tabs.values()].find((t) => isInternalTab(t) && isSettingsUrl(t.url));
    if (existing && existing.wcId != null) {
      window.goldfinch.tabNavigate({ wcId: existing.wcId, verb: 'loadURL', args: ['goldfinch://settings/#privacy'] });
      activateTab(existing.id);
    } else if (existing) {
      activateTab(existing.id);
    } else {
      createTab('goldfinch://settings/#privacy', null, { trusted: true });
    }
  }

  function siteInfoModel(tab = activeTab()) {
    const info = deriveSiteInfo(tab, siteInfoInternalFlag(tab));
    if (info.internal === true) return [{ type: 'note', variant: 'secure', text: info.note }];
    /** @type {Array<{ type: string, variant?: string, text?: string, label?: string, value?: string, id?: string }>} */
    const items = [
      { type: 'note', variant: 'host', text: info.host },
      { type: 'row', label: 'Connection', value: info.connection },
      { type: 'row', label: 'Trackers blocked', value: String(info.trackers) },
      { type: 'row', label: 'Permissions', value: String(info.permissions) }
    ];
    // Mission 20 Flight 2 Leg 4 (DD8): ONE conditional push, before
    // site-settings — the return TYPE is unchanged, the same row/action item
    // shapes the info-popup template already renders.
    if (info.showCertificate) items.push({ type: 'action', id: 'certificate', label: 'Certificate' });
    items.push({ type: 'action', id: 'site-settings', label: 'Site settings →' });
    return items;
  }

  async function createContainerAndOpenTab(rawName) {
    const name = String(rawName == null ? '' : rawName).trim();
    if (!name) return;
    const container = await window.goldfinch.newContainerCreate(name);
    if (container) openNewTab(container); // M16 F2 Leg 1 (DD4)
  }

  return {
    openDownloads,
    openJarsPage,
    openVaultPage,
    openAutomationPage,
    kebabActions,
    openSiteSettingsTab,
    siteInfoModel,
    createContainerAndOpenTab
  };
}
