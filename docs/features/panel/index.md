---
title: Hub panel
description: The authenticated hub dashboard, owner setup, and the Overview.
sidebar_position: 1
---

# Hub panel

## Summary

The hub panel is the authenticated control surface served by its own optional panel service process. Hub-server owns state and control and exposes a private, token-authenticated loopback API host; the public panel process serves static assets, health, and a browser-session gateway for `/v1` that checks its cookie session and forwards to the private host. It uses the Clara Lab workbench layout when served directly; inside Clara Web and Desktop, the app header takes the title bar's place. It shows live state, transports, clients, devices, adapters, host services and interfaces, registry packages, threads, push, configuration, storage, and traffic without exposing secrets. Every paired harness is a peer; a request naming neither a thread nor a Project must name its harness.

It is also the setup surface for the owner account, browser pairing, adapters, and registry sources, serving only a local setup screen until the owner exists. The UI is `@clara/panel`, so `/hub` mounts the same views over the paired E2EE connection. Every view calls hub `/v1` APIs directly through `@clara/api-client`: the bundled `/hub` sends the stored panel token as `x-clara-panel-session`, and the served gateway translates its `HttpOnly` cookie to that session. There is no panel business handler or tunnel. The panel never spawns processes: services, interfaces, runner actions, installs, harness controls, SSH links, and every control-plane action go through hub APIs. The served page stays first-run and emergency. When the panel service is off or unavailable, the served page and gateway are unavailable; the bundled `/hub` keeps working while the hub is up.

## User flow

1. Start the hub-server with `clara start`, enable and start the optional panel with `clara services panel start`, then open the URL it prints, which is `http://127.0.0.1:8790/` by default. `clara services panel --open` opens a panel that is already being served. See [hub-service.md](../hub-service.md).
2. On first run, **Create the hub owner account** asks for a username, password,
   and confirmation. The route is local-only, and no transport, pairing, probe,
   push, or orchestration starts until the account exists. A headless install can
   run `clara-server setup --username <name> --password-stdin`, or set
   `CLARA_ADMIN_USERNAME` with `CLARA_ADMIN_PASSWORD` or its `_FILE` variant. A
   host-supplied `CLARA_ADMIN_SETUP_TOKEN` adds token mode.
3. A dismissible **Setup** modal derives progress from the live snapshot: choose
   **Local only** or **Remote via relay**, then pair a harness and a client. The harness step lists harnesses found on the hub machine first and keeps other targets in **Advanced**. Resume
   from **Settings → Setup**; it never reopens automatically after completion.
4. Sign in with the owner account. **Keep me signed in** is on by default. After
   a host reset, the sign-in screen accepts the one-time reset token and a new
   password.
5. **Logs** sits after **Network**. Its rail badge shows a bell and count while
   notifications exist, covering failed refreshes, connections off, outdated
   adapters, unreachable harnesses, unhealthy transports, and bad storage. Red
   means error; each row opens its fix; the recent events card sits beside it.
6. **Overview** leads with seven health tiles — Hub, Local, Relay, Harness,
   Push, Orchestration, and Storage — then Active clients and Active adapters
   previews and five recent events. Badges mark only exceptions and a
   card's live status. Preview cards put **View all** bottom right
   and connection cards put **Pair** top right; tiles open their view. **Go
   offline** sits at the far right of the served panel, **Sign out** inside Clara.
7. The rail holds **Home**, **Devices**, **Clients** | **Network**, **Logs** | **Plugins**, **Store**, **Interfaces**, **Threads**, with **Settings** in the footer; a separator follows **Clients** and **Logs**. **Devices** lives at `#devices`; the old `#harness` and `#hosts` links both open it. **Plugins** sits before **Store**, and **Interfaces** sits near **Store** in the workspace group. Views are hash links and keep scroll. Every card is always expanded: headers are not clickable and there is no caret; only advanced options and logs collapse. **Show sensitive data** in Settings is on by default and, when turned off, masks ids, fingerprints, paths, endpoints, and connection ids; the browser remembers the choice in `localStorage`; **Sign out** sits on the title bar and **Refresh** first in the status bar. In Clara, **Hub** shows the same views at `/hub` with the app header replacing the title bar, disabling tunnel-cutting controls, and polling every five seconds; **Fix** opens `/hub#notifications` (now **Logs**).
8. Open **Plugins** to manage **Orchestration** (with **Engine routing** embedded inside it and shown only while orchestration is effective), and **Retained thread history**; every control calls the hub `/v1` API directly through `@clara/api-client`. **Network** keeps the local transport, relay, push, client sync, traffic, and storage cards plus the **Services** card for hub, engine, Lab, panel, web, and voice status, start/stop/restart, open links, and a bounded log tail. **Devices** holds **Pair harness**, and one **Devices** card per host, the hub machine included, with its reverse-forward controls, a mini card per adapter, and a **Runner** card whose modal holds engine state, workspaces, consumers, and logs; **Interfaces** manages desktop and terminal interfaces on the hub machine with provenance, paths, install or upgrade/uninstall by state, collapsed install options, and exact CLI hints when the host action is unavailable.
9. Open **Store** to manage registry sources and read the verified catalog: one winning row per coordinate across core, interfaces, adapters, themes, and plugins, with filters, search, versions, and update badges. Adapters install from **Devices**.

