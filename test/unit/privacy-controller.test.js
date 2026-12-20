'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const moduleUrl = pathToFileURL(path.join(__dirname, '../../src/renderer/chrome/privacy-controller.js')).href;

// DOM fake with a real child list (parentNode/removeChild/insertBefore/deep contains),
// querySelector for the selector shapes the tests use, dataset, focus() driving
// document.activeElement, multi-listener addEventListener and focusout/keydown dispatch.
class El {
  constructor(doc, tagName = 'div') {
    this.doc = doc;
    this.tagName = tagName;
    this.listeners = new Map();
    this.children = [];
    this.parentNode = null;
    this.attributes = new Map();
    this.dataset = {};
    this.style = {};
    this.textContent = '';
    this.innerHTML = '';
    this.disabled = false;
    this.hidden = false;
    this.id = '';
    this.classList = {
      values: new Set(),
      add: (x) => this.classList.values.add(x),
      remove: (x) => this.classList.values.delete(x),
      contains: (x) => this.classList.values.has(x),
      toggle: (x, on) => {
        const want = on === undefined ? !this.classList.values.has(x) : !!on;
        if (want) this.classList.values.add(x);
        else this.classList.values.delete(x);
        return want;
      }
    };
  }
  get firstChild() {
    return this.children[0] || null;
  }
  set className(value) {
    value
      .split(/\s+/)
      .filter(Boolean)
      .forEach((x) => this.classList.add(x));
  }
  addEventListener(name, fn) {
    if (!this.listeners.has(name)) this.listeners.set(name, []);
    this.listeners.get(name).push(fn);
  }
  dispatch(name, event = {}) {
    const e = { type: name, target: this, defaultPrevented: false, stopped: false, ...event };
    e.preventDefault = () => (e.defaultPrevented = true);
    e.stopPropagation = () => (e.stopped = true);
    for (const fn of this.listeners.get(name) || []) fn(e);
    return e;
  }
  detach(child) {
    // A real DOM drops focus when the focused node's subtree is removed.
    if (this.doc.activeElement && child.contains(this.doc.activeElement)) this.doc.activeElement = null;
    if (child.parentNode) child.parentNode.children = child.parentNode.children.filter((c) => c !== child);
    child.parentNode = null;
  }
  appendChild(child) {
    this.detach(child);
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  insertBefore(child, ref) {
    this.detach(child);
    child.parentNode = this;
    const i = ref ? this.children.indexOf(ref) : -1;
    if (i < 0) this.children.push(child);
    else this.children.splice(i, 0, child);
    return child;
  }
  removeChild(child) {
    if (child.parentNode !== this) throw new Error('not a child');
    this.detach(child);
    return child;
  }
  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }
  removeAttribute(name) {
    this.attributes.delete(name);
  }
  focus() {
    this.doc.activeElement = this;
  }
  contains(node) {
    if (node === this) return true;
    return this.children.some((c) => c.contains(node));
  }
  walk() {
    return [this, ...this.children.flatMap((c) => c.walk())];
  }
  querySelector(sel) {
    return this.querySelectorAll(sel)[0] || null;
  }
  querySelectorAll(sel) {
    const parts = sel.split(' ');
    if (parts.length === 2) return this.querySelectorAll(parts[0]).flatMap((n) => n.querySelectorAll(parts[1]));
    const attr = /^\[data-([a-z-]+)="([^"]+)"\]$/.exec(sel);
    const camel = (k) => k.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    return this.walk().filter((n) => {
      if (n === this) return false;
      if (attr) return n.dataset[camel(attr[1])] === attr[2];
      if (sel.startsWith('#')) return n.id === sel.slice(1);
      if (sel.startsWith('.')) return n.classList.contains(sel.slice(1));
      return false;
    });
  }
}

