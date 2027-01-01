# Hub API

The hub owns a versioned HTTP API at `/v1`. The browser reaches it through the
existing end-to-end encrypted WebSocket; local tools and the read-only MCP
reach it through a loopback HTTP listener.

```text
Browser / PWA
  └─ E2EE WebSocket ──▶ hub service ──▶ /v1 API ──▶ routed adapter ──▶ harness
MCP / local tools
  └─ loopback HTTP + bearer token ──▶ /v1 API
```

The browser never calls a harness directly. The hub only exposes `/v1`; there is
no generic `/api/*` proxy. Every WebSocket request arrives on a connection the
hub access gate authenticated and bound to its E2EE connection; the loopback HTTP
listener keeps its separate bearer token. Each request goes to one harness: the
thread's owner, the Location that holds the directory, an explicit
`harnessID`, or the active harness as the default.

## API surface

| Area        | Endpoints                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Meta        | `GET /v1/info`, `GET /v1/harness/info`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Panel auth  | `GET /v1/panel-auth/status`, `POST, DELETE /v1/panel-auth/login`, `POST /v1/panel-auth/setup`, `POST /v1/panel-auth/password`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Hub         | `GET /v1/status`, `GET /v1/logs`, `GET /v1/clients`, `GET /v1/devices`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Controls    | `GET /v1/controls`, `PUT /v1/features/:feature`, `PUT /v1/agent/stopped`, `PUT /v1/monitoring`, `PUT /v1/sync`, `GET/PATCH /v1/snooze`, `GET/PATCH /v1/yolo`, `GET/PATCH /v1/thread-resume`, `POST /v1/thread-resume/client-opened`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Config      | `GET/PATCH /v1/config`, `PUT/DELETE /v1/relay`, `POST /v1/relay/room`, `POST /v1/push/storage/reload`, `POST /v1/push/storage/reset`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Cloudflare  | Optional build: `POST /v1/relay/cloudflare/accounts`, `.../zones`, `.../deploy`, `DELETE /v1/relay/cloudflare`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Devices     | `POST /v1/devices/pairings`, `DELETE /v1/devices/pairings/:id`, `PATCH /v1/devices/:id`, `DELETE /v1/devices/:id`, `POST /v1/devices/:id/purge`, `POST /v1/devices/revoke-all`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Harness     | `GET /v1/harnesses`, `POST /v1/harness/pairings`, `DELETE /v1/harness/pairings/:id`, `GET /v1/harness/adapters/:kind`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Activity    | `GET /v1/activity/threads?space=`, `GET /v1/activity/running-tools?spaces=`, `GET /v1/activity/running?space=` (deprecated alias)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Cases       | `GET /v1/cases?space=&view=&limit=`, `POST /v1/cases`, `GET/PATCH/DELETE /v1/cases/:caseID`, `POST .../close`, `.../reopen`, `.../threads`, `DELETE .../threads/:harnessID/:threadID`, `POST .../logs`, `PATCH/DELETE .../logs/:logID`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Spaces      | `GET /v1/spaces`, `GET /v1/spaces/:spaceID`, `POST /v1/spaces`, `PATCH/DELETE /v1/spaces/:spaceID`, `POST .../archive`, `.../unarchive`, `.../sync`, `GET .../projects/available`, `POST .../devices`, `DELETE .../devices/:hostID`, `GET /v1/harnesses`, `GET /v1/locations`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Projects    | `POST /v1/spaces/:spaceID/projects`, `POST .../projects/:projectID/merge`, `POST .../projects/:projectID/move`, `POST .../projects/:projectID/relink`, `DELETE .../projects/:projectID/devices/:hostID`, `PATCH /v1/spaces/:spaceID/projects/:projectID`, `DELETE /v1/spaces/:spaceID/projects/:projectID?mode=disconnect\|propagate`, `PATCH/DELETE /v1/spaces/:spaceID/projects/:projectID/locations/:locationID`                                                                                                                                                                                                                                                                                                                                                       |
| Threads     | `GET /v1/threads?space=`, `GET /v1/threads?project=`, `POST /v1/threads`, `GET /v1/threads/active`, `GET /v1/threads/closing`, `POST /v1/threads/closing/stop`, `GET /v1/threads/signals`, `POST /v1/threads/archive`, `GET /v1/threads/monitor?harnessID=&running=&archived=&q=&limit=`, `GET/PATCH/DELETE /v1/threads/:threadID`, `POST .../fork`, `.../move`, `.../view`, `.../prompt`, `.../synthetic`, `.../command`, `.../interrupt`, `.../retract`, `DELETE .../retract`, `POST .../retract/commit`, `.../compact`, `.../agent`, `.../modes`, `.../mode`, `.../model`, `GET .../context`, `GET/PUT .../notes`, `GET/PATCH /v1/history/settings`, `GET /v1/history/threads`, `POST /v1/history/threads/:threadID/capture`, `DELETE /v1/history(/threads/:threadID)` |
| Messages    | `GET /v1/threads/:threadID/messages`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Forms       | `GET /v1/threads/:threadID/forms`, `POST .../forms/:formID/reply`, `DELETE .../forms/:formID`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Inbox       | `GET /v1/threads/:threadID/inbox`, `DELETE .../inbox/:inboxID`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Permissions | `GET /v1/permissions`, `POST /v1/threads/:threadID/permissions/:requestID/reply`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Catalog     | `GET /v1/agents`, `/v1/models`, `/v1/providers`, `/v1/commands`, `/v1/skills`, `/v1/references`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Usage       | `GET /v1/usage`, `GET /v1/usage/reminders?harnessID=`, `PUT /v1/usage/reminders`, `DELETE /v1/usage/reminders/:id`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Files       | `GET /v1/files/find`, `GET /v1/files/list`, `GET /v1/files/read`, `GET /v1/threads/:threadID/artifacts`, `GET .../artifacts/:artifactID`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Directories | `GET /v1/directories?harnessID=&path=`, `POST /v1/directories`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| VCS         | `GET /v1/vcs`, `/v1/vcs/summary`, `/v1/vcs/base`, `/v1/vcs/status`, `/v1/vcs/diff`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Clara       | `GET /v1/git/log`, `GET /v1/events`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Routing     | `GET /v1/routing`, `PUT /v1/routing`, `GET /v1/routing/catalog?adapterId=`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Registry    | `GET /v1/registry-sources`, `POST /v1/registry-sources`, `GET /v1/registry-sources/:id`, `PATCH /v1/registry-sources/:id`, `DELETE /v1/registry-sources/:id`, `POST .../:id/check`, `GET /v1/registry/catalog`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Themes      | `GET /v1/themes`, `GET /v1/themes/:registryId/:provider/:product/:version/:file`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Lab         | `GET /v1/lab/service`, `POST /v1/lab/service/start`, `POST /v1/lab/service/restart`, `ALL /v1/lab/*` (lab service status/control and authenticated bridge to the lab service next to the engine)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

| Area          | Endpoints                                                                                        |
| ------------- | ------------------------------------------------------------------------------------------------ |
| Orchestration | `GET /v1/orchestration`, `PUT /v1/orchestration` (`{ enabled }`) returns `{ orchestration }`     |
| Install       | `GET /v1/install?refresh=`, `GET /v1/install/targets`, `GET /v1/install/harnesses`               |
|               | `POST /v1/install/jobs`                                                                          |
|               | `GET /v1/install/jobs/:id`, `DELETE /v1/install/jobs/:id` (returns `{ ok: true }`)               |
| Harness       | `POST /v1/harnesses/:id/test`, `/update`, `/offline-alerts` (`{ enabled }`), `/forget`           |
|               | `GET /v1/harnesses/:id/runner`, `POST /v1/harnesses/:id/runner/:action` (start/stop)             |
|               | `GET /v1/harnesses/:id/runner/details`, `GET /v1/harnesses/:id/runner/logs?tail=`                |
|               | `POST /v1/harnesses/:id/runner/workspaces/stop` (`{ workspace }`)                                |
|               | `DELETE /v1/harnesses/:id` (permanent delete of a forgotten record)                              |
| SSH links     | `GET,POST /v1/ssh-links`, `GET,PATCH,DELETE /v1/ssh-links/:id`                                   |
|               | `POST /v1/ssh-links/:id/open/close/refresh`                                                      |
|               | `POST /v1/ssh-links/:id/adapters/:harnessId/start/stop`                                          |
|               | `GET /v1/ssh-links/:id/logs?source=link/adapter&harnessId=&limit=`                               |
| Host          | `GET /v1/services`, `POST /v1/services/:name/start/stop/restart`                                 |
|               | `GET /v1/services/:name/logs?tail=`, `GET /v1/interfaces`                                        |
|               | `POST /v1/interfaces/:kind/:action` (desktop, tui install/upgrade/uninstall)                     |
|               | `POST /v1/adapters/:kind/:action` (start/stop on the hub host)                                   |
|               | `GET /v1/runners?workspace=`, `GET /v1/runners/logs?tail=`                                       |
|               | `POST /v1/runners/:action` (start/stop/restart, optional `{ workspace }`)                        |
| Voice         | `GET /v1/voice/capabilities`, `POST /v1/voice/speech`, `POST /v1/voice/speech/:utteranceId/stop` |

