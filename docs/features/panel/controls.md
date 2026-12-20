---
title: Panel controls
description: Switches, offline mode, orchestration, sync cadence, and restarts.
sidebar_position: 2
---

# Panel controls

## Summary

The hub-server and panel service keep their processes and the database alive while an admin
switches the hub's external connections on or off. The panel's Plugins toggle starts and stops
the local orchestration service through the hub `/v1/orchestration` API and owns the global gate
and check cadence for client settings sync. Each control saves immediately, reports desired and
effective state, and survives a hub restart.

## User flow

1. Open **Network** for connectivity (local transport, relay, push, client sync, traffic, storage)
   and the **Services** card, or **Plugins** for orchestration, case management, and retained
   thread history. Adapter install actions are always offered from **Devices** with **Pair Harness**.
2. Toggle a feature. The panel posts the change, waits for the hub to apply it,
   then refreshes the snapshot. Every card is always expanded: headers are not
   clickable and there is no caret. An off feature keeps its switch and status
   chip; on-only configuration (Engine routing, Case settings, history policy)
   appears when enabled.
3. Read **Desired** and **Effective** on the switch and its card. Desired is the
   saved choice; effective also requires connections to be on and the transport
   to have started. A failed start shows an error instead of claiming success.
4. In **Network → Client sync**, turn settings sync on or off and choose the cadence at which
   paired clients check for changes. Turning it off hides the web Sync tab and rejects sync requests,
   but keeps the stored namespace and each device's category choices.
   `clara network sync [on|off] [--interval <seconds>]` changes the same hub setting.
5. In **Plugins**, turn **Retained thread history** on or off. It captures settled
   transcripts on the hub; normal reads use adapters first and fall back to that log
   while on, and retained-record and context views use it. Turning it off uses adapters
   only and keeps logs. Its controls set archived-days sealing age (0 disables),
   retention age in days (0 keeps history), and clear actions for all or one thread without deleting live Clara threads.
6. Choose **Go offline** at the far right of the **Overview** header and confirm.
   The served panel keeps that control; inside Clara its host capabilities hide it
   and **Sign out** takes its place, while `clara network offline --yes` can take
   connections offline from the CLI. External connections close, E2EE connections
   reset, the Hub tile reads **Connections inactive**, and an offline banner explains
   that the panel is still available. Feature switches are disabled while
   connections are off.
7. Choose **Go online** in the same place to restore every saved on/off choice,
   including features that were off before the stop. `clara network online` does
   the same from the CLI.
8. In **Plugins**, use the **Orchestration** switch. It calls hub `GET|PUT /v1/orchestration`; the hub asks a live local supervisor (through the shared service-control mailbox) to start or stop the local engine and falls back to direct local-checkout start or stop without one, reporting an actionable unavailable message when neither exists. It saves only `orchestration.enabled` in the hub database, never rewrites `composition.json`, and leaves container and external instances alone. **Engine routing** is embedded inside **Orchestration** and appears only while orchestration is effective; it edits the workspace default with adapter, provider, and model pickers while the CLI handles per-step defaults. **Plugins** also holds **Case management** for its toggle, target, and thresholds, shown only while on; see [cases.md](../cases.md). Every Plugins control calls hub `/v1` APIs directly; the CLI exposes `clara cases settings [set]` and `clara history [set]` for the same hub settings.
9. Restart the hub at any time. Saved choices and the stopped-connections
   setting load before any transport starts.

## Core business rules

1. **Two layers.** _Desired_ is the saved choice. _Effective_ is true only when
   the choice is on, connections are not stopped, and the transport actually
   started. The panel always shows both.
2. **Going offline does not change preferences.** It closes harness access, the
   local listener, the relay socket, and the push monitor but leaves every saved
   feature choice intact. Going online reapplies those choices.
3. **The panel outlives the connections.** Go offline keeps hub-server, the loopback
   panel service, and the database alive. It is not the systemd stop action and
   never exits the process.
4. **Failures are reported, not fatal.** A busy port, unavailable relay, or
   invalid push key saves the desired value and shows an error with effective
   false. The rest of the hub keeps running.
5. **Dependencies are visible.** Turning off the legacy harness gate stops the
   push event monitor but leaves the local and relay transports connected. Push
   actions are gated separately.
6. **Cards are always expanded.** A disabled feature keeps its switch, status
   chip, and details on screen; headers never collapse a card. The client-sync
   interval stays editable while the global gate is off, so the cadence can be
   prepared first.
7. **Choices are durable.** Feature choices, the stopped flag, monitoring, sync,
   and orchestration live in the hub database and load before any transport starts;
   the Orchestration switch never rewrites `composition.json`.
8. **Sync is global with immediate local pushes.** One gate and one interval
   apply to every paired client and every new pairing. A local edit still pushes
   immediately; clients pull only when the server revision changes.
