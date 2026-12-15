/**
 * Owns the dynamic jars sidebar and its section scroll-spy.
 * @param {{
 *   document: Document,
 *   Node: any,
 *   navEl: HTMLElement,
 *   IntersectionObserver: any,
 *   window?: any,
 *   isSafeColor: (color: string) => boolean,
 *   fallbackColor: string,
 *   getSectionRefs: (rowId: string) => any,
 *   sectionSetKey: (rows: any[]) => string
 * }} deps
 */
export function createJarsNav(deps) {
  const { document, Node, navEl, IntersectionObserver, isSafeColor, fallbackColor, getSectionRefs, sectionSetKey } =
    deps;
  const win = deps.window;
  /** A nav jump that has not settled: scroll-passed sections must not grow under it. */
  const JUMP_FALLBACK_MS = 1500;
  /** Element-target jumps (create panel): follow-up corrections while loaded history rows arrive. */
  const ELEMENT_RECHECKS = 4;
  const ELEMENT_RECHECK_MS = 300;
  /** @type {any} */
  let recheckTimer = null;
  /** Input that means the user has taken over scrolling: the correction loop stops at once. */
  const TAKEOVER_EVENTS = ['wheel', 'touchstart', 'keydown', 'pointerdown'];
  let takeoverListening = false;
  const SCROLL_KEYS = new Set(['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown', ' ', 'Spacebar']);
  /** @type {any} */
  let takeoverElement = null;
  const isEditable = (t) => {
    const tag = String(t?.tagName ?? '').toUpperCase();
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t?.isContentEditable === true;
  };
  /** Only scroll-away intent cancels: a press inside the target, or typing in a field, does not. */
  const onTakeover = (event) => {
    const type = event?.type;
    if (type === 'pointerdown' && takeoverElement?.contains?.(event.target)) return;
    if (type === 'keydown' && (!SCROLL_KEYS.has(event.key) || isEditable(event.target))) return;
    cancelRecheck();
  };
  /** @type {{ targetId: string, deferred: Set<string>, timer: any, element?: any, block?: string }|null} */
  let jump = null;
  /** @type {Set<string>} */
  let visible = new Set();

  /** @type {Map<string, any>} */
  const navMap = new Map();
  /** @type {IntersectionObserver|null} */
  let scrollObserver = null;
  /** @type {string|null} */
  let lastSectionsKey = null;

  function buildNavEntry(row) {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = '#jar-' + row.id;

    const dot = document.createElement('span');
    dot.className = 'jar-dot jar-nav-dot';
    a.appendChild(dot);

    const nameSpan = document.createElement('span');
    nameSpan.className = 'jar-nav-name';
    a.appendChild(nameSpan);

    const badge = document.createElement('span');
    badge.className = 'jar-nav-badge';
    badge.textContent = 'Default';
    a.appendChild(badge);

    li.appendChild(a);
    const entry = { li, a, dot, nameSpan, badge };
    updateNavEntry(entry, row);
    return entry;
  }

  function updateNavEntry(entry, row) {
    entry.dot.style.background = isSafeColor(row.color) ? row.color : fallbackColor;
    entry.nameSpan.textContent = row.name;
    entry.badge.hidden = !row.isDefault;
  }

  function render(rows) {
    const focusedInNav = document.activeElement instanceof Node && navEl.contains(document.activeElement);

    if (!focusedInNav) {
      navEl.textContent = '';
      navMap.clear();
      for (const row of rows) {
        const entry = buildNavEntry(row);
        navMap.set(row.id, entry);
        navEl.appendChild(entry.li);
      }
      return;
    }

    const rowIds = new Set(rows.map((row) => row.id));
    for (const id of Array.from(navMap.keys())) {
      if (!rowIds.has(id)) {
        navMap.get(id).li.remove();
        navMap.delete(id);
      }
    }

    let previous = null;
    for (const row of rows) {
      let entry = navMap.get(row.id);
      if (!entry) {
        entry = buildNavEntry(row);
        navMap.set(row.id, entry);
      } else {
        updateNavEntry(entry, row);
      }
      if (previous == null) {
        if (navEl.firstChild !== entry.li) navEl.insertBefore(entry.li, navEl.firstChild);
      } else if (previous.nextSibling !== entry.li) {
        navEl.insertBefore(entry.li, previous.nextSibling);
      }
      previous = entry.li;
    }
  }

  function setActiveNav(sectionElementId) {
    const rowId = sectionElementId.slice('jar-'.length);
    for (const [id, entry] of navMap) {
      if (id === rowId) entry.a.setAttribute('aria-current', 'true');
      else entry.a.removeAttribute('aria-current');
    }
  }

  function loadHistory(sectionElementId) {
    getSectionRefs(sectionElementId.slice('jar-'.length))?.historyPanel?.onExpanded();
  }

  function settleJump() {
    if (!jump) return;
    const { targetId, deferred, timer, element, block } = jump;
    jump = null;
    if (timer != null) win?.clearTimeout?.(timer);
    // Load what is in view now (the sections the scroll merely passed are not).
    for (const id of deferred) if (visible.has(id)) loadHistory(id);
    if (element) {
      // A non-section target (the create panel). The sections that load at settle grow ABOVE it after
      // the first correction, so re-check a few times while their rows arrive.
      let rechecks = ELEMENT_RECHECKS;
      cancelRecheck();
      takeoverElement = element;
      if (win?.addEventListener) {
        for (const type of TAKEOVER_EVENTS) win.addEventListener(type, onTakeover, { passive: true });
        takeoverListening = true;
      }
      const correct = () => {
        recheckTimer = null;
        const r = element.getBoundingClientRect?.();
        const vh = win?.innerHeight;
        if (r && (r.top < 0 || (typeof vh === 'number' && r.bottom > vh))) {
          element.scrollIntoView?.({ block: block ?? 'nearest', behavior: 'instant' });
        }
        if (--rechecks > 0 && win?.setTimeout) recheckTimer = win.setTimeout(correct, ELEMENT_RECHECK_MS);
        else cancelRecheck();
      };
      correct();
      return;
    }
    const target = document.getElementById?.(targetId) ?? getSectionRefs(targetId.slice('jar-'.length))?.root;
    if (!target?.getBoundingClientRect) return;
    const margin = parseFloat(win?.getComputedStyle?.(target)?.scrollMarginTop) || 0;
    if (Math.abs(target.getBoundingClientRect().top - margin) > 2) {
      target.scrollIntoView?.({ block: 'start', behavior: 'instant' });
    }
  }

  function cancelRecheck() {
    if (recheckTimer != null) win?.clearTimeout?.(recheckTimer);
    recheckTimer = null;
    if (takeoverListening) {
      for (const type of TAKEOVER_EVENTS) win?.removeEventListener?.(type, onTakeover);
      takeoverListening = false;
    }
    takeoverElement = null;
  }

  function beginJump(targetId, extra) {
    if (!win || jump?.targetId === targetId) return;
    cancelRecheck();
    if (jump?.timer != null) win.clearTimeout?.(jump.timer);
    // A replaced jump keeps what it deferred: those sections are still in view and get no new observer callback.
    const deferred = jump?.deferred ?? new Set();
    jump = { targetId, deferred, timer: win.setTimeout(settleJump, JUMP_FALLBACK_MS), ...extra };
    // The new target loads at once, as it does when the jump starts fresh.
    if (deferred.delete(targetId)) loadHistory(targetId);
  }

  /**
   * Start a jump whose target is an element with no history of its own (the create panel).
   * The caller issues the scroll itself; this defers the loads it passes over and corrects at settle.
   * @param {any} element
   * @param {{ block?: string }} [options]
   */
  function jumpToElement(element, options) {
    if (!element) return;
    // A fresh open is a new jump even if the previous one for this element has not settled.
    const carried = jump?.element === element ? jump.deferred : null;
    if (carried) {
      if (jump?.timer != null) win?.clearTimeout?.(jump.timer);
      jump = null;
    }
    beginJump('element:' + (element.id ?? ''), { element, block: options?.block ?? 'nearest' });
    // The replaced jump's deferrals are still in view and get no new observer callback.
    if (carried && jump) for (const id of carried) jump.deferred.add(id);
  }

  function onNavClick(event) {
    const anchor = event?.target?.closest?.('a');
    if (!anchor || event.defaultPrevented) return;
    for (const [id, entry] of navMap) if (entry.a === anchor) return beginJump('jar-' + id);
  }
  navEl.addEventListener?.('click', onNavClick);
  const onHashChange = () => {
    const id = String(win.location?.hash ?? '').slice(1);
    if (id.startsWith('jar-') && navMap.has(id.slice('jar-'.length))) beginJump(id);
  };
  win?.addEventListener?.('scrollend', settleJump);
  win?.addEventListener?.('hashchange', onHashChange);

  function observeSectionsIfChanged(rows) {
    const key = sectionSetKey(rows);
    if (key === lastSectionsKey) return;
    lastSectionsKey = key;
    if (scrollObserver) scrollObserver.disconnect();

    const sections = rows.map((row) => getSectionRefs(row.id)?.root).filter(Boolean);
    if (!sections.length) {
      scrollObserver = null;
      return;
    }

    visible = new Set();
    scrollObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            visible.add(entry.target.id);
            if (jump && entry.target.id !== jump.targetId) jump.deferred.add(entry.target.id);
            else loadHistory(entry.target.id);
          } else {
            visible.delete(entry.target.id);
          }
        }
        for (const section of sections) {
          if (visible.has(section.id)) {
            setActiveNav(section.id);
            return;
          }
        }
      },
      { rootMargin: '0px 0px -50% 0px', threshold: 0 }
    );
    for (const section of sections) scrollObserver.observe(section);
  }

  function destroy() {
    cancelRecheck();
    if (jump?.timer != null) win?.clearTimeout?.(jump.timer);
    jump = null;
    navEl.removeEventListener?.('click', onNavClick);
    win?.removeEventListener?.('scrollend', settleJump);
    win?.removeEventListener?.('hashchange', onHashChange);
    if (scrollObserver) scrollObserver.disconnect();
    scrollObserver = null;
  }

  return { render, observeSectionsIfChanged, setActiveNav, jumpToElement, destroy };
}