`GET /v1/events` streams one harness with `?harnessID=`. A client that needs
every harness opens one stream per online harness. Omitting `harnessID` opens a
hub-wide stream of public events that requires no online harness; it carries
hub-originated events such as `thread.deleted` with public thread IDs, and it
requires hub access to be enabled. The wire payloads are typed as the Clara
`ClaraEvent` union from `@clara/api-contract`; adapters translate their harness
events into that union. Web Push is supervised apart from the browser: while the
hub runs, it keeps one event stream per online harness, so a closed client is
still notified for threads on any paired harness.

### Hub status and logs

`GET /v1/status` returns the composite hub read snapshot: `apiVersion`,
`generatedAt`, `agent`, `config`, `harness`, `harnesses`, `local`, `relay`,
`clients`, `devices`, `push`, `controls`, `storage`, `traffic`, and optional
`harnessPairings`. It omits panel auth and log events, and redacts secrets and
error details. `GET /v1/logs` returns `{ generatedAt, events }`, the hub
activity log with secrets redacted. Harness events stay on the `/v1/events`
SSE stream.

### Hub controls and configuration

The hub control plane is hub API only; every panel view and the matching CLI
commands call these routes through `@clara/api-client`, and none of them read
SQLite or `server.json` directly. They require the standard `/v1` authentication
and setup gate.

- `GET /v1/controls` returns `{ controls }` with `stopped`, one entry per feature
  (`opencode`, `local`, `relay`, `push`) carrying `configured`, `desired`,
  `effective`, and optional `error`, `monitoring: { enabled }`,
  `sync: { enabled, intervalMs }`, `orchestration`, and optional `history`,
  `cases`, and `routing` snapshots. A hub without the control source returns
  `503 controls_unavailable`.
- `PUT /v1/features/:feature` requires a strict `{ enabled: boolean }` body for
  `opencode` (the historical harness key), `local`, `relay`, or `push` and returns
  the updated controls. An unknown feature or invalid body returns
  `400 invalid_body`; changing a feature while connections are stopped returns
  `409 agent_stopped`.
- `PUT /v1/agent/stopped` requires a strict `{ stopped: boolean }` body and
  returns the updated controls. Stopping closes external connections while the
  hub service, panel gateway, and database stay running; starting reapplies the
  saved feature choices.
- `PUT /v1/monitoring` requires `{ enabled: boolean }`; `PUT /v1/sync` requires
  `{ enabled: boolean, intervalMs: number }` with `intervalMs` between `5000`
  and `900000` (5 seconds to 15 minutes). Both return the updated controls and
  reject invalid bodies with `400 invalid_body`.
- `GET /v1/config` returns `{ config }` with value-and-source pairs for
  `localHost`, `localAccess`, `localBindHost`, `localPort`, `relayUrl`,
  `relayRoom`, `pairingBaseUrl`, and `vapidSubject`. `PATCH /v1/config` accepts a
  non-empty strict subset of `localAccess` (`loopback|docker|lan|custom`),
  `localBindHost`, `pairingBaseUrl`, and `vapidSubject`; `null` resets a field to
  its default, and the response is the updated `{ config }`.
- `PUT /v1/relay` accepts a strict `{ url?, agentToken? }` body with at least one
  field, rejects a `room` field, validates a non-empty trimmed token, and applies
  the target without a hub restart. `DELETE /v1/relay` clears panel-managed relay
  values, and `POST /v1/relay/room` regenerates the room and invalidates pairings
  tied to it. Each returns `{ config }`.
- `POST /v1/push/storage/reload` retries reading the subscription file and
  `POST /v1/push/storage/reset` deletes every stored push subscription; both
  return `{ storage: { available, subscriptions, error? } }`.
- `GET /v1/snooze` returns `{ durationMs }`, and `PATCH /v1/snooze` accepts the
  same body with one of the offered lengths, then returns overdue threads at once.
- `GET /v1/yolo` returns `{ enabled }`, and `PATCH /v1/yolo` accepts the same body.
  While on, the hub answers every permission request once; see
  [YOLO](../features/chat/yolo.md).
- `GET /v1/thread-resume` returns `{ enabled }`, and `PATCH /v1/thread-resume`
  accepts the same body. `POST /v1/thread-resume/client-opened` returns `204` and
  lets threads that a closing client ended resume.
  `POST /v1/threads/:threadID/interrupt` still accepts
  `reason: 'client-closed'`, which the hub keeps and does not forward; the
  desktop close prompt uses the closing routes below.
- `GET /v1/history/settings` returns `{ controls }`; `PATCH /v1/history/settings`
  accepts a non-empty strict subset of `enabled`, `archiveSealDays`, and
  `retentionDays` (nonnegative integers) and returns the updated controls. Clear
  controls remain `DELETE /v1/history` and
  `DELETE /v1/history/threads/:threadID`; `POST /v1/history/threads/:threadID/capture`
  refreshes one thread's capture.
- `GET /v1/threads/monitor` is the read-only cross-harness thread snapshot behind
  the panel **Threads** view and `clara threads`. Query parameters are `harnessID`
  (1–128 characters), `running` and `archived` (`true|false`), `q` (up to 200
  characters), and `limit` (1–500). It returns
  `{ generatedAt, harnesses, threads, truncated }` with per-harness status and
  redacted errors. Invalid queries return `400 invalid_query`; a hub without the
  monitor source returns `503 threads_unavailable`, and a fan-out failure returns
  `500 threads_failed`.
- The optional Cloudflare deployment routes exist only in a build compiled with
  `ENABLE_CLOUDFLARE_DEPLOYMENT=true`: `POST /v1/relay/cloudflare/accounts`
  (`{ token? }` → `{ accounts }`), `POST /v1/relay/cloudflare/zones`
  (`{ accountId, token? }` → `{ zones }`), `POST /v1/relay/cloudflare/deploy`
  (`accountId`, optional `token`, `scriptName`, `rememberToken`, `replaceExisting`,
  `previewUrls`, `customDomain`, `disableWorkersDev` → `{ deployment, warning? }`),
  and `DELETE /v1/relay/cloudflare` to forget the stored token (`{ deployment }`).
  Deployment status remains on `GET /v1/status` at `relay.cloudflare`. Failures
  use `token_required` (`400`), `env_managed` and `deploy_in_progress` (`409`),
  `cloudflare_unauthorized` (`403`), `cloudflare_unavailable` (`503`), and
  `cloudflare_failed` or `deploy_failed` (`502`). A build without the flag omits
  the routes, UI, API code, and Worker artifact; those paths return `404`.

### Usage reminders

The hub owns one open reminder per adapter, provider, plan, and limit window;
clients never supply a reset time.

- `GET /v1/usage/reminders?harnessID=` lists the harness's open reminders as
  `{ reminders }` with `id`, `harnessID`, `providerID`, `plan`, `windowID`,
  `windowLabel`, `resetsAt`, and `createdAt`. The query requires a non-empty
  `harnessID`; an unknown or unpaired harness returns `404 harness_missing`.
