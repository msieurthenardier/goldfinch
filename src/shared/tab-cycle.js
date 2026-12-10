// @ts-check

// Real ES module (sortie 11, DD3). Imported by the chrome's shortcut-controller.js
// beside tabSequence. Pure: no DOM globals, only the passed-in elements'
// compareDocumentPosition / contains, so it runs under node --test with a fake.
//
// Tab is one cycle between the chrome and the page, as in Chrome. The page is a
// SLOT in the chrome's own Tab order: the chrome's live tabbable sequence is split
// by DOM position against the #webviews element into
//   pre    - before it (tab strip, toolbar, bookmarks bar, hang notice),
//   inside - its own panel controls (load-failure / crash / welcome),
//   post   - after it (open media / privacy panel).
// With a page slot the cycle is pre + [PAGE] + post; with none, pre + inside + post.
// planTab answers what an unmodified Tab / Shift+Tab should do from the active
// element: null (leave Chromium's default move), { focus } (move there), or
// { page: 'first' | 'last', fallback } (hand the keyboard to the page; the chrome
// focuses `fallback` if main refuses, so a swallowed Tab never strands focus).
// boundaryTarget answers where the chrome goes when the PAGE hands the keyboard
// back at its edge.

const DOCUMENT_POSITION_PRECEDING = 2;

/**
 * @param {any[]} seq
 * @param {any} webviews
 */
function splitSequence(seq, webviews) {
  /** @type {any[]} */ const pre = [];
  /** @type {any[]} */ const inside = [];
  /** @type {any[]} */ const post = [];
  for (const el of seq) {
    if (webviews.contains(el)) inside.push(el);
    else if (webviews.compareDocumentPosition(el) & DOCUMENT_POSITION_PRECEDING) pre.push(el);
    else post.push(el);
  }
  return { pre, inside, post };
}

/**
 * @param {{ seq: any[], webviews: any, tabs?: any, address: any, active: any, backward: boolean, pageSlot: boolean }} a
 * @returns {null | { focus: any } | { page: 'first' | 'last', fallback: any }}
 */
function planTab({ seq, webviews, tabs, address, active, backward, pageSlot }) {
  if (!webviews || !Array.isArray(seq) || seq.length === 0) return null;
  let at = active;
  if (tabs && active && tabs.contains(active) && !seq.includes(active)) {
    at = seq.find((el) => tabs.contains(el)) || active;
  }
  if (!seq.includes(at)) return null;
  const { pre, inside, post } = splitSequence(seq, webviews);
  const noPageCycle = [...pre, ...inside, ...post];
  const noPageLast = noPageCycle[noPageCycle.length - 1];
  const lastPre = pre[pre.length - 1];
  const firstPost = post[0];
  const lastPost = post[post.length - 1];
  if (!backward) {
    if (pageSlot) {
      if (at === lastPre && lastPre !== undefined) {
        return { page: 'first', fallback: inside[0] || firstPost || address };
      }
      if (post.length > 0 && at === lastPost) return { focus: address };
      return null;
    }
    return at === noPageLast ? { focus: address } : null;
  }
  if (pageSlot) {
    if (at === seq[0]) {
      if (post.length > 0) return { focus: lastPost };
      return { page: 'last', fallback: noPageLast };
    }
    if (at === firstPost) return { page: 'last', fallback: lastPre };
    return null;
  }
  return at === seq[0] ? { focus: noPageLast } : null;
}

/**
 * Where the chrome goes when the page hands the keyboard back.
 * @param {{ seq: any[], webviews: any, address: any, backward: boolean }} a
 */
function boundaryTarget({ seq, webviews, address, backward }) {
  if (!webviews || !Array.isArray(seq)) return backward ? null : address;
  const { pre, post } = splitSequence(seq, webviews);
  if (backward) return pre.length > 0 ? pre[pre.length - 1] : null;
  return post.length > 0 ? post[0] : address;
}

export { planTab, boundaryTarget, splitSequence };