9. **Case management is hub-wide.** The enable choice, summarizer target, and
   thresholds apply to every primary thread and device. Only a configured target
   failure pauses summaries, with a warning, until the target changes or a retry
   runs; invalid summary content does not pause.

## Edge cases

- **Started with connections off** — only the panel and database start. The log
  names the admin setting, and every transport stays off.
- **Feature change while stopped** — the switches are disabled and the API
  returns `409 agent_stopped`; saved choices cannot drift. Monitoring, sync, and
  orchestration stay editable.
- **Local port busy** — the listener binds an ephemeral port and publishes it;
  existing local clients may need a new pairing, while relay clients are
  unaffected.
- **Relay not configured** — enabling it records the choice and reports an error;
  the relay card explains that a URL and hub token are required.
- **Push unavailable** — a VAPID or subscription-file failure leaves the switch
  on but ineffective, with the startup error. Existing subscriptions are kept.
- **Harness down** — the harness probe reports unreachable while the hub and the
  other transports stay up.
- **Panel or database failure** — a busy panel port falls back to an ephemeral
  one and the hub keeps its connections. A database that cannot open fails
  startup with an error naming its path; the hub does not fall back to defaults.
- **Orchestration change fails** — the hub error stays on the Orchestration card in
  **Plugins**; a failed start does not stop the hub, an external instance cannot be
  stopped from the panel, startup never blocks hub health, and status refreshes on settle.

## Out of scope

- Stopping or restarting the systemd unit from the panel
- Editing ports, the harness URL, or arbitrary `server.json` values
- Kicking clients or revoking a device
- Historical metrics or a persisted audit trail
- Remote access to the panel through the relay or Pages
- Sandboxing command execution

## Known gaps

- Authentication is not host isolation. Any process with the panel cookie or the
  database and secret key can still change the controls.
- A relay that is enabled but unreachable keeps retrying; the switch can read
  effective while the relay card shows reconnecting or offline.
- The `Host`/`Origin` guard still expects a loopback origin, so direct LAN access
  is not a supported panel path; use an SSH tunnel.

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Settings file: `CLARA_DB_PATH` or `<CLARA_DATA_DIR>/clara.db` (mode `0600`)
- Keys: `features.opencode` (the historical harness key), `features.local`, `features.relay`,
  `features.push`, `agent.stopped` (the historical stopped-connections key),
  `monitoring.enabled`, `sync.enabled` plus `sync.intervalMs`, and `orchestration.enabled`
- Read: `GET /v1/status`, `GET /v1/logs`, `GET /v1/controls`, and `GET /v1/config`; host controls use `GET /v1/services`, `POST /v1/services/:name/start|stop|restart`, `GET /v1/services/:name/logs?tail=`, `GET /v1/interfaces`, `POST /v1/interfaces/:kind/:action`, `GET /v1/runners?workspace=`, `GET /v1/runners/logs?tail=`, and `POST /v1/runners/:action`.
- Plugins controls: orchestration `GET|PUT /v1/orchestration`; engine routing `GET|PUT /v1/routing` and `GET /v1/routing/catalog?adapterId=...`; cases `GET|PATCH /v1/cases/settings` and `GET /v1/cases/catalog?adapterId=` (settings in [cases.md](../cases.md)); retained history `GET|PATCH /v1/history/settings`, `DELETE /v1/history`, and `DELETE /v1/history/threads/:threadID`.
- Mutations: `PUT /v1/features/:feature` (`{ "enabled": boolean }`), `/v1/agent/stopped` (`{ "stopped": boolean }`), `/v1/monitoring`, and `/v1/sync` (`{ "enabled", "intervalMs" }` 5000–900000); config and relay use `PATCH /v1/config`, `PUT|DELETE /v1/relay`, and `POST /v1/relay/room`; push uses `POST /v1/push/storage/reload|reset`; optional Cloudflare uses `/v1/relay/cloudflare*`. All panel controls call these hub routes through `@clara/api-client`; CLI `clara features`, `clara network`, `clara history`, `clara cases`, and `clara threads` use the hub API only with no SQLite or config fallback, accept `--json`, confirm destructive actions, and read tokens only via `--token-stdin`. The retired `/v1/hub-panel` tunnel and every `/panel/api/v1/*` route return `404`.
- Guards: thread, optional bridge source opt-in, `Host`, `Origin`,
  `Sec-Fetch-Site`, `content-type: application/json`, `x-clara-panel: 1`, an
  8 KB body limit, no unknown fields, and no CORS headers
- Related: [index.md](index.md), [access.md](access.md), [network.md](network.md), [hub-service.md](../hub-service.md), and [overview.md](../../architecture/overview.md)

</details>