- `PUT /v1/usage/reminders` requires a strict
  `{ harnessID, providerID, plan, windowID }` body, with optional `directory`.
  The hub reads plan usage through the adapter with a 20-second timeout and
  verifies that the named plan window is currently limited and reports a finite
  reset time. Otherwise it returns `409 limit_not_reached` or
  `409 reset_time_unknown`, `503 usage_unavailable` when the adapter read fails,
  or `404 harness_missing` for an unknown harness. The call is idempotent: an
  existing open reminder for that identity absorbs the new label, directory, and
  reset time, and the response is `{ reminder }`.
- `DELETE /v1/usage/reminders/:id` cancels a known reminder and its pending
  check, returning `{ ok: true }`. Repeating it succeeds, while an unknown id
  returns `404 reminder_missing`.
- These routes return `503 usage_reminders_unavailable` when the hub has no
  database or push service. The web dock offers **Notify me when it resets**
  only for a limited window that reports a reset time. A scheduled job re-reads
  usage at the reset time, defers while the adapter is offline or the limit
  persists, expires when the plan or window disappears, waits up to 24 hours
  for a push subscription, and sends one thread-independent push after the limit
  is usable again. See [scheduled jobs](../features/scheduled-jobs.md) and
  [notifications](../features/notifications.md).

### Clients, devices, and browser pairing

`GET /v1/clients` returns the focused live client snapshot: `schemaVersion: 2`,
`generatedAt`, `activePairedDevices`, `connectedPairedDevices`, traffic
availability, live clients, pairing attempts, and paired devices including
revoked records. It is the canonical read for `clara clients status` and replaces
the private loopback client-status bridge and handoff file; it is device- and
loopback-authenticated like every other `/v1` call.

`GET /v1/devices` returns `{ generatedAt, devices }`: paired browser devices with
aliases, fingerprints, live session counts, and revoked records.

Browser pairing and device management are hub API mutations:

- `POST /v1/devices/pairings` creates a one-time browser pairing code, link, and
  fingerprint. The body is optional, `{ "localOnly"?: boolean }`; `localOnly`
  forces the hub's local endpoint.
- `DELETE /v1/devices/pairings/:id` cancels an unused browser pairing code.
- `PATCH /v1/devices/:id` sets or clears an alias with
  `{ "alias": string | null }`, trimmed and capped at 64 characters.
- `DELETE /v1/devices/:id` revokes a device, disconnects its live sessions, and
  clears its push routes.
- `POST /v1/devices/:id/purge` deletes a revoked device record.
- `POST /v1/devices/revoke-all` revokes every device immediately and clears push
  routes.

Pairing codes are returned only by the authenticated creation request, never in
a snapshot. All `/v1` routes use the existing device or loopback authentication
and the setup gate, and pairing and device mutations require a running hub with
no direct SQLite fallback.

### Adapter pairing

`POST /v1/harness/pairings` creates a one-time adapter pairing and returns the
full offer. The body accepts `kind` (`opencode|claude|pi|antigravity|codex`), optional `method`
(`local|ssh|docker`), `transport` (`local|relay|docker|forward`), `wsUrl`,
`opencodeUrl`, `harnessPath`, `registryId`, and `forward` with the SSH target
fields (`alias`, `hostname`, `user`, `port`, `remotePort`). `method` describes
where the installer runs, `transport` overrides the relay/local/Docker choice
derived from it, and `wsUrl` sets a direct address for local or Docker
transport. `harnessPath` optionally overrides the binary path for Claude Code
(`--claude-path`), Pi (`--pi-path`), OpenCode (`--opencode-path`), Antigravity
(`--agy-path`), or Codex (`--codex-path`). The
response has `pairing` (including `transport`, optional `installMethod`, `code`,
`wsUrl`, `room`, `fingerprint`, `expiry`, and `createdAt`), optional `manifest`,
`command`, `deepLink` (`clara://adapter?code=…&kind=…`), and resolved registry
metadata. `DELETE /v1/harness/pairings/:id` cancels an unused adapter pairing
code. The hub resolves the manifest from the verified registry and never accepts
a manifest or command from the panel. A browser-only or BYO user copies the
command.

`GET /v1/harness/adapters/:kind` returns the registry manifest for one adapter.
The desktop client uses it when a `clara://` link carries a code but no manifest;
pass `?registryId=<id>` to choose one configured source, otherwise the winning
candidate is used. Both routes are device-authenticated like every other `/v1`
call. The hub reads the resolved registry package and never downloads the
artifact.

The panels and CLI issue adapter offers through `/v1/harness/pairings`. For hub
targets the hub starts server-side install jobs through the hub API:
`GET /v1/install` returns registry availability and resolved manifests, with
`?refresh=true|false` forcing or skipping a fresh registry read (any other value
returns `400 invalid_query`); `GET /v1/install/targets` lists the hub machine's
SSH hosts and Docker containers; `GET /v1/install/harnesses` reports which
supported harnesses the hub user has installed; `POST /v1/install/jobs` starts a validated
install job; `GET /v1/install/jobs/:id` polls status and logs; and
`DELETE /v1/install/jobs/:id` cancels a running job and returns `{ ok: true }`.
The hub resolves the manifest from the verified registry and rejects
panel-supplied manifests, commands, paths, or keys; a failed job start cancels
the pairing code. `local` runs on the hub machine, `docker` against Docker on
the hub machine, and `ssh` from the hub machine with the hub user's SSH config
and agent; jobs time out and are cancelled on hub shutdown. SSH forwards and
remote commands use `StrictHostKeyChecking=accept-new` and batch auth, and
Forward pairings derive `ws://127.0.0.1:<remotePort>/ws` (default remote port
8788). Dev/local registry sources over HTTP on loopback or a private/local
network are supported. The retired `/panel/api/v1/install*` handlers return
`404`.

### Harness controls

`POST /v1/harnesses/:id/test` probes one paired harness through its adapter and
returns `{ ok, code, message?, version?, status?, latencyMs, checkedAt }`.
`POST /v1/harnesses/:id/update` asks the adapter to update itself from its
recorded registry source and returns `{ from, to }`.
`POST /v1/harnesses/:id/offline-alerts` requires a strict `{ enabled: boolean }`
body and sets **Warn when offline**. `POST /v1/harnesses/:id/forget` revokes the
adapter credential, ends its live connection, and keeps its identity and Clara
metadata; `DELETE /v1/harnesses/:id` permanently deletes a forgotten record.
Mutation routes return `{ harnesses, harness }`. Unknown ids return
`404 harness_not_found`; a missing control service returns
`503 controls_unavailable`, and an invalid body returns `400 invalid_body`.
`GET /v1/harnesses/:id/runner` reads the device runner through that adapter's
`/harness/v1/runner` route and returns `{ state, enabled, auto?, pid?,
startedAt?, workspaces, consumers?, owner?, message? }`, where `state` is
`running`, `idle` (enabled with no child yet), `stopped`, `unsupported` (the
adapter has no runner route), or `unavailable` (offline, timed out, or failed).
It never fails for an offline or old adapter. `POST
/v1/harnesses/:id/runner/start|stop` forwards the action and returns the same
shape; an offline adapter returns `409 harness_offline`, an old adapter
`409 runner_unsupported`, and an unknown action `400 bad_request`.
`GET /v1/harnesses/:id/runner/details` returns the full report
(`{ machine, engine, device, runners }`), `GET /v1/harnesses/:id/runner/logs?tail=`
a bounded log tail, and `POST /v1/harnesses/:id/runner/workspaces/stop` with
`{ workspace }` stops one workspace and returns the fresh report. These fail with
the same `409` codes, `504 runner_timeout`, or `502 runner_invalid` for a report
the hub cannot read; callers fetch them on demand instead of polling. The
panel **Devices** view calls these routes; the retired
`/panel/api/v1/harnesses*` handlers return `404`.

### Orchestration control

`GET /v1/orchestration` returns `{ orchestration }` with the local service
state (`desired`, `effective`, `state`, `url`, optional `pid` and `error`).
`PUT /v1/orchestration` requires a strict `{ enabled: boolean }` body and
starts or stops the local engine through the runtime controller: a live local
`clara` supervisor is asked over the shared service-control mailbox, otherwise
a local checkout engine starts or stops directly. Container-managed and
external engines report `409 orchestrator_container` or
`orchestrator_external` and are left alone. The switch persists only
`orchestration.enabled` in the hub database and never rewrites
`composition.json`. Control failures map to `409` or `503` with an
`orchestrator_*` code; `503 controls_unavailable` means the control surface is
absent. The panel **Plugins** switch calls these routes directly; the retired
`/panel/api/v1/orchestration` handler returns `404`.