function harness() {
  const names = [
    'address',
    'automationIndicator',
    'automationIndicatorBadge',
    'privacyBody',
    'privacyClose',
    'privacyCount',
    'privacyPanel',
    'privacyRefresh',
    'toggleDevtools',
    'togglePrivacy'
  ];
  const doc = { activeElement: null };
  const els = Object.fromEntries(names.map((name) => [name, new El(doc)]));
  els.privacyPanel.classList.add('collapsed');
  const document = doc;
  document.createElement = (tag) => new El(doc, tag);
  const ctx = { activeTabId: 'a', tabs: new Map() };
  const calls = [];
  const toasts = [];
  const callbacks = {};
  let identityResolve;
  const baseShields = { enabled: true, block: true, strip: true, isolate: true, farble: true, pausedSites: [] };
  const ext = {
    cfg: null,
    isolation: { isolateEffective: true, operatorOverride: null },
    restoreSession: true,
    restartResult: { ok: true }
  };
  const bridge = {
    onDevtoolsStateChanged: (fn) => {
      callbacks.devtools = fn;
    },
    onPrivacyNet: (fn) => {
      callbacks.net = fn;
    },
    onPrivacyPermission: (fn) => {
      callbacks.permission = fn;
    },
    shieldsGet: async () => ext.cfg || baseShields,
    shieldsIsolationState: async () => ext.isolation,
    shieldsRestartToApply: async () => {
      calls.push(['shieldsRestartToApply']);
      return ext.restartResult;
    },
    onSettingsChanged: (fn) => {
      callbacks.settings = fn;
    },
    onShieldsChanged: (fn) => {
      callbacks.shields = fn;
    },
    automationGetActivity: async () => ({ sessions: [] }),
    onAutomationActivity: (fn) => {
      callbacks.activity = fn;
    },
    settingsGet: async () => ({ restoreSession: ext.restoreSession }),
    shieldsSet: async (value) => {
      calls.push(['shieldsSet', value]);
      return { ...(ext.cfg || baseShields), ...value };
    },
    shieldsPause: async (value) => {
      calls.push(['shieldsPause', value]);
      return { ...baseShields, pausedSites: value.paused ? [value.site] : [] };
    },
    privacyClearCookies: async (value) => {
      calls.push(['clearCookies', value]);
      return { removed: 2 };
    },
    privacyClearStorage: async (value) => {
      calls.push(['clearStorage', value]);
      return { ok: true, origin: 'https://example.test' };
    },
    privacyCookies: async (value) => {
      calls.push(['privacyCookies', value]);
      return ext.cookiesReply || { site: 'example.test', count: 0, list: [] };
    },
    identityNew: (value) => {
      calls.push(['identityNew', value]);
      return new Promise((resolve) => {
        identityResolve = resolve;
      });
    },
    tabNavigate: (value) => calls.push(['navigate', value]),
    toggleDevtools: async () => false
  };
  const window = { goldfinch: bridge };
  const tabA = {
    id: 'a',
    wcId: 10,
    url: 'https://www.example.test/page',
    internal: false,
    container: { id: 'jar-a', name: 'A', color: '#123456', partition: 'persist:a' },
    privacy: {
      net: { firstParty: 'example.test', trackers: { count: 3, blocked: 3 }, stripped: 0, cookiesBlocked: 0 },
      fp: {},
      permissions: [],
      cookies: { site: '', count: 0, list: [] },
      reloadStale: false
    }
  };
  const tabB = { ...tabA, id: 'b', wcId: 20, container: { ...tabA.container, id: 'jar-b', partition: 'persist:b' } };
  tabB.privacy = { ...tabA.privacy };
  ctx.tabs.set('a', tabA);
  ctx.tabs.set('b', tabB);
  const state = { active: tabA, models: [] };
  const deps = {
    window,
    document,
    ctx,
    els,
    activeTab: () => state.active,
    findTabByWcId: (wcId) => [tabA, tabB].find((t) => t.wcId === wcId) || null,
    isInternalTab: (tab) => !!tab?.internal,
    isWebTab: (tab) => !!tab && !tab.internal,
    togglePanel: () => {},
    sendActiveBounds: () => {},
    openToolbarContextMenu: () => {},
    toast: (...args) => toasts.push(args),
    jarsClient: { containers: [tabA.container, tabB.container] },
    buildAutomationIndicatorModel: (input) => {
      state.models.push(input);
      return {
        visible: true,
        mode: input.adminActive ? 'admin' : 'idle',
        color: null,
        count: input.enabledJarKeyCount
      };
    },
    isSafeColor: () => true,
    escapeHtml: String,
    openJarsPage: (fragment) => calls.push(['openJarsPage', fragment])
  };
  return {
    deps,
    state,
    tabA,
    tabB,
    ctx,
    els,
    calls,
    toasts,
    callbacks,
    ext,
    baseShields,
    resolveIdentity: (value) => identityResolve(value)
  };
}

async function create(h) {
  const { createPrivacyController } = await import(moduleUrl);
  const controller = createPrivacyController(h.deps);
  // Let shieldsGet / shieldsIsolationState / settingsGet resolve and their renders run.
  for (let i = 0; i < 4; i++) await Promise.resolve();
  return controller;
}

// renderPrivacy() also builds the Trackers/Third-party/Cookies/Fingerprinting
// sections, which need a fuller net/cookies fixture than the other tests in
// this file exercise (they never drive togglePrivacy(true) / renderPrivacy()
// directly — the base tabA fixture's `cookies: []` shape is never read as a
// `{ site, count, list }` object elsewhere).
const fullNet = {
  firstParty: 'example.test',
  trackers: { count: 3, blocked: 3, allowed: 0 },
  thirdPartyCount: 0,
  thirdPartyList: [],
  stripped: 0,
  cookiesBlocked: 0
};
const fullCookies = { site: 'example.test', count: 0, list: [] };

test('an unsafe jar color is gated by isSafeColor before it reaches the pJar() innerHTML sink (squawk 0020)', async () => {
  const h = harness();
  h.tabA.container = { ...h.tabA.container, color: '"><script>alert(1)</script>' };
  h.tabA.privacy = { ...h.tabA.privacy, net: fullNet, cookies: fullCookies };
  h.deps.isSafeColor = (color) => color !== h.tabA.container.color; // reject only the injected value
  const controller = await create(h);

  controller.togglePrivacy(true);

  const jarSection = h.els.privacyBody.children.find((child) => child.innerHTML.includes('ps-title">Jar'));
  assert.ok(jarSection, 'the Jar section rendered');
  assert.doesNotMatch(jarSection.innerHTML, /<script>/);
  assert.doesNotMatch(jarSection.innerHTML, /style="background:"><script>/);
  assert.match(jarSection.innerHTML, /style="background:#9aa0ac"/);
});

test('a safe jar color rides through to the pJar() dot unchanged', async () => {
  const h = harness();
  h.tabA.container = { ...h.tabA.container, color: '#abc123' };
  h.tabA.privacy = { ...h.tabA.privacy, net: fullNet, cookies: fullCookies };
  h.deps.isSafeColor = (color) => typeof color === 'string' && color.startsWith('#');
  const controller = await create(h);

  controller.togglePrivacy(true);

  const jarSection = h.els.privacyBody.children.find((child) => child.innerHTML.includes('ps-title">Jar'));
  assert.match(jarSection.innerHTML, /style="background:#abc123"/);
});

test('Shields changes and site pause persist without implicit reload', async () => {
  const h = harness();
  const controller = await create(h);
  await controller.setShield('block', false);
  await controller.toggleSitePause();
  assert.deepEqual(h.calls.slice(0, 2), [
    ['shieldsSet', { block: false }],
    ['shieldsPause', { site: 'example.test', paused: true }]
  ]);
  assert.equal(
    h.calls.some(([name]) => name === 'navigate'),
    false,
    'Shields apply only after the explicit reload action'
  );
});

// --- Sortie 12: the site-scoped Cookies card ---------------------------------------------

