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
  /** @type {{ targetId: string, deferred: Set<string>, timer: any }|null} */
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
    const { targetId, deferred, timer } = jump;
    jump = null;
    if (timer != null) win?.clearTimeout?.(timer);
    // Load what is in view now (the sections the scroll merely passed are not).
    for (const id of deferred) if (visible.has(id)) loadHistory(id);
    const target = document.getElementById?.(targetId) ?? getSectionRefs(targetId.slice('jar-'.length))?.root;
    if (!target?.getBoundingClientRect) return;
    const margin = parseFloat(win?.getComputedStyle?.(target)?.scrollMarginTop) || 0;
    if (Math.abs(target.getBoundingClientRect().top - margin) > 2) {
      target.scrollIntoView?.({ block: 'start', behavior: 'instant' });
    }
  }

  function beginJump(targetId) {
    if (!win || jump?.targetId === targetId) return;
    if (jump?.timer != null) win.clearTimeout?.(jump.timer);
    // A replaced jump keeps what it deferred: those sections are still in view and get no new observer callback.
    const deferred = jump?.deferred ?? new Set();
    jump = { targetId, deferred, timer: win.setTimeout(settleJump, JUMP_FALLBACK_MS) };
    // The new target loads at once, as it does when the jump starts fresh.
    if (deferred.delete(targetId)) loadHistory(targetId);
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
    if (jump?.timer != null) win?.clearTimeout?.(jump.timer);
    jump = null;
    navEl.removeEventListener?.('click', onNavClick);
    win?.removeEventListener?.('scrollend', settleJump);
    win?.removeEventListener?.('hashchange', onHashChange);
    if (scrollObserver) scrollObserver.disconnect();
    scrollObserver = null;
  }

  return { render, observeSectionsIfChanged, setActiveNav, destroy };
}