### SSH host links

Hub-owned SSH reverse-forward links live under `/v1/ssh-links` and replace the
retired `/panel/api/v1/ssh-links*` handlers, which return `404`.
`GET|POST /v1/ssh-links` lists and creates links; `GET|PATCH|DELETE /v1/ssh-links/:id`
reads, edits, and removes one; `POST /v1/ssh-links/:id/open/close/refresh` drives
the forward; `POST /v1/ssh-links/:id/adapters/:harnessId/start/stop` controls one
attached adapter; and `GET /v1/ssh-links/:id/logs?source=link/adapter&harnessId=&limit=`
returns bounded log entries (`limit` 1–500; an invalid source, limit, or
`harnessId` returns `400 invalid_query`). Unknown links return
`404 ssh_link_not_found`; a missing service returns `503 ssh_links_unavailable`.
`open` and ensure paths wait for readiness before starting attached adapters and
error on failure. The panel **Devices** view calls these routes; see
[ssh host links](../features/ssh-host-links.md).

### Host services, interfaces, runners, and adapters

Host-local controls are hub routes backed by an allowlisted `clara` CLI
execution service: the hub spawns the CLI with fixed argument vectors and no
shell, passes `CLARA_CONFIG_DIR`, `CLARA_DATA_DIR`, and
`CLARA_HOST_ACTION_LOCAL=1` so the delegated process stays on the local path
and does not call back into the hub, caps captured output at 256 KB, and
enforces a 30-second read timeout and a 5-minute mutation timeout, terminating
the child with `SIGTERM` then `SIGKILL`.

- `GET /v1/services` returns the host service snapshot (`schemaVersion`,
  `generatedAt`, `version`, `role`, `hub`, and `services`).
  `POST /v1/services/:name/start/stop/restart` controls `engine`, `lab`,
  `panel`, `web`, or `voice` and returns the fresh snapshot; `hub` is not a control
  target and is rejected. `GET /v1/services/:name/logs?tail=` returns a bounded
  tail (1–500 lines, default 200, 256 KB window) of
  `<dataDir>/logs/<name>.log`.
- `GET /v1/interfaces` reads installed desktop and terminal interface records;
  `POST /v1/interfaces/:kind/:action` runs `install`, `upgrade`, or `uninstall`
  for `desktop` or `tui` with a strict body validated per action:
  `registryId` and `baseUrl` are mutually exclusive, install accepts `version`,
  `target`, `binDir`, and `optional`, upgrade accepts `registryId`/`baseUrl` and
  `binDir` and rejects `version`/`target`/`optional`, and uninstall accepts only
  `purge`. The response is `{ kind, action, interfaces }`.
- `POST /v1/adapters/:kind/:action` requests `start` or `stop` for one adapter
  on the hub host. It persists desired state and the transition deadline, then
  returns `{ ok: true }` before invoking
  `clara adapters <kind> start|stop` through the host-action service with the
  hub's config and data directories; command failure, timeout, loss while
  running, an unexpected return after stop, and harness failure become a
  reason-bearing lifecycle Error on `GET /v1/status`, while confirmed Offline is
  quiet. The invocation marks the child so it performs the local command
  without calling the hub again. It backs the **Devices** Start/Stop button for
  adapters on the hub machine; adapters on an SSH reverse forward keep
  `POST /v1/ssh-links/:id/adapters/:harnessId/start|stop`, and remote adapters
  without a forward have no hub route or lifecycle record. The hub process
  neither starts adapters itself nor gains remote control without a forward; a
  hub host without the `clara` command records the start or stop failure.
- `GET /v1/runners?workspace=` returns the hub runner report (`engine`, `hub`,
  `managers`, `device`, `runners`); `POST /v1/runners/:action` starts, stops,
  or restarts the hub consumer with optional `{ workspace }` (strict body);
  `GET /v1/runners/logs?tail=` returns a bounded tail of
  `<dataDir>/runner-managed/runner.log`.

Errors: missing log files return `404 service_log_not_found` or
`runner_log_not_found`; an absent host-action service returns
`503 host_actions_unavailable`; a missing or non-executable `clara` command
returns `503 host_command_unavailable`; output that is not the expected JSON
returns `502 host_action_invalid`; failed commands return
`502 host_action_failed` with the cleaned last error line; timeouts return
`504 host_action_timeout`; invalid query or body values return `400 invalid_query`
or `invalid_body`. In the packaged command, `clara services`, `clara interfaces`,
and `clara runners` use these hub routes whenever a local hub is running and fall
back to local CLI behavior only when the hub is definitively down; hub-required
mutations report a clear hub-down error with no SQLite or state fallback. A
hub wired without the host-action service returns `503 host_actions_unavailable`;
a standalone `clara-server` resolves `CLARA_CLI_COMMAND` or `clara` on PATH.
The panel's Network **Services** card, **Devices** runner modal and hub-machine
adapter cards, and **Interfaces** view call these routes; the panel never
spawns processes.

Registry source management and the read-only package catalog are hub routes
under `/v1/registry-sources` and `/v1/registry/catalog`; the panel's **Store**
calls these routes directly. See [registry.md](../features/registry.md).

### Voice output

The hub owns the local Blab endpoint and token. It resolves `BLAB_URL` and
`BLAB_TOKEN` first, then Blab's config file under `BLAB_CONFIG_DIR`,
`CLARA_VOICE_CONFIG_DIR`, XDG, or `~/.config/blab`; clients never send a URL,
path, token, or command. A missing token or invalid address returns
`503 voice_not_configured`; unreachable Blab returns `503 voice_unavailable`,
refused credentials return `502 voice_unauthorized`, and unreadable or 5xx
answers return `503 voice_not_ready`.

- `GET /v1/voice/capabilities` validates Blab `GET /v1/capabilities` and returns
  normalized `{ backend, voices, defaultVoice, speed, sampleRate, outputs,
audioFormat? }` (`backend` is `{ id: "blab", name, description, version? }`).
- `POST /v1/voice/speech` accepts strict `{ utteranceId, text, voice?, speed?,
output? }` (`output` is `device` or `stream`), verifies the voice, speed range,
  and advertised output (`400 voice_unsupported_voice`, `voice_invalid_speed`,
  or `voice_unsupported_output`), opens one fresh Blab `WS /v1/speech` session,
  sends `start`, `append`, and `end`, and streams newline-delimited JSON events:
  `started`, `segment` (source spans and camelCase word timings), `audio` (only
  for `output: "stream"`: base64 `f32le` bytes with `seq`, `timestamp`,
  `encoding`, `sampleRate`, `channels`), terminal `ended`/`cancelled`/`error`.
  `device` requests still receive events only and never audio bytes; Blab binary
  frames are dropped. Event timings stay on Blab's cumulative utterance
  timeline. Hub OpenAPI tags these routes `voice`.
- Aborting the streaming request (or cancelling its body, which sends
  `http.abort` over E2EE) sends Blab `stop` and closes the Blab socket promptly,
  including for device playback. `POST /v1/voice/speech/:utteranceId/stop` is an
  explicit idempotent stop route returning `{ stopped: boolean }`; the active
  stream receives Blab's `cancelled` event. Request bodies and streaming output
  use the normal `/v1` authentication and setup gates.

### Engine routing

`GET /v1/routing[?workspace=<path>]` returns the engine routing defaults for a
workspace and every scoped override; `PUT /v1/routing` updates or clears one
scope with `{ scopeType, scopeId?, adapter?, provider?, model?, workspace? }`.
`GET /v1/routing/catalog?adapterId=<kind>` returns the provider/model catalog
for one online adapter kind. The hub owns the engine token and maps the
engine's snake_case rows to the hub's camelCase DTOs. The CLI
`clara services engine routing show|set|clear` and the panel's Engine routing
card call these hub routes directly when the hub is running. See
[routing](../features/orchestration/routing.md).

