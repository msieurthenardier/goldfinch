# Goldfinch MCP Automation Surface

A consumer reference for Goldfinch's local automation server — an [MCP](https://modelcontextprotocol.io)
(Model Context Protocol) server that lets an external agent **drive** (navigate / click / type /
scroll / keypress) and **observe** (screenshot / window capture / DOM read / accessibility tree)
the browser's tabs over a loopback HTTP transport.

> **Status: shipped, off by default.** The automation surface is part of the installed Goldfinch.
> It is **bound by the `automationEnabled` toggle on the Automation page** — a human flips it on at
> `goldfinch://automation` (⋯ menu → **Automation**), and nothing binds or is reachable until they do. The
> surface stays **opt-in, per-jar-key authenticated, loopback-only, and Origin/Host-guarded**
> regardless. (`--automation-dev` remains a dev-only convenience that force-binds an unpackaged dev
> run — a complete no-op on a packaged build; see Launch.)

## Overview

The server is built on the official MCP TypeScript SDK (`@modelcontextprotocol/sdk`, Goldfinch's
first and only runtime dependency). It speaks **Streamable HTTP** with a stateful session model,
binds to **loopback only** (`127.0.0.1`), and advertises **35 tools** — 18 drive tools, 4
observe tools, 2 eval tools, 2 devtools tools, 3 admin chrome/app-level tools (`getChromeTarget`
+ `enumerateWindows` + `downloadsList`), 1 history tool (`getHistory`, jar-confined — not
admin-only), and 5 **vault tools** (`vaultUnlock` / `vaultList` / `vaultTotp` / `vaultFill` /
`vaultAnswerAuth` — the
**fill-only** password-vault surface). The first 30 tools are a
thin adapter over Goldfinch's
internal automation engine; the same
security guards that protect the engine (URL safety, handle resolution) apply unchanged. The 5
vault tools are **non-engine-op**: they dispatch to a per-session vault context, cryptographically
scoped by the session's identity (see *Vault tools*).

## Consumer Contract

These are the stable guarantees an external consumer can build against. Each links to the section
that documents it in full; the summary below is the authority phrasing from the status block above.

| Guarantee | Detail |
|---|---|
| **Off by default / opt-in** | Nothing binds until a human flips the `automationEnabled` toggle on the Automation page. There is no programmatic enable path. See *Automation page controls* and *Authentication*. |
| **Per-jar key-gated** | Every request must present `Authorization: Bearer <key>`. Keys are per-jar (a key authorises only its own jar's tabs) and shown once at mint. A separate **admin tier** is available when `GOLDFINCH_AUTOMATION_ADMIN` is set in the environment and an admin key has been minted. See *Authentication*. |
| **Loopback-only bind** | The server binds `127.0.0.1` only — never `0.0.0.0` or `::`. See *Endpoint*. |
| **Inject-then-run / no-persistence pairing** | `injectScript` makes no persistence guarantee across subsequent `evaluate` calls; pair them immediately in sequence. See *Eval tools*. |
| **Internal-session (`goldfinch://settings`, `goldfinch://automation`, …) gated by tier** | Non-admin (jar) keys are refused the internal session on every op, at the resolver. The admin tier — a high-bar, deliberately-enabled, loopback-bound, key-gated tier (`GOLDFINCH_AUTOMATION_ADMIN` + a minted admin key + the Automation-page toggle) that CAN be enabled on a packaged build — reaches internal guests on every op, including both eval tools and both DevTools tools. The master-password secret sheet is refused for all tiers, admin included. See the security-invariant blocks under *Eval tools* and *DevTools tools*. |
| **Result / refusal error contract** | `openTab null` and `readAxTree debugger-unavailable` are normal results, not errors. Only a genuine engine throw sets `isError: true`. See *Result and refusal semantics*. |

**Reach boundary.** Goldfinch binds `127.0.0.1` only. Reaching that loopback from the consumer's
process is the **consumer's concern** — no shim or proxy is provided. When the consumer's process
runs on the same host as Goldfinch (the typical case), loopback is reachable directly. For
containerised consumers (WSL2, Docker) the consumer must arrange a route to the host's loopback —
e.g. the host-gateway IP on Linux Docker, or host network mode.

### Production getting-started

> **This is the production path for an installed Goldfinch binary.** For dev/dogfooding (unpackaged
> builds, script harnesses), see the [`AUTOMATION_DEV_MINT` mechanism](#dogfooding--dev-key-acquisition-the-automation_dev_mint-mechanism)
> under *Launch*. The two paths are mutually exclusive — `AUTOMATION_DEV_MINT` is a no-op on a
> packaged build.

**Steps:**

1. **Enable the automation surface first.** In the running Goldfinch, open `goldfinch://automation`
   (⋯ menu → **Automation**) and turn on the **Enable automation surface** toggle. The server binds immediately.
   The live address appears in the address field below the toggle — copy it from there (see
   *Automation page controls*). **The Keys mint button is disabled while the toggle is off** — you must
   flip the toggle before minting a key.

2. **Choose your target jar.** Each key authorises one jar's tabs. The dev auto-mint (below)
   follows the live default flag — the legacy `default` jar on a profile migrated from a
   pre-v2 install until the operator moves it, `Personal` on a fresh install (a fresh install
   seeds **Personal** + **Work**). To mint by hand instead, in the **Keys** section of the
   Automation page, select the jar you want to automate and mint a key. The plaintext is
   shown once — copy it immediately (see *Authentication*).

3. **Add a `.mcp.json` entry in your MCP client's config.** Add the following entry to **your own**
   MCP client config (Claude Code's `.mcp.json`, Cursor's MCP config, etc.) — **not** to Goldfinch's
   repo `.mcp.json`, which ships with an empty `mcpServers` map by design:

   ```json
   "goldfinch": { "type": "http", "url": "http://127.0.0.1:49707/mcp" }
   ```

   Substitute the live port shown on the Automation page (see *`.mcp.json` registration*). The entry is inert
   until the surface is enabled and the app is running.

4. **Run your client with the key.** Pass the minted per-jar key to your client via the
   `GOLDFINCH_MCP_KEY` env var. For the bundled example client (see *Example client*):

   ```bash
   GOLDFINCH_MCP_KEY=<your-per-jar-key> node scripts/mcp-example-client.mjs
   ```

   For Claude Code / Cursor, the key is presented in the `.mcp.json` entry or via your client's
   auth configuration; consult your MCP client's documentation for `Authorization: Bearer` header
   configuration.

## Launch

**Production (the installed binary).** The MCP server binds on the **`automationEnabled`
toggle** on the Automation page. Open `goldfinch://automation` (⋯ menu → **Automation**) and turn the toggle on; the server starts
immediately (no relaunch). The toggle is the **sole bind gate** — it governs both the launch-time
bind (the persisted value is read at startup) and the live bind (flipping it on/off starts/stops the
running server). Off is the safe default. Enablement is **human-only**: there is no programmatic
enable path, and minting a key does **not** enable the surface.

**Dev convenience.**

```bash
npm run dev:automation
```

This is `electron . --enable-logging --no-sandbox --automation-dev`. `--automation-dev` is a
**dev-only force-bind** (it also satisfies the auth gate's enable side, wires the dev-invoke seam,
and unlocks the env-gated auto-mint) — a convenience for headless drives that binds an unpackaged
dev run **regardless of the persisted toggle**, *without writing the setting* (the persisted
`automationEnabled` stays whatever it was — human-only enablement is preserved). It is **a complete
no-op on a packaged build**: every call site ANDs `!app.isPackaged`, so a shipped binary ignores the
flag entirely. The MCP surface is structurally independent of any legacy CDP path — the ungated CDP
debugging launch was removed in F9, so `--automation-dev` is the sole dev-automation switch. Dev runs are **profile-isolated** — an unpackaged launch points
`userData` at a sibling `…/goldfinch-dev` directory (`app.setPath` when `!app.isPackaged`), so dev
keys/settings never touch the installed profile.

### Dogfooding / dev key acquisition (the `AUTOMATION_DEV_MINT` mechanism)

A standalone Node script (`scripts/a11y-audit.mjs`, the farbling driver, an external
agent harness) cannot reach the app's IPC to mint itself a key. The **dev-only**
auto-mint affordance bridges that gap: launching with **both** `--automation-dev`
(via `npm run dev:automation`) **and** `GOLDFINCH_AUTOMATION_DEV_MINT=1` makes the app
mint a key on startup and print **one** parseable line to stdout:

```
AUTOMATION_DEV_MINT {"key":"<jarKey>","adminKey":"<adminKey|null>"}
```

- `key` — a freshly minted key for the **resolved default jar** (whichever jar currently
  holds the default flag — the legacy `default` jar on a profile migrated from a pre-v2
  install, `Personal` on a fresh install, or wherever the operator has since moved the
  flag). When the resolved default is **Burner** (an emptied jar registry — no persistent
  jars left), the jar mint is skipped with one parseable stderr notice
  (`[mcp] dev auto-mint skipped: default is Burner (no persistent jars)`) and `key` is
  `null` in the printed line; the surface still binds.
- `adminKey` — the **admin** key, minted **only** when `GOLDFINCH_AUTOMATION_ADMIN=1` is
  also set; otherwise `null`.

It is **double-gated and dev-only**: it fires only under `shouldAutoMint` (the exact
`--automation-dev` token **and** `GOLDFINCH_AUTOMATION_DEV_MINT === '1'`), is
`!app.isPackaged`-gated, and is a **no-op on a packaged build**. A plain
`npm run dev:automation` (no `DEV_MINT`) prints nothing — off-by-default stays
observable. Minting writes only the key *hash*; the plaintext is shown once on this
line and never persisted or re-derivable.

> **⚠️ Minting rotates, it doesn't add.** `mintJarKey` stores a **single** hash per
> jar (`hashes[jarId] = hashKey(key)`, overwriting whatever was there) and
> `mintAdminKey` stores a **single** admin hash (`automationAdminKeyHash`) the same
> way — there is no multi-key window per identity. Every `DEV_MINT` launch therefore
> **invalidates** whichever key was minted before it: any `.mcp.json` entry or
> exported env var still holding the old token starts getting a bare `401` on its
> next request. Re-minting means re-syncing every config/env that references the
> old token, not just picking up an additional one.

**Recipe — attach a script to a dev key:**

```bash
# Terminal 1 — launch the app, surface bound, dev key minted (note the printed line):
GOLDFINCH_AUTOMATION_ADMIN=1 GOLDFINCH_AUTOMATION_DEV_MINT=1 npm run dev:automation
#   → AUTOMATION_DEV_MINT {"key":"<jarKey>","adminKey":"<adminKey>"}

# Terminal 2 — export the key the consumer needs, then run it:
export GOLDFINCH_MCP_ADMIN_KEY=<adminKey>   # admin/chrome work (e.g. the a11y chrome sweep)
export GOLDFINCH_MCP_KEY=<jarKey>           # jar-scoped guest work
node scripts/a11y-audit.mjs                 # or any consumer of scripts/lib/mcp-client.mjs
```

`scripts/lib/mcp-client.mjs`'s `connectAutomation()` reads `GOLDFINCH_MCP_ADMIN_KEY`
(preferred) / `GOLDFINCH_MCP_KEY` from env by default and attaches the
`Authorization: Bearer <key>` header. This is the **attach** model — the operator
launches the app out-of-band and the script connects to the already-running loopback
server; it does not spawn the app.

**Recommended steady state — mint once, don't relaunch with `DEV_MINT` every time.**
The recipe above is for the *first* mint (or a deliberate re-mint). For routine dev
work — especially any MCP client that holds a standing config (a `.mcp.json` entry,
a long-lived env var) — mint once, store the printed key there, then relaunch with
plain `npm run dev:automation` (add `GOLDFINCH_AUTOMATION_ADMIN=1` at launch if
admin-tier ops are needed) and drop `GOLDFINCH_AUTOMATION_DEV_MINT`. Minted hashes
persist in the dev profile (`…/goldfinch-dev`) across relaunches, so the stored
token keeps working. Reach for a fresh `DEV_MINT` launch only when you actually need
a new key — each one rotates out whatever was minted before it, everywhere it's
configured.

## Endpoint

| | |
|---|---|
| Default URL | `http://127.0.0.1:49707/mcp` |
| Bind | `127.0.0.1` only (never `0.0.0.0` / `::`) |
| Production port | the `automationPort` setting (default `49707`), with **free-fallback** if it is taken — the **bound** port is surfaced live on the Automation page |
| Port override (dev only) | `GOLDFINCH_MCP_PORT` (honored only on an unpackaged build; **ignored on a packaged binary**) — a dev env pin binds **exactly-or-fails-loudly** (no fallback) |
| Transport | MCP Streamable HTTP, stateful (per-connection session id) |

**The path is a convention, not a route.** The server runs the Origin/Host guard and then hands
*every* request — at any path — to the transport; it does not route on the URL path. The documented
`/mcp` path is purely a clean, conventional URL. A consumer that posts to `http://127.0.0.1:49707/`
works identically. The example client and the `.mcp.json` entry both use `/mcp`.

### Loopback Origin / Host requirement — and why you might get a 403

Binding to `127.0.0.1` is necessary but **not sufficient**: Goldfinch renders hostile web pages,
and a rendered page can reach a loopback server via DNS-rebinding. So before any MCP processing,
a pure allow-list guard inspects every request and returns **`403`** (the request never reaches
the SDK) unless **all** of these hold:

- The **`Host`** header is present and loopback (`127.0.0.1`, `::1`, `localhost`, or the
  IPv6-mapped form). The port in `Host` is ignored — loopback-ness is what matters.
- The **peer socket address** is loopback.
- The **`Origin`** header, *if present*, is loopback. A request with **no** `Origin` header is
  allowed (that signals a local non-browser tool — the MCP client, `curl` — not a page). An
  `Origin: null` (opaque origin) is treated as present-and-non-loopback → **denied**.

A standard MCP SDK client over loopback satisfies this by default. If you see a `403`, you are
almost certainly behind a proxy or header-rewriter that injected a non-loopback `Host`/`Origin`
or rewrote the peer address — fix the consumer's headers, not the server.

## Automation page controls (Flight 5)

The surface is configured from `goldfinch://automation` (⋯ menu → **Automation**; it lived under Settings before sortie 05). All controls are local
GUI surface — they never expose a key plaintext beyond its one-time mint reveal.

- **Enable automation surface** — an off-by-default opt-in checkbox (`automationEnabled`). This
  toggle is the **bind gate**: the running server starts when it goes on and stops (tearing down any
  live session) when it goes off. Off is the safe default — nothing binds or is reachable until a
  human turns it on. Enablement is **human-only**: this checkbox is the only enable path; no
  programmatic action (including minting a key) flips it on.
- **MCP address + Copy** — a read-only field showing the **live** address (`127.0.0.1:<port>`) with
  a Copy button. Paste it straight into your MCP client or `.mcp.json`.
- **MCP client config block + Copy** — a ready-to-paste `.mcp.json` entry populated with the live
  address, with its own Copy button. Drop it into your MCP client config as-is; it tracks the active
  port, so it stays current across a live rebind.
- **Port + Save + Find free port** — the configurable listen port (`automationPort`, default
  **`49707`**, range `[1024, 65535]`). Save validates and **applies the new port immediately** — the
  running server rebinds to it (the old listener is released), and the address / config block /
  status line all update live. In production the server **free-falls-back**: if the saved port is
  already in use, it automatically moves to the next free port and binds there — your persisted
  preference is **not** overwritten (the *bound* port is what the address / config block show, while
  the saved preference is retried on the next start). Find free port suggests an open port to save.
  `GOLDFINCH_MCP_PORT` is a **dev-only** override (ignored on a packaged binary): when honored on an
  unpackaged dev run it pins the port **exactly-or-fails-loudly** — no free-fallback — so a dev pin
  that is taken surfaces a bind error rather than silently moving.
  **The fallback stays, and it is shown.** When the server is listening on a port other than the one
  configured, the Automation page says so beside the port field (`Listening on 49708 — 49707 was in
  use`) and the toolbar indicator's tooltip carries the same sentence (the indicator is hidden while no
  key is enabled, so the page is then the only place the note appears). Both are redrawn on every bind,
  fallback and re-bind, and cleared when the surface is switched off or re-bound to the configured port.
  **What this does not stop**: a local program can take the configured port before Goldfinch starts and
  will then receive whatever a client sends there, including its `Authorization` header — the fallback
  only moves Goldfinch aside. A client whose configuration still names the configured port is the one
  affected; the note is how the operator notices. The only strict-port options that exist are the
  `GOLDFINCH_MCP_PORT` environment pin on an **unpackaged** build and an explicit port passed to the server
  in tests; **a packaged build has neither**, so a packaged build always falls back.
- **Bind status** — a status line that reads `Connected — listening on 127.0.0.1:<port>` when the
  server is bound, `Failed to bind: <error>` on a bind error (including a failed live rebind), or
  `Not running — turn on the Automation toggle to bind the surface` when the surface isn't
  listening.
- **Connect hint** — inline guidance to point the MCP client at the address above with an
  `Authorization: Bearer <key>` header (generate a key under **Keys**), noting it is loopback-only
  and pointing back to this doc for WSL2 / Docker connection details.
- **Keys (mint / revoke)** — the **Keys** section mints per-jar keys (and, when
  `GOLDFINCH_AUTOMATION_ADMIN` is set, an admin key). **Key generation is gated on the persisted
  toggle (DD9):** the jar and admin **mint** buttons are **disabled while the `automationEnabled`
  toggle is off**, and re-enable live when it flips on. **Revoke is always available** — you can
  revoke a key regardless of the toggle state. Minting a key never enables the surface (human-only
  enablement); it only registers the key's hash.

## Authentication — off by default, key-gated (Flight 4)

The Origin/Host guard is necessary but not sufficient: a local non-browser tool also passes it.
So the surface is **off by default and key-gated**. In production the `automationEnabled` toggle
both **binds** the server and satisfies the enable side of the auth gate — once bound, a second
pre-routing gate (the **auth gate**, which runs *after* the 403 origin guard) still rejects every
request with **`401`** unless **both** hold:

1. The surface is **enabled** (the `automationEnabled` setting is `true`), and
2. The request presents a **valid key** as `Authorization: Bearer <key>`.

> **Dev-enable override.** On an unpackaged dev run, `--automation-dev` satisfies the *enable* side
> of this gate **in memory** without writing the setting — so a dev harness is usable while the
> persisted `automationEnabled` stays `false` (human-only enablement is preserved). A valid key is
> still required. This override is a no-op on a packaged binary.

When either fails, the response is a **bare `401`** (no body, no JSON-RPC envelope) — deliberately
mirroring the origin guard's bare `403`, because both are pre-routing security decisions made before
any MCP processing.

### Key presentation

Present your key in the standard Bearer scheme:

```
Authorization: Bearer <key>
```

The scheme is **case-insensitive** (`Bearer`, `bearer`) and tolerant of surrounding whitespace. An
empty token (`Authorization: Bearer ` with nothing after it) is treated as no key → `401`.

### Key model

- **Per-jar keys.** Each key authenticates as a specific cookie-jar identity (`jarId`). Keys are
  generated with a CSPRNG and **shown once at mint** — only their SHA-256 hashes are persisted
  (`automationKeyHashes` in the settings store). Goldfinch never stores or logs the plaintext.
- **Admin tier.** A separate admin credential exists behind an **environment presence gate**: the
  admin key matches **only** when the process is launched with `GOLDFINCH_AUTOMATION_ADMIN` set
  **and** an admin key has actually been minted (`automationAdminKeyHash` non-empty). With the gate
  unset, an otherwise-valid admin key is `401`'d.
- **How the admin tier is obtained — and the only way.** Three things, all required: the launch
  flag (`GOLDFINCH_AUTOMATION_ADMIN`), a minted admin key (`automationAdminKeyHash`, written only
  by the mint path), and automation enabled (the persisted toggle, or the dev override). Nothing
  else stands in for the flag. A settings call cannot write either hash (`internal-settings-set`
  refuses `automationKeyHashes` and `automationAdminKeyHash` for every caller, admin included —
  mint and revoke write through the store directly). A key-hash map entry named like a reserved
  identity — `admin`, `global`, `internal`, `burner`, `burner-*` (one predicate,
  `src/shared/reserved-ids.js`) — is never an identity: `validateKey` skips it, `mintJarKey`
  refuses it, the store's `set` rejects it, and `load` drops it per entry (other jars' keys
  survive) and persists the repair once. A hash planted in the stored settings document therefore
  authenticates as nothing; before this change an `admin` entry authenticated as the admin tier
  with no launch flag.

