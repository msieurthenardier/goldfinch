'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const moduleUrl = pathToFileURL(path.join(__dirname, '../../src/renderer/pages/jars-nav-controller.js')).href;

class El {
  constructor(tag = 'div') {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.attributes = new Map();
    this.style = {};
    this.hidden = false;
    this.id = '';
    this.className = '';
    this._textContent = '';
  }
  get firstChild() {
    return this.children[0] || null;
  }
  get nextSibling() {
    if (!this.parentNode) return null;
    const index = this.parentNode.children.indexOf(this);
    return this.parentNode.children[index + 1] || null;
  }
  get textContent() {
    return this._textContent;
  }
  set textContent(value) {
    this._textContent = String(value);
    if (value === '') {
      for (const child of this.children) child.parentNode = null;
      this.children = [];
    }
  }
  appendChild(child) {
    return this.insertBefore(child, null);
  }
  insertBefore(child, before) {
    if (child.parentNode) child.parentNode.children.splice(child.parentNode.children.indexOf(child), 1);
    const index = before == null ? this.children.length : this.children.indexOf(before);
    this.children.splice(index < 0 ? this.children.length : index, 0, child);
    child.parentNode = this;
    return child;
  }
  contains(candidate) {
    for (let node = candidate; node; node = node.parentNode) if (node === this) return true;
    return false;
  }
  remove() {
    if (!this.parentNode) return;
    this.parentNode.children.splice(this.parentNode.children.indexOf(this), 1);
    this.parentNode = null;
  }
  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }
  removeAttribute(name) {
    this.attributes.delete(name);
  }
  addEventListener(type, fn) {
    (this.listeners ??= new Map()).set(type, fn);
  }
  removeEventListener(type) {
    this.listeners?.delete(type);
  }
  closest(sel) {
    for (let node = this; node; node = node.parentNode) if (node.tagName === sel.toUpperCase()) return node;
    return null;
  }
}

class Observer {
  static instances = [];
  constructor(callback, options) {
    this.callback = callback;
    this.options = options;
    this.observed = [];
    this.disconnected = false;
    Observer.instances.push(this);
  }
  observe(target) {
    this.observed.push(target);
  }
  disconnect() {
    this.disconnected = true;
  }
}

function harness() {
  Observer.instances = [];
  const navEl = new El('ul');
  const document = { activeElement: null, createElement: (tag) => new El(tag) };
  const sections = new Map();
  return {
    document,
    navEl,
    sections,
    deps: {
      document,
      Node: El,
      navEl,
      IntersectionObserver: Observer,
      isSafeColor: (color) => color.startsWith('#'),
      fallbackColor: '#000000',
      getSectionRefs: (id) => sections.get(id),
      sectionSetKey: (rows) => rows.map((row) => row.id).join('|')
    }
  };
}

async function create(harnessValue) {
  const { createJarsNav } = await import(moduleUrl);
  return createJarsNav(harnessValue.deps);
}

test('focused nav entries are patched and reordered without replacing their nodes', async () => {
  const h = harness();
  const nav = await create(h);
  nav.render([{ id: 'a', name: 'Alpha', color: '#111111', isDefault: false }]);
  const original = h.navEl.firstChild;
  h.document.activeElement = original.children[0];
  nav.render([{ id: 'a', name: 'Renamed', color: '#222222', isDefault: true }]);
  assert.equal(h.navEl.firstChild, original);
  assert.equal(original.children[0].children[1].textContent, 'Renamed');
  assert.equal(original.children[0].children[2].hidden, false);
});

test('scroll observer is stable for an unchanged section set and activates history/current nav', async () => {
  const h = harness();
  const nav = await create(h);
  const historyCalls = [];
  const root = new El('section');
  root.id = 'jar-work';
  h.sections.set('work', { root, historyPanel: { onExpanded: () => historyCalls.push('work') } });
  const rows = [{ id: 'work', name: 'Work', color: '#123456', isDefault: false }];
  nav.render(rows);
  nav.observeSectionsIfChanged(rows);
  nav.observeSectionsIfChanged([{ ...rows[0] }]);
  assert.equal(Observer.instances.length, 1);
  assert.deepEqual(Observer.instances[0].observed, [root]);
  Observer.instances[0].callback([{ target: root, isIntersecting: true }]);
  assert.deepEqual(historyCalls, ['work']);
  assert.equal(h.navEl.firstChild.children[0].attributes.get('aria-current'), 'true');
  nav.destroy();
  assert.equal(Observer.instances[0].disconnected, true);
});