const cookiesSection = (h) => h.els.privacyBody.children.find((c) => c.innerHTML.includes('ps-title">Cookies<'));
const buttonsOf = (node) => node.walk().filter((n) => n.tagName === 'button');
const buttonByText = (node, text) => buttonsOf(node).find((b) => b.textContent === text);

async function renderCookies(h, cookies, mutate) {
  h.tabA.privacy = { ...h.tabA.privacy, net: fullNet, cookies };
  if (mutate) mutate(h);
  const controller = await create(h);
  controller.togglePrivacy(true);
  return { controller, sec: cookiesSection(h) };
}

test('Cookies card: one site-scoped count line, fixed note, one clear button, no third-party anything', async () => {
  const h = harness();
  const list = [{ name: 'sid', domain: '.example.test', secure: true, session: false }];
  const { sec } = await renderCookies(h, { site: 'example.test', count: 1, list });
  assert.match(sec.innerHTML, /This site \(example\.test\): 1 cookie</, 'singular');
  assert.doesNotMatch(sec.innerHTML, /1 cookies/);
  assert.ok(
    sec
      .walk()
      .some(
        (n) =>
          n.textContent === "Cookies other sites set inside this page can't be told apart from their cookies elsewhere."
      )
  );
  assert.deepEqual(
    buttonsOf(sec).map((b) => b.textContent),
    ["Clear this site's cookies", 'Clear site storage', 'All cookies in this jar']
  );
  assert.ok(
    sec.walk().some((n) => n.innerHTML.includes('sid — .example.test')),
    'row has no 1st/3rd prefix'
  );
  assert.doesNotMatch(
    JSON.stringify(sec.walk().map((n) => n.innerHTML + n.textContent)),
    /1st|3rd|third-party|Clear all cookies/i
  );
  assert.equal(buttonByText(sec, "Clear this site's cookies").disabled, false);
});

test('Cookies card: plural, zero disables the clear button, no site hides it and reads No site, the 50-row note', async () => {
  const zero = harness();
  const z = (await renderCookies(zero, { site: 'example.test', count: 0, list: [] })).sec;
  assert.match(z.innerHTML, /This site \(example\.test\): 0 cookies</);
  assert.equal(buttonByText(z, "Clear this site's cookies").disabled, true);

  const none = harness();
  const n = (await renderCookies(none, { site: '', count: 0, list: [] })).sec;
  assert.match(n.innerHTML, />No site</);
  assert.equal(buttonByText(n, "Clear this site's cookies"), undefined);

  const many = harness();
  const list = Array.from({ length: 80 }, (_, i) => ({
    name: 'c' + i,
    domain: 'example.test',
    secure: true,
    session: true
  }));
  const m = (await renderCookies(many, { site: 'example.test', count: 120, list })).sec;
  assert.match(m.innerHTML, /This site \(example\.test\): 120 cookies</);
  assert.ok(m.walk().some((n) => n.textContent === 'showing the first 50 of 120'));
  const rows = m.walk().find((n) => n.classList.contains('ps-list'));
  assert.equal((rows.innerHTML.match(/class="ps-item"/g) || []).length, 50);
});