### Identity binding and jar-scoping

A request's key resolves to an **identity** — a `jarId` or the literal `admin` — and that identity
**confines what the connection can see and drive**:

- **Identity is bound at session creation and re-checked on every request.** When an MCP session is
  opened (`initialize`), the resolved identity is bound to it. Every subsequent request re-resolves
  the presented key **live** (reading settings fresh) and confirms it still resolves to the **same**
  identity the session was opened with. Two consequences:
  - **Toggle-off / full revoke kills a live session.** If the surface is disabled
    (`automationEnabled = false`) or the key is fully revoked between requests, the very next request
    resolves to no identity → bare **401**. No reconnect handshake survives a disable.
  - **A session id reused under a different valid key is rejected.** If a known `Mcp-Session-Id` is
    replayed with a *different* still-valid key (or this jar's key is rotated while other valid keys
    remain), the identity no longer matches the session's bound identity → bare **401**.

- **Session limits (Mission 23 Flight 2, leg `automation-bounds`).** **Each key may hold at most 8
  sessions** (the admin key is capped the same way; `MAX_SESSIONS_PER_IDENTITY`). An `initialize` past
  that closes ONE of that key's own sessions to make room, chosen in this order: **a session with no open
  GET stream first, then one with no request in flight, then the lowest last-request time**. It never
  closes another key's session. The global cap (64 sessions, answered `429`) remains the backstop. There
  is deliberately **no idle timeout**: the SDK client this project's scripts use does not re-initialise
  after a `404`, so an expiring session would strand a client that sat idle between calls. A client whose
  session was evicted gets the existing **`404` `No valid session: unknown Mcp-Session-Id`** on its next
  call and **must reconnect** (the SDK client will not do so by itself; it surfaces a thrown HTTP error and
  its stream's reconnect also 404s). An evicted session's vault keys are zeroized exactly as on any close.
  The SDK client opens its GET stream by default, so it is rarely the one evicted; a raw HTTP caller that
  never opens a stream is. The session clock is monotonic (`process.hrtime`), which does not count suspended
  time on Linux.

- **A jar key sees and drives ONLY its own jar's tabs.** Jar membership is decided by **session
  object identity** — the tab's `webContents.session` must be the *same* `Session` object Electron
  interns for the jar's partition. It is **never** decided by the renderer-reported `jarId` label
  (which a page cannot be trusted to set honestly). Concretely, for a jar key:
  - `enumerateTabs` returns only tabs whose resolved session belongs to the jar. A tab whose label
    *says* another jar but whose session is in-jar **is** included; a tab labelled in-jar but whose
    session is elsewhere is **excluded**.
  - Every tab-targeting op (`closeTab`, `activateTab`, `navigate`, `goBack`, `goForward`, `reload`,
    `click`, `typeText`, `scroll`, `pressKey`, `dragPointer`, `getZoom`, `setZoom`, `printToPDF`,
    `findInPage`, `stopFindInPage`,
    `captureScreenshot`, `readDom`, `readAxTree`) refuses
    an out-of-jar `wcId` with an `automation: out-of-jar` error.
  - **Burner tabs are unautomatable.** A burner jar (`burner:N`) is renderer-only and matches no
    persistent jar — its tabs are dropped from `enumerateTabs` and refused on every op. No key can be
    minted for a burner.
  - `captureWindow` (whole-window composite) is **admin-only** for a jar key — it fails with a
    **distinct** `automation: admin-only` error (not `out-of-jar`).
  - **`openTab` is jar-targeted (DD3, Flight 6).** A jar key's `openTab` always opens in *its own
    jar* — the façade forces the caller's `jar.id` regardless of whether `jarId` was supplied. A jar
    key supplying its own `jarId` explicitly is allowed; supplying a **foreign** `jarId` is refused
    with `automation: out-of-jar`. An **unknown** `jarId` (not in the renderer's container registry)
    is refused at the renderer with `automation: unknown-jar` — there is no silent fallback to the
    default container.
  - **A key whose jar no longer exists drives nothing.** If the jar is deleted from the registry
    while a key is still valid, every op for that identity errors (`automation: no-such-jar`).

- **The admin identity bypasses jar-scoping — admin's TWO relaxations (M05 F8 DD8).** An
  `admin`-resolved connection enumerates **every** jar's guest tabs **and** every open tab in
  the internal session (`goldfinch://settings`, `goldfinch://downloads`, `goldfinch://jars`, `goldfinch://vault`, `goldfinch://automation`),
  can drive/observe any of them, and may call `captureWindow`,
  `getChromeTarget`, and `downloadsList`. `allowInternal` is **no longer the sole** admin
  relaxation — the resolver grants admin exactly two:
  1. the **internal-session exclusion** is lifted (admin may drive/observe the internal tab;
     the eval/DevTools ops still refuse it — see their security-invariant blocks);
  2. **non-tab, non-chrome wcIds resolve at the admin tier only** — a live `WebContentsView`
     that is not in main's `tabViews` and is not the chrome (the chrome-class overlay views:
     the **menu-overlay sheet**, the **find overlay**) is refused for jar keys with
     `automation: non-tab-contents` (defense-in-depth; jar-tier wcId-first ops were already
     refused on session identity with `out-of-jar`).
  Admin is the *only* identity allowed to touch the internal session, discover the chrome
  renderer, resolve the overlay views, or read the app-level downloads model. Jar keys calling
  `getChromeTarget` or `downloadsList` get `automation: admin-only` (mirroring `captureWindow`).
  The `wcId` returned by `getChromeTarget` is then passed to the drive/observe tools to act on /
  read the app shell (tab strip, toolbar, menu triggers). **The menu-overlay sheet is the one
  overlay these relaxations do NOT fully open** — see the sheet gate below.

- **The menu-overlay sheet: admitted by (menuType × op), refused by default (M15 F3 DD1).** The
  sheet is one persistent `WebContents` whose single document renders **every** chrome menu —
  including the vault's master-password entry and its one-time recovery / access / admin key
  displays. It was previously refused **absolutely**, at every tier. It is now admitted **only
  when both of these hold**:
  1. the sheet's **current** menuType is on the allowlist `AUTOMATABLE_MENU_TYPES`
     (`src/main/automation/resolve.js`) — today `bookmarks-overflow`, `bookmark-edit`,
     `site-info`, and `cert-viewer` (the address chip's info popup and the read-only
     certificate summary card, Mission 20 Flight 2 Leg 4, DD10 — `cert-override`, the
     one TLS-trust security-decision channel, deliberately never joins this set); **and**
  2. the operation is one of exactly three reads: **`readDom`, `readAxTree`,
     `captureScreenshot`**.

  Everything else throws `automation: secret-sheet`, at **every tier including admin**: every
  other menuType, a **`null`** current menu (nothing open, or the sheet is hidden), every other
  wcId-first op (`evaluate`, `injectScript`, `click`, `typeText`, `pressKey`, `navigate`,
  `printToPDF`, `findInPage`, `dragPointer`, `openDevTools`, …), and **anything added later** —
  both halves are allowlists, so a new menuType or a new op is refused because it did nothing to
  be admitted. Practical consequences for a consumer:
  - **`evaluate` / `injectScript` never resolve the sheet.** Injected code would outlive the
    menu it was injected under and still be resident when the same realm renders `vault-unlock`.
    This is why **axe-core auditing of sheet states is not available** (axe is injected as a
    library); accessibility-*tree* inspection via `readAxTree` **is**.
  - **Results can be discarded mid-op.** All three admitted ops snapshot the sheet's
    `{menuType, token}` after resolving and re-check it after their async work; a menu closed,
    replaced, or even closed-and-reopened during the op throws
    `automation: sheet-menu-changed` and returns nothing. Re-issue the read with the menu open.
  - **`captureWindow` is gated the same way.** Its sheet layer composites only under an admitted
    menuType (re-checked after the capture), and is silently dropped otherwise — the composite
    still returns chrome + guests. Pixels of a vault sheet are not obtainable at any tier.
  - **Jar keys are unaffected by any of this.** They are refused by `automation: out-of-jar`
    on session identity before the sheet guard is consulted at all (see the note at the top of
    this section); the change widens the **admin tier only**.
  - **The 5 vault tools resolve through this same gate.** `vaultFill` and `vaultAnswerAuth`
    (see *Vault tools*) call the same `resolveTarget`, which threads `isSheetContents` from the
    engine deps (`vault-context.js`) — so the master-password sheet is refused to the vault
    tools by the identical `automation: secret-sheet` throw, at every tier including admin. The
    vault tools are otherwise **non-engine-op** (they dispatch to a per-session vault context,
    not the drive/observe engine), but this one gate is shared.

- **Overlay views are non-enumerable but probe-addressable (design choice, M05 F7/F8).** The find
  overlay and the menu-overlay sheet are deliberately **not registered in `tabViews`**, so they
  never appear in `enumerateTabs` — but they remain live webContents, directly addressable by
  wcId at the **admin tier** (the enumerable-vs-addressable nuance, documented at construction).
  Apparatus that needs them (the a11y audit's five `sheet:*` menu states, behavior tests)
  discovers the wcId with an id-space **probe walk around the known ids** — `readDom(id)`
  succeeding with the overlay's markup identifies it; a failed probe on a non-existent id is a
  normal refused result. **Since M09 F7 (DD6), `readDom` and `evaluate` no longer activate their
  target**, so probing a background *tab* no longer switches to it — the walk's foreground-first
  hazard (a tab-switch closing the open sheet menu under audit) is **gone**. Skipping every
  `enumerateTabs` wcId and the chrome wcId is still the recommended shape — it is cheaper, and
  the overlays are never in `enumerateTabs`, so skipping tabs loses nothing — but it is no longer
  load-bearing for correctness. `activateTab` on a non-tab wcId (an overlay) returns `false`
  harmlessly; see its row below.
  - **⚠ For the SHEET, "addressable at the admin tier" now means the three admitted reads under
    an admitted menuType (M15 F3 DD1)** — not the whole op set. The find overlay is unchanged.
    Prefer `enumerateWindows`' `sheetWcId` / `findWcId` over the probe walk (exact, O(1), no
    fallback); a `readDom`-based probe against the sheet identifies it only while an allowlisted
    menu is open, so it is not a reliable discovery instrument. And note the read is
    **self-gating**: whatever gesture you drove to reach the sheet may itself have closed the
    menu (`outside-click` / `blur` / `activated` all route through `closeMenuOverlay`, nulling
    the current menu), so re-open the menu before reading. Values written to the sheet's
    `<body>` data attributes survive a close — the sheet's DOM scrub does not touch them.

> **Status:** the surface binds identity to the session and enforces jar-scoping + the admin tier.
> It ships in the installed binary, bound by the `automationEnabled` toggle on the Automation page (audit logging
> and the operator-facing key-mint / indicator UI landed in Flight 5). The **admin tier works on the
> packaged binary** too: it is gated purely on the `GOLDFINCH_AUTOMATION_ADMIN` env presence (plus a
> minted admin key) — env-only, with no dev/`isPackaged` coupling.

## Multi-window semantics

Goldfinch supports multiple windows (M09 F6). Since **M09 Flight 7** the automation surface's
multi-window semantics are a **deliberate, final contract** — the F6 interim (window-scoped
enumeration, no window discriminator, no window discovery, a probe-walk for overlays) is retired.

- **Save-prompt view — presence via census only (Sortie 06).** The non-blocking corner save
  prompt that replaced the centered `vault-capture` sheet is a per-window, chrome-class
  `WebContentsView` (`rec.savePrompt`). It is **fail-closed to automation at every tier**:
  `resolveContents` refuses its webContents with `automation: save-prompt — … never automatable
  (any tier)` BEFORE the sheet / internal / non-tab checks, regardless of `allowInternal` /
  `allowSheet` (admin's non-tab exemption would otherwise admit it, as it admits the find
  overlay), and `captureWindow` composites only the find and sheet layers — **never the prompt**.
  The census deliberately exposes **no wcId** for it, so no live MCP op can even name it (the guard
  is unit-proven only, defense in depth). The act path is the **guest** (`click`/`typeText` reach
  the page while the prompt shows — the point of the feature); the read path is the guest
  (`evaluate`/`readDom`) plus `enumerateWindows()`'s `savePromptVisible` / `savePromptPaused` /
  `sheetVisible`. Its pixels, placement, the F6/Esc/✕/Not now/hover/focus controls and the locked
  flow are **by-eye (HAT)** only.
- **`enumerateWindows()` is the single discovery primitive — admin-only.** It lists every open
  window: `{ windowId, chromeWcId, booted, activeTabWcId, lastFocused, sheetWcId?, sheetVisible,
  findWcId?, findVisible, savePromptVisible, savePromptPaused, chromePid, recoveryPaused, keyboardFocus }`. It answers "what windows exist", "which one
  am I bound to", "where is this window's menu sheet / find bar", "is this window's tab list
  complete yet", and (Mission 20 Flight 3) "what is this window's chrome renderer's OS pid, and has
  its crash recovery given up". Every field is read from the live window registry at call time —
  there is no cache to go stale.
  - **`keyboardFocus`** (Sortie 11) is which of the window's views holds the keyboard (`webContents.isFocused()`): 'chrome', 'tab' (any of the window's tab guests), 'sheet', 'find', 'save-prompt', or null; it carries no wcId. This, not a view's `document.activeElement`, is the read for whether a key will land in a view: `activeElement` moves inside a document without that view holding the keyboard.
  - **`chromePid`** (Mission 20 Flight 3) is the chrome renderer's OS process id
    (`wc.getOSProcessId()`), `null` once the renderer has crashed and before a reload lands. Use it
    to signal the chrome view itself for crash-recovery testing (`kill -SEGV <chromePid>`), the same
    way `enumerateTabs`' admin-only `pid` targets a guest.
  - **`recoveryPaused`** (Mission 20 Flight 3) is `true` once a window's chrome has crashed a fourth
    time within 60 seconds — recovery stops for that window's lifetime (the window's title says so;
    there is no re-arm short of closing the window or relaunching). Acceptance-run fix pass F1: a
    paused window's `booted` also reads `false` from that point on (the dead chrome has no live
    document) — `enumerateTabs` then contributes zero rows for it instead of hanging on a round-trip
    to a chrome with nothing listening, and main-side per-tab pushes queued for it are dropped
    rather than piling up forever. Poll `recoveryPaused` to distinguish this from an ordinary
    mid-boot window, which also reads `booted: false` but transiently.
  - **Admin-only**, because window topology is an app-level cross-jar view: the census names
    windows a jar identity may hold no tabs in at all. Jar keys are refused with
    `automation: admin-only` — the same doctrine as `downloadsList` / `getChromeTarget`.
  - **`lastFocused` is NOT an OS-focus claim.** It reports main's own tracker — seeded at window
    create and at programmatic focus, membership-validated at read with a first-record fallback.
    Goldfinch deliberately refuses to assert OS focus: on some compositors (WSLg) programmatic
    `focus()` fires no focus event and `getFocusedWindow()` goes stale indefinitely. Treat "which
    window am I bound to?" as answered here, never by a focus probe.
  - **An ABSENT `sheetWcId` / `findWcId` means that overlay has NEVER been created** in that
    window — both are lazy, created on first show, so a window that never opens a menu never
    instantiates a sheet. This is distinct from a *present* id with `sheetVisible: false`, which
    means "instantiated but currently hidden". The visibility flags are separate fields precisely
    so those two states cannot be conflated.
  - It **retires the id-space probe walk.** Previously nothing could *enumerate* non-tab contents
    — the admin relaxation made overlay views addressable but never listable — so drivers guessed
    ids in a range and asked each one what document it held. `enumerateWindows` is an exact, O(1)
    read; the walk was an O(64) guess.