// A nav jump: scroll-passed sections must not lazy-load until the scroll settles.
async function jumpFixture() {
  const h = harness();
  const timers = [];
  const listeners = new Map();
  const win = {
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: (type) => listeners.delete(type),
    setTimeout: (fn) => timers.push(fn) && timers.length,
    clearTimeout: (id) => {
      timers[id - 1] = null;
    },
    getComputedStyle: () => ({ scrollMarginTop: '24px' }),
    location: { hash: '' }
  };
  h.deps.window = win;
  const nav = await create(h);
  const loaded = [];
  const rows = ['a', 'b', 'c'].map((id) => ({ id, name: id, color: '#111111', isDefault: false }));
  const roots = {};
  for (const id of ['a', 'b', 'c']) {
    const root = new El('section');
    root.id = 'jar-' + id;
    root.top = 500;
    root.getBoundingClientRect = () => ({ top: root.top });
    root.scrolled = 0;
    root.scrollIntoView = () => {
      root.scrolled++;
    };
    roots[id] = root;
    h.sections.set(id, { root, historyPanel: { onExpanded: () => loaded.push(id) } });
  }
  h.document.getElementById = (id) => roots[id.slice(4)];
  nav.render(rows);
  nav.observeSectionsIfChanged(rows);
  const obs = Observer.instances[0];
  const click = (id) => {
    const a = h.navEl.children[['a', 'b', 'c'].indexOf(id)].children[0];
    h.navEl.listeners.get('click')({ target: a, defaultPrevented: false });
  };
  const see = (id, isIntersecting = true) => obs.callback([{ target: roots[id], isIntersecting }]);
  return { nav, loaded, roots, click, see, timers, listeners, win };
}

test('a nav jump does not load sections it scrolls past, only the target', async () => {
  const f = await jumpFixture();
  f.click('c');
  f.see('a');
  f.see('b');
  f.see('c');
  assert.deepEqual(f.loaded, ['c']);
});

test('scroll end loads deferred sections that are in view, and not those scrolled out', async () => {
  const f = await jumpFixture();
  f.click('c');
  f.see('a');
  f.see('b');
  f.see('c');
  f.see('a', false);
  f.roots.c.top = 24;
  f.listeners.get('scrollend')();
  assert.deepEqual(f.loaded, ['c', 'b']);
  assert.equal(f.roots.c.scrolled, 0);
  // ordinary scrolling afterwards lazy-loads as before
  f.see('a');
  assert.deepEqual(f.loaded, ['c', 'b', 'a']);
});

test('a target still off its scroll margin at settle is corrected once', async () => {
  const f = await jumpFixture();
  f.click('c');
  f.listeners.get('scrollend')();
  f.listeners.get('scrollend')();
  assert.equal(f.roots.c.scrolled, 1);
});

test('ordinary scrolling with no jump lazy-loads every intersecting section', async () => {
  const f = await jumpFixture();
  f.see('a');
  f.see('b');
  assert.deepEqual(f.loaded, ['a', 'b']);
});

test('the timeout fallback releases the suppression when scrollend never arrives', async () => {
  const f = await jumpFixture();
  f.click('c');
  f.see('a');
  assert.deepEqual(f.loaded, []);
  f.timers[0]();
  assert.deepEqual(f.loaded, ['a']);
  f.see('b');
  assert.deepEqual(f.loaded, ['a', 'b']);
});

test('a second nav click to a section the first jump deferred loads it', async () => {
  const f = await jumpFixture();
  f.click('c');
  f.see('a');
  f.see('b');
  f.click('b');
  // b is the new target: loaded at once; a stays deferred, still in view
  assert.deepEqual(f.loaded, ['b']);
  f.listeners.get('scrollend')();
  assert.deepEqual(f.loaded, ['b', 'a']);
});