### Themes

`GET /v1/themes` returns the verified theme catalog from every enabled registry
source: each entry names its `registryId`, `provider`, `product`, `version`,
`id`, `file`, `sha256`, `selected`, `shadowedBy`, priority, trust, signature,
and stale state. `GET /v1/themes/:registryId/:provider/:product/:version/:file`
returns the exact theme bytes after the hub re-verifies them against the hash
chain. Segments are URL-encoded and `..`, `.`, backslashes, and NUL are
rejected. The browser never fetches a registry source directly, and a custom
registry URL never reaches the client.

Registry source management and the verified package catalog use the hub routes
above. The CLI's `clara registry` source commands prefer the hub API when a
local hub is running and fall back to the shared `@clara/registry` core and the
same `~/.config/clara/config.json` when the hub is down; `clara update`,
`clara upgrade`, and `clara registry install` always stay local so bootstrap and
self-upgrade never require a running hub. The panel **Store** uses the hub
routes directly. See [registry behavior](../features/registry.md) and
[panel access](../features/panel/access.md).

### Lab bridge

`ALL /v1/lab/*` forwards to the lab service that runs next to the engine. It is
the only way a remote desktop reaches that service; the hub neither runs the lab
nor holds the engine token.

- **Path mapping.** `/v1/lab/state` maps to `/api/state` on the lab service, and
  `/v1/lab/runs/3/steps/step-1` maps to `/api/runs/3/steps/step-1`. Query
  strings are preserved. Only `/api` is reachable: `.`, `..`, backslashes, and
  NUL are rejected, and a path that normalizes outside `/api` returns
  `400 invalid_path`.
- **Authentication.** The route is device-authenticated like every `/v1` call.
  The hub adds `Authorization: Bearer <CLARA_LAB_TOKEN>` for the lab service and
  rewrites `Origin` to the lab's own origin, so the lab's loopback guard sees a
  same-origin request. The desktop never receives the lab token or the engine
  token.
- **Streaming.** `GET /v1/lab/stream` is a Server-Sent Events stream. The bridge
  passes the upstream body through without buffering, so lab events and run
  progress arrive live.
- **Limits.** Request bodies are capped at 16 MiB. The bridge forwards only
  `accept`, `content-type`, `x-clara-lab`, and `user-agent`, and returns only
  `content-type`, `cache-control`, `allow`, and `retry-after`.
- **Configuration.** `CLARA_LAB_URL` points the hub at the service (default
  `http://127.0.0.1:8791`); `off` disables the bridge. `CLARA_LAB_TOKEN` is the
  shared bridge token and must match the lab service. An unreachable or disabled
  service returns `503 lab_unavailable` with a readable message naming which case
  applies.
- **Service status and control.** `GET /v1/lab/service` probes the configured
  lab health endpoint and returns `{ state, error?, health?, controllable }`
  with `state` one of `running`, `stopped`, `disabled`, `unreachable`,
  `unauthorized`, or `error`. A reachable lab whose health reports
  `connected: false` or `lastError` stays `running` with `error` set.
  `POST /v1/lab/service/start` and `POST /v1/lab/service/restart` are hub-owned
  routes registered before the tunnel. When the configured lab endpoint is
  loopback, the hub is not containerized, and a live local `clara` supervisor is
  recorded, they persist `services.lab = true` in `composition.json`, send the
  matching supervisor control request, wait for the lab health endpoint, and
  return the fresh status. Otherwise they return `409 lab_control_unavailable`;
  supervisor failures return `503 lab_control_failed`. Remote labs and standalone
  `clara-server` hubs report `controllable: false`, and the desktop shows the
  `clara services lab start` or `clara services lab restart` command instead of
  a button.

### Harness routing

Every request is answered by one harness. The hub resolves it in this order:

1. An explicit `harnessID`, given as a query parameter or request field. A hint
   that names a harness that is no longer paired fails with `harness_missing`.
2. The thread record, for thread-scoped routes. Clara records which harness
   owns each thread it has listed, so `messages`, `prompt`, `command`, `fork`,
   `view`, `context`, permissions, and forms need no hint. If the record is
   missing, the client must send `harnessID` or the request fails with
   `harness_required`.
3. The Location that holds the directory, for directory-scoped routes such as
   files, VCS, skills, references, locations, git history, and permissions. If
   no Location matches, or two harnesses link the same path, the request fails
   with `harness_required` or `harness_ambiguous` and lists the candidate
   `harnessIDs` instead of guessing across machines.

There is no fallback harness. Catalog, harness info, events, and
available-project requests must name their harness; the hub never chooses the
first paired or most recently used adapter.

`harnessID` is a hub routing hint and is never forwarded to the adapter. A Space
or Project list ignores it because that list always fans out; see below.
`POST /v1/threads` accepts an optional `harnessID` and otherwise resolves the
parent thread or a unique directory Location. If none of those name a harness,
it fails with `harness_required`. It also accepts hub-owned `projectID` and
`locationID` hints for forwarded threads: the hub validates that the Location
belongs to the Project in the same Space and on the chosen harness, strips both
fields before forwarding, and binds the created thread to that Clara home even
when the harness reports `global` or an unlinked worktree record. Scoped Thread
lists include those explicitly homed threads even when the harness project
record is not linked.

`PATCH /v1/threads/:threadID` with `archived` mirrors the state onto every
non-fork sub-agent thread below it, for both archive and reopen. The hub reads
that tree from the owning harness before forwarding the parent write, so a
harness that hides an archived parent from its own list cannot break the walk.
A one-time backfill applies the same cascade to parents archived before this
behavior existed.

`POST /v1/threads/archive` takes `{ jobID, threadIDs }` with 1–500 public IDs
and archives each thread independently, eight at a time. The 200 response is
`{ jobID, failed }`, where `failed` lists the requested IDs that were not
archived: an unknown thread, an offline or rejecting harness, or work not
finished within 20 seconds. A thread the harness no longer has counts as
archived. There is no rollback. The hub echoes the client's `jobID` and logs it
but stores no job. It marks sub-agent threads archived with their parent, then
writes them to the harness. Cases are not updated because linked membership is
read from the thread tree and archive state does not remove membership.

### Spaces, projects, and locations

Space, Project, and Location IDs are hub-owned. A Space is the container, not a
directory. Its Projects are directories or repositories, and each
Project's Locations are `(harness, directory)` links in
`clara_project_locations`; `harness_project_links` maps each Location to every
harness project record for that directory. `POST /v1/spaces` creates the
container by name; `POST .../devices` with `{ hostID }` adds a Device to it.
`POST /v1/spaces/:spaceID/projects` takes a `directory` and either a `hostID`,
which binds every harness on a Device already in the Space, or a `harnessID`,
which binds one harness and adds its Device. It answers `409 repository_match`
with `details.projectID` when the folder is a copy of a repository in the Space;
repeat it with that `projectID` to join or `separate: true` to keep it apart.
`404 directory_not_found` means no online harness there has the folder. When a
harness is online the hub resolves the directory through `locations`, links every
matching harness project record, and stores a snapshot for display. When it is
offline the Location stays unresolved until `POST /v1/spaces/:spaceID/sync`.

A Space owns its name, icon, startup script, archive state, and default Project;
Clara stores the startup script but does not execute it. A Project owns
its canonical directory, label, default Location, and Locations; `PATCH /v1/spaces/:spaceID/projects/:projectID` updates a Project and
`PATCH /v1/spaces/:spaceID/projects/:projectID/locations/:locationID` updates one
Location.

`ClaraSpace.mergeSuggestions` groups Projects that hold one repository, oldest
first. `POST .../merge` with `{ from }` moves the other Project's Locations,
threads, retained history, and Cases in one transaction and cannot be undone;
`PATCH` with `keepSeparate: true` stops the suggestion. `POST .../move` with
`{ spaceID }` moves a Project and the same data to another Space, and returns
`{ space, projectID, merged, cases }`. It keeps the Project ID unless the target
already has one of its folders on the same Device; then that Project absorbs it
(`merged: true`). It makes no harness call. `409 project_conflict` means the
folders or harness records belong to other Projects there, and nothing changed. `POST .../relink` with
`{ hostID, from, directory, force? }` follows a moved folder: every online
harness must resolve it before anything is written, another repository needs
`force` after `409 repository_mismatch`, and the earlier harness records stay
linked so their threads remain listed. A Location reports `missing` while its
harness cannot find the folder.