- **`enumerateTabs` is an ALL-WINDOWS census, and every row carries `windowId`.** It returns
  `{ wcId, url, title, jarId, active, windowId, loadState, loadError, security }` for every drivable
  tab in every window, ordered by window creation order, then each window's own tab creation order.
  The return is a **plain array** — no wrapper, no marker, no properties beyond the elements.
  - **`loadState` / `loadError` (Mission 20 Flight 1, `cert-blocked` added Flight 2, `crashed`/`hung`
    added Flight 3 — the enum is now complete: `ok | failed | cert-blocked | crashed | hung`)**:
    renderer-sourced, pushed the moment main records or clears a top-frame navigation
    failure/crash/hang. `crashed` reports a dead guest renderer (`render-process-gone`, any reason
    other than a clean exit); `hung` reports a renderer Chromium's own hang monitor flagged
    unresponsive (input-driven — no watchdog). A dead renderer is never ALSO reported failed or
    hung. `loadError` is `{ code, name }` — for `'failed'`/`'cert-blocked'` the raw engine error
    (e.g. `{ code: -202, name: 'ERR_CERT_AUTHORITY_INVALID' }`); for `'crashed'` the process exit
    code and reason (e.g. `{ code: 133, name: 'crashed' }`); `null` for `'ok'`/`'hung'` (a hang has
    no error — the renderer just hasn't answered yet). On a `'failed'`/`'cert-blocked'`/`'crashed'`
    row, `title` is the same host-derived label the tab strip shows (never the guest's error-document
    title, which is stale, empty, or absent depending on how the tab got there).
  - **`security` (Mission 20 Flight 2, DD5/DD7)**: the committed top-frame origin's TLS trust
    state, one of `'secure'`, `'insecure'`, `'overridden'`, `'internal'`, `'none'`. `'insecure'` is
    a plain `http:` page; `'overridden'` is an `https:` page loaded past a remembered certificate
    override; `'internal'` is a trusted `goldfinch://` page; `'none'` covers `about:blank`, an
    unparseable URL, and any failed/cert-blocked load (the chip stays in Flight 1's
    scheme-derived web state for those). Renderer-sourced, pushed on its own `tab-security` channel
    at each main-frame commit.
  - **`pid` (Mission 20 Flight 3, admin-tier only)**: the tab's renderer OS process id
    (`wc.getOSProcessId()`), for diagnosing/injecting a crash from the shell (`kill -SEGV`/`-STOP` —
    there is no in-app crash-injection seam). `null` for a crashed, not-yet-reloaded renderer (the
    call returns `0`/`undefined`, or throws, depending on platform/timing — all three coerce to
    `null`) and for any row a jar-scoped key requests — jar keys never see this field at all.
  - **The window registry is the ownership authority**; the renderer is authoritative only for
    `url` / `title` / `jarId`. A window's chrome reporting a tab is not evidence that it owns it:
    each window's rows are filtered to that window's registry-recorded membership, and `windowId`
    is stamped from the registry. This makes a duplicate **structurally impossible** — a tab
    caught mid-move between two windows can be *reported* by both chromes, but only the window
    that owns it stamps a row.
  - **Jar keys still see only their own jar's tabs** — the confinement is by resolved session and
    is unchanged. A jar key now sees its jar's tabs across *all* windows, but never the window
    topology (that is `enumerateWindows`, admin-only).

- **A mid-boot window contributes ZERO tab rows — and `booted` is how you know.** A window whose
  chrome has not finished booting (`booted: false`) is skipped by the census entirely.
  **A window created by moving a tab out of another window holds that adopted tab before its own
  chrome boots, so the tab is invisible for that interval.** That is exactly what `booted` exists
  to disclose, and it is honest rather than lossy: an un-booted window's renderer genuinely has no
  tabs yet. **A caller needing a guaranteed-total census polls `enumerateWindows()` until every
  row's `booted` is true**, then calls `enumerateTabs()`. The census deliberately carries no
  completeness marker of its own — topology belongs at the admin discovery op, and bolting a field
  onto an array return silently breaks callers that filter it.

- **`getChromeTarget({ windowId? })` — omitted = last-focused.** Supplied and resolvable → that
  window's chrome. Supplied and unknown → `automation: no-such-window` (a named refusal, never a
  silent fall-back to another window). Its return gains `windowId`:
  `{ wcId, kind: 'chrome', url, windowId }`.