test('a #jar-* hashchange starts a jump', async () => {
  const f = await jumpFixture();
  f.win.location.hash = '#jar-c';
  f.listeners.get('hashchange')();
  f.see('a');
  f.see('c');
  assert.deepEqual(f.loaded, ['c']);
  f.listeners.get('scrollend')();
  assert.deepEqual(f.loaded, ['c', 'a']);
  assert.equal(f.roots.c.scrolled, 1);
});

test('a hashchange to something else starts no jump', async () => {
  const f = await jumpFixture();
  f.win.location.hash = '#elsewhere';
  f.listeners.get('hashchange')();
  f.see('a');
  assert.deepEqual(f.loaded, ['a']);
});

test('destroy mid-jump clears the timer and listeners and loads nothing later', async () => {
  const f = await jumpFixture();
  f.click('c');
  f.see('a');
  f.nav.destroy();
  assert.equal(f.timers[0], null);
  assert.equal(f.listeners.has('scrollend'), false);
  assert.equal(f.listeners.has('hashchange'), false);
  assert.equal(f.loaded.length, 0);
});

// Squawk 0242: the create panel's open-scroll is a jump whose target is an element, not a section.
test('a create-panel jump defers passed-over sections and corrects with block nearest', async () => {
  const f = await jumpFixture();
  const panel = new El('div');
  panel.id = 'jars-create-panel';
  panel.rect = { top: 2000, bottom: 2200 };
  panel.getBoundingClientRect = () => panel.rect;
  panel.calls = [];
  panel.scrollIntoView = (o) => panel.calls.push(o);
  f.win.innerHeight = 800;
  f.nav.jumpToElement(panel, { block: 'nearest' });
  f.see('a');
  f.see('b');
  assert.deepEqual(f.loaded, []);
  f.listeners.get('scrollend')();
  assert.deepEqual(f.loaded, ['a', 'b']);
  assert.deepEqual(panel.calls, [{ block: 'nearest', behavior: 'instant' }]);
  f.listeners.get('scrollend')();
  assert.equal(panel.calls.length, 1);
});

test('a create-panel jump already in view is not corrected', async () => {
  const f = await jumpFixture();
  const panel = new El('div');
  panel.id = 'jars-create-panel';
  panel.getBoundingClientRect = () => ({ top: 300, bottom: 500 });
  panel.calls = [];
  panel.scrollIntoView = (o) => panel.calls.push(o);
  f.win.innerHeight = 800;
  f.nav.jumpToElement(panel);
  f.listeners.get('scrollend')();
  assert.equal(panel.calls.length, 0);
});

test('a nav click replaces a create-panel jump and keeps what it deferred', async () => {
  const f = await jumpFixture();
  const panel = new El('div');
  panel.id = 'jars-create-panel';
  panel.getBoundingClientRect = () => ({ top: 2000, bottom: 2200 });
  panel.calls = [];
  panel.scrollIntoView = (o) => panel.calls.push(o);
  f.nav.jumpToElement(panel);
  f.see('a');
  f.see('b');
  f.click('b');
  assert.deepEqual(f.loaded, ['b']);
  f.listeners.get('scrollend')();
  assert.deepEqual(f.loaded, ['b', 'a']);
  assert.equal(panel.calls.length, 0);
});

// Squawk 0242 review: the element-jump correction loop.
async function recheckFixture() {
  const f = await jumpFixture();
  const added = [];
  const removed = [];
  const handlers = new Map();
  const baseAdd = f.win.addEventListener;
  const baseRemove = f.win.removeEventListener;
  f.win.addEventListener = (type, fn, opts) => {
    baseAdd(type, fn);
    if (type !== 'scrollend' && type !== 'hashchange') {
      added.push([type, opts]);
      handlers.set(type, fn);
    }
  };
  f.win.removeEventListener = (type, fn) => {
    baseRemove(type);
    if (handlers.get(type) === fn) {
      removed.push(type);
      handlers.delete(type);
    }
  };
  // jumpFixture's nav was built before the override; rebuild the window hooks by re-listening on demand.
  f.win.innerHeight = 800;
  const panel = new El('div');
  panel.id = 'jars-create-panel';
  panel.getBoundingClientRect = () => ({ top: 2000, bottom: 2200 });
  panel.calls = [];
  panel.scrollIntoView = (o) => panel.calls.push(o);
  /** Start the jump and run settle (scrollend). */
  const settle = () => {
    f.nav.jumpToElement(panel);
    f.listeners.get('scrollend')();
  };
  const live = () => f.timers.filter(Boolean).length;
  return { ...f, panel, added, removed, handlers, settle, live };
}

