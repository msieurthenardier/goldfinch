// @ts-check
// goldfinch://settings serves imports through an exact flat allowlist. This module carries no static
// import of its own — the pure row model is injected by settings.js (the settings-about-controller.js
// precedent) — so it needs only its own route in internal-page-map.js.

/**
 * settings-default-pdf-controller.js — the Settings "Default PDF viewer" row (Mission 26 F2 leg 5,
 * DD6). Renders from the RETURNED status only, through the pure row model. Patch-in-place
 * (textContent / hidden / disabled) — the focused button is never rebuilt. Refreshes are coalesced
 * (one get-status in flight) and any response older than the latest issued request is dropped,
 * including a get-status that resolves after a make-default. A missing bridge or element is a no-op.
 *
 * @param {{ document: any, bridge: any, rowModel: (input: any) => { text: string, failureText: string, buttonHidden: boolean, buttonDisabled: boolean, buttonLabel: string } }} deps
 */
export function createDefaultPdfController({ document, bridge, rowModel }) {
  if (!bridge || typeof bridge.defaultPdfViewerGetStatus !== 'function') return;
  if (typeof bridge.defaultPdfViewerMakeDefault !== 'function') return;
  const statusEl = document.getElementById('default-pdf-status');
  const failureEl = document.getElementById('default-pdf-failure');
  const btn = document.getElementById('default-pdf-make-default');
  if (!statusEl || !failureEl || !btn) return;

  let status = null;
  let lastResult = null;
  let inFlight = false;
  let issued = 0;
  let refreshing = false;

  function render() {
    const m = rowModel({ status, lastResult, inFlight });
    if (statusEl.textContent !== m.text) statusEl.textContent = m.text;
    if (failureEl.textContent !== m.failureText) failureEl.textContent = m.failureText;
    failureEl.hidden = !m.failureText;
    btn.hidden = m.buttonHidden;
    btn.disabled = m.buttonDisabled;
    if (btn.textContent !== m.buttonLabel) btn.textContent = m.buttonLabel;
  }

  function refresh() {
    if (refreshing) return;
    refreshing = true;
    const mine = ++issued;
    bridge
      .defaultPdfViewerGetStatus()
      .then((/** @type {any} */ s) => {
        if (mine !== issued) return;
        status = s;
        if (s && s.isDefault === true) lastResult = null;
        render();
      })
      .catch(() => {})
      .finally(() => {
        refreshing = false;
      });
  }

  btn.addEventListener('click', () => {
    if (inFlight) return;
    inFlight = true;
    const mine = ++issued;
    render();
    bridge
      .defaultPdfViewerMakeDefault()
      .then((/** @type {any} */ res) => {
        if (mine !== issued) return;
        lastResult = res;
        if (res && res.status) status = res.status;
      })
      .catch(() => {
        if (mine === issued) lastResult = { ok: false };
      })
      .finally(() => {
        inFlight = false;
        render();
      });
  });

  render();
  refresh();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refresh();
  });
}