- **`captureWindow({ windowId? })` — omitted = last-focused.** Supplied and unknown →
  `automation: no-such-window`. **Its image content is unchanged**: the op returns pixels, not
  topology. To learn which window a capture came from, pass a `windowId` you chose, or read
  `enumerateWindows()`'s `lastFocused` row when you omitted it.

- **`captureWindow` binds by window IDENTITY.** It composites the resolved window and no other.
  The F6-era two-window mis-pick caveat is **retired**: capture no longer selects a
  `desktopCapturer` source by size similarity (which could grab an unrelated same-sized window),
  but by the window's own media-source identity.

- **Raw-`wcId` ops work cross-window.** Every wcId-first op (`navigate`, `evaluate`, `readDom`,
  `readAxTree`, `click`, `pressKey`, `captureScreenshot`, …) resolves tabs in **any** window at
  its existing tier: tab membership is all-windows, and **every window's chrome** is a
  chrome-class wcId — admin-addressable (jar keys are refused on any registered chrome).
  `enumerateWindows` reports every window's `chromeWcId` directly, so a new window's chrome no
  longer has to be caught via `getChromeTarget` at the moment it is created.

The per-spec impact of these semantics on the behavior-test corpus is catalogued in
[`docs/behavior-specs-single-window-audit.md`](behavior-specs-single-window-audit.md) — the F7
input artifact.

### Popup windows (M14 F2)

A DD3-qualifying `window.open` (window features present or a named non-`_blank` target, and
Chromium disposition `new-window`) from a non-internal opener creates a **real popup
BrowserWindow** in the opener's jar, with a live `window.opener` handle. Featureless / plain
`target=_blank` opens still convert to tabs. Automation semantics:

- **Census.** While a popup lives, `enumerateTabs` appends a row per popup **after the tab rows**:
  `{ wcId, url, title, jarId, active: false, windowId, popup: true }` — `windowId` is the **owner
  window's** (the window the popup closes with; the opener tab's window, re-keyed if the opener tab
  moves), and `jarId` is mapped **main-side** from the popup's captured partition against the jar
  registry. `enumerateWindows` (admin) appends one entry per popup of the **distinct shape**
  `{ popupWcId, openerWindowId, url, title }` — no `windowId` field, so window-row consumers skip
  popups structurally; discriminate on `popupWcId` presence.
