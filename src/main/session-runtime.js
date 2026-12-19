// @ts-check
'use strict';

const { refusedThirdPartySetCookie } = require('./third-party-cookies');
const { stripAppToken } = require('./user-agent');
const { rewritePdfResponse } = require('./pdf-open-policy');

// Positive allowlist: only permissions listed here are granted; everything
// else — including permission strings that don't exist yet — is denied by
// default. On Electron 43 setPermissionRequestHandler and
// setPermissionCheckHandler each took a DIFFERENT union of permission
// strings (e.g. 'window-management'/'speaker-selection' were request-only;
// 'hid'/'serial'/'usb' were check-only). Re-read on Electron 45.3.2's
// electron.d.ts (2026-11-14): both handlers now list one IDENTICAL union
// (including 'display-capture', 'window-management', 'hid', 'serial', 'usb'),
// so the asymmetry is gone from the typings; the one shared Set is still the
// right shape — do not split it. A permission irrelevant to one handler is
// simply never asked of it. The shared-Set union is pinned by the unit test
// 'permission allowlist denies invented/future permissions and grants
// allowlisted members' (test/unit/session-runtime.test.js), which exercises
// BOTH handlers against the same membership — a split would have to weaken
// that test to land, which is the tell that the refactor is wrong.
const ALLOWED_PERMISSIONS = new Set([
  'fullscreen',
  'clipboard-sanitized-write',
  'pointerLock',
  'mediaKeySystem',
  'storage-access',
  'top-level-storage-access',
  'speaker-selection'
]);
// 'window-management' left this list in Mission 23 Flight 2 (leg `port-and-permissions`, flight DD8): nothing in
// src/ uses multi-screen placement, and a permission nobody needs is not granted silently.

// Storage Access API permissions: refused while native third-party cookie
// isolation is in force (sortie 02 DD7) — granting would tell the page
// "granted" while Chromium still blocks, so pages get an honest NotAllowedError.
const STORAGE_ACCESS_PERMISSIONS = new Set(['storage-access', 'top-level-storage-access']);

/**
 * Own all web-session behavior: spellcheck, the single shared Shields/privacy
 * webRequest pipeline, permission policy, cookie bookkeeping, and retention cadence.
 * Electron supplies sessions to these handlers; this module imports no Electron API.
 * @param {any} deps
 */