Location-scoped adapter calls use a flat `directory` query parameter. The
adapter translates it into its harness's own wire shape; the hub must not send
OpenCode's nested `location[directory]` form. If a Location resolves to a harness
project record already linked to another Clara Project in the Space, the hub
reports `project_conflict` and leaves the existing links and threads alone.
Copies of one repository may share a record, and then the thread's directory
decides its Project; the catch-all `global` record never conflicts. A successful sync removes links that the harness no longer
reports for that Location.

`GET /v1/directories?harnessID=&path=` lists host directories for one paired
harness and `POST /v1/directories` with `{ harnessID, parent, path }` creates a
directory under an absolute existing parent, with `path` a relative path such as
`work/app` whose missing intermediate directories are created recursively. Both
require an explicit `harnessID`, forward to the adapter's `/directories` route,
and are capability-gated on `directories.list` / `directories.create`; a missing
flag returns `409 unsupported`. `GET` defaults to the adapter user's home and
returns canonical absolute directories; `POST` returns `{ name, path }` or
`already_exists` when the target exists. The Add project folder picker uses
`client.directory.list({ harnessID, path? })` and
`client.directory.create({ harnessID, parent, path })`.

`GET /v1/spaces` reads Clara only; the harness project list never creates, hides,
or archives a Clara Space or Project. Harness archive state is therefore
invisible to Clara visibility. `POST .../archive` and `.../unarchive` set the
Clara flag and signal every linked harness; `DELETE ?mode=propagate` signals
every linked harness before removing the container, while `mode=disconnect`
removes only Clara state. Per-harness failures are returned in the result and do
not roll back the Clara action.

### Space- and Project-scoped lists

`GET /v1/threads?space=` accepts a Clara Space ID and fans out to every harness
that owns a record linked to the Space's Projects and their Locations; `?project=`
narrows the same fan-out to one Project. Each
page is overlaid with the harness that produced it, then merged, deduplicated,
and ordered by `time.updated`. Paging uses a hub-owned composite cursor that
keeps one cursor per harness project record, so every record is visited exactly
once and no row repeats. A thread list is metadata-only: each row carries the hub overlay
and optional inline `signals` mailbox summary (last speaker, awaiting input,
last error, and plan reply); the hub does not merge saved history rows on
success and does not read messages, forms, manifests, or logs for grouping. If
the adapter list request fails while retained history is enabled, the hub serves
saved captured rows with `saved: true` and `history` capture metadata for the
same Space, Project, archive, search, and limit filters; those rows are never
reported as running.

A harness that is offline, unpaired, or failing contributes no rows instead of
failing the whole list. When the Space spans more than one harness, or any
harness failed, the response carries `harnesses[]` with `harnessID`, `label`,
`kind`, `online`, `ok`, and an error `code` and `message` for the failures. The
list fails with a harness error only when no linked harness answers at all.
`project_unmapped` is reserved for a Clara Project with no linked record on any
paired harness; an unlinked Location is resolved once through the harness
location and retried before that error is returned. The hub never forwards a
Clara ID to a harness.

`GET /v1/threads/signals?threads=id@updated,...` answers mailbox signals for up
to 100 threads in one request from the persisted hub thread summary; unknown
threads and threads without a summary are omitted. The summary is persisted in
hub thread metadata and updated live from harness turn and form events, user
prompts, and the newest message page loaded on open, so a sidebar can group
threads without fetching messages or forms. The `updated` stamp is accepted for
wire compatibility; the browser normally reads each row's inline `signals` and
refreshes the list only on turn-boundary, form, and metadata events. A thread
without a summary keeps the Attention fallback until opened or observed.

`GET /v1/threads/:threadID/notes` returns the hub-owned scratch pad note as `{ threadID, body, revision, updatedAt }`; a thread with no saved note returns an empty `body`, revision `0`, and `null` `updatedAt`. `PUT` accepts `{ body, expectedRevision? }`, stores up to 64 KiB of UTF-8 plain text, increments `revision`, and returns the saved note. A supplied `expectedRevision` that no longer matches returns `409 thread_notes_conflict` with the current note in `error.details` instead of overwriting it. Notes are keyed by the public thread ID, never call an adapter, stay readable while the owning harness is offline, start empty for forked threads, and are removed when the thread is deleted.

`GET /v1/threads/:threadID/stars` returns the hub-owned message stars as `{ threadID, messageIDs }`. `PUT` and `DELETE /v1/threads/:threadID/stars/:messageID` add and remove one star; both are idempotent and return the same shape, so two devices never overwrite each other. A question answer is starred as `question:<toolID>`. Each change publishes `thread.stars.updated` on the harness event stream. Like notes, stars never call an adapter, start empty for forked threads, and are removed with the thread.

`GET /v1/model-favorites` returns the hub-owned favorite models as `{ favorites }`. `PATCH /v1/model-favorites` accepts optional `add` and `remove` arrays of `{ harnessKind, providerID, modelID }` triples and returns the updated list. Both operations are idempotent, so devices can toggle different favorites without overwriting each other. The hub stores the exact machine-ID triple without requiring a catalog or adapter to be online; clients resolve available copies from their live catalogs. Favorites are never stored in browser storage, and the route never calls a harness.

`GET /v1/threads/:threadID/artifacts` lists files outside the project that the
thread's agent made or changed as `{ data, truncated }`, newest first and at most 100. `GET /v1/threads/:threadID/artifacts/:artifactID` reads one: text as a UTF-8
preview of up to 512 KiB, and other files as base64. `raw=true` returns the exact
bytes as base64. A file over 5 MiB returns empty `content` with `truncated`. The
adapter serves an ID only while the file is on that thread's list. Clients name an
ID and never a path, so the hub can later serve a kept copy through the same route.

`GET /v1/usage?harnessID=&directory=` returns the harness account's subscription
plan usage as `{ data }`: the plan's `providerID`, its name, and each limit
window's used percentage and reset time. `data` is `null` when the account has no
readable plan. Only adapters with the `usage` capability serve it, and no
provider credential crosses the hub.

`GET /v1/vcs/summary` returns a directory's adapter summary, or `null` when
there is no version control. It carries the provider, branch or detached short
commit, `base` with the local branch the work started from and its merge-base commit hash,
dirty state and changed-file count, nullable nonnegative `ahead` and `behind`
counts (`behind` counts commits on the base branch not in HEAD), linked
worktree name, and primary remote fetch and push URLs.

`GET /v1/vcs/diff` forwards a `GET` to the adapter's `/vcs/diff` route with
`mode` (`working`, `branch`, or `committed`), an optional `base`, and an
optional nonnegative `context` including `0` (the adapter runtime clamps it to
`0..20`). Invalid query parameters on the Git and VCS routes return
`400 invalid_query` in the API error shape `{ error: { code, message } }`.

`GET /v1/git/log` is the only host command Clara runs, and it runs on the
Location's harness, not on the hub host. It takes the thread `directory` and a
validated `base` commit hash, builds a fixed `git log <base>..HEAD -n 10`
command with a machine-readable `--format`, resolves the harness that owns that
directory, and forwards the command through that adapter's shell capability.
There is no arbitrary shell endpoint.

### Thread deletion

`DELETE /v1/threads/:threadID` is always accepted and idempotent: it returns
`204` for a known thread, a pending or already-deleted thread, and an unknown
ID, and it never refuses because the harness is offline, missing, or rejects
its own delete. The hub immediately removes the Clara copy — the
`clara_threads` registry row, retained history and transcript, notes, stars, and
Case links — and records a durable pending delete holding the public ID, harness
ID, and harness thread ID. Until the adapter delete settles, the thread is
hidden from live and saved lists, search, direct reads (`GET /v1/threads/:threadID`
returns `404 thread_unknown`), messages and context, the monitor, activity and
running, inbox and permissions, push notifications, saved history, Case trees,
and event streams; late adapter events never recreate it.