test('the create-panel correction re-checks while out of view and stops after 4', async () => {
  const f = await recheckFixture();
  f.settle();
  assert.equal(f.panel.calls.length, 1);
  assert.equal(f.added.length, 4);
  assert.ok(f.added.every(([, o]) => o.passive === true));
  for (let i = 0; i < 3; i++) {
    const pending = f.timers.filter(Boolean).pop();
    f.timers[f.timers.indexOf(pending)] = null;
    pending();
  }
  assert.equal(f.panel.calls.length, 4);
  // The fourth run ends the loop: no further timer, listeners gone.
  assert.equal(f.live(), 0);
  assert.equal(f.handlers.size, 0);
});

test('the re-check does not re-scroll once the panel is in view', async () => {
  const f = await recheckFixture();
  f.settle();
  f.panel.getBoundingClientRect = () => ({ top: 100, bottom: 300 });
  const pending = f.timers.filter(Boolean).pop();
  pending();
  assert.equal(f.panel.calls.length, 1);
});

test('a new jump cancels the pending re-check and its listeners', async () => {
  const f = await recheckFixture();
  f.settle();
  assert.equal(f.handlers.size, 4);
  f.click('b');
  assert.equal(f.handlers.size, 0);
});

test('destroy cancels the pending re-check and leaves no listeners', async () => {
  const f = await recheckFixture();
  f.settle();
  const before = f.timers.length;
  f.nav.destroy();
  assert.equal(f.handlers.size, 0);
  assert.equal(f.timers[before - 1], null);
});

for (const [type, ev] of [
  ['wheel', {}],
  ['touchstart', {}],
  ['keydown', { key: 'PageDown', target: new El('body') }]
]) {
  test(`${type} input cancels the re-check and removes the listeners`, async () => {
    const f = await recheckFixture();
    f.settle();
    const last = f.timers.length;
    f.handlers.get(type)({ type, ...ev });
    assert.equal(f.timers[last - 1], null);
    assert.equal(f.handlers.size, 0);
    assert.deepEqual([...f.removed].sort(), ['keydown', 'pointerdown', 'touchstart', 'wheel']);
    assert.equal(f.panel.calls.length, 1);
  });
}

test('typing in an input and a press inside the panel do not cancel the re-check', async () => {
  const f = await recheckFixture();
  f.settle();
  const input = new El('input');
  f.panel.appendChild(input);
  f.handlers.get('keydown')({ type: 'keydown', key: 'a', target: input });
  f.handlers.get('keydown')({ type: 'keydown', key: 'PageDown', target: input });
  f.handlers.get('pointerdown')({ type: 'pointerdown', target: input });
  assert.equal(f.handlers.size, 4);
  f.handlers.get('pointerdown')({ type: 'pointerdown', target: new El('div') });
  assert.equal(f.handlers.size, 0);
});

test('a second jump to the same element keeps what the first deferred', async () => {
  const f = await jumpFixture();
  const panel = new El('div');
  panel.id = 'jars-create-panel';
  panel.getBoundingClientRect = () => ({ top: 300, bottom: 500 });
  panel.scrollIntoView = () => {};
  f.win.innerHeight = 800;
  f.nav.jumpToElement(panel);
  f.see('a');
  f.nav.jumpToElement(panel);
  assert.deepEqual(f.loaded, []);
  f.listeners.get('scrollend')();
  assert.deepEqual(f.loaded, ['a']);
});
