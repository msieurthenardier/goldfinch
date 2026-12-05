// Shared chrome renderer ownership: one DOM lookup pass and the cross-domain
// tab/view state. Feature controllers receive this object; they do not clone it.

const IDS = {
  tabstrip: 'tabstrip',
  tabs: 'tabs',
  newTab: 'new-tab',
  newTabMenu: 'new-tab-menu',
  winMin: 'win-min',
  winMax: 'win-max',
  winClose: 'win-close',
  webviews: 'webviews',
  back: 'back',
  forward: 'forward',
  reload: 'reload',
  address: 'address',
  toggleMedia: 'toggle-media',
  mediaCount: 'media-count',
  panel: 'media-panel',
  mediaList: 'media-list',
  mediaEmpty: 'media-empty',
  mediaStatus: 'media-status',
  tabStatus: 'tab-status',
  suggestStatus: 'suggest-status',
  mediaClose: 'media-close',
  mediaRescan: 'media-rescan',
  mediaDownloadSelected: 'media-download-selected',
  toasts: 'toasts',
  lightbox: 'lightbox',
  lightboxStage: 'lightbox-stage',
  lightboxCaption: 'lightbox-caption',
  lightboxZoomLevel: 'lightbox-zoom-level',
  lightboxClose: 'lightbox-close',
  lightboxZoomIn: 'lightbox-zoom-in',
  lightboxZoomOut: 'lightbox-zoom-out',
  lightboxZoomReset: 'lightbox-zoom-reset',
  togglePrivacy: 'toggle-privacy',
  toggleDevtools: 'toggle-devtools',
  privacyCount: 'privacy-count',
  privacyPanel: 'privacy-panel',
  privacyBody: 'privacy-body',
  privacyClose: 'privacy-close',
  privacyRefresh: 'privacy-refresh',
  downloadsIndicator: 'downloads-indicator',
  downloadsIndicatorBadge: 'downloads-indicator-badge',
  player: 'player',
  playerAudio: 'player-audio',
  playerTitle: 'player-title',
  playerProgress: 'player-progress',
  playerSeek: 'player-seek',
  playerCur: 'player-cur',
  playerDur: 'player-dur',
  playerPlay: 'player-play',
  playerPrev: 'player-prev',
  playerNext: 'player-next',
  kebab: 'kebab',
  addressChip: 'address-chip',
  star: 'star',
  automationIndicator: 'automation-indicator',
  automationIndicatorBadge: 'automation-indicator-badge',
  vaultIndicator: 'vault-indicator',
  vaultIndicatorNote: 'vault-indicator-note',
  zoomControl: 'zoom-control',
  zoomOut: 'zoom-out',
  zoomIn: 'zoom-in',
  zoomReset: 'zoom-reset',
  zoomPercent: 'zoom-percent',
  // Bookmarks bar (M15 F1 Leg 3): the row itself + its overflow chevron trigger.
  bookmarksBar: 'bookmarks-bar',
  bookmarksOverflow: 'bookmarks-overflow',
  // Welcome surface (M16 F2 Leg 1, DD1): the chrome-rendered panel a viewless
  // welcome tab shows in the guest slot; welcome-controller.js owns its content.
  welcomeSurface: 'welcome-surface',
  // Load-failure surface (Mission 20 F1 Leg 2, DD1): the chrome-rendered panel
  // a failed tab shows in the guest slot; load-failure-controller.js owns it.
  loadFailureSurface: 'load-failure-surface',
  // Hang notice (Mission 20 F3 Leg 2, DD3): the non-blocking bar under the
  // toolbar shown while the active tab's renderer is unresponsive;
  // hang-notice-controller.js owns it.
  hangNotice: 'hang-notice',
  // HAT H3 fix (Leg 5): the bar's text node, addressed on its own id so
  // hang-notice-controller.js can rewrite it (beginKilling()/endKilling())
  // without touching the buttons.
  hangNoticeText: 'hang-notice-text',
  hangNoticeWait: 'hang-notice-wait',
  hangNoticeKill: 'hang-notice-kill'
};

export function createChromeContext({ document, goldfinch }) {
  const els = {};
  for (const [name, id] of Object.entries(IDS)) els[name] = document.getElementById(id);
  els.filters = document.querySelectorAll('.filter');
  document.documentElement.classList.add(`platform-${goldfinch?.platform ?? 'unknown'}`);
  return {
    els,
    tabs: new Map(),
    activeTabId: null,
    activeFilter: 'all',
    tabSeq: 0,
    activeViewWcId: null,
    rafGeometryPending: false
  };
}

export function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