The hub attempts the adapter delete while that adapter is online and retries on
hub start, adapter reconnect, and capped backoff while the pending record
exists. A successful response or adapter `404` clears the pending record.
Adapter failures, local cleanup failures, and retry failures are logged through
the hub activity log (`GET /v1/logs`) with the thread/public IDs, harness/native
IDs, failure code and message, and cause. Deleting a known thread broadcasts a
hub-originated `thread.deleted` event carrying the public thread ID to
connected clients, including on the hub-wide `GET /v1/events` stream without
`harnessID`.

### Cross-harness activity

`GET /v1/activity/threads` is the read-only cross-harness view. Pass `space`
with a Clara Space ID to scope the fan-out to that Space: the hub resolves the
Space's Projects and Locations, reads only the harnesses that host them, overlays
the result with Clara Space, Project, title, archive, and snooze metadata, and
keeps only threads whose overlaid Space matches. Without `space`, the endpoint
keeps the legacy unscoped fan-out for older clients.

For each scoped harness it asks for `/threads/active`, pending
`/permissions`, and every page of non-archived `/threads`. The response contains
threads in Attention or Working (mailbox `inbox` or `outbox`); archived and snoozed threads are dropped.
Per-harness status stays in the response so offline or partially failing Space
harnesses do not hide results from the others. Each thread also carries the
hub's inline mailbox signals and, within the per-harness plan budget, its newest
completed to-do plan from a bounded assistant-message page, falling back to
the thread context when the plan predates that page. Plan lookups are cached per
harness and thread; pass `?refresh=true` to bypass the plan cache. The browser
polls this endpoint rather than expecting a cross-harness event stream.

`GET /v1/activity/running` remains as a deprecated alias that returns only the
threads the harness reports as running and accepts the same optional space or
project scope, so an older cached client still works.

`GET /v1/threads/waiting` returns the threads that still own running background
work after their turn settles, as `{ [threadID]: { type: "background", count } }`.
It is separate from `/v1/threads/active`: a waiting thread has no interruptible
turn, but clients pulse its existing status mark and keep it visibly active.
The hub derives it from the same harness background snapshots and live
`thread.background.*` events that feed Running, and only asks adapters that
advertise the `background` capability.

`GET /v1/activity/running-tools` returns in-flight tool rows plus per-harness
status. Each harness entry carries structured `hostInfo` and, when a live
sample is available, `resources` from the shared host-metrics cache also used
by the panel; the response carries `hubMachine` with the hub host's optional
hostname. Offline harnesses stay in the list for device status but contribute
no tool rows. The flat `host` summary remains for older clients.

### Closing work

Closing work aggregates every running thread and background job a closing
desktop client may stop across online harnesses. `GET /v1/threads/active` keeps
its shape and now includes running subthreads from adapters.

- `GET /v1/threads/closing` returns `{ threads, background }` with public Clara
  thread IDs. Each `ClaraClosingThread` carries `threadID`, `harnessID`,
  `rootThreadID` (the public top-level ancestor), optional `parentID` (the public
  parent of a delegated subthread), and optional `title`; forks are top-level, so
  their `rootThreadID` is their own ID. Each `ClaraClosingBackground` carries
  `threadID` (the owning thread), `harnessID`, `workID`, `kind`, `name`, optional
  `command`, `description`, and `summary`, and `stoppable`. The route reads each
  online harness's `/threads/active` for running threads, including running
  subthreads, and, for harnesses advertising `background`, its
  `/threads/background` work. `stoppable` is true only when the adapter advertises
  both `background` and `backgroundStop`. A delegated subagent that a harness
  reports both as a running subthread and as background agent work on its parent
  is listed once as the subthread. Threads dedupe by harness and public thread ID,
  and background work dedupes by harness, owning thread, and work ID. A harness
  whose active read fails is omitted when another succeeds; the route fails with
  the upstream error only when every active read fails. With no online harnesses
  it returns empty lists.
- `POST /v1/threads/closing/stop` accepts
  `{ threads?: string[], background?: [{ threadID, workID }] }`, with duplicates
  collapsed. It reloads current closing work, ignores requested items that are
  already gone, stops the rest, and returns the refreshed `{ threads, background }`
  that remains. Primary threads stop through their adapter's interrupt and are
  recorded as closed for resume. A subthread stops through its own interrupt
  without marking the child for resume; on success the hub records the top-level
  `rootThreadID` as closed for resume even when the parent was idle, so a later
  client open can resume the parent. Stoppable background work stops through
  `POST /threads/:threadID/background/:workID/stop`; non-stoppable background
  work is never sent a stop request and stays in the response with
  `stoppable: false`. Failed thread stops and background stops that were
  rejected, reported `stopped: false`, or could not reach an online capable owner
  stay in the remaining response; individual failures never fail the request, and
  requests for items already gone are ignored.
- Background stops are not recorded for resume, and subthreads never resume
  independently. Forks are top-level and may resume. When the resume setting is
  off, stopped work stays stopped. The next
  `POST /v1/thread-resume/client-opened` releases threads marked closed by the
  closing client. See [resuming](../features/threads/resume.md).

Both closing routes are registered with `hono-openapi` under the `threads` tag
(`getClosingWork` and `stopClosingWork`); the stop body is validated by
`claraClosingStopRequestSchema` and both responses resolve
`claraClosingWorkSchema`. See [desktop close](../features/desktop.md) and
[settings](../features/settings.md).

### Cases

Cases are always available, Space-scoped collections of threads with a log. They
have no settings, automatic creation, background summaries, plans, completion,
or lifecycle transitions.

`POST /v1/cases` accepts `{ spaceID, name, description?, threads? }` and returns
`ClaraCaseDetail` with `201`. Initial threads are optional and must resolve in
the same Space. `GET /v1/cases` lists Cases, most recently updated first. Filters
are `space`, `view` (`open` or `archived`, default `open`), `limit`, and the pair
`harnessID` plus `threadID` to return only Cases containing that thread.

`GET /v1/cases/:caseID` returns `ClaraCaseDetail` with the summary, all included
threads, and logs. Stored links are explicit only. Each thread reports whether
it is `explicit` and, when an ancestor also includes it, `inheritedFrom`.
Descendants come from the current thread tree, so a subthread created later
appears without a link write. A thread can belong to several Cases.

`PATCH /v1/cases/:caseID` changes `name` and/or `description`.
`POST .../close` sets `closedAt`; `POST .../reopen` clears it. A
closed Case rejects updates, link changes, and log writes with
`409 case_closed`. Closing or deleting a Case never changes its threads.
`DELETE /v1/cases/:caseID` removes the Case, its explicit links, and its logs
and returns `204`.

`POST .../threads` accepts `{ threads: [{ harnessID, threadID }] }`;
`DELETE .../threads/:harnessID/:threadID` removes one explicit link. Removing a
link leaves membership in place when another linked ancestor includes the
thread. A missing or cross-Space thread reference fails the request atomically.

`POST .../logs` accepts `{ category, body }` and records the hub owner as the
human author. `PATCH .../logs/:logID` changes `category` and/or `body` and
`DELETE .../logs/:logID` removes the entry. Authors are immutable snapshots with
kind, ID, and name; agent entries also carry their source thread. Category is
free text. Link and lifecycle actions do not create log entries.

The former Case settings, catalog, notes, plan, close, reopen, retry, and summary
routes are removed. The migration replacing this model drops old Case tables,
Case revisions/steps, and related settings without touching threads or
messages. Thread reads no longer carry a hub-owned `caseID`; membership is read
from the Cases API and can contain several Cases. See
[cases.md](../features/cases.md).

## Authentication

| Transport        | Authentication                          |
| ---------------- | --------------------------------------- |
| WebSocket        | E2EE device connection                  |
| Loopback HTTP    | `Authorization: Bearer <token>`         |
| Read-only client | bearer token plus `x-clara-readonly: 1` |

The hub generates `api.token` in the hub config directory with mode `0600`. Set
`CLARA_API_TOKEN` or `CLARA_API_TOKEN_FILE` to override it. The browser never
receives the token.

The WebSocket bridge marks its internal API requests with `x-clara-agent: 1`.
The loopback adapter strips that header before forwarding, so a local HTTP
client cannot bypass the bearer token by forging it.