test('pBigStat: a markup-bearing num renders as escaped text; a plain number is unchanged (squawk 0265)', async () => {
  const evil = '<img src=x onerror=alert(1)>';
  const escapeHtml = (v) =>
    String(v).replace(
      /[&<>"']/g,
      (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]
    );
  const tpHtml = async (count) => {
    const h = harness();
    const { sec } = await renderCookies(h, fullCookies, (hh) => {
      hh.deps.escapeHtml = escapeHtml;
      hh.tabA.privacy = { ...hh.tabA.privacy, net: { ...fullNet, thirdPartyCount: count } };
    });
    assert.ok(sec, 'panel rendered');
    return h.els.privacyBody.children.find((c) => c.innerHTML.includes('ps-title">Third-party domains<')).innerHTML;
  };
  const bad = await tpHtml(evil);
  assert.doesNotMatch(bad, /<img/);
  assert.match(bad, /ps-big hot">&lt;img src=x onerror=alert\(1\)&gt;</);
  assert.match(await tpHtml(7), /ps-big hot">7</);
  assert.match(await tpHtml(0), /ps-big ">0</);
});

test('Cookies card: page-supplied names and domains are escaped (real escapeHtml)', async () => {
  const h = harness();
  const evil = '<img src=x onerror=alert(1)>';
  const escapeHtml = (v) =>
    String(v).replace(
      /[&<>"']/g,
      (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]
    );
  const { sec } = await renderCookies(
    h,
    { site: evil, count: 1, list: [{ name: evil, domain: evil, secure: true, session: true }] },
    (hh) => {
      hh.deps.escapeHtml = escapeHtml;
    }
  );
  const html = sec
    .walk()
    .map((n) => n.innerHTML)
    .join('\n');
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
});

test("Clicking the rendered Clear button sends exactly { webContentsId, scope: 'site', site } and re-fetches", async () => {
  const h = harness();
  const { sec } = await renderCookies(h, { site: 'example.test', count: 2, list: [] });
  buttonByText(sec, "Clear this site's cookies").dispatch('click');
  for (let i = 0; i < 6; i++) await Promise.resolve();
  assert.deepEqual(h.calls.find(([name]) => name === 'clearCookies')[1], {
    webContentsId: 10,
    scope: 'site',
    site: 'example.test'
  });
  assert.ok(h.toasts.some(([title]) => title === 'Cookies cleared'));
  const fetches = h.calls.filter(([name]) => name === 'privacyCookies');
  assert.ok(fetches.length >= 1);
  assert.deepEqual(fetches.at(-1)[1], { webContentsId: 10 }, 'fetchCookies sends the tab id only');
});

test('a render after Clear shows the re-fetched count', async () => {
  const h = harness();
  h.ext.cookiesReply = { site: 'example.test', count: 0, list: [] };
  const { controller } = await renderCookies(h, { site: 'example.test', count: 2, list: [] });
  await controller.clearCookies();
  for (let i = 0; i < 6; i++) await Promise.resolve();
  assert.match(cookiesSection(h).innerHTML, /This site \(example\.test\): 0 cookies</);
});

test('clearCookies with no rendered site makes no call', async () => {
  const h = harness();
  h.ext.cookiesReply = { site: '', count: 0, list: [] };
  const { controller } = await renderCookies(h, { site: '', count: 0, list: [] });
  for (let i = 0; i < 6; i++) await Promise.resolve();
  await controller.clearCookies();
  assert.equal(
    h.calls.some(([name]) => name === 'clearCookies'),
    false
  );
});

test('All cookies in this jar: present only for a web tab in a persistent jar; click opens the cookies fragment', async () => {
  const jarLink = (sec) => buttonByText(sec, 'All cookies in this jar');
  const ok = harness();
  const { sec } = await renderCookies(ok, fullCookies);
  jarLink(sec).dispatch('click');
  assert.deepEqual(
    ok.calls.find(([name]) => name === 'openJarsPage'),
    ['openJarsPage', 'jar-jar-a--cookies']
  );

  const burner = harness();
  assert.equal(
    jarLink(
      (await renderCookies(burner, fullCookies, (hh) => (hh.tabA.container = { ...hh.tabA.container, burner: true })))
        .sec
    ),
    undefined
  );
  const internal = harness();
  assert.equal(jarLink((await renderCookies(internal, fullCookies, (hh) => (hh.tabA.internal = true))).sec), undefined);
  const noJar = harness();
  assert.equal(jarLink((await renderCookies(noJar, fullCookies, (hh) => (hh.tabA.container = null))).sec), undefined);
  const noId = harness();
  assert.equal(
    jarLink((await renderCookies(noId, fullCookies, (hh) => (hh.tabA.container = { name: 'x' }))).sec),
    undefined
  );
});

test("the chrome's jars-page fragment equals the jars page's own panel id (drift guard)", () => {
  const fs = require('node:fs');
  const tabsSrc = fs.readFileSync(path.join(__dirname, '../../src/renderer/pages/jars-tabs.js'), 'utf8');
  // Throws rather than passing vacuously when the template moves.
  const m = /const panelId = ('jar-' \+ row\.id \+ '--' \+ panel\.id);/.exec(tabsSrc);
  assert.ok(m, "jars-tabs.js no longer builds the panel id as 'jar-' + row.id + '--' + panel.id");
  const jarsPageId = new Function('row', 'panel', 'return ' + m[1])({ id: 'my-jar' }, { id: 'cookies' });
  const h = harness();
  return (async () => {
    h.tabA.container = { ...h.tabA.container, id: 'my-jar' };
    const { sec } = await renderCookies(h, fullCookies);
    buttonByText(sec, 'All cookies in this jar').dispatch('click');
    assert.equal(h.calls.find(([name]) => name === 'openJarsPage')[1], jarsPageId);
    const { isInternalPageUrl } = await import(
      pathToFileURL(path.join(__dirname, '../../src/shared/url-safety.js')).href
    );
    assert.equal(isInternalPageUrl('goldfinch://jars#' + jarsPageId), true);
  })();
});

test('storage clearing keeps its payload and feedback', async () => {
  const h = harness();
  const controller = await create(h);
  await controller.clearStorage();
  assert.deepEqual(h.calls.find(([name]) => name === 'clearStorage')[1], { url: h.tabA.url, webContentsId: 10 });
  assert.ok(h.toasts.some(([title]) => title === 'Site storage cleared'));
});

test('new identity captures the initiating tab across await and refuses internal tabs', async () => {
  const h = harness();
  const controller = await create(h);
  const pending = controller.newIdentity();
  h.state.active = h.tabB;
  h.ctx.activeTabId = 'b';
  h.resolveIdentity({ ok: true });
  await pending;
  assert.deepEqual(h.calls.find(([name]) => name === 'identityNew')[1], { partition: 'persist:a' });
  assert.deepEqual(h.calls.find(([name]) => name === 'navigate')[1], { wcId: 10, verb: 'reload', args: [] });
  const before = h.calls.length;
  h.state.active = { ...h.tabB, internal: true };
  await controller.newIdentity();
  assert.equal(h.calls.length, before);
});

test('privacy badge and automation cache reconciliation derive from authoritative snapshots', async () => {
  const h = harness();
  const controller = await create(h);
  controller.updatePrivacyBadge();
  assert.equal(h.els.privacyCount.textContent, '3');
  assert.equal(h.els.togglePrivacy.attributes.get('aria-label'), 'Shields, 3 blocked');

  controller.updateAutomationIndicator({ sessions: [{ jarId: 'jar-a', kind: 'jar' }] });
  controller.updateAutomationKeyState({ automationKeyState: { jarIdsWithKey: ['jar-a'], adminKeyEnabled: true } });
  const last = h.state.models.at(-1);
  assert.deepEqual(last.activeJarIds, ['jar-a']);
  assert.equal(last.enabledJarKeyCount, 1);
  assert.equal(last.adminKeyEnabled, true);
});

test('the automation key state is read from main-derived automationKeyState only (DD13): hashes are never consulted, a malformed field is zero/false', async () => {
  const h = harness();
  const controller = await create(h);
  const model = () => h.state.models.at(-1);
  controller.updateAutomationKeyState({ automationKeyState: { jarIdsWithKey: ['a', 'b'], adminKeyEnabled: false } });
  assert.equal(model().enabledJarKeyCount, 2);
  assert.equal(model().adminKeyEnabled, false);
  // The pre-DD13 shape (hash fields) no longer drives the indicator.
  controller.updateAutomationKeyState({ automationKeyHashes: { a: 'x' }, automationAdminKeyHash: 'y' });
  assert.equal(model().enabledJarKeyCount, 0);
  assert.equal(model().adminKeyEnabled, false);
  for (const bad of [
    undefined,
    null,
    {},
    { automationKeyState: null },
    { automationKeyState: { jarIdsWithKey: 'x', adminKeyEnabled: 'yes' } }
  ]) {
    controller.updateAutomationKeyState(bad);
    assert.equal(model().enabledJarKeyCount, 0);
    assert.equal(model().adminKeyEnabled, false);
  }
});

// ---------------------------------------------------------------------------
// Sortie 02 leg 2: restart-to-apply Shields section (persistent node, patched in place)
// ---------------------------------------------------------------------------

async function openPanel(h, { cfg, isolation, restoreSession, net } = {}) {
  if (cfg) h.ext.cfg = { ...h.baseShields, ...cfg };
  if (isolation) h.ext.isolation = isolation;
  if (restoreSession !== undefined) h.ext.restoreSession = restoreSession;
  h.tabA.privacy = { ...h.tabA.privacy, net: { ...fullNet, cookiesBlocked: 2, ...(net || {}) }, cookies: fullCookies };
  const controller = await create(h);
  controller.togglePrivacy(true);
  const body = h.els.privacyBody;
  const node = body.children[0];
  const q = (sel) => node.querySelector(sel);
  return { controller, body, node, q };
}

const ISO_ON = { isolateEffective: true, operatorOverride: null };
const ISO_OFF = { isolateEffective: false, operatorOverride: null };

test('every Shields row carries data-shield, the master head is "enabled"', async () => {
  const h = harness();
  const { node, q } = await openPanel(h);
  for (const key of ['enabled', 'block', 'strip', 'isolate', 'farble', 'pause', 'restart', 'foot']) {
    assert.ok(q(`[data-shield="${key}"]`), key);
  }
  assert.equal(node.querySelectorAll('[data-shield="isolate"]').length, 1);
});

test('isolate row renders count, note and dimming from the model in each state', async () => {
  const cases = [
    // [name, cfg, isolation, paused, expect]
    ['in force', {}, ISO_ON, false, { dim: false, count: '2 isolated', note: '' }],
    [
      'in force, site paused',
      { pausedSites: ['example.test'] },
      ISO_ON,
      true,
      { dim: false, count: '2 isolated', note: 'Applies browser-wide' }
    ],
    [
      'configured off but in force',
      { isolate: false },
      ISO_ON,
      false,
      { dim: false, count: '2 isolated', note: 'Stays on until restart' }
    ],
    ['configured on, not in force', {}, ISO_OFF, false, { dim: true, count: '', note: 'Turns on after restart' }],
    [
      'operator disabled, config on',
      {},
      { isolateEffective: false, operatorOverride: 'disabled' },
      false,
      { dim: true, count: '', note: '' }
    ]
  ];
  for (const [name, cfg, isolation, , expect] of cases) {
    const h = harness();
    const { q } = await openPanel(h, { cfg, isolation });
    const row = q('[data-shield="isolate"]');
    assert.equal(row.classList.contains('dim'), expect.dim, name + ' dim');
    assert.equal(q('[data-shield="isolate"] .shield-count').textContent, expect.count, name + ' count');
    assert.equal(q('[data-shield-note="isolate"]').textContent, expect.note, name + ' note');
    assert.equal(
      q('[data-shield-note="isolate"]').classList.contains('hidden'),
      expect.note === '',
      name + ' note hidden'
    );
  }
});

test('master switch off while isolation is in force shows the master note; footer restart line only while pending', async () => {
  const h = harness();
  const { q } = await openPanel(h, { cfg: { enabled: false }, isolation: ISO_ON });
  assert.equal(q('[data-shield-note="enabled"]').textContent, 'Cookie isolation stays on until restart');
  assert.equal(q('.shield-foot-note').classList.contains('hidden'), false, 'pending -> restart line visible');
  assert.equal(q('.shield-foot-note').textContent, 'Cookie isolation changes need a restart');
  const reload = q('[data-shield="foot"]').children.find((c) => c.textContent === 'Reload to apply');
  assert.ok(reload, 'Reload to apply stays, distinct from the restart line');

  const h2 = harness();
  const { q: q2 } = await openPanel(h2);
  assert.equal(q2('.shield-foot-note').classList.contains('hidden'), true, 'nothing pending -> no restart line');
  assert.equal(q2('[data-shield-note="enabled"]').classList.contains('hidden'), true);
  assert.equal(q2('[data-shield="restart"]').classList.contains('hidden'), true);
});

test('AC3 patch in place: focused isolate switch and Restart now are the SAME nodes after a push and an unrelated shields-changed', async () => {
  const h = harness();
  h.deps.findTabByWcId = (wcId) => (wcId === 10 ? h.tabA : null);
  const { node, q, body } = await openPanel(h, { cfg: { isolate: false }, isolation: ISO_ON });
  const sw = q('[data-shield="isolate"]').children.find((c) => c.tagName === 'button');
  const restart = q('#shields-restart');
  assert.ok(sw && restart);
  sw.focus();
  assert.equal(h.deps.document.activeElement, sw);

  const otherBefore = body.children.slice(1);
  h.callbacks.net({ webContentsId: 10, agg: { ...fullNet, thirdPartyCount: 7, cookiesBlocked: 3 } });
  assert.equal(body.children[0], node, 'Shields node is still body.firstChild');
  assert.equal(
    q('[data-shield="isolate"]').children.find((c) => c.tagName === 'button'),
    sw
  );
  assert.equal(q('#shields-restart'), restart);
  assert.equal(sw.parentNode.parentNode, node, 'still attached');
  assert.equal(h.deps.document.activeElement, sw, 'focus survives the network push');
  assert.equal(q('[data-shield="isolate"] .shield-count').textContent, '3 isolated', 'count patched in place');

  restart.focus();
  h.callbacks.shields({ ...h.ext.cfg, farble: false });
  assert.equal(q('#shields-restart'), restart);
  assert.equal(restart.parentNode.parentNode, node);
  assert.equal(h.deps.document.activeElement, restart, 'focus survives an unrelated shields-changed');
  assert.equal(q('[data-shield="farble"]').children.at(-1).attributes.get('aria-checked'), 'false');

  // Shared-mechanism assertion: every other section still renders and its content updates.
  const others = body.children.slice(1);
  assert.notDeepEqual(others, otherBefore, 'other sections were rebuilt (fresh nodes)');
  for (const title of [
    'Jar',
    'Connection',
    'Trackers',
    'Third-party domains',
    'Cookies',
    'Fingerprinting',
    'Permissions'
  ]) {
    assert.ok(
      others.some((c) => c.innerHTML.includes(`ps-title">${title}<`)),
      title + ' section present'
    );
  }
  const tp = others.find((c) => c.innerHTML.includes('ps-title">Third-party domains<'));
  assert.match(tp.innerHTML, /ps-big hot">7</, 'third-party count updated by the push');
});

test('successive switch clicks read the LIVE config, never a closed-over value', async () => {
  const h = harness();
  const { q } = await openPanel(h);
  const sw = q('[data-shield="block"]').children.find((c) => c.tagName === 'button');
  sw.dispatch('click');
  await Promise.resolve();
  await Promise.resolve();
  sw.dispatch('click');
  await Promise.resolve();
  await Promise.resolve();
  const sets = h.calls.filter(([n]) => n === 'shieldsSet').map(([, v]) => v);
  assert.deepEqual(sets, [{ block: false }, { block: true }]);
});

test('pause row patches in place and the browser-wide note appears on a paused in-force site', async () => {
  const h = harness();
  const { q, controller } = await openPanel(h);
  const pause = q('[data-shield="pause"]');
  assert.equal(pause.classList.contains('hidden'), false);
  assert.equal(pause.children[0].textContent, 'Active on example.test');
  await controller.toggleSitePause();
  assert.equal(q('[data-shield="pause"]'), pause, 'same node');
  assert.equal(pause.children[0].textContent, 'Shields paused on example.test');
  assert.equal(q('[data-shield-note="isolate"]').textContent, 'Applies browser-wide');
  assert.equal(q('[data-shield="isolate"] .shield-count').textContent, '2 isolated');
  assert.equal(q('[data-shield="isolate"]').classList.contains('dim'), false);
  assert.equal(q('[data-shield="block"]').classList.contains('dim'), true, 'other rows still dim on pause');
});

function pendingPanel(opts = {}) {
  const h = harness();
  return openPanel(h, { cfg: { isolate: false }, isolation: ISO_ON, ...opts }).then((p) => ({ h, ...p }));
}

test('AC6 two-step confirm (chrome): first click confirms without invoking, second invokes', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { h, q } = await pendingPanel();
  const btn = q('#shields-restart');
  assert.equal(btn.tagName, 'button');
  assert.equal(btn.textContent, 'Restart now');
  assert.ok(btn.textContent.length > 0);
  btn.dispatch('click');
  assert.equal(
    h.calls.some(([n]) => n === 'shieldsRestartToApply'),
    false
  );
  assert.equal(btn.textContent, 'Restart Goldfinch', 'accessible name differs in confirm state');
  assert.equal(q('#shields-restart'), btn, 'same node');
  assert.equal(q('#shields-restart-note').textContent, 'Goldfinch will close and reopen.');
  assert.equal(btn.attributes.get('aria-describedby'), 'shields-restart-note');
  btn.dispatch('click');
  await Promise.resolve();
  assert.equal(h.calls.filter(([n]) => n === 'shieldsRestartToApply').length, 1);
});

test('confirm copy includes the no-restore line when restoreSession is false (and tracks settings-changed)', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { h, q } = await pendingPanel({ restoreSession: false });
  q('#shields-restart').dispatch('click');
  assert.match(q('#shields-restart-note').textContent, /Open tabs won't be reopened\./);
  h.callbacks.settings({ restoreSession: true });
  assert.doesNotMatch(q('#shields-restart-note').textContent, /Open tabs/);
});

test('confirm reverts on Escape (consumed, panel Escape not fired), 6 s timeout, focus leaving, panel close and tab switch', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const drain = () => new Promise((r) => setImmediate(r));
  const { h, q, node, controller } = await pendingPanel();
  const btn = q('#shields-restart');
  const confirming = () => btn.textContent === 'Restart Goldfinch';

  // First Escape: reverts only, consumed. Second (idle) Escape is not consumed -> panel closes as today.
  btn.dispatch('click');
  assert.equal(confirming(), true);
  const esc1 = node.dispatch('keydown', { key: 'Escape' });
  assert.equal(confirming(), false);
  assert.equal(esc1.stopped && esc1.defaultPrevented, true);
  const esc2 = node.dispatch('keydown', { key: 'Escape' });
  assert.equal(esc2.stopped, false);

  // 6 s timeout.
  btn.dispatch('click');
  t.mock.timers.tick(5999);
  await drain();
  assert.equal(confirming(), true);
  t.mock.timers.tick(1);
  await drain();
  assert.equal(confirming(), false);

  // Focus leaving the section reverts; focus moving inside it does not.
  btn.dispatch('click');
  node.dispatch('focusout', { relatedTarget: q('[data-shield="block"]') });
  assert.equal(confirming(), true);
  node.dispatch('focusout', { relatedTarget: h.els.privacyClose });
  assert.equal(confirming(), false);

  // Panel close resets it.
  btn.dispatch('click');
  controller.togglePrivacy(false);
  assert.equal(confirming(), false);
  controller.togglePrivacy(true);
  assert.equal(confirming(), false);

  // Tab switch resets it.
  btn.dispatch('click');
  assert.equal(confirming(), true);
  h.state.active = h.tabB;
  h.ctx.activeTabId = 'b';
  h.tabB.privacy = { ...h.tabA.privacy };
  controller.renderPrivacy();
  assert.equal(confirming(), false);
  // ...but an unrelated re-render on the SAME tab does not.
  btn.dispatch('click');
  controller.renderPrivacy();
  assert.equal(confirming(), true);
});

test('restart failure or not-pending reverts the confirm and toasts', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { h, q } = await pendingPanel();
  h.ext.restartResult = { ok: false, reason: 'not-pending' };
  const btn = q('#shields-restart');
  btn.dispatch('click');
  btn.dispatch('click');
  for (let i = 0; i < 4; i++) await Promise.resolve();
  assert.equal(btn.textContent, 'Restart now');
  assert.ok(h.toasts.some(([title]) => title === 'Restart failed'));
});

test('no restart copy lives in a live region; Restart now is a labeled button in both states', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { node, q } = await pendingPanel();
  const btn = q('#shields-restart');
  btn.dispatch('click');
  for (const n of node.walk()) {
    assert.equal(n.attributes.has('aria-live'), false);
    assert.notEqual(n.attributes.get('role'), 'status');
    assert.notEqual(n.attributes.get('role'), 'alert');
  }
  assert.equal(btn.tagName, 'button');
  assert.ok(btn.textContent.trim().length > 0);
});

test('nothing pending: the restart control stays hidden and the confirm cannot linger', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = harness();
  const { q } = await openPanel(h);
  assert.equal(q('[data-shield="restart"]').classList.contains('hidden'), true);
  h.callbacks.shields({ ...h.baseShields, isolate: false }); // now pending
  assert.equal(q('[data-shield="restart"]').classList.contains('hidden'), false);
  q('#shields-restart').dispatch('click');
  h.callbacks.shields({ ...h.baseShields, isolate: true }); // pending cleared
  assert.equal(q('[data-shield="restart"]').classList.contains('hidden'), true);
  assert.equal(q('#shields-restart').textContent, 'Restart now');
});

// ---- HAT-F1: "Reload to apply" shows only while the active web tab is stale ----

const reloadBtnOf = (q) => q('[data-shield="foot"]').children.find((c) => c.textContent === 'Reload to apply');
const isShown = (el) => !el.classList.contains('hidden');

test('HAT-F1 reload button is hidden at boot and the boot resolve does not mark', async () => {
  const h = harness();
  const { q } = await openPanel(h);
  assert.equal(isShown(reloadBtnOf(q)), false);
  assert.equal(h.tabA.privacy.reloadStale, false);
  assert.equal(h.tabB.privacy.reloadStale, false);
});

test('HAT-F1 a block toggle (panel path) marks every web tab, shows the button, and Reload clears it immediately', async () => {
  const h = harness();
  const { q, controller } = await openPanel(h);
  const btn = reloadBtnOf(q);
  await controller.setShield('block', false);
  assert.equal(h.tabA.privacy.reloadStale, true);
  assert.equal(h.tabB.privacy.reloadStale, true, 'global change marks non-active tabs too');
  assert.equal(isShown(btn), true);
  assert.equal(reloadBtnOf(q), btn, 'patched in place, same node');
  btn.dispatch('click');
  assert.equal(h.tabA.privacy.reloadStale, false);
  assert.equal(isShown(btn), false);
  assert.equal(h.tabB.privacy.reloadStale, true, 'other tab stays stale until it reloads');
  assert.deepEqual(h.calls.filter(([n]) => n === 'navigate').length, 1);
});

test('HAT-F1 the shields-changed broadcast path marks, and an identical re-broadcast does not re-mark', async () => {
  const h = harness();
  const { q } = await openPanel(h);
  h.callbacks.shields({ ...h.baseShields, strip: false });
  assert.equal(h.tabA.privacy.reloadStale, true);
  assert.equal(isShown(reloadBtnOf(q)), true);
  h.tabA.privacy.reloadStale = false;
  h.callbacks.shields({ ...h.baseShields, strip: false });
  assert.equal(h.tabA.privacy.reloadStale, false, 'second identical arrival is a no-op');
});

test('HAT-F1 an isolate-only change does not mark (setShield and broadcast)', async () => {
  const h = harness();
  const { q, controller } = await openPanel(h);
  await controller.setShield('isolate', false);
  assert.equal(h.tabA.privacy.reloadStale, false);
  h.callbacks.shields({ ...h.baseShields, isolate: false });
  assert.equal(h.tabA.privacy.reloadStale, false);
  assert.equal(h.tabB.privacy.reloadStale, false);
  assert.equal(isShown(reloadBtnOf(q)), false);
});

test('HAT-F1 pausedSites: a fresh-but-equal array does not mark; a real change does', async () => {
  const h = harness();
  h.ext.cfg = { ...h.baseShields, pausedSites: ['x.test', 'y.test'] };
  const { controller } = await openPanel(h);
  h.callbacks.shields({ ...h.baseShields, pausedSites: ['y.test', 'x.test'] });
  assert.equal(h.tabA.privacy.reloadStale, false);
  await controller.toggleSitePause();
  assert.equal(h.tabA.privacy.reloadStale, true);
});

test('HAT-F1 internal, welcome (viewless) tabs are never marked; a later-opened tab is not stale', async () => {
  const h = harness();
  const { controller } = await openPanel(h);
  const internal = { id: 'i', wcId: 30, internal: true, privacy: { reloadStale: false } };
  const welcome = { id: 'w', wcId: null, internal: false, privacy: { reloadStale: false } };
  h.ctx.tabs.set('i', internal);
  h.ctx.tabs.set('w', welcome);
  await controller.setShield('farble', false);
  assert.equal(internal.privacy.reloadStale, false);
  assert.equal(welcome.privacy.reloadStale, false);
  const later = { id: 'l', wcId: 40, internal: false, privacy: controller.blankPrivacy() };
  h.ctx.tabs.set('l', later);
  assert.equal(later.privacy.reloadStale, false);
});

test('HAT-F1 replacing tab.privacy (navigation) clears the flag; internal active tab never shows the button', async () => {
  const h = harness();
  const { q, controller } = await openPanel(h);
  await controller.setShield('block', false);
  h.tabA.privacy = controller.blankPrivacy();
  controller.renderPrivacy();
  assert.equal(isShown(reloadBtnOf(q)), false);
  h.tabB.privacy.reloadStale = true;
  h.state.active = {
    id: 'i',
    wcId: 30,
    internal: true,
    url: 'goldfinch://settings',
    privacy: { ...h.tabA.privacy, reloadStale: true }
  };
  controller.renderPrivacy();
  assert.equal(isShown(reloadBtnOf(q)), false);
});

test('HAT-F1 a change while the panel is collapsed shows the button on open; a non-active mark shows on switch', async () => {
  const h = harness();
  const { q, controller } = await openPanel(h);
  controller.togglePrivacy(false);
  await controller.setShield('enabled', false);
  controller.togglePrivacy(true);
  assert.equal(isShown(reloadBtnOf(q)), true);
  h.tabA.privacy.reloadStale = false;
  h.state.active = h.tabB;
  h.ctx.activeTabId = 'b';
  h.tabB.privacy = { ...h.tabB.privacy, net: { ...fullNet }, cookies: fullCookies };
  controller.renderPrivacy();
  assert.equal(isShown(reloadBtnOf(q)), true, 'tab B was marked while inactive');
});

// Mission 23 Flight 2, leg `port-and-permissions` (DD5 / AC5): the moved-port note reaches the indicator's
// tooltip and aria-label from the activity snapshot, and a later snapshot without a port clears it.
test("the indicator tooltip carries the model's port line, and a snapshot with no port clears it", async () => {
  const h = harness();
  h.deps.buildAutomationIndicatorModel = (input) => {
    h.state.models.push(input);
    const moved = input.port && input.port.configured !== input.port.bound && input.port.bound != null;
    return {
      visible: true,
      mode: 'idle',
      color: null,
      count: 1,
      portMoved: !!moved,
      portLine: moved ? 'Listening on ' + input.port.bound + ' - ' + input.port.configured + ' was in use' : null
    };
  };
  await create(h);
  h.callbacks.activity({ sessions: [], log: [], port: { configured: 49707, bound: 49708 } });
  assert.deepEqual(h.state.models.at(-1).port, { configured: 49707, bound: 49708 });
  assert.match(h.els.automationIndicator.title, /Listening on 49708 - 49707 was in use$/);
  assert.match(h.els.automationIndicator.attributes.get('aria-label'), /49707 was in use$/);
  h.callbacks.activity({ sessions: [], log: [] });
  assert.equal(h.state.models.at(-1).port, undefined);
  assert.doesNotMatch(h.els.automationIndicator.title, /was in use/);
});

// ---------------------------------------------------------------------------
// Mission 26 Flight 2 (leg `local-pdf-chrome`, AC 8): a local-PDF tab's privacy panel.
// ---------------------------------------------------------------------------

for (const displayPath of ['/docs/a.pdf', 'C:\\Users\\me\\a.pdf']) {
  test(`local PDF (${displayPath}): Connection reads "Local file" with no tone, "Active on" is hidden, no site, "No site" cookies`, async () => {
    const h = harness();
    h.tabA.url = displayPath;
    h.tabA.localPdf = { displayPath };
    h.tabA.container = { ...h.tabA.container, burner: true };
    h.tabA.privacy = {
      ...h.tabA.privacy,
      net: { ...fullNet, firstParty: '' },
      cookies: { site: '', count: 0, list: [] }
    };
    h.ext.cfg = { ...h.baseShields };
    const controller = await create(h);
    controller.togglePrivacy(true);
    const body = h.els.privacyBody;
    const connection = body.children.find((c) => c.innerHTML.includes('ps-title">Connection<'));
    assert.match(connection.innerHTML, /<div class="ps-main ">Local file<\/div>/);
    assert.doesNotMatch(connection.innerHTML, /ps-main (ok|bad)/);
    assert.doesNotMatch(connection.innerHTML, /HTTP|HTTPS/);
    const pause = body.children[0].querySelector('[data-shield="pause"]');
    assert.equal(pause.classList.contains('hidden'), true, '"Active on" hides through the live render path');
    const cookies = body.children.find((c) => c.innerHTML.includes('ps-title">Cookies<'));
    assert.match(cookies.innerHTML, />No site</);
  });
}

test('"Active on" hides for a local-PDF tab even when net.firstParty is set; a plain tab shows it', async () => {
  const h = harness();
  h.tabA.privacy = { ...h.tabA.privacy, net: fullNet, cookies: fullCookies };
  const controller = await create(h);
  controller.togglePrivacy(true);
  const pauseOf = () => h.els.privacyBody.children[0].querySelector('[data-shield="pause"]');
  assert.equal(pauseOf().classList.contains('hidden'), false);
  h.tabA.localPdf = { displayPath: 'C:\\x.pdf' };
  h.tabA.url = 'C:\\x.pdf';
  controller.renderPrivacy();
  assert.equal(pauseOf().classList.contains('hidden'), true);
});

test('a plain https tab still reads Secure — HTTPS (the Connection row is otherwise unchanged)', async () => {
  const h = harness();
  h.tabA.privacy = { ...h.tabA.privacy, net: fullNet, cookies: fullCookies };
  h.tabA.url = 'https://www.example.test/';
  const controller = await create(h);
  controller.togglePrivacy(true);
  const connection = h.els.privacyBody.children.find((c) => c.innerHTML.includes('ps-title">Connection<'));
  assert.match(connection.innerHTML, /ps-main ok">Secure — HTTPS/);
});