- **Tiers.** A jar key sees and drives ONLY popups whose **session** is its own jar (the popup's
  session *is* the interned opener-jar session — the same object-identity rule as tabs; the
  partition string is census bookkeeping only). Foreign-jar popups are invisible and refused
  (`out-of-jar`). A **burner-opened popup** has no registry-mappable jar (`jarId: null` in the
  admin census) and is **admin-visible/drivable only** — the exact burner-tab doctrine. Window
  topology (`enumerateWindows`' popup entries) stays admin-only.
- **Driving.** Every wcId-first op (`click`, `typeText`, `evaluate`, `readDom`, `readAxTree`,
  `captureScreenshot`, `vaultFill`, `vaultAnswerAuth`, …) accepts a popup `wcId` at its existing
  tier. `activateTab(popupWcId)` returns **`false`** (a popup is not a tab in any strip; no window
  is raised) — popups are floating, normally-visible windows: drive them directly, there is no
  activation step. Ops that raise-to-act simply skip the raise for popups.
- **Auth challenges from popup contents** (basic-auth and client-cert) present on the **owner
  window's** sheet with a popup marker line; `vaultAnswerAuth` answers a popup's basic-auth
  challenge exactly like a tab's (origin-matched against the challenge URL).
- **Lifecycle.** Popups close with their owner window; a popup that self-closes
  (`window.close()`), navigates away, or whose opener tab moves cross-window resolve-cancels its
  pending auth challenges. After close, the popup's rows/entries disappear and its `wcId` refuses
  with `no-such-contents`. Popups never join session snapshots, closed-tab capture, or the tab
  strip.

## Tool reference

All 35 tools below match `src/main/automation/mcp-tools.js` exactly. Most tools address a tab
by its integer **`wcId`** (the tab's `webContents.id`), obtained from `openTab`, `enumerateTabs`,
or (for the chrome renderer) `getChromeTarget`; the two admin chrome/app-level tools
(`getChromeTarget`, `downloadsList`) take no `wcId`. The five **vault tools** (`vaultUnlock` /
`vaultList` / `vaultTotp` / `vaultFill` / `vaultAnswerAuth`) are documented in their own section
below.

### Drive tools (18)

| Tool | Input schema | Result shape |
|------|--------------|--------------|
| `enumerateTabs` | *(none)* | JSON text: array of `{ wcId, url, title, jarId, active, windowId, loadState, loadError, security }` (admin rows also carry `pid`) for all drivable (dom-ready) tabs across **all windows** (M09 F7 — see *Multi-window semantics*). `windowId` is stamped from the window registry, which is authoritative for ownership. A window whose chrome has not finished booting contributes **zero rows** — poll `enumerateWindows()` until every `booted` is true for a guaranteed-total census. Admin listings include the internal `goldfinch://` tabs; jar-key listings never do (session filter). Script-opened **popup windows** append extra rows marked `popup: true` (`active: false`, `windowId` = the OWNER window's, `jarId` mapped main-side from the popup's captured partition) — see *Popup windows (M14 F2)* under *Multi-window semantics*. `loadState` is `'ok'`/`'failed'`/`'cert-blocked'`/`'crashed'`/`'hung'` (Mission 20; the enum is complete as of Flight 3), `loadError` is `{ code, name }` when failed/cert-blocked/crashed else `null`. `security` (Mission 20 Flight 2) is one of `'secure'`/`'insecure'`/`'overridden'`/`'internal'`/`'none'` — the committed top-frame origin's TLS trust state. `pid` (Mission 20 Flight 3, admin-tier only) is the tab's renderer OS process id, `null` when unresolvable (crashed and not yet reloaded) — jar-key rows never carry this field |
| `openTab` | `{ url: string, jarId?: string }` *(`url` required; `jarId` optional)* | JSON text: the new tab's `wcId` (number) — or `null` if the URL was rejected renderer-side or no handle appeared within the timeout (a **normal** result, not an error). `jarId`: a jar key may only supply its own jar id (foreign → `out-of-jar`); admin may supply any; an unknown id is refused (`unknown-jar`); omit to open in the current default jar (a fresh evaporating burner tab when Burner holds the flag) — admin identity only; a jar key's omitted `jarId` still forces that key's own jar. |
| `closeTab` | `{ wcId: integer }` *(required)* | JSON text: boolean success signal (`true`/`false`) |
| `activateTab` | `{ wcId: integer }` *(required)* | JSON text: boolean success signal. `true` — the tab was activated **and its owning window raised** (M09 F7 DD6: the dispatch goes to the tab's OWNING window's chrome, so this works across windows). `false` — the wcId is **not a registry-owned tab** (e.g. an overlay view probed by id, or a **popup** — a popup is not in any window's strip; no window is raised, drive it directly): no activation, no raise, no error. A third outcome is a **refusal**, not a boolean: if the registry says a window owns the tab but that window's chrome cannot activate it (a registry/renderer desync), the op errors with `automation: activate-refused — …` (isError) rather than silently returning `false`. |
| `navigate` | `{ wcId: integer, url: string }` *(required)* | JSON text `{"ok":true}` (void op; http(s) only — unsafe URLs are refused) |
| `goBack` | `{ wcId: integer }` *(required)* | JSON text `{"ok":true}` (no-op when there is no back history) |
| `goForward` | `{ wcId: integer }` *(required)* | JSON text `{"ok":true}` (no-op when there is no forward history) |
| `reload` | `{ wcId: integer, ignoreCache?: boolean }` *(`wcId` required)* | JSON text `{"ok":true}` — `ignoreCache: true` (strictly boolean `true`) bypasses the HTTP cache, a hard reload |
| `click` | `{ wcId: integer, x: number, y: number, button?: "left"\|"right"\|"middle", clickCount?: integer }` *(`wcId`, `x`, `y` required)* | JSON text `{"ok":true}` — synthetic click at guest-viewport-relative `(x, y)` |
| `typeText` | `{ wcId: integer, text: string }` *(required)* | JSON text `{"ok":true}` — types char-by-char into the focused element (for named keys, use `pressKey`) |
| `scroll` | `{ wcId: integer, x: number, y: number, dx: number, dy: number }` *(required)* | JSON text `{"ok":true}` — synthetic wheel event at `(x, y)` by pixel deltas `(dx, dy)` |
| `pressKey` | `{ wcId: integer, name: string, modifiers?: ("control"\|"shift"\|"alt"\|"meta")[] }` *(`wcId` required; `name` or its alias `key` required)* | JSON text `{"ok":true}` — presses one key, optionally as a modifier chord. Known `name` values: `Tab, Enter, Escape, Space, ArrowRight, ArrowLeft, ArrowDown, ArrowUp, Home, End, PageDown, PageUp, Delete, Backspace, F5, F6, ShiftTab`, **or a single printable letter/digit** (e.g. `"M"`, `"1"`) for chord use. Pass `modifiers` to hold modifier keys during the press — accepted values are `control`, `shift`, `alt`, `meta`. **Example — Ctrl+M:** `{ "wcId": 42, "name": "M", "modifiers": ["control"] }`; **Ctrl+Shift+P:** `{ "wcId": 42, "name": "P", "modifiers": ["control", "shift"] }`. An unknown modifier is rejected (the call errors) rather than silently dropped. |
| `getZoom` | `{ wcId: integer }` *(required)* | JSON text: `{"factor":n}` — the tab's current page zoom factor (`1.0` = 100%) |
| `setZoom` | `{ wcId: integer, factor: number }` *(required)* | JSON text: the applied `{"factor":n}` — `factor` is clamped to `[0.25, 5.0]`, so the returned value may differ from the requested one |
| `printToPDF` | `{ wcId: integer }` *(required)* | JSON text: a base64-encoded PDF string. Foreground-first (a backgrounded tab is activated before rendering). Decode the base64 and verify it begins with `%PDF-` |
| `findInPage` | `{ wcId: integer, text: string, forward?: boolean, findNext?: boolean, matchCase?: boolean }` *(`wcId` and `text` required)* | JSON text: `{"activeMatchOrdinal":n,"matches":m}` — the current match index (1-based) and total match count. Foreground-first. Refuses the internal `goldfinch://settings` session. |
| `stopFindInPage` | `{ wcId: integer }` *(required)* | JSON text `{"ok":true}` (void op). Clears the active find session and removes any match highlights on the page content. Does not affect the find-overlay UI (the floating find bar is a separate main-owned `WebContentsView`, not chrome DOM). Refuses the internal `goldfinch://settings` session. |
| `dragPointer` | `{ wcId: integer, from: {x,y}, to: {x,y}, steps?: integer, stepDelayMs?: integer }` *(`wcId`, `from`, `to` required)* | JSON text `{"ok":true}` — synthetic pointer drag: mouseDown at `from`, `steps` (default 12) interpolated mouseMove events with the button held, then mouseUp at `to`. Each event is paced `stepDelayMs` (default 4) apart — an unpaced synchronous burst gets coalesced by Chromium down to essentially the first + last move (confirmed at the M09 F2 Leg 2 premise spike). Use for drag-and-drop gestures a plain click cannot express (e.g. an in-page slider, a text-selection sweep, or a page's own drag-and-drop widget). **Not for tab drags**: the tab strip's reorder/tear-off/cross-window gestures are native HTML5 DnD as of M09 F11, which synthetic pointer injection cannot initiate — the HAT-apparatus behavior specs (`tests/behavior/cross-window-drag.md`) own them. |

> **Navigation past a `beforeunload` guard (Mission 27 F1).** `navigate`, `goBack`, `goForward` and `reload` proceed even when the page has armed a `beforeunload` guard (an injected click counts as user activation): the engine notes the verb and the tab's `will-prevent-unload` listener calls `preventDefault`. No dialog is ever raised by automation. (`closeTab` already destroys the contents without running `beforeunload`.) The operator's own Back/Forward/Reload/address-bar navigation over such a page gets a Leave/Stay dialog instead.

> **Security invariant — internal session always excluded.** `getZoom`, `setZoom`, `printToPDF`, `findInPage`, and `stopFindInPage`
> refuse the internal `goldfinch://settings` session with an op-local
> `automation: <op> — internal-session excluded` refusal **before** touching the page, regardless of
> identity (admin included) — matching the eval/devtools internal-exclusion guards. Page zoom and
> print are web-content affordances; the privileged internal chrome is never a target.

### What injected input can and cannot do (Mission 23 Flight 2, `automation-input`)

`click`, `typeText`, `pressKey`, `dragPointer` (and the engine's raw `sendInput`) inject with
`webContents.sendInputEvent`; to the guest that is indistinguishable from physical input, so main
marks it. Every injection raises a per-tab count for as long as it runs plus a 50 ms trailing
allowance (a default `dragPointer` runs 15 events x 4 ms = about 60 ms, so about 110 ms in all).

| | Admin key | Jar-scoped key |
|---|---|---|
| Reaches the page (clicks, typing, keys; a typed login form still yields a save offer) | yes | yes |
| Can raise the vault picker (the fill icon) | **no** - a click on the icon is `[vault-gesture] refused reason=no-real-input`; automation keeps its own login-only `vaultFill` | **no** |
| Runs the browser's own shortcuts (Ctrl+T/W/L/F/J/P, zoom, DevTools, F6 hops, ...) | yes (it is how the chrome is driven in tests) | **no** - the key reaches the page only; also not the application menu's chords (Ctrl+Q does not quit) |

Consequences to know: the operator's own click on the fill icon in a tab is ignored while
automation is injecting into that same tab (and for 50 ms after) - they click again; for a jar key,
the operator's own shortcut in that tab is likewise lost for that instant, and application-menu
shortcuts in it for up to 500 ms after the last jar key injection. A jar and an admin injection
overlapping in one tab suppress shortcuts for both. `pressKey`'s vocabulary has no F11 or F12, so
those are not reachable by any tier. The tab-boundary Tab hop (sent by the page preload, not a
`before-input-event` path) is not gated: a jar key's Tab past the last tabbable control can still
move focus to the chrome.

### Observe tools (4)

| Tool | Input schema | Result shape |
|------|--------------|--------------|
| `captureScreenshot` | `{ wcId: integer, delayMs?: integer }` *(`wcId` required)* | **Image content** (PNG, `image/png`). The tab is brought to front first; `delayMs` optionally tunes the paint-settle wait after foregrounding |
| `captureWindow` | `windowId` *(optional, integer)* | **Image content** (PNG, `image/png`) of a whole browser window (chrome + composited guests). `windowId` omitted → the **last-focused** window; supplied → that window, bound by window identity; unknown → `automation: no-such-window`. The image content is the same either way — this op returns pixels, not topology; read `enumerateWindows()` to learn window ids (see *Multi-window semantics*) |
| `readDom` | `{ wcId: integer }` *(required)* | JSON text: `{ url, title, html }` — the full live `document.documentElement` outerHTML (no trimming). **Does NOT foreground its target** (M09 F7 DD6): a background tab — including one in another, unfocused window — is read where it sits, without activating it or raising its window. |
| `readAxTree` | `{ wcId: integer }` *(required)* | JSON text: the accessibility-tree `AXNode` array — **or** a `{ automation: "debugger-unavailable", reason, wcId }` refusal (a **normal** result, see below). Foreground-first; uses the in-process debugger |

### Eval tools (2)

Debugger-free JavaScript evaluation in the target tab's **main world** via `webContents.executeJavaScript`
(**ZERO CDP** — these tools never touch the in-process debugger, so they run concurrently with
`readAxTree`/`scroll` without lock contention). Because `executeJavaScript` evaluates in the page's V8
isolate (not via a `<script>` tag), `script-src` CSP does **not** apply — so one `injectScript` can inject a
library like axe-core and a following `evaluate` can read `axe.run(...)` back. The returned Promise is
natively awaited.

| Tool | Input schema | Result shape |
|------|--------------|--------------|
| `evaluate` | `{ wcId: integer, expression: string }` *(required)* | JSON text: the evaluated value. A returned Promise is awaited; the resolved value **must be JSON-serializable** — a non-serializable return (function, DOM node, circular object) is refused with `automation: evaluate — return value is not JSON-serializable` (isError). An in-page throw surfaces as an error result (isError). **A resolved value of `undefined` serializes to `{"ok":true}`** — the same shape a void op returns; see the gotcha below and *Result and refusal semantics*. **Does NOT foreground its target** (M09 F7 DD6): the tab is evaluated where it sits — a background tab is not brought to front and its window is not raised. |
| `injectScript` | `{ wcId: integer, script: string }` *(required)* | JSON text `{"ok":true}` (void, **by contract** — the underlying `executeJavaScript` return is discarded regardless of what the injected script evaluates to, so there is no ambiguity here the way there is for `evaluate`). Defines globals / patches prototypes (e.g. the axe-core source, a farbling hook). **Skips foreground-to-act** (defining a global needs no paint). Makes **no persistence guarantee** — globals it defines are not promised to survive across a later `evaluate` gap (a navigation clears them); pair `injectScript` immediately with one `evaluate`. An in-page throw surfaces as an error result (isError). |

> **Gotcha — a successful `evaluate` expression that returns nothing is indistinguishable from a
> void op's success.** `serialize()` (`src/main/automation/mcp-tools.js`) has one rule for
> collapsing a return value to JSON text: `value === undefined` → `{"ok":true}`, else
> `JSON.stringify(value)`. `evaluate`'s resolved value rides that same rule — so an ordinary
> mutation one-liner (`setAttribute(...)`, `console.log(...)`, most statements with no explicit
> return/trailing expression) evaluates to `undefined`, comes back as `{"ok":true}`, and is
> **byte-for-byte the same response a void op like `navigate` returns, and the same response a
> no-op would produce**. The expression still ran — the response shape just can't say so. If a
> caller needs the response itself to confirm execution, end the expression with an explicit
> sentinel value (e.g. `; true`, or the value just written) rather than relying on `{"ok":true}`
> to mean anything beyond "no throw, no non-serializable value". This is exactly what caused
> squawk 0088: a genuinely-successful `evaluate` call was read as broken because its response was
> indistinguishable from a no-op. See *Result and refusal semantics* below for the full
> enumeration.

> **Security invariant — internal session gated by tier.** Non-admin (jar) keys are refused the internal
> `goldfinch://settings` session with `automation: internal-session` at the resolver (`resolve.js`'s
> `!allowInternal && isInternalContents` throw), before either eval tool runs. The **admin tier** — a
> high-bar, deliberately-enabled, loopback-bound, key-gated tier (`GOLDFINCH_AUTOMATION_ADMIN` env var +
> a separately-minted admin key + the Automation-page toggle), which CAN be enabled on a packaged
> build — builds its engine with `allowInternal:true` and **reaches** the internal session with both
> `evaluate` and `injectScript`, by design (end-to-end testing needs to reach internal pages) - but what an
> internal page's bridge hands back is **not** unrestricted: see *What each tier can reach in an internal page*
> below. The
> **master-password secret sheet is refused for all tiers, admin included** — resolve.js's separate,
> ungated `isSheetContents` gate (DD3) is untouched by the admin relaxation above; neither eval tool ever
> opts into it.

### What each tier can reach in an internal page (the reveal gate)

The admin tier reaches `goldfinch://` pages and can call the pages' bridge (`window.goldfinchInternal.*`)
from `evaluate` / `injectScript`. Since Mission 23 Flight 2 (leg `admin-reach`, flight DD2) the bridge
methods that **return a secret, mint a key, let the caller pick where an encrypted bundle is written or open a downloaded file**
take a **native confirmation** while the threat exists. The dialog is a real OS message box parented on the
page's window, **Cancel first and default**, naming the action and the item, and saying that an automation
connection has been active recently and will be able to read what is shown. No automation tier can see it or answer it
(it is not a webContents), so a script that calls the method just waits.

- **Gated (and only these)**: `vaultReveal` (`internal-vault-reveal`), `vaultTotpCode`
  (`internal-vault-totp-code`), `jarsCookiesValue` (`internal-jars-cookies-value`), `vaultExport` /
  `vaultExportProfile` (`internal-vault-export`, `-export-profile`), `automationJarKeyMint` and
  `automationAdminKeyMint` (`automation:jar-key-mint`, `automation:admin-key-mint`), and **opening a
  downloaded file** (Mission 24 F2, operator ruling 2026-11-18: opening a program runs it) - the downloads
  popup's `open-downloaded-file` and the downloads page's `open` action. The dialog reads `Open the
  downloaded file "<name>"?` with an **Open** button; every open asks (no grant); a refusal is
  `{ ok: false, refused: 'not-confirmed' }` and the downloads page shows `Not opened.`. With no automation
  around, an open is unchanged (the operating system's own confirmation is the only one).
- **When it applies** - either condition: (a) an **admin-identity session made a request within the last
  ten minutes** (`ADMIN_ACTIVE_WINDOW_MS`; the stamp is written when the request passes the identity check,
  before its body is read, so an admin call always finds the gate on for itself; a request refused 401
  never stamps; a client that vanished without closing stops causing confirmations ten minutes after its
  last request), or (b) script was **evaluated in the calling document** by automation
  since it loaded (the scripted mark - a script can set a timer and outlive its session, including one the
  idle sweep closes). The mark is dropped on a main-frame commit that is not in-page (a reload included) and
  when the contents is destroyed. Injected clicks and keys set no mark; a reveal they drive while the session
  is attached is caught by (a). **When neither holds, nothing changes**: no dialog in everyday use. The
  window is sound because every admin action that could lead to a secret is itself a request, and script
  a long request started is covered by (b) independently of (a). **The indicator may show the admin tier
  while the gate is off**: an admin session that is attached but silent past the window is still listed as
  a session (it is one); the gate reopens the instant it makes a request.
- **Residual (stated, not fixed)**: a value the operator reveals while no automation is active stays in
  the page until hidden; automation that attaches or wakes later can read what is still shown. The gate
  governs who can *cause* a reveal, not what is already on screen.
- **What a refusal looks like** (a spec contract): reveal `{ refused: 'not-confirmed' }`; code read
  `{ code: null, refused: 'not-confirmed' }`; cookie value `{ ok: false, error: 'jars: cookies-value - not-confirmed' }`;
  export `{ ok: false, canceled: true, refused: 'not-confirmed' }`; mint `{ key: null, refused: 'not-confirmed' }`
  (nothing is written, no `settings-changed` is broadcast). The same reply comes for 'denied', 'timeout'
  (60 s unanswered), 'busy' (one dialog per window - a second request is refused at once, never queued),
  'gone' (the page navigated, the contents was destroyed or the window closed while it was up) and a sender
  that is not the page's main frame.
- **When a confirmation is refused or cancelled without the operator answering** (so a window is never
  stranded behind a dialog the desktop did not keep modal): a request from a tab that is **not its window's
  active tab** is refused at once as `gone`, no dialog (`evaluate` does not activate a tab - call
  `activateTab` on the target first); a pending confirmation is cancelled as `gone` when its tab stops
  being in front (switch, hide, close, move); and a real mouse press or key down on the window (chrome or any
  tab) cancels it after a 400 ms grace period. Automation's own injected input does not count, so
  injected input cannot dismiss a dialog; switching or closing the tab (by anyone, automation's `activateTab` /
  `closeTab` included) does cancel it, and a cancel is always a refusal, never a confirmation, and stores no grant. The trace stays `decision=gone`; the vault page's per-item reads
  answer such a cancel with `busy: true` so the page retries.
- **One grant, scoped to an item**: once a reveal or code read of item X is confirmed, later reveals and
  code reads of X from the same document (until its next main-frame navigation) are answered without a
  dialog - the page asks per field and the code widget polls. Nothing else is remembered: not another item,
  not a cookie, not an export, not a mint.
- **A confirmed value is readable by the attached automation.** The dialog says so; that is the operator's
  informed choice. A reveal returns the whole item, every secret field at once.
- **Not gated, by design**: turning automation off and revoking a key (the operator's kill switch); the vault
  list, item save and copy (these drop that item's grants and note its title for the next dialog), access-key list, the chrome's cookie list and every chrome-class channel (none
  returns a secret); the vault fill channels (refused by Flight 1's picker context). **`internal-settings-get`
  still returns the automation key hashes to internal pages** - hashes of 256-bit keys, documented, not
  gated. An admin script can also still change `vaultAutoLockMinutes` and `automationPort` (neither yields a
  secret; both are visible in settings). **An admin script in the Settings page can press the update
  download** (`updateDownload`, `internal-update-download`): it starts one ordinary download of a fixed,
  app-built installer address into the downloads folder. No secret, key or caller-chosen address or path is
  involved, so there is no reveal-gate call (`docs/updates.md`). **It can also press Check now**
  (`updateCheckNow`, `internal-update-check-now`): at most one request per 30 seconds, revealing nothing
  `update:get-state` does not.
- **A key holder can read back a password from a page it filled** (Mission 23 finding 17c): `vaultFill` is
  login-only and never returns a password, but a key holder that fills a login form can `readDom` / `evaluate`
  that page's own field. That is the fill feature working as designed, not an internal-bridge reach.
- Trace: `GOLDFINCH_REVEAL_GATE_TRACE=1` prints one line per decision other than not-applicable
  (`[reveal-gate] channel=<c> decision=<d> reason=<admin-attached|touched>`), never a name, id or path.
  `docs/dev-testing.md` -> *Reveal gate*.

### DevTools tools (2)

Open / close the Chromium DevTools front-end on a tab via `webContents.openDevTools({mode:'detach'})`
/ `webContents.closeDevTools()` — **NO CDP from these ops** (the CDP *client* they spawn is Chromium's
own DevTools front-end). `{mode:'detach'}` opens DevTools in a **separate OS window**, preferred under
WSLg over the default docked mode (less compositor interference, more predictable). Neither op brings
the tab to the foreground.

| Tool | Input schema | Result shape |
|------|--------------|--------------|
| `openDevTools` | `{ wcId: integer }` *(required)* | JSON text `{"ok":true}` (void). Opens a detached DevTools window on the tab. |
| `closeDevTools` | `{ wcId: integer }` *(required)* | JSON text `{"ok":true}` (void). Closes DevTools, releasing the CDP client. **Idempotent** — closing when DevTools is not open is a no-op. |

> **Capability distinction.** Opening DevTools establishes a CDP client on the tab, so a **concurrent
> `readAxTree`/`scroll`** (which attach the in-process debugger) will surface a
> `{ automation: "debugger-unavailable", reason, wcId }` / attach-failed result — that is **expected**,
> not a regression. By contrast, `evaluate`/`injectScript` **keep working** under DevTools (they use
> `webContents.executeJavaScript`, not the debugger). Call `closeDevTools` to release the client so a
> subsequent `readAxTree`/`scroll` can attach again.

> **Security invariant — internal session gated by tier.** Non-admin (jar) keys are refused the internal
> `goldfinch://settings` session at the resolver, before either DevTools tool runs — same
> `!allowInternal && isInternalContents` throw as the eval tools above. The **admin tier** — the same
> high-bar, key-gated, loopback-bound tier, enableable on a packaged build — reaches the internal session
> with both `openDevTools` and `closeDevTools`, by design; opening DevTools establishes a full CDP client
> on the page, and reaching the internal session with a debugger client is a deliberate admin-only
> capability, not an accident. The **master-password secret sheet is refused for all tiers, admin
> included** — the sheet gate (DD3) is untouched by the admin relaxation. (Jar-scoped guests / admin
> chrome are allowed; DevTools on a jar's own guest is within the jar key's authority.)

### Admin chrome / app-level (3)

All three tools are **admin-only** and **app-level** — they take **no `wcId`** (no per-tab target).
A jar key calling any of the three is refused with `automation: admin-only` (the distinct admin-tier
refusal, mirroring `captureWindow`).

| Tool | Input schema | Result shape |
|------|--------------|--------------|
| `getChromeTarget` | `windowId` *(optional, integer)* | JSON text: `{ wcId, kind: "chrome", url, windowId }` — a window's chrome renderer. `windowId` omitted → the **last-focused** window; supplied → that window; unknown → `automation: no-such-window` (never a silent fall-back). Pass the returned `wcId` to the drive/observe tools to act on / read the app shell (tab strip, toolbar, menus). See *Multi-window semantics*. |
| `enumerateWindows` | *(none)* | **ADMIN ONLY.** JSON text: array of `{ windowId, chromeWcId, booted, activeTabWcId, lastFocused, sheetWcId?, sheetVisible, findWcId?, findVisible, savePromptVisible, savePromptPaused, chromePid, recoveryPaused, keyboardFocus }` — one row per open window, in window creation order. The single window-topology discovery primitive: it resolves each window's chrome and overlay wcIds **exactly** (no id-space probing), and `booted` is `enumerateTabs`'s completeness signal. `sheetWcId`/`findWcId` are **absent** when that overlay has never been created (both are lazy); `sheetVisible`/`findVisible` are separate so "instantiated but hidden" is distinguishable from "never shown". `savePromptVisible`/`savePromptPaused` (Sortie 06; ALWAYS-present booleans, `false` when the corner save prompt was never created or is torn down) are read live from that window's save-prompt manager and are the **only** observables of the prompt: there is **no `savePromptWcId`** and the prompt's content, pixels and input are unobservable at every tier (see *Save-prompt view* below); `savePromptPaused` distinguishes a timer pause from a timeout. `lastFocused` is main-side tracked — **not** an OS-focus claim. `keyboardFocus` (Sortie 11; ALWAYS present) is which of the window's views holds the keyboard (`webContents.isFocused()`): 'chrome', 'tab' (any of the window's tab guests), 'sheet', 'find', 'save-prompt', or null; it carries no wcId. This, not a view's `document.activeElement`, is the read for whether a key will land in a view: `activeElement` moves inside a document without that view holding the keyboard. `chromePid` (Mission 20 Flight 3) is the chrome renderer's OS pid, `null` once crashed and before a reload lands — signal it for chrome-recovery testing the way `enumerateTabs`' `pid` targets a guest. `recoveryPaused` (Mission 20 Flight 3) is `true` once that window's chrome recovery has given up (a 4th crash within 60s) — for that window's lifetime. Script-opened **popup windows** append extra entries of the DISTINCT shape `{ popupWcId, openerWindowId, url, title }` — discriminate on `popupWcId` presence (popup entries carry no `windowId`); see *Popup windows*. Jar keys get `automation: admin-only`. |
| `downloadsList` | *(none)* | JSON text: the app-level downloads records — an array of `{ id, url, filename, savePath, state, received, total, partition?, … }` (`partition` is the session the download ran in; absent for the browser's own session and for records saved before the field existed) (in-progress + completed history, persisted across restart). `filename` is the sanitized save name; `savePath` is the real on-disk path (`null` until known); `state` is the download lifecycle (`progressing` / `completed` / `interrupted` / …); `received`/`total` are byte counts. The internal `goldfinch://downloads` **page** that renders this model lives in the internal session and is **not** readable via the eval/observe tools — `downloadsList` is the automation-surface view of the same model. |

> **Admin-only.** Jar keys calling `getChromeTarget` receive `automation: admin-only` (mirroring
> `captureWindow`). Jar keys that attempt to drive the chrome renderer directly by supplying the
> chrome `wcId` to a wcId-first op are refused with `automation: out-of-jar` (chrome-exclusion
> guard in `resolveContentsForJar`, defense-in-depth). Only admin sessions may discover or drive
> the chrome.

> **Not an MCP op: `shields-restart-to-apply` (sortie 02).** The privacy panel's / settings page's
> **Restart now** relaunches the app so a changed third-party cookie isolation setting takes
> effect. There is deliberately **no MCP tool** for it, and it is never admitted to a jar key.
> An **admin** session can still reach it by evaluating `window.goldfinch.shieldsRestartToApply()`
> in the chrome (`getChromeTarget` + `evaluate`) — the same reach as `appQuit()`; that is accepted.
> The channel takes no arguments, refuses a non-chrome sender, and is business-gated main-side: with
> nothing pending it returns `{ ok: false, reason: 'not-pending' }` and the process is untouched. On
> pass it deletes `GOLDFINCH_AUTOMATION_DEV_MINT` from the live env (so the relaunched child does **not**
> re-mint and your standing key keeps authenticating), releases the single-instance lock, relaunches
> and quits. **After a relaunch the old MCP session is dead**: re-`initialize` against the same
> `GOLDFINCH_MCP_PORT` with the **same** key (allow up to ~30 s for the new process to listen).

### History tools (1)

`getHistory` reads recorded browsing-history visits for a jar (Mission 08 Flight 5) — a **custom,
no-`wcId` op** like `enumerateTabs`/`openTab`/`captureWindow`/`getChromeTarget`/`downloadsList`
above, but **jar-CONFINED, not admin-only**: like `enumerateTabs`/`openTab`, a jar key may call it
successfully for its own jar — contrast with `captureWindow`/`getChromeTarget`/`downloadsList`,
which are admin-only refusals for a jar key.

| Tool | Input schema | Result shape |
|------|--------------|--------------|
| `getHistory` | `{ jarId?: string, query?: string, limit?: integer, before?: integer }` *(all optional)* | JSON text: `{ jarId, visits }` — `visits` is an array of `{ id, url, title, visitedAt }` (epoch-ms), newest-first for a recent-visits listing or relevance-ordered for a search. |

**Identity semantics.**
- **Jar key** — `jarId` is **optional**: omit it to read your own jar's history. If supplied, it
  **must match** your own jar id; a foreign `jarId` is refused with `automation: out-of-jar`,
  thrown by the scope façade **before** any store read (zero rows touched on refusal).
- **Admin** — `jarId` is **required** (admin has no implicit jar, unlike a jar key) and may name
  **any** known jar. A missing/non-string `jarId` is refused with `automation: bad-args — jarId
  required`; a `jarId` that does not resolve against the jar registry is refused with
  `automation: unknown-jar` (checked via an injected `isKnownJar` accessor — an explicit refusal,
  not a silent empty result).

**`query` vs. `before` (search has no cursor).** Omit `query` for a recent-visits listing —
`before` optionally pages it backward as a cursor (an unknown/foreign `before` id yields an empty
array, fail-closed, never a cross-jar cursor probe). Supply `query` for a text search over
`url`/`title`; `before` has no meaning in search mode, so supplying **both** `query` and `before`
together is refused with `automation: bad-args — query does not page` — for either identity, so a
jar key hits this the same as admin. `limit` applies to either mode.

**Refusal codes, by identity:**
- **Jar key**: `automation: out-of-jar` (foreign `jarId`, façade-level, before any read) ·
  `automation: bad-args — query does not page` (both `query` and `before` supplied).
- **Admin**: `automation: bad-args — jarId required` (missing/non-string `jarId`) ·
  `automation: unknown-jar` (`jarId` not in the jar registry) ·
  `automation: bad-args — query does not page` (both `query` and `before` supplied).

This is a **read-only** surface — there is no history mutation tool here (clear/delete stay
operator-surface only, `goldfinch://jars`); agents get memory of a jar's history, not the ability
to erase it.

### Vault tools (5)

The five vault tools expose Goldfinch's password vault (Mission 12) over automation as a
deliberately **fill-only** surface: an agent can unlock, browse metadata, read a TOTP code,
**fill** a matching credential into a page, or **answer** a pending HTTP basic-auth challenge —
but a **password is never returned across this
boundary**. These tools are **non-engine-op**: they dispatch to a **per-session vault context**,
not the automation engine, and hold no cross-session state.

| Tool | Input schema | Result shape |
|------|--------------|--------------|
| `vaultUnlock` | `{ accessKey: string }` *(required)* | JSON text: `{ unlocked: [vaultId, …], held: [vaultId, …] }` — `unlocked` is the vaults THIS call opened; `held` is every vault this session holds after the call. A **wrong/foreign key opens nothing** and leaves existing keys untouched (`{ unlocked: [], held: ["work"] }` after an earlier good unlock; `held: []` after a lock) — a **normal** result, not an error. |
| `vaultList` | *(none)* | JSON text: array of `{ vaultId, id, title, origin, username, hasTotp }` — **metadata only** for the login items in this session's unlocked vaults. **Never** a password, TOTP secret, card data, or identity-profile data (`vault-context.js` filters every resolution to `item.type === 'login'`, the same structural exclusion that already keeps card items out — see `docs/vault.md`'s "Identity items" section). Only unlocked vaults contribute. |
| `vaultTotp` | `{ itemId: string }` *(required)* | JSON text: `{ id, code }` — the **current** TOTP code for a named unlocked item. `code` is `null` when the item is absent, not in an unlocked vault, or has no TOTP. The TOTP **secret** is never returned. |
| `vaultFill` | `{ wcId: integer, itemId: string }` *(required)* | JSON text: `{ filled: true, id, origin }` on success, or a **normal** `{ filled: false, reason }` (`"locked"` / `"no-match"` / `"origin-mismatch"` / `"ambiguous"`) when nothing was filled. `origin` is the resolved top-frame origin the fill targeted — non-secret (the client already knows the tab's URL via `enumerateTabs`), never a credential. `"ambiguous"` means the bare `itemId` matched more than one unlocked vault's item; pass `vaultId` (from `vaultList`) to disambiguate. The credential is handed to Goldfinch's internal fill effect and **never returned**. |
| `vaultAnswerAuth` | `{ wcId: integer, itemId: string, vaultId?: string }` *(`wcId`, `itemId` required)* | JSON text: `{ answered: true, id, origin }` on success, or a **normal** `{ answered: false, reason }` (`"locked"` / `"no-challenge"` / `"no-match"` / `"origin-mismatch"` / `"ambiguous"`) when nothing was answered. Answers the tab's **pending HTTP basic-auth challenge** (Goldfinch's browser-owned prompt) with the named item's credential; the credential is **never returned**. `"no-challenge"` means the tab has no pending auth prompt. |

**Cryptographic scope by session identity (DD4).** The reachable vault set is decided by the
session's key identity, not a tool argument:

- **Jar key** — `vaultUnlock`'s `accessKey` is that jar's **per-jar vault access secret**, and it
  unlocks **only that jar's vault**. A per-jar access key structurally holds no envelope for the
  global vault or sibling jars, so a jar automation session **cannot reach the global vault** in
  this flight (global logins via automation require the admin key — a dedicated global-scoped
  access-key tier is a deferred open question).
- **Admin key** — `vaultUnlock`'s `accessKey` is the vault **admin key**, in one of two formats:
  a **`GFADMIN-…`** key (256 random bits, 52 base32 characters in groups of 5; case, spaces and
  hyphens after the prefix are ignored), which the operator creates with *Create / Replace admin
  key*, or, **while one is still provisioned**, an older **X25519 admin private key (base64)**
  minted by an earlier build. Either opens the Manager Root Key and therefore **every** vault
  (including jar vaults created after the key was minted). A `GFADMIN-` key needs the symmetric
  admin slot and an older key needs the retired X25519 pair; the wrong kind for the profile is a
  normal `{ unlocked: [] }`. The session is tied to the lock that opened it: *Replace*, *Remove*
  and a compromise rotation drop its vault keys on its next vault operation, as does any state
  main cannot confirm. A new profile has no admin key until one is created, and an older Goldfinch
  build cannot use a `GFADMIN-` key (it ignores the slot). Handing the admin key over a tool
  argument is the intended admin-automation unlock; the Automation page recommends against
  embedding it in config.

**`vaultFill` wire policy (fill-only).** `vaultFill` resolves the login item by id from an unlocked
reachable vault, then enforces **two** gates before filling:

1. **Jar membership** — the target `wcId` must belong to this session's reachable jar (a jar session
   naming a **foreign/sibling** tab is refused with `automation: out-of-jar`, the same
   session-object-identity check the drive/observe tools use). Admin may target any tab.
2. **Top-frame origin match** — the resolved tab's origin must match the item's stored origin; a
   mismatch is a **normal** `{ filled: false, reason: "origin-mismatch" }`, and the credential is
   **not** filled.

Only then is `{ wcId, credential }` handed to Goldfinch's internal fill effect. The credential
(username/password) **never crosses back to the client** — the result carries only `{ filled, id }`.
"Locked" (nothing unlocked) and "no-match" (no such item) are likewise **normal results**, not
errors.

**`vaultAnswerAuth` wire policy (basic-auth answering, M14 F1).** The same fill-only discipline
pointed at Goldfinch's **browser-owned HTTP basic-auth prompt** instead of a page form. It resolves
the login item by id (optionally disambiguated by `vaultId` when the same item id exists in more
than one unlocked vault — `"ambiguous"` refuses rather than guessing), enforces the **same
jar-membership gate** as `vaultFill` (a jar session naming a foreign/sibling tab is refused with
`automation: out-of-jar`; admin may target any tab), then matches the item's stored origin against
the **challenge URL's origin** — the URL that triggered the auth prompt, not the page currently
rendered. On success the challenge's native callback is resolved inside Goldfinch — a visible
credential sheet for that challenge closes without re-presenting — and the result carries only
`{ answered: true, id, origin }`; the credential **never crosses back to the client**.
`"no-challenge"` (the tab has no pending auth prompt), `"locked"`, `"no-match"`,
`"origin-mismatch"`, and `"ambiguous"` are all **normal results**, not errors.
**Client-certificate choosers are human-only** — a certificate challenge is never visible to,
or answerable by, this tool.

**Session lifecycle + zeroization.** A session's vault keys live in memory as Buffers and are
`.fill(0)`-**zeroized on transport teardown** (a graceful `DELETE` or a dropped SSE stream) — a
fresh session must `vaultUnlock` again. A **per-session idle timer** (duration from the
`vaultAutoLockMinutes` setting, reset on each vault op) zeroizes the session as a belt-and-suspenders
backstop for a client that drops without signalling. The coupling with the operator's own vault
lock is **one-way**: automation unlock/teardown never changes the human lock state or resets the
operator's idle timer, but the operator's lock (Lock now from any surface, idle auto-lock, quit)
**zeroizes every live session's vault keys** (main's store `onLock` teardown →
`mcpServer.zeroizeAllVaultSessions()`) while the sessions themselves stay open — transports,
identities and the audit list are untouched, and the agent keeps driving tabs. A lock ends
*current* access, not the grant: an agent holding the access key can `vaultUnlock` again, so the
durable cut-off is revoking or rotating the access key. While the operator's vault is locked and
some session holds keys, the toolbar vault indicator shows an accent badge ("Vault locked —
automation has vault access") and its right-click menu offers an "Automation has vault access" note, **Unlock now**, and **End automation access** (the same global lock); the button's tooltip carries the same wording.
Sessions use JSON responses with no SSE stream, so teardown means a graceful `DELETE`.

**Audit.** All five vault tools flow through the standard activity audit (below). The recorded
`detail` carries the **item id** for `vaultFill` / `vaultTotp`, the **item id + resolved origin**
for `vaultAnswerAuth`, and **nothing** for `vaultUnlock` /
`vaultList` — **never** the `accessKey` (per-jar secret or admin key), a password, a TOTP
secret, or a vault key.

## Result and refusal semantics

The server returns three content shapes, and distinguishes *operational* outcomes (normal results)
from *genuine errors*:

- **Image content** — `captureScreenshot` and `captureWindow` return a single image block
  (`{ type: "image", data: <base64 PNG>, mimeType: "image/png" }`). The base64 is passed through
  verbatim — never JSON-wrapped.
- **JSON text** — every other tool returns one text block whose `text` is JSON. Void ops
  (`navigate`, `goBack`, `goForward`, `reload`, `click`, `typeText`, `scroll`, `pressKey`,
  `dragPointer`, `stopFindInPage`, `injectScript`)
  serialize to the single consistent shape `{"ok":true}` — `injectScript`'s is by *contract*
  (its underlying return is discarded regardless of what the injected script evaluates to; see
  below). Ops with a real return value
  (`enumerateTabs`, `openTab`, `closeTab`, `activateTab`, `getZoom`, `setZoom`, `printToPDF`,
  `findInPage`,
  `readDom`, `readAxTree`) serialize their
  actual value (array / number / boolean / `null` / object / string — `getZoom`/`setZoom` return
  `{factor}`, `printToPDF` returns a base64 string, `findInPage` returns `{activeMatchOrdinal, matches}`).
- **`evaluate` belongs to neither list above, and that is the source of a real gotcha.** Its
  result is whatever the expression actually evaluates to — a JSON-serializable value serializes
  to its own JSON text (`evaluate(wcId, "1+1")` → `2`), exactly like the real-return-value ops.
  But `serialize()` (`src/main/automation/mcp-tools.js`) has exactly one collapsing rule —
  `value === undefined` → `{"ok":true}` — and that rule cannot tell "the expression legitimately
  produced no value" from "this was a void op". An ordinary mutation expression
  (`document.documentElement.setAttribute(...)`, `console.log(...)`, most statements with no
  explicit `return`/trailing expression) evaluates to `undefined` and therefore comes back as
  `{"ok":true}` — **indistinguishable from a void op's success, and from a no-op**. The mutation
  still happened; the response shape alone cannot confirm it. If a caller needs the response
  itself to confirm the expression ran, make the expression return an explicit value (e.g. end it
  with a sentinel like `; true`, or the value just written) rather than relying on `{"ok":true}`
  to mean anything beyond "no throw, no non-serializable value". Contrast `injectScript`, listed
  above: it *always* returns `{"ok":true}` **by contract** (its return is discarded regardless of
  what the injected script evaluates to), so its `{"ok":true}` carries no such ambiguity. The two
  tools sit adjacent in the tool list and are described similarly — don't read one's guarantee
  onto the other. (This exact confusion cost squawk 0088: a genuinely-successful `evaluate` call
  whose expression happened to evaluate to `undefined` was read as a broken op.)
- **Refusal-as-normal-result** — two outcomes are **normal results the agent should read and react
  to**, *not* errors:
  - `openTab` returning `null` (URL rejected renderer-side, or no handle within the timeout).
  - `readAxTree` returning `{ automation: "debugger-unavailable", reason, wcId }` when the debugger
    is busy (DevTools open, or another client attached). React by retrying or closing DevTools —
    do not treat it as a failure.
- **`isError` results** — only a **genuine throw** in the engine (an unknown tool, a bad/dead/
  internal `wcId`, a window-closed null-deref, a post-attach CDP failure) produces a result with
  `isError: true`; its text carries the `automation: …` error message. Consumers should branch on
  `isError` and surface the message, while treating the two refusals above as ordinary data.

  Two named refusals landed in **M09 F7** (both `isError`):
  - **`automation: activate-refused — …`** (DD6) — `activateTab` on a tab the registry says a
    window owns, whose chrome could not activate it (a registry/renderer desync). Distinct from
    the plain `false` returned for a wcId that is **not a registry-owned tab** (an overlay probed
    by id), which stays a normal boolean result. Pre-F7 the desync case *also* returned a `false`
    that every caller discarded — so a cross-window act proceeded against an unraised background
    guest and reported success. It is now loud.
  - **`automation: capture-timeout — {target} did not settle within {ms}ms (the view may be
    detached)`** (DD7) — a `capturePage()` that did not settle within the 3000ms bound, on
    `captureScreenshot` or on `captureWindow`'s chrome/guest capture. A **detached-but-live** view
    passes every liveness guard and its `capturePage()` never settles, which pre-F7 wedged the
    request forever with no server-side recovery. The refusal **names its target** (`chrome`,
    `active guest`, `wcId 42`, …) so a composite capture says which layer hung. Note
    `captureWindow`'s *overlay* layers (find bar, menu sheet) do **not** hard-refuse on timeout —
    that layer is dropped and logged, so a slow menu cannot fail an otherwise-good window capture.
    A merely-slow capture can trip the bound; the refusal is the signal to retry.

  Squawk 0155 added a third, on `captureWindow`'s Wayland composite path:
  - **`automation: capture-failed — {step}: {reason}`** — the chrome capture (`chrome`), the
    active guest's capture (`active guest`), or the canvas composite (`composite`) failed for a
    reason other than a timeout (e.g. `active guest: UnknownVizError`). Previously these were
    swallowed into the generic `automation: chrome window unavailable`, which now means only that
    there is no window record or its chrome is destroyed. The active guest's capture is retried
    **once** after 250ms before this refusal (a freshly opened tab rejects until its first frame,
    ~100–200ms after `openTab`). A guest hidden behind a chrome takeover panel (load failure, TLS
    interstitial, crash) is not layered at all, so the capture shows that panel, as the screen does.

## Accessibility-tree caveat (stale handles)

`readAxTree` returns raw `AXNode`s whose `backendNodeId` and `frameId` are **CDP-session-scoped**
and **stale-on-detach**: they are informational identifiers within the read that produced them,
**not** durable, live element references. The engine detaches the debugger after each read, so a
handle from one `readAxTree` call must not be reused later.

There is **no action-by-handle in this flight** — you cannot pass a `backendNodeId` to `click` or
any other tool. Address elements by **coordinates** (`click`/`scroll`) or by reading the DOM
(`readDom`) instead. Likewise, `readAxTree`'s engine-level `depth`/`properties` options are an
unimplemented stub and are deliberately **not** exposed in the tool's input schema (the tool takes
`wcId` only) — do not pass them.

## Activity audit + the `automation-activity-changed` broadcast (Flight-5 contract)

The server keeps an **in-memory audit log** of automation activity and fans changes out to the
Goldfinch chrome over the internal IPC channel **`automation-activity-changed`**. This is the
**data half of SC10** (Flight 4): there is **no operator-facing UI this flight** — Flight 5 renders
the live indicator + log viewer against this contract. The shape below is the deliverable.

**What is tracked.** Two views, captured per *snapshot*:

- **`sessions`** — the currently-active automation sessions (one per connected MCP client), each:
  ```js
  { sessionId, identity, kind: "admin" | "jar", jarId, since }
  ```
  `kind` distinguishes the **admin** tier from a **jar** identity; a jar session **names** its jar
  in `jarId` (admin's `jarId` is `null`). `since` is epoch-ms (the session-open time). Tracking
  follows the **transport lifecycle**: a session appears on `initialize` and is removed when its
  transport closes. A properly-terminated session (a `DELETE`) clears as before; **ungraceful client
  disconnects are now detected too** — a dropped standalone GET SSE stream tears the session down, so
  the indicator / viewer don't keep showing a stale "connected" session after a client crashes or
  goes away without a `DELETE`.
- **`log`** — a **bounded ring** (capacity **500**) of recent tool invocations, **newest-last**
  (natural append order), each:
  ```js
  { ts, sessionId, identity, op, targetWcId, outcome: "ok" | "error", errorCode, detail }
  ```
  `ts` is epoch-ms; `op` is the tool name; `targetWcId` is the call's `wcId` argument or `null`
  (no-wcId ops: `enumerateTabs`, `openTab`, `captureWindow`); `outcome` is `"ok"` unless the call
  returned an `isError` result; `errorCode` carries the discriminated refusal code parsed from the
  `automation: <code> — …` message (e.g. `out-of-jar`, `admin-only`, `internal-session`,
  `bad-handle`) — or `"error"` for a bare/unexpected throw, and `null` on success. `detail` is a
  short per-op context string for operator auditability — e.g. `url=https://host/path` (query
  string and fragment stripped — squawk 0023) for `navigate`/`openTab`, `(x,y)` for
  `click`/`scroll`, `(fx,fy)->(tx,ty)` for `dragPointer`, `key=Enter` for
  `pressKey` (chords append the
  modifiers, e.g. `key=M+control`), `text(N chars)` for
  `typeText` (**length only — content is never logged**); `jar=<id> q=<length> limit=<n>` for `getHistory` (**query length only, never the text**; `before=<n>` when a cursor is given; each part only when present); `null` for ops where `targetWcId`
  already names the tab sufficiently (`enumerateTabs`, `captureWindow`, `getChromeTarget`,
  `readDom`, etc.). **Clipping (leg `automation-bounds`):** `op`, `errorCode` and `detail` are each
  clipped inside the log's `record()` to **256 code points** (never splitting a surrogate pair; an
  ellipsis marks the cut) and non-strings are coerced, so a key holder cannot park large strings in the
  ring. `sessionId` and `identity` are stored exactly as `noteSessionOpen` recorded them (the page joins on
  them).

**Snapshot shape** (the broadcast payload **and** the on-demand read):

```js
{
  sessions: [ { sessionId, identity, kind, jarId, since }, … ],
  log:      [ { ts, sessionId, identity, op, targetWcId, outcome, errorCode, detail }, … ]  // newest-last
}
```

**Broadcast cadence.** The channel fires the **full snapshot per mutation** — once per recorded
tool call and once per session open/close. For one local consumer this is fine; Flight 5 may
debounce/coalesce if desired (not required here). A session **close** fires exactly one update with
that session removed.

**On-demand read.** Beyond the broadcast, the server object exposes `getActivity()` → the current
snapshot, so Flight 5 / a future IPC query can read state without waiting for an event.

**Semantics to keep in mind for the indicator:**

- The **ring is a live tail, not an archive** — once 500 entries accumulate, the oldest are silently
  evicted. Do not assume full history; this is in-memory only and **does not survive a restart** (no
  disk persistence this flight — reversible later if history-across-restarts is wanted).
- `sessions` tracks **transport liveness, not auth-liveness**. A session whose key is **revoked
  mid-flight stays listed as active until its next request 401s and its transport closes** — the
  revoke *is* enforced at the gate (the next request is rejected), but the indicator lags to the
  transport close. Expect a brief, bounded lag rather than instant disappearance on revoke. Note this
  is distinct from a *client* going away: an ungraceful disconnect (a dropped standalone GET SSE
  stream) now closes the transport directly, so a crashed or vanished client no longer lingers as a
  stale "connected" session.

## Example client

`scripts/mcp-example-client.mjs` is a runnable, SDK-only example: it connects over loopback
Streamable HTTP, lists the tools, opens a tab, then navigates / screenshots / reads the DOM against
it. Run it against a live dev server:

```bash
npm run dev:automation                      # terminal 1: start the app + server (dev)
GOLDFINCH_MCP_KEY=<key> node scripts/mcp-example-client.mjs  # terminal 2: drive it
```

**`GOLDFINCH_MCP_KEY` is required.** The example client reads the per-jar key from this env var and
attaches `Authorization: Bearer <key>` to every request. Without it the server returns `401`.
In a dev run, obtain the key via `GOLDFINCH_AUTOMATION_DEV_MINT` (see the
[`AUTOMATION_DEV_MINT` mechanism](#dogfooding--dev-key-acquisition-the-automation_dev_mint-mechanism));
in a production run, mint the key in the Automation page's Keys section (see *Production getting-started* above).

It honors the same endpoint overrides as documented above (`GOLDFINCH_MCP_PORT`, or
`GOLDFINCH_MCP_URL` for a full-URL escape hatch). It is **attach-don't-launch** — it does not start
the app.

## `.mcp.json` registration

The repo's `.mcp.json` does **not** ship a standing `goldfinch` entry. The surface is
**off-by-default** (see the Automation page toggle below): in a normal session there is no server to
reach, so a standing entry would produce perpetual failed connection attempts on every Claude Code
start. Instead, a consumer who opts in adds the entry themselves at their configured port:

```json
"goldfinch": { "type": "http", "url": "http://127.0.0.1:49707/mcp" }
```

Substitute your configured port (the Automation page shows the live address — copy it from there). The
entry is **inert until the automation surface is enabled and the app is running** — a connection
failure means the server isn't up, not that the config is wrong. (The repo's `.mcp.json` ships an
empty `mcpServers` map — it registers no servers, including no `goldfinch` entry.)


# CLAUDE.md reference: MCP automation rules (carried over)

> Carried over verbatim from CLAUDE.md (Mission 27 Flight 2 leg 03). CLAUDE.md keeps the rules and the pin names; this is the full text.

## MCP automation (`src/main/automation/`)

`engine.js` is the single entry point; op modules (`tabs.js`, `nav.js`, `input.js`, `observe.js`, `resolve.js`) hold logic; Electron-free with `deps()` rebuilt per call; `wcId` is the canonical handle (key state on it, never a `wc`).

- **Foreground-to-act + re-resolve, with a read/act ASYMMETRY.** Ops needing RENDERED OUTPUT (`actOn`/`actOnPaced`/`scroll`, `captureScreenshot`, `readAxTree`, `printToPDF`, `findInPage`) run resolve → activate → **re-resolve** → act. **`readDom` and `evaluate` do NOT activate** (a read must not steal the operator's foreground). Pinned in `automation-observe.test.js`; don't harmonize.
- **Injected input is automation's, not the operator's** (Mission 23 Flight 2 `automation-input`, DD4). Every `sendInputEvent` in `src/main/**` sits inside `input.js`'s `withInjection` (source-scan pinned, `injected-input-invariant.test.js`), which — after the resolve/activate/re-resolve, immediately before the first event — raises per-tab counts in the ONE `injected-input.js` store (built in `main.js`, threaded at BOTH production `createEngine` sites like `markScripted`, grep-pinned) and releases them in a `finally`, across every paced step. Two counts: **all tiers** (the vault click witness ignores input while it is up — automation can never raise the picker) and **jar tier** (`deps.jarTier === true`, an explicit engine option set ONLY at `mcp-server.js`'s `getEngine({ jarTier: identity !== 'admin' })` — not `allowInternal`; the dev chrome channel's engine and the admin session's are non-jar): while it is up the guest `before-input-event` handler (one handler, tabs and popups) returns before EVERY shortcut branch without `preventDefault`, so a jar key cannot run the browser's own shortcuts (new tab, close, DevTools, print, find, zoom, F6 hops) and the key still reaches the page. A jar-tier KEY injection also has the target `setIgnoreMenuShortcuts(true)` held 500 ms past the last release, because Electron's default application menu binds chords that never reach the guest handler (measured: Ctrl+Q quits the app). Measured on Electron 45.3.2: both listeners run synchronously inside `sendInputEvent` (worst lag 0.33 ms), so the 50 ms trailing allowance is a margin, and it is also how long the operator's own click (jar key: shortcut) in that tab is ignored after automation stops. A jar and an admin injection overlapping in one tab suppress shortcuts for both (accepted). Unchanged: the preload-sent tab-boundary hop, the capture-gesture path (page-side trusted events, so injected typing still yields a save offer), the admin tier's `pressKey`.
- `executeJavaScript` is the main→guest read path (not CDP). **CDP lives only in `cdp.js`, limited to `readAxTree` + `scroll`** (shared per-wcId lock, `debugger-unavailable` refusal, detach in `finally`); route any new debugger need through it. `sendInputEvent` mouseWheel does NOT scroll `WebContentsView` guests.
- **Sheet (menuType × op) gate.** `resolveContents` admits the sheet iff its CURRENT menuType is in `AUTOMATABLE_MENU_TYPES` (`resolve.js`: `bookmarks-overflow`, `bookmark-edit`, `site-info`, `cert-viewer`) AND the op opted in with `allowSheet` (exactly `readDom`, `readAxTree`, `captureScreenshot`). Allowlist on both halves, never a denylist; everything else — including a null menu — is refused at every tier including admin. `sheetMenuFor(wc)` is a live reader threaded into deps at BOTH `createEngine` sites (grep-pinned; fail-closed). Admitted ops snapshot `{menuType, token}` after the first resolve and re-check after async work; `captureWindow`'s sheet layer uses the same predicate. Jar keys are refused by `out-of-jar`, not this guard.
- **Standing unobservable-surfaces list** (check before writing an AC against a surface):
  - **Menu-overlay sheet — READABLE BUT NOT SCRIPTABLE since M15 F3.** Under the four allowlisted menuTypes admin may `readDom`/`readAxTree`/`captureScreenshot`; under every other menuType (kebab, pickers, page/tab context, suggestions, `input-dialog`, `cert-override`, all `vault-*`/`auth-*`) it is fully unobservable. `evaluate`/`injectScript` are refused on it UNCONDITIONALLY, so axe auditing of sheet states is out of reach (the a11y audit skips them).
  - **Toast layer — wholly unobservable** at every tier.
  - **Cross-site OOPIF input — undeliverable.** MCP `click`/`pressKey` (`sendInputEvent`) land on the top document, never inside a cross-site out-of-process iframe, so no user activation is possible there (`requestStorageAccess`, in-frame popups/fullscreen). `scroll` DOES reach the PDF-viewer OOPIF.
  - **Downloads popup sheet — unobservable** (secret-sheet gate; not in `AUTOMATABLE_MENU_TYPES`).
  - **Save-prompt view (corner save prompt, Sortie 06) — presence via census only; content and input unobservable at EVERY tier.** `enumerateWindows()` exposes `savePromptVisible`/`savePromptPaused` (always-present booleans) and deliberately NO wcId (the always-present `keyboardFocus` reports `'save-prompt'` when that view holds the keyboard — `webContents.isFocused()`, not a document's `activeElement` — still no wcId); `resolveContents` refuses its webContents (`automation: save-prompt`) before every other check and `captureWindow` never composites it. MCP `click`/`typeText` reach the GUEST under it, never the prompt. Its pixels, F6/Esc/✕/Not now, hover/focus pause and the locked flow are `[by-eye]`/HAT.
  - **Wayland popup/native-window appearance and placement — by-eye only** (`captureWindow` composites only the browser window).
  - **Spec-authoring rule**: a behavior-spec step whose ACTION targets any surface above is pre-marked `[by-eye]`/HAT or redesigned at authoring time; a step that passes through one of these limits is a false pass. (Evidence: sortie 02.)
- **`runSerialized`** (`automation/toggle.js`): shared mutex over one `inFlight` chain, rejection-tolerant; prefer it over a bare `await prior` (wedges on rejection).
- **Apparatus facts**: `evaluate` takes `expression` — a wrong key evaluates `undefined` and returns `{ok:true}` silently. The `reload` tool refuses internal tabs (`reload — internal-session excluded`, even for admin); use `location.reload()` via `evaluate`.

## MCP transport (`@modelcontextprotocol/sdk`)

The sanctioned first runtime dependency — pinned to an EXACT version, imported ONLY in `mcp-server.js` + the `main.js` mount; engine/op modules stay SDK-free. `http.createServer` on **`127.0.0.1` only**, stateful sessions. **The Origin/Host guard (`origin-guard.js`) runs FIRST**: loopback alone isn't enough because this browser renders hostile pages (DNS rebinding); denied requests get 403 and never reach the SDK. `openTab`-`null` and `debugger-unavailable` are normal results, not `isError`; an `undefined` `evaluate` return is indistinguishable from a void op at the wire. `dragPointer` paces events a macrotask apart (tab drags are native DnD and can't be synthesized). **Session bounds (leg `automation-bounds`)**: 8 sessions per key (`MAX_SESSIONS_PER_IDENTITY`; admin too), global 64 → 429. An `initialize` past a key's cap closes one of THAT key's own sessions through the existing `onclose` (no stream first → none in flight → lowest `lastSeen`); the evicted id then gets the pre-existing 404, and the SDK client does NOT re-initialise after a 404, which is why there is no idle timeout. Audit `op`/`errorCode`/`detail` clip to 256 code points inside `record()`. The repo `.mcp.json` ships empty. Reference: `docs/mcp-automation.md`.


- **Standing unobservable-surfaces list, addition:** **OS keyboard focus after a native view hide/show, under real input** is unobservable to automation (injected input is not the operator's, and `document.activeElement` is not OS focus). A spec step that depends on it is pre-marked `[by-eye]`/HAT, under the same spec-authoring rule. (Evidence: sortie 11/12.)