function createSessionRuntime(deps) {
  const {
    isCreatingInternalSession,
    wireDownloadHandler,
    settings,
    partitionFromStoragePath,
    jars,
    appDb,
    cookieChangeAction,
    cookieSeenStore,
    now,
    retentionSweep,
    historyStore,
    broadcast,
    registrableDomain,
    hostnameOf,
    classify,
    shields,
    // Sortie 02 DD1: the startup decision (process constant), default false so
    // pre-existing callers/tests are unaffected unless they opt in.
    isolateEffective = false,
    chromeForTab,
    schedule,
    // Mission 20 Flight 2 Leg 2 (DD6): the session-level certificate-
    // verification observer — installed on every web session below, beside
    // applyShields.
    certObserver,
    // Squawk 0169: injected app identity for the UA app-token strip (absent -> no-op).
    getAppName,
    getAppVersion,
    // Mission 26 Flight 1 (DD2, DD7a, DD12): the PDF header rewrite and its left-as-download marks. BOTH are
    // optional and fail closed: absent either, nothing is rewritten and nothing is marked (today's behavior).
    isWebGuestWcId,
    downloadMarkers,
    logger
  } = deps;

  const privacyByTab = new Map();
  const privacySendTimers = new Map();

  function blankAggregate(firstParty) {
    return {
      firstParty: firstParty || '',
      secure: true,
      total: 0,
      mixedContent: 0,
      blocked: 0,
      strippedDomains: {},
      cookieBlockedDomains: {},
      thirdPartyDomains: {},
      trackers: { ads: {}, analytics: {}, social: {}, other: {} }
    };
  }

  function serializeAggregate(aggregate) {
    const trackers = { count: 0, blocked: 0, allowed: 0 };
    let count = 0;
    let blocked = 0;
    for (const category of ['ads', 'analytics', 'social', 'other']) {
      trackers[category] = Object.entries(aggregate.trackers[category]).map(([domain, value]) => {
        count++;
        if (value.blocked) blocked++;
        return { domain, blocked: value.blocked };
      });
    }
    trackers.count = count;
    trackers.blocked = blocked;
    trackers.allowed = count - blocked;
    return {
      firstParty: aggregate.firstParty,
      secure: aggregate.secure,
      total: aggregate.total,
      mixedContent: aggregate.mixedContent,
      blocked: aggregate.blocked,
      stripped: Object.keys(aggregate.strippedDomains).length,
      cookiesBlocked: Object.keys(aggregate.cookieBlockedDomains).length,
      thirdPartyCount: Object.keys(aggregate.thirdPartyDomains).length,
      thirdPartyList: Object.entries(aggregate.thirdPartyDomains)
        .map(([domain, requestCount]) => ({ domain, count: requestCount }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 200),
      trackers
    };
  }

  function schedulePrivacySend(webContentsId) {
    if (privacySendTimers.has(webContentsId)) return;
    privacySendTimers.set(
      webContentsId,
      schedule(() => {
        privacySendTimers.delete(webContentsId);
        const aggregate = privacyByTab.get(webContentsId);
        const chrome = chromeForTab(webContentsId);
        if (aggregate && chrome) {
          chrome.send('privacy-net', {
            webContentsId,
            agg: serializeAggregate(aggregate)
          });
        }
      }, 350)
    );
  }

  // Mission 26 Flight 2 (leg `local-pdf-open`, DD3): a local-PDF tab's document is served from the app's own
  // `goldfinch-file` scheme, whose host is the file's access token. Shields still SEES the request (measured in
  // leg `local-pdf-spike`, row 14), but nothing about it may reach the privacy panel: no first party (the token),
  // no "not secure" flag, and none of the viewer's own requests counted as a third party. Decided on the
  // address alone, so it needs no tab lookup and cannot lag a navigation: the aggregate a local-PDF main-frame
  // request starts is marked, and the next main-frame request replaces it.
  const LOCAL_PDF_PREFIX = 'goldfinch-file:';
  const isLocalPdfUrl = (url) => typeof url === 'string' && url.startsWith(LOCAL_PDF_PREFIX);

  /** The first party Shields derives for a request: none for a local-PDF address or a local-PDF tab's own requests. */
  function firstPartyOf(details) {
    if (isLocalPdfUrl(details.url)) return '';
    const aggregate = privacyByTab.get(details.webContentsId);
    if (aggregate && aggregate.localPdf) return '';
    return tabFirstParty(details.webContentsId) || registrableDomain(hostnameOf(details.url));
  }

  function recordRequest(details, action) {
    const webContentsId = details.webContentsId;
    if (webContentsId == null) return;
    if (details.resourceType === 'mainFrame') {
      if (isLocalPdfUrl(details.url)) {
        const local = blankAggregate('');
        local.localPdf = true;
        privacyByTab.set(webContentsId, local);
        schedulePrivacySend(webContentsId);
        return;
      }
      const aggregate = blankAggregate(registrableDomain(hostnameOf(details.url)));
      aggregate.secure = details.url.startsWith('https:');
      privacyByTab.set(webContentsId, aggregate);
      schedulePrivacySend(webContentsId);
      return;
    }

    let aggregate = privacyByTab.get(webContentsId);
    if (!aggregate) {
      aggregate = blankAggregate('');
      privacyByTab.set(webContentsId, aggregate);
    }
    if (aggregate.localPdf) return; // the viewer's own requests are not the file's connections
    aggregate.total++;
    if (action === 'block') aggregate.blocked++;
    if (action === 'strip') {
      aggregate.strippedDomains[registrableDomain(hostnameOf(details.url))] = 1;
    }
    if (aggregate.secure && details.url.startsWith('http:')) aggregate.mixedContent++;

    const classification = classify(details.url, aggregate.firstParty);
    if (classification.thirdParty && classification.domain) {
      aggregate.thirdPartyDomains[classification.domain] =
        (aggregate.thirdPartyDomains[classification.domain] || 0) + 1;
      if (classification.tracker && aggregate.trackers[classification.tracker]) {
        const entry =
          aggregate.trackers[classification.tracker][classification.domain] ||
          (aggregate.trackers[classification.tracker][classification.domain] = { blocked: false });
        if (action === 'block') entry.blocked = true;
      }
    }
    schedulePrivacySend(webContentsId);
  }

  function tabFirstParty(webContentsId) {
    return privacyByTab.get(webContentsId)?.firstParty || '';
  }

  function applySpellcheck(session, enabled) {
    if (!session || session.__goldfinchInternal) return;
    session.setSpellCheckerLanguages(enabled ? ['en-US'] : []);
  }

  function applyShields(session) {
    if (!session || session.__goldfinchInternal || session.__goldfinchShields) return;
    session.__goldfinchShields = true;

    session.webRequest.onBeforeRequest((details, callback) => {
      const firstParty = firstPartyOf(details);
      let action = 'allow';
      let response = {};
      if (details.resourceType !== 'mainFrame' && shields.active('block', firstParty)) {
        const classification = classify(details.url, firstParty);
        if (classification.thirdParty && classification.tracker) {
          action = 'block';
          response = { cancel: true };
        }
      }
      if (action === 'allow' && shields.active('strip', firstParty)) {
        const clean = shields.stripUrl(details.url);
        if (clean && clean !== details.url) {
          action = 'strip';
          response = { redirectURL: clean };
        }
      }
      try {
        recordRequest(details, action);
      } catch {
        // Privacy accounting must never break traffic.
      }
      callback(response);
    });

    session.webRequest.onBeforeSendHeaders((details, callback) => {
      const firstParty = firstPartyOf(details);
      const headers = details.requestHeaders;
      if (shields.active('strip', firstParty) && headers.Referer) {
        try {
          headers.Referer = new URL(headers.Referer).origin + '/';
        } catch {
          delete headers.Referer;
        }
      }
      callback({ requestHeaders: headers });
    });

    session.webRequest.onHeadersReceived((details, callback) => {
      const firstParty = firstPartyOf(details);
      const headers = details.responseHeaders || {};
      // Sortie 02 DD3/DD6: isolation is native now (Chromium refuses the cookie), so
      // the response passes through UNMODIFIED; this only does the honest accounting.
      // Independent of pause and of the configured state: Chromium refuses regardless.
      if (isolateEffective && details.resourceType !== 'mainFrame') {
        try {
          const classification = classify(details.url, firstParty);
          if (classification.thirdParty && classification.domain) {
            const key = Object.keys(headers).find((k) => k.toLowerCase() === 'set-cookie');
            const raw = key === undefined ? undefined : headers[key];
            const lines = typeof raw === 'string' ? [raw] : raw;
            if (Array.isArray(lines) && lines.length > 0 && refusedThirdPartySetCookie(lines)) {
              const aggregate = privacyByTab.get(details.webContentsId);
              if (aggregate) {
                aggregate.cookieBlockedDomains[classification.domain] = 1;
                schedulePrivacySend(details.webContentsId);
              }
            }
          }
        } catch {
          // Privacy accounting must never break traffic.
        }
      }
      // Mission 26 Flight 1 (DD2): a top-level GET PDF the server marked as an attachment (or sent as generic
      // binary with a .pdf name) is shown in the viewer. A PDF-like response left alone (a form post, a subframe)
      // is marked so `will-download` can tell it from a `download` link. A policy fault must never break traffic.
      let responseHeaders = headers;
      if (typeof isWebGuestWcId === 'function' && downloadMarkers) {
        try {
          const rewrite = rewritePdfResponse(details, headers, { isWebGuestWcId });
          if (rewrite) {
            if (rewrite.headers) responseHeaders = rewrite.headers;
            if (rewrite.mark) downloadMarkers.markLeftAsDownload(details.webContentsId, details.url);
          }
        } catch {
          responseHeaders = headers;
        }
      }
      callback({ responseHeaders });
    });

    const permissionGranted = (/** @type {string} */ permission) =>
      ALLOWED_PERMISSIONS.has(permission) && !(isolateEffective && STORAGE_ACCESS_PERMISSIONS.has(permission));
    session.setPermissionRequestHandler((webContents, permission, callback) => {
      const granted = permissionGranted(permission);
      const webContentsId = webContents ? webContents.id : null;
      const chrome = webContentsId != null ? chromeForTab(webContentsId) : null;
      chrome?.send('privacy-permission', { webContentsId, permission, granted });
      callback(granted);
    });
    session.setPermissionCheckHandler((_webContents, permission) => permissionGranted(permission));
  }

  function onSessionCreated(session) {
    if (isCreatingInternalSession()) {
      session.__goldfinchInternal = true;
      // Flight 2 DD8: with no handler Electron GRANTS (measured: notifications, geolocation, camera,
      // microphone, window-management all 'granted' on a goldfinch:// page). Internal pages ask for nothing, so
      // both handlers answer false for every permission, known or invented, and no `privacy-permission` message
      // is sent (that is the web path's). Idempotent: installing twice replaces the same two handlers.
      session.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
      session.setPermissionCheckHandler(() => false);
      // Squawk 0233: Electron gives every session the language en-US and a session with languages downloads the
      // Hunspell dictionary from Google at launch (setSpellCheckerEnabled(false) alone does not stop it). Internal
      // pages never spellcheck, whatever the setting, so clear the languages (applySpellcheck skips this session).
      session.setSpellCheckerLanguages([]);
      return;
    }

    applyShields(session);
    // Squawk 0169: strip ONLY the `<appName>/<appVersion>` token from the web
    // UA (near-unique fingerprint). `Electron/` stays: 0119 stripped it too and
    // 0145 reverted because that loops Cloudflare's managed challenge. This is
    // the ONLY setUserAgent site in src/main (pinned by test).
    try {
      const ua = session.getUserAgent();
      const stripped = stripAppToken(ua, getAppName?.(), getAppVersion?.());
      if (typeof stripped === 'string' && stripped !== ua) session.setUserAgent(stripped);
    } catch (err) {
      logger?.error?.('[session-runtime] user-agent strip failed', err);
    }
    // Mission 20 Flight 2 Leg 2 (DD6): install the verify-proc observer for
    // EVERY web session, Burner included — BEFORE the jar-lookup block below,
    // whose `if (!jarEntry) return` would otherwise skip the Burner session
    // entirely (Burner is never a `jars.list()` entry, `jars.js:18`). The
    // default session has no jar storage path at all, so it keys `'default'`
    // (media-proxy fetches; never affects any tab entry — no tab lives there).
    const certObserverPartition = partitionFromStoragePath(session.storagePath) ?? 'default';
    session.setCertificateVerifyProc(certObserver.procFor(certObserverPartition));
    wireDownloadHandler(session);
    let spellcheckOn;
    try {
      spellcheckOn = settings.get('spellcheck') === true;
    } catch {
      spellcheckOn = false;
    }
    applySpellcheck(session, spellcheckOn);

    try {
      const partition = partitionFromStoragePath(session.storagePath);
      const jarEntry = partition ? jars.list().find((jar) => jar.partition === partition) : null;
      if (!jarEntry) return;
      const jarId = jarEntry.id;
      session.cookies.on('changed', (_event, cookie, cause, removed) => {
        if (!appDb.isOpen()) return;
        try {
          const action = cookieChangeAction(cause, removed);
          if (action === 'skip') return;
          if (action === 'delete') {
            cookieSeenStore.deleteByIdentity(jarId, cookie.name, cookie.domain, cookie.path);
          } else {
            cookieSeenStore.insertIfAbsent(jarId, cookie.name, cookie.domain, cookie.path, now());
          }
        } catch (err) {
          logger.error('[retention-sweep]', err);
        }
      });
    } catch (err) {
      logger.error('[retention-sweep] cookies-listener attach failed:', err);
    }
  }

  function pruneAllJars() {
    try {
      const jarList = jars.list();
      const retentionByJarId = Object.fromEntries(jarList.map((jar) => [jar.id, jar.retentionDays]));
      const agedOutOriginsByJarId = retentionSweep.snapshotAgedOutOrigins(jarList);
      const deleted = historyStore.pruneExpired(retentionByJarId, now());
      for (const jarId of Object.keys(deleted)) {
        broadcast('history-changed', { jarId });
      }
      retentionSweep
        .sweepAll(jarList, agedOutOriginsByJarId)
        .then((results) => {
          for (const jarId of Object.keys(results)) {
            const classes = results[jarId].classes;
            if (classes && classes.length > 0) {
              broadcast('jar-data-changed', { jarId, classes });
            }
          }
        })
        .catch((err) => logger.error('[retention-sweep] cadence sweep failed:', err));
    } catch (err) {
      logger.error('[history] prune failed:', err);
    }
  }

  return { applySpellcheck, applyShields, onSessionCreated, pruneAllJars };
}

module.exports = { createSessionRuntime };