## Core business rules

1. **Authenticated, optional, and loopback by default.** The panel is a separate service process with its own PID, public listener `127.0.0.1:8790`, and private loopback hub API host at `127.0.0.1:8792` (`CLARA_PANEL_BACKEND_PORT`); the public process serves static assets, health, and a browser-session gateway for `/v1`, and every API request except health, the panel-auth setup flow, and assets needs a valid `clara_panel_login` cookie session. `CLARA_PANEL_BIND_HOST` and `CLARA_PANEL_ALLOW_REMOTE` are exposure controls, but the `Host`/`Origin` guard still expects loopback: remote access uses an SSH tunnel, never the relay or Pages. When the panel service is off, the served page is unavailable; when the private backend is unreachable, the gateway returns `503 panel_unavailable` and the panel error helpers say the panel is turned off or unavailable.
2. **First run blocks the hub.** With no owner account, only `/health` and
   panel-auth status, login, and setup are allowed; other hub API calls and the
   served gateway's `/v1` requests return `503 setup_required`, and transports
   and pairing stay stopped. The password is scrypt-hashed; only host-side
   `clara-server admin reset` can recover it, with a one-time token that revokes
   panel logins. Panel login token hashes last 30 minutes idle and 12 hours absolute, or
   30 days and 90 days when remembered.
3. **Secrets stay out of the snapshot.** The status snapshot is an allowlist and
   omits panel auth and log events; log events are redacted. Device keys,
   one-time codes, adapter credentials, the relay token, push endpoints,
   sync values, and file contents are never returned; a pairing code appears only
   in the response that creates it. Those secrets are encrypted at rest with a
   key outside SQLite. Peek masks the rendered panel only, never the JSON.
4. **Settings are durable, presentation is local.** Feature choices, the stopped
   flag, monitoring, orchestration, sync, users, and harness connections live in
   SQLite. Web URL and relay target live in `server.json`,
   the VAPID contact in `vapid.json`, and the relay token in encrypted
   `relay-credentials.json`; registry sources live in `~/.config/clara/config.json`
   with the CLI. Appearance and peek are browser-local. A panel failure never stops the hub.
5. **Guided setup is derived, and hosts differ.** Completion comes from a local
   path or online relay, one paired harness, and one non-revoked device; path,
   dismissal, completion, and guide-seen live in `localStorage`. `/hub` hides the
   title bar, hides **Go offline** through its host capabilities (showing **Sign
   out**), and hides its carrying transport switch and relay target edits; every
   view calls hub APIs over the paired E2EE connection, adding no port or proxy.

## Read when

| Document                                      | Read when…                                                 |
| --------------------------------------------- | ---------------------------------------------------------- |
| [controls.md](controls.md)                    | You need feature switches, offline, sync, or orchestration |
| [access.md](access.md)                        | You need clients, devices, pairing, or adapters            |
| [store.md](store.md)                          | You need registry sources or the verified package catalog  |
| [network.md](network.md)                      | You need the listener, relay, push, sync, traffic, storage |
| [connection.md](../connection.md)             | You are connecting a client to a hub                       |
| [harness-adapters.md](../harness-adapters.md) | You are working on adapter pairing or transport            |

## Edge cases

- **No owner account** — only setup is served, the hub API and served gateway
  return `503 setup_required` for non-setup calls, and transports and pairing
  stay stopped. The hub exits if the panel is disabled and no environment owner
  is configured.
- **Remote setup** — the `Host`/`Origin` guard rejects it. Use an SSH tunnel,
  configure `CLARA_ADMIN_PASSWORD` before startup, or use a setup token.