The API rejects non-GET methods when the read-only header is present. The
read-only MCP uses that header for every call.

Every `/v1` route uses the same device or loopback authentication and setup
gate. Host-action routes execute only on the hub host, whether the caller is a
local tool, the served panel, or a remote `/hub` client; the panel gateway
applies its mutation guard to `/v1/*` mutations as well. Mutations that require
a running hub report a clear hub-down error rather than falling back to
SQLite or local state.

### Panel authentication

The hub API owns panel owner authentication: `GET /v1/panel-auth/status`
reads the signed-in state, `POST /v1/panel-auth/login` signs in,
`POST /v1/panel-auth/setup` creates the first owner or completes a host reset,
`POST /v1/panel-auth/password` changes the password, and
`DELETE /v1/panel-auth/login` revokes the session. An existing session travels
in `x-clara-panel-session`.
Login, setup, and password return `{ user, token, maxAgeSeconds, remember }`;
logout returns `{ ok: true }`. Before an owner exists, only `/health` and
panel-auth status, login, and setup are allowed; every other API path returns
`503 setup_required`.

### Panel gateway

The served panel process on `127.0.0.1:8790` is static assets, health, and a
browser-session gateway for `/v1`. It enforces loopback-only access,
`Host`/`Origin`/`Sec-Fetch-Site` checks, and the mutation guard
(`x-clara-panel: 1` with JSON content type). Public `/v1/*` requests require a
valid `clara_panel_login` cookie session, except the panel-auth setup flow. The
gateway translates the cookie to the hub panel-auth session, forwards to the
private loopback hub API host on `127.0.0.1:8792` using the launch-token handoff
and internal trusted auth, and sets or clears the `HttpOnly` cookie on sign-in,
setup, password change, and logout. Auth responses from the served gateway strip
the raw `token` and `maxAgeSeconds` fields. The gateway has no panel business
handlers and no tunnel: `/panel` and `/panel/api/v1/*` return `404`.

The private `127.0.0.1:8792` host answers only `/health` and forwards
launch-token-authenticated `/v1` requests to the hub API. It works during
first-run setup before transports start, enforces the same setup gate, and
serves no panel API routes; every other path returns `404`.

The bundled `/hub` route calls hub `/v1` APIs directly over the paired E2EE
connection through `@clara/api-client`; it stores the panel login token and
sends it as `x-clara-panel-session` while the served panel keeps the
`HttpOnly` cookie. Every panel view uses those hub routes, including panel
auth/login/setup/password/logout, Overview status and Logs events, live client
snapshot and browser pairing, device management, adapter pairing and installs,
harness controls, SSH links, orchestration and routing, Store sources and
catalog, host services, interfaces, runners, features, connection stop, traffic
monitoring, client sync, config, relay and optional Cloudflare deployment, push
storage, retained history, and the read-only thread monitor.

The former `/v1/hub-panel` tunnel and every `/panel/api/v1/*` route, including
the old compatibility paths for routing, registries, store, status, login,
setup, password, devices, harnesses, install, SSH links, orchestration, features,
agent, monitoring, sync, config, relay, push, history, cases, and threads, are
retired and return `404`. The public panel returns `404` for `/panel` paths. A
bundled `/hub` client keeps working while the panel service is off because it
uses the hub API over E2EE; only the served panel page and its gateway depend on
the panel service process.

## OpenAPI and Swagger

- `GET /openapi.json` returns the OpenAPI 3.1 document.
- `GET /docs` serves Swagger UI.
- Request params, queries, and bodies are zod-validated.
- Response schemas are Clara-owned zod schemas in `@clara/api-contract`,
  registered directly with `hono-openapi`'s resolver. There is no generated
  schema file or regeneration step.
- Closing work routes are registered with `hono-openapi` under the `threads` tag:
  `GET /v1/threads/closing` (`getClosingWork`) and
  `POST /v1/threads/closing/stop` (`stopClosingWork`), with `ClaraClosingWork`
  responses and a zod-validated `ClaraClosingStopRequest` body.

`@opencode/client` is an implementation detail of `apps/adapters/opencode` and `tools/lab`. The hub has no OpenCode dependency.
The web, `@clara/api-client`, and `@clara/api-contract` use the Clara DTOs and
must not import it.

## Client SDK

`@clara/api-client` is a fetch-based SDK for the hub API. It follows the familiar
harness method names but returns Clara DTOs from `@clara/api-contract`. A Thread
is a `ClaraThread`, and every thread-scoped call takes a `threadID`. Pass the
E2EE transport's `fetch` in the browser, or global `fetch` with a bearer header
in Node and MCP tools.

```ts
const client = createClaraClient({ fetch: transport.fetch })

const spaces = await client.space.list()
const projects = spaces[0]?.projects ?? []
const thread = await client.thread.get({ threadID })
for await (const event of client.event.subscribe()) {
  // handle a ClaraEvent
}
```

`ClaraApiError` carries `status`, `code`, `message`, and `details`.
`@clara/api-client` exposes typed methods for the hub controls, configuration,
relay and optional Cloudflare deployment, push storage, retained history, Case
settings and catalog, thread monitor, orchestration, install, harness-control,
SSH-link, host service, interface, and runner routes; the request and response
DTOs and zod schemas live in `@clara/api-contract`.

## Errors

Errors use one envelope:

```json
{
  "error": {
    "code": "harness_unconfigured",
    "message": "No harness connection is configured. Set one up in the hub panel."
  }
}
```

Common codes are `unauthorized`, `read_only`, `setup_required`, `disabled`,
`harness_unconfigured`, `harness_offline`, `harness_auth`, `harness_missing`,
`harness_ambiguous`, `harness_not_found`, `upstream_error`, `upstream_invalid`,
`project_unmapped`, `space_exists`, `project_exists`, `project_conflict`,
`invalid_project`, `lab_unavailable`, `lab_control_unavailable`,
`lab_control_failed`, `invalid_path`, `case_not_found`, `case_busy`,
`case_partial_failure`, `cases_unavailable`, `invalid_step`, `thread_not_linked`,
`not_found`, `invalid_query`, `invalid_body`, `install_unavailable`,
`controls_unavailable`, `agent_stopped`, `threads_unavailable`, `threads_failed`,
`catalog_failed`, `token_required`, `env_managed`, `deploy_in_progress`,
`cloudflare_unauthorized`, `cloudflare_unavailable`, `cloudflare_failed`,
`deploy_failed`, `ssh_links_unavailable`, `ssh_link_not_found`,
`host_actions_unavailable`, `host_command_unavailable`, `host_action_failed`,
`host_action_timeout`, `host_action_invalid`, `service_log_not_found`,
`runner_log_not_found`, `orchestrator_container`, `orchestrator_external`,
`orchestrator_unavailable`, `orchestrator_unhealthy`, `orchestrator_unresponsive`,
`orchestrator_port_busy`, and `orchestrator_stop_failed`. Install validation
errors include `invalid_kind`, `invalid_method`, `invalid_pairing_code`,
`invalid_ssh_target`, `invalid_container`, `invalid_opencode_url`, and
`invalid_field`. `harness_ambiguous` includes the candidate `harnessIDs` in
`details` so a caller can retry with an explicit scope.

## Read-only MCP

`packages/api/mcp` is a stdio MCP bridge to the loopback API. It exposes only read
tools, sends `x-clara-readonly: 1`, and is intended for agents testing frontend
code against live data. It bridges `/v1` only: it has no registry-source tools,
and registry administration is outside its scope. The theme catalog and
theme-file routes are `/v1` reads but are not currently exposed as MCP tools.
The Git history tool (`clara_git_log`) takes a `directory` and a validated `base`
commit hash — not `since` or `until` — and returns up to ten commits in
`base..HEAD`.

```bash
pnpm task checkout mcp install --api
```

The installer adds `mcp.clara-api` to the OpenCode config. The bridge reads the
token from `CLARA_API_TOKEN_FILE` or the hub config directory and connects to
`CLARA_API_URL` (default `http://127.0.0.1:8788`).

## Related

- [overview.md](overview.md)
- [relay.md](relay.md)
- [e2ee.md](e2ee.md)
- [capabilities.md](../features/capabilities.md)
