# Renderer menu controller (`src/renderer/menu-controller.js`)

One small state machine owns open/close, mutual-exclusion, outside-dismiss, and the
APG keyboard contract for every menu surface. Since the M05 Flight-8 cutover it is loaded
**only by the menu-overlay sheet document** (`src/renderer/menu-overlay.html`, via `<script>`
**before** `menu-overlay.js` — so `menuController`/`focusItem` are globals by the time the
sheet page registers its template entries at eval time). It is dual-exported (CommonJS for
the unit test, `globalThis` for the sheet page) the same way as `src/shared/keydown-action.js`
/ `src/shared/url-safety.js`. The module itself is unchanged by the F8 migration — it moved
consumers, not code.

> **Division of labor (F8).** The browser chrome (`renderer.js`) keeps only **trigger-side**
> concerns: trigger keydown/click → `menu-overlay:open` with a `startIndex`, `aria-expanded`
> bookkeeping, and reason-resolved focus-return (driven by the `menu-overlay-closed` channel).
> The controller's open/close/roving machinery runs **inside the sheet document** against the
> rendered menu node. Cross-view concerns the controller cannot see (mutual exclusion across
> opens, tab-lifecycle closes, app blur) are owned by main's `closeMenuOverlay(reason)` family
> — see CLAUDE.md's "Menu-overlay sheet" section.

## Consumers

The sheet page (`src/renderer/menu-overlay.js`) registers one controller entry per template —
each now composed through the shared `createSheetEntry` factory
(`src/shared/modal-card-controller.js`, M17 F3 Leg 1), which wraps `menuController.register({...})`
with the sheet's show/hide/`reportDismissed`/`focusReturn` envelope plus `onOpen`/`onClose` hooks.
Every entry registers with **`trigger === menu`** — the sheet has no in-document trigger buttons;
opens are programmatic on `menu-overlay:init`:

- **`menu` template** (kebab ⋮, container ▾, page-context incl. toolbar-Unpin mode,
  tab-context, bookmarks-overflow (M15 F1 Leg 3, the bar's overflow chevron menu) —
  one shared entry) — has `items` (the rendered `role="menuitem"` buttons; separators/notes are
  excluded by the getter, so roving skips them for free).
- **`info-popup` template** (site-info 🔒) — **no `items`** (the roving contract no-ops); the
  template's own `keydown` handler covers Escape/Tab dismissal.
- **`input-dialog` template** (new-container dialog) — **no `items`**; the dialog owns its own
  Tab-cycle (input → Create → Cancel) and Escape handling.
- **`vault-*` family** (ten templates, all centered modal cards): `vault-unlock`
  (master-password unlock prompt), `vault-picker` (saved-login picker for pick-and-fill —
  **has `items`**, a roving row list), `vault-set` (first-run master-password setup), `vault-recovery-show` (one-time
  recovery-key display, dismiss-disabled), `vault-stepup` (step-up master-password
  re-auth, reused for access-key mint and for recovery/admin-key rotation),
  `vault-accesskey-show` (one-time minted access-key display, dismiss-disabled),
  `vault-adminkey-show` (one-time minted admin-key display, dismiss-disabled),
  `vault-import` (import-bundle secret entry), `vault-change-master` (master-password
  change), and `vault-recover` (recover-after-forgotten-master) — every member but
  `vault-picker` registers **without `items`**, Tab-cycling and Escape handled by the
  shared modal-card helper (or, for the dismiss-disabled pair, disabled outright).
- **The save/update offer is NOT a sheet template any more (Sortie 06).** The former
  `vault-capture` template (a centered `aria-modal` backdrop card that swallowed every click over the
  guest) was retired; the offer is the non-blocking corner **save prompt** — its own per-window,
  content-sized, transparent `WebContentsView` (`rec.savePrompt`; `src/main/save-prompt-manager.js`,
  `src/main/save-prompt-geometry.js`, `src/renderer/save-prompt.{html,js,css}`, the narrow
  `save-prompt-preload.js`). It renders from the same pure `src/shared/vault-capture-template.js`
  builders (now a non-modal `role="dialog"` card, no backdrop, no `aria-modal`), never takes OS focus
  on show, and has its OWN close channel (`save-prompt-closed`) and reason table
  (`src/shared/save-prompt-close-effects.js`) — its reasons never flow through the sheet's
  channel 7. A third overlay view beside the find overlay and the sheet; a sheet opened over it
  (suggestions, kebab, downloads, an auth challenge) pauses its 10 s timer, and main refuses
  `save-prompt:open` with `sheet-open` while one is visible (the chrome queue retries on any sheet
  close). See `docs/vault.md` → *The save prompt*.
- **`auth-basic` template** (HTTP basic-auth credential prompt, M14 F1 L2) — **no
  `items`**; the password leaves only via the dedicated dual-zeroized `authSubmit`
  channel, never channel-4.
- **`cert-picker` template** (TLS client-certificate chooser, M14 F1 L3) — **has
  `items`** (a roving row list); the selection resolves main-side against the
  pending-challenge store.
- **`downloads` template** (downloads popup, M11 Flight 1 Leg 3) — **no `items`**;
  presentation-only, the local keydown owns Escape and Tab-cycling through the row
  buttons.
- **`bookmark-edit` template** (star/bar/overflow quick-edit popover, M15 F1 Leg 2) —
  **no `items`**; the first-ever anchored modal card, positioned via `positionNode` on
  the card itself rather than centered.
- **`suggestions` template** (address-bar suggestions, M08 Flight 4 Leg 2) — **no
  `items`**; a listbox fully model-replaced by the chrome on every keystroke, and
  `onOpen` moves no focus (the sheet's non-focusing regime) so keystrokes keep flowing
  to the chrome's own `#address` field. The model carries an `announcement` string
  (M17 F1 L3, DD12), mirrored into the chrome's own `#suggest-status` polite live
  region on every paint and cleared on every close; `#address` stays a plain `textbox`
  with no `aria-expanded` (DD11 — the attribute is invalid on that role, and a
  `combobox` role can't be made valid either since the listbox lives in a separate
  document).

## The `MenuEntry` shape

Declared as a global type in `src/renderer/renderer-globals.d.ts` (it lives there only —
the module references it ambiently, mirroring `AutomationActivity`). Fields:

| Field | Required | Meaning |
|-------|----------|---------|
| `trigger` | yes | The element the menu hangs off / its opener button. In the sheet document every entry passes the menu node itself (`trigger === menu`). |
| `menu` | yes | The popup element (the `role="menu"` / popup container). |
| `items?` | no | Getter returning the current `role="menuitem"` elements. Present → APG roving-tabindex is active; absent → the roving/arrow contract no-ops. |
| `onOpen?` | no | RAW show body: build items, show, position, set aria, focus. Receives the `startIndex` (`0` = first, `-1` = last). |
| `onClose?` | no | RAW hide body. **Not** the public `closeX` wrapper — see the recursion rule below. |
| `focusReturn?` | no | Overrides the default `trigger.focus()` on Escape/Tab. In the sheet, in-document focus return is moot (focus returns to the *chrome* via main's `focusChrome()` + the chrome's channel-7 refocus policy); the field remains part of the contract. |

## APG roving-tabindex contract

The controller wires two keydown handlers per registration:

- **Trigger keydown (menu-button opener).** Enter / Space / ArrowDown open to the first
  item (`onOpen(0)`); ArrowUp opens to the last (`onOpen(-1)`). `preventDefault` suppresses
  the synthetic click so the menu opens exactly once. *(Skipped for every sheet entry — see
  the `trigger === menu` constraint below; the equivalent trigger-side keydown lives in the
  chrome and arrives as `startIndex` on channel 1/3.)*
- **Menu keydown (roving navigation).** Escape/Tab close + return focus; ArrowDown/ArrowUp/
  Home/End move the roving tabindex via `focusItem(items, i)`, which wraps (handles negatives
  and overflow), sets `tabIndex` to `0` on the focused item and `-1` on the rest, and calls
  `.focus()`.

`focusItem` is a hoisted `function` declaration so the controller's runtime reference to it
is hoist-safe regardless of source order.

## The three accumulated constraints

1. **`trigger === menu` opener-skip.** When a consumer's trigger node *is* its menu node,
   the trigger-keydown opener is **not** wired. Otherwise the opener would fire on the menu's
   own Arrow/Enter keydowns and `closeAll()` it mid-navigation. Such consumers open
   programmatically. Post-F8 this is **every** sheet template entry (opens arrive over
   `menu-overlay:init`); it originated with the chrome-era page context menu.
2. **`!entry.items` roving no-op.** A popup consumer (the `info-popup`, `input-dialog`, and
   `bookmark-edit` (M15 F1 Leg 2, the star/bar/overflow quick-edit popover — the FIRST-EVER
   anchored modal card) templates) registers without an `items` getter; the menu-keydown
   handler returns early at `if (!entry.items) return`, so the roving/arrow contract simply
   does nothing for it. The template supplies its own Escape/Tab dismissal in its own handler
   (`bookmark-edit`'s 4-way Tab-cycle via `attachModalCard`).
3. **`focusReturn?` vs default `trigger.focus()`.** On Escape/Tab the controller calls
   `entry.focusReturn()` when present, else `entry.trigger.focus()`. In the sheet document
   this moves focus only *within the sheet*; the user-visible focus return (to the chrome
   trigger / address bar) is the chrome's channel-7 reason-resolved policy plus main's
   `focusChrome()` — the controller's half is necessary but not the whole story.

## Mutual exclusion + outside-dismiss

- **Mutual exclusion.** `open(entry)` calls `closeAll()` first, so opening any menu dismisses
  whatever else was open in the sheet document. `current` exposes the open entry (or `null`).
  *(Cross-open mutual exclusion between menu types is main's model-replace — a single sheet
  can only ever show one template; the controller's `closeAll` covers the in-document half.)*
- **`pointerdown` outside-dismiss.** A global `document` `pointerdown` listener closes the
  open menu when the event target is outside both the menu and its trigger. In the sheet —
  which covers the full guest region — this is exactly the "outside click over the guest"
  dismissal: the click lands in the transparent sheet, the listener closes the menu, and the
  click is swallowed (never forwarded to the guest). Outside-dismiss does **not** restore
  focus to the trigger — only Escape/Tab do.
- **`blur` close-all.** A global `window` `blur` listener closes any open menu when OS focus
  leaves the sheet's webContents (app switch; real pointer clicks landing in the chrome or
  another view). Main's `mainWindow.on('blur')` → `closeMenuOverlay('blur')` backstops the
  window-level case; `closeMenuOverlay` is idempotent, so the double-fire is harmless.

Both global listeners attach at module load (in the sheet document). They are **moved**, not
copied, from the chrome-era wiring — they do not double-fire, and the chrome retains no
pointerdown/blur dismissal listeners.

**Reason attribution sits alongside, not inside.** The sheet page (`menu-overlay.js`) reports
each dismissal to main with a reason (`menu-overlay:dismissed {reason, token}`). Because the
controller's own listeners registered first and cannot be raced for a flavor, the page keeps a
module-scoped `lastStimulus` that **defaults to `'blur'`** and is stamped by **capture-phase**
`keydown`/`pointerdown` listeners (Escape/Tab → `'escape'`, in-sheet outside press →
`'outside-click'`; capture beats the controller's at-target handling), then reset to `'blur'`
after every send — so unattributed closes report the blur flavor by construction. The
controller knows nothing of this; do not fold attribution into it.

## The recursion rule — raw `onClose` vs the public `closeX` wrapper

Each consumer's public `closeX` wrapper delegates *back into* the controller
(`menuController.close(entry)` / `closeAll`). `onClose` must be the **raw hide body**, never
the public wrapper: the controller's `closeEntry` calls `entry.onClose?.()`, so wiring the
wrapper as `onClose` would recurse (`close → onClose → closeX → close → …`). The public
wrapper and the raw `onClose` are deliberately two distinct functions. **Never collapse them.**

## Tests

`test/unit/menu-controller.test.js` exercises the controller against fake entries (no jsdom,
no new dependency): mutual exclusion, `closeAll`/`current`, the trigger-keydown opener and its
`trigger === menu` skip (the sheet-template registration shape), the menu-keydown contract
(Escape/Tab close + focusReturn-or-trigger, the `!items` no-op), and the with-items roving
path (ArrowDown/ArrowUp/Home/End) through the real `focusItem`.

## Menu-overlay sheet: rules and protocol (moved from CLAUDE.md)

Carried over verbatim from CLAUDE.md's *Menu-overlay sheet* section (Mission 27 Flight 2). CLAUDE.md keeps the invariants.

All chrome menus composite above the live guest from a per-window lazy transparent overlay `WebContentsView` (`menu-overlay.*`, `menu-overlay-manager.js`; details in `docs/renderer-menu.md`). Show = `addChildView` AFTER the guest (z-order); never focused before model init; covers the guest region only. Chrome owns triggers/models/actions; the sheet holds **no business logic or privileged APIs**, uses `textContent` only, and runs the APG keyboard contract.

**⚠ On a tab SWITCH, close the menu BEFORE resizing the sheet.** Resizing the still-visible sheet then hiding it in the same tick leaves `document.visibilityState` stuck `'hidden'` for the window's life — state stays correct, pixels never repaint, automation can't see it.

**Protocol**: chrome→main open/close carry a chrome-minted monotonic token (stale tokens dropped); main→chrome `menu-overlay-closed` (7) is emitted BEFORE `menu-overlay-activated` (6); `:activated` `value` is sanitized (≤24 chars). Every hide routes through the idempotent `closeMenuOverlay(reason)`; `focusChrome()` runs for `escape`/`activated` only; open-while-open is a model-replace.

**⚠ Eager close scrub — SECURITY.** Every close sends the sheet a close message that runs `menuController.closeAll()` immediately; `openMenu` shows synchronously before `deliverInit` crosses IPC, so a lazy scrub leaves the prior card's secret in the DOM. **Do not "simplify" to scrub-on-next-init.** (Same-menuType replace deliberately doesn't scrub.)

**Arming axis (Mission 23 Flight 1).** A menu type listed in `src/shared/sheet-arming.js` (`vault-picker` and `cert-picker`, 500 ms each; the sign-in card and certificate-error Proceed deliberately do not opt in; the table is the one place to opt another in) ignores ACTIVATION for that long after every init. The sheet derives the delay from its OWN menu type (no chrome flag, no main re-derivation) and hands it to `createSheetReport.begin(token, delayMs)` on every init — fresh open and same-type replace alike. It is a TIMESTAMP gate (injected clock) inside the shared one-shot sender, not a timer; a swallowed activation leaves the latch unset. Dismissals never pass through the sender and are never delayed. The vault picker AND the certificate picker open with NOTHING focused (each one's own `onOpen` focuses the list container, ignoring the start index; ArrowUp from nothing goes to the last row) and a certificate-flagged context is refused in `requireContext` until acknowledged (`vault-certificate-acknowledge`).

**Vault credential sheets survive window blur; lock closes them.** The per-open `survivesBlur` axis (never reuse `dismissible`/`keepFocus`) is decided ONCE in `overlay-menus.js`'s `open()` against `src/shared/vault-blur-survival.js` and threaded through BOTH guards (`closeMenuOverlay` and `menu-controller.js`'s blur listener). Every vault lock fans a HARD `closeMenuOverlay('vault-lock')` to all windows, scoped to that allowlist MINUS `vault-unlock`. `keepFocus` opens (unlock-to-save) make the sheet non-dismissible and re-grab focus, gated on sender identity/`win.isFocused()`/opt-in and capped by `KEEP_FOCUS_MAX`.

**All `menu-overlay:*` handlers are sender-validated by webContents identity**, never payload-declared. **Any state-CHANGING sheet→main channel carries four guards in order**: sender identity and `current.menuType` match (guards 1 and 3 — both owned by the gate's `sheet` class from the `SHEET_MENU_TYPES` row, so a channel with no row cannot register; the handlers' own `recordForSheetSender` / `menuType` checks are redundant assertions, kept), token freshness and a business gate (guards 2 and 4 — inline in each handler, where the payload shape is known; exemplar `cert-override-proceed`). The three step-up channels share the one `vault-stepup` card (the mode is not in the current-menu record, so they are not separable by menu type). The sheet is not in `tabViews` (admin-only by wcId).

**`sheet-accelerator.js` hand-mirrors `keydownToAction` — change both together (the drift guard in `sheet-accelerator.test.js` goes red on a one-sided chord).**

**The corner save prompt is NOT on the sheet — it is a separate per-window view** (`save-prompt-manager.js` on `rec.savePrompt`; `save-prompt.{html,js,css}`; narrow `save-prompt-preload.js`). The sheet always matches the full guest bounds and swallows every click over the guest, and there is ONE sheet per window, so a non-blocking prompt cannot live on it. Content-sized, never focused on show (F6 from its tab's guest is the one explicit hop: `handleCrossView` resolves `registry.getWindowForGuest(id)?.savePrompt` and calls `focusPrompt()` only while an interactive offer is up for that tab; inside it F6/Shift+F6/Esc are read main-side from its trusted `before-input-event`, `save-prompt-keys.js`; `focus-active-guest.js` is the one guest-focus predicate); it has its OWN close channel (`save-prompt-closed`, never channel 7) and its own `SAVE_PROMPT_CLOSE_REASONS`. Squawk-0100 order applies: on a tab switch the prompt is closed BEFORE the find/sheet `syncBounds` fan-out (`onTabLeftFront` in `register-tab-ipc.js`), and on window `close` it is torn down FIRST (before the auth cancel and any capture drop, so its reason wins over `expired`). Pointer-inside reaches its timer through ONE manager method (`setPointerInside`); window-blur is fed from EVENTS only, never `win.isFocused()` (unreliable on WSLg). Fail-closed to automation (`isSavePromptContents`, grep-pinned at both engine sites).