- **Lost superadmin password** — the reset token link appears on sign-in until
  the token is used or expires; there is no HTTP reset route. A wrong or expired
  setup token returns a generic error and keeps the form.
- **Panel login expires or is revoked** — the next poll returns `401`, sign-in
  replaces the dashboard, and no stale data is shown.
- **Panel off, not built, or its port is busy** — when the service is disabled or unavailable, the served panel page and gateway are unavailable while the hub keeps running; bundled `/hub` keeps using the hub API directly. A missing build asks for `pnpm build`; a busy public port falls back to an ephemeral one.
- **Storage cleared or `/hub` disconnected** — clearing local storage can reopen
  the setup modal but keeps pairings. Without a connection, `/hub` sends the
  client to the connect screen; it has no loopback fallback.

## Out of scope

- Non-superadmin panel users and roles
- Serving the panel page through the relay or Pages
- Editing `server.json` fields beyond the Web URL, relay target, and room
- A hub-wide default harness or per-device relay targets

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Public panel listener `127.0.0.1:8790` (`CLARA_PANEL_PORT`, `CLARA_PANEL_BIND_HOST`,
  `CLARA_PANEL_ALLOW_REMOTE=1`) serves static assets, health, and the `/v1` browser-session
  gateway; the private loopback hub API host answers only `/health` and launch-token `/v1`
  forwards on `127.0.0.1:8792` (`CLARA_PANEL_BACKEND_PORT`), with no panel API routes.
- Hub panel auth lives at `GET /v1/panel-auth/status`, `POST, DELETE /v1/panel-auth/login`,
  `POST /v1/panel-auth/setup`, and `POST /v1/panel-auth/password`; sessions travel as
  `x-clara-panel-session`, and login/setup/password return `{ user, token, maxAgeSeconds, remember }`.
  The gateway checks/sets/clears the `clara_panel_login` HttpOnly cookie, translates it to the hub session, forwards to the private host, and strips raw tokens/max age.
- Status/logs are `GET /v1/status` and `GET /v1/logs`; the focused client snapshot is `GET /v1/clients`; browser pairing and devices use `/v1/devices*` and `/v1/devices/pairings*`; adapter pairing offers use `/v1/harness/pairings*`; adapter install uses `/v1/install*`; harness controls use `/v1/harnesses/:id/*`; SSH links use `/v1/ssh-links*`; orchestration uses `GET|PUT /v1/orchestration`; host controls use `/v1/services*`, `/v1/interfaces*`, and `/v1/runners*`; routing uses `GET|PUT /v1/routing` and `GET /v1/routing/catalog?adapterId=...`; Store uses `/v1/registry-sources` and `/v1/registry/catalog?refresh=true`; controls use `/v1/controls`, `/v1/features/:feature`, `/v1/agent/stopped`, `/v1/monitoring`, and `/v1/sync`; config, relay, and push use `/v1/config`, `/v1/relay*` (Cloudflare routes only in an enabled build), and `/v1/push/storage/*`; retained history uses `GET|PATCH /v1/history/settings` and `DELETE /v1/history(/threads/:threadID)`; the read-only Threads view uses `GET /v1/threads/monitor`. The retired `/v1/hub-panel` tunnel and every `/panel/api/v1/*` route return `404`; public `/panel` paths also return `404`.
- Guarded mutations send `x-clara-panel: 1`; bodies cap at 8 KB, reject unknown
  fields, and send no CORS. Panel error helpers (`isPanelUnauthorized`,
  `isPanelUnavailable`, `panelErrorMessage`, `PANEL_UNAVAILABLE_MESSAGE`) remain
  in `packages/panel/src/lib/panel-errors.ts` and read `ClaraApiError`.
- Bundled panel `/hub` renders `packages/panel`; every view calls hub `/v1/*` over E2EE via
  `@clara/api-client` with the stored panel token as `x-clara-panel-session`, with no panel service dependency or tunnel. Host actions run only on the hub host through allowlisted `clara` CLI commands; the panel never spawns processes. The panel process serves the assets and gateway; hub-server registers the private host handoff.
- Old links still work: `#notifications` and `#activity` open **Logs**, `#traffic` opens **Network**, and `#harness` or `#hosts` opens **Devices** (`#devices`).
- Related: [controls.md](controls.md), [access.md](access.md), [store.md](store.md), [network.md](network.md), [hub-service.md](../hub-service.md), [capabilities.md](../capabilities.md), [overview.md](../../architecture/overview.md), [relay.md](../../architecture/relay.md)

</details>
