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

| Area        | Endpoints                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Meta        | `GET /v1/info`, `GET /v1/harness/info`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Panel auth  | `GET /v1/panel-auth/status`, `POST, DELETE /v1/panel-auth/login`, `POST /v1/panel-auth/setup`, `POST /v1/panel-auth/password`                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Hub         | `GET /v1/status`, `GET /v1/logs`, `GET /v1/clients`, `GET /v1/devices`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Devices     | `POST /v1/devices/pairings`, `DELETE /v1/devices/pairings/:id`, `PATCH /v1/devices/:id`, `DELETE /v1/devices/:id`, `POST /v1/devices/:id/purge`, `POST /v1/devices/revoke-all`                                                                                                                                                                                                                                                                                                                                                                          |
| Harness     | `GET /v1/harnesses`, `POST /v1/harness/pairings`, `DELETE /v1/harness/pairings/:id`, `GET /v1/harness/adapters/:kind`                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Activity    | `GET /v1/activity/threads?space=`, `GET /v1/activity/running-tools?spaces=`, `GET /v1/activity/running?space=` (deprecated alias)                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Cases       | `POST /v1/cases`, `GET /v1/cases?space=&status=&limit=`, `GET /v1/cases/:caseID`, `PATCH .../notes`, `POST .../plans/refresh`, `.../plans/request`, `.../close`, `.../reopen`, `.../retry`, `DELETE /v1/cases/:caseID`                                                                                                                                                                                                                                                                                                                                  |
| Spaces      | `GET /v1/spaces`, `GET /v1/spaces/:spaceID`, `POST /v1/spaces`, `PATCH/DELETE /v1/spaces/:spaceID`, `POST .../archive`, `.../unarchive`, `.../sync`, `GET .../projects/available`, `GET /v1/harnesses`, `GET /v1/locations`                                                                                                                                                                                                                                                                                                                             |
| Projects    | `POST /v1/spaces/:spaceID/projects`, `PATCH /v1/spaces/:spaceID/projects/:projectID`, `PATCH/DELETE /v1/spaces/:spaceID/projects/:projectID/locations/:locationID`                                                                                                                                                                                                                                                                                                                                                                                      |
| Threads     | `GET /v1/threads?space=`, `GET /v1/threads?project=`, `POST /v1/threads`, `GET /v1/threads/active`, `GET /v1/threads/signals`, `GET/PATCH/DELETE /v1/threads/:threadID`, `POST .../fork`, `.../move`, `.../view`, `.../prompt`, `.../synthetic`, `.../command`, `.../interrupt`, `.../retract`, `DELETE .../retract`, `POST .../retract/commit`, `.../compact`, `.../agent`, `.../modes`, `.../mode`, `.../model`, `GET .../context`, `GET /v1/history/threads`, `POST /v1/history/threads/:threadID/capture`, `DELETE /v1/history(/threads/:threadID)` |
| Messages    | `GET /v1/threads/:threadID/messages`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Forms       | `GET /v1/threads/:threadID/forms`, `POST .../forms/:formID/reply`, `DELETE .../forms/:formID`                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Inbox       | `GET /v1/threads/:threadID/inbox`, `DELETE .../inbox/:inboxID`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Permissions | `GET /v1/permissions`, `POST /v1/threads/:threadID/permissions/:requestID/reply`                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Catalog     | `GET /v1/agents`, `/v1/models`, `/v1/providers`, `/v1/commands`, `/v1/skills`, `/v1/references`                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Files       | `GET /v1/files/find`, `GET /v1/files/list`, `GET /v1/files/read`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Directories | `GET /v1/directories?harnessID=&path=`, `POST /v1/directories`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| VCS         | `GET /v1/vcs`, `/v1/vcs/summary`, `/v1/vcs/base`, `/v1/vcs/status`, `/v1/vcs/diff`                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Worktrees   | `GET /v1/worktrees`, `POST /v1/worktrees/refresh`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Clara       | `GET /v1/git/log`, `GET /v1/events`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Routing     | `GET /v1/routing`, `PUT /v1/routing`, `GET /v1/routing/catalog?adapterId=`                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Registry    | `GET /v1/registry-sources`, `POST /v1/registry-sources`, `GET /v1/registry-sources/:id`, `PATCH /v1/registry-sources/:id`, `DELETE /v1/registry-sources/:id`, `POST .../:id/check`, `GET /v1/registry/catalog`                                                                                                                                                                                                                                                                                                                                          |
| Themes      | `GET /v1/themes`, `GET /v1/themes/:registryId/:provider/:product/:version/:file`                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Lab         | `GET /v1/lab/service`, `POST /v1/lab/service/start`, `POST /v1/lab/service/restart`, `ALL /v1/lab/*` (lab service status/control and authenticated bridge to the lab service next to the engine)                                                                                                                                                                                                                                                                                                                                                        |

`GET /v1/events` streams one harness and requires `?harnessID=`. A client that
needs every harness opens one stream per online harness. The wire payloads are typed as the Clara `ClaraEvent` union from
`@clara/api-contract`; adapters translate their harness events into that union.
Web Push is supervised apart from the browser: while the hub runs, it keeps one
event stream per online harness, so a closed client is still notified for
threads on any paired harness.

### Hub status and logs

`GET /v1/status` returns the composite hub read snapshot: `apiVersion`,
`generatedAt`, `agent`, `config`, `harness`, `harnesses`, `local`, `relay`,
`clients`, `devices`, `push`, `controls`, `storage`, `traffic`, and optional
`harnessPairings`. It omits panel auth and log events, and redacts secrets and
error details. `GET /v1/logs` returns `{ generatedAt, events }`, the hub
activity log with secrets redacted. Harness events stay on the `/v1/events`
SSE stream.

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
full offer. The body accepts `kind` (`opencode|claude|pi`), optional `method`
(`local|ssh|docker`), `transport` (`local|relay|docker|forward`), `wsUrl`,
`opencodeUrl`, `harnessPath`, `registryId`, and `forward` with the SSH target
fields (`alias`, `hostname`, `user`, `port`, `remotePort`). `method` describes
where the installer runs, `transport` overrides the relay/local/Docker choice
derived from it, and `wsUrl` sets a direct address for local or Docker
transport. `harnessPath` optionally overrides the binary path for Claude Code
(`--claude-path`) or Pi (`--pi-path`) and is ignored by other adapters. The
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
targets the hub still starts server-side install jobs on the legacy panel routes
until the next panel phase: `GET /panel/api/v1/install` (install info) and
`GET /panel/api/v1/install/targets` return registry availability and hub SSH and
Docker targets, `POST /panel/api/v1/install/jobs` starts a job, `GET
.../jobs/:id` polls status and logs, and `DELETE .../:id` cancels. The old
`POST /panel/api/v1/install` adapter-offer handler was removed; `local` runs on
the hub machine, `docker` against Docker on the hub machine, and `ssh` from the
hub machine with the hub user's SSH config and agent; jobs time out and are
cancelled on hub shutdown. SSH forwards and remote commands use
`StrictHostKeyChecking=accept-new` and batch auth, and Forward pairings derive
`ws://127.0.0.1:<remotePort>/ws` (default remote port 8788). Dev/local registry
sources over HTTP on loopback or a private/local network are supported.

Registry source management and the read-only package catalog are hub routes
under `/v1/registry-sources` and `/v1/registry/catalog`; the panel's **Store**
calls these routes directly. See [registry.md](../features/registry.md).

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

There is no fallback harness. Catalog, harness info, events, worktrees without a
Project, and available-project requests must name their harness; the hub never
chooses the first paired or most recently used adapter.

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

### Spaces, projects, and locations

Space, Project, and Location IDs are hub-owned. A Space is the container, not a
directory. Its Projects are directories grouped by canonical path, and each
Project's Locations are `(harness, directory)` links in
`clara_project_locations`; `harness_project_links` maps each Location to every
harness project record for that directory. `POST /v1/spaces` creates the
container by name; `POST /v1/spaces/:spaceID/projects` adds a directory on a
paired harness and creates or reuses the Project for its canonical path. When the
harness is online the hub resolves the directory through `locations`, links every
matching harness project record, and stores a snapshot for display. When it is
offline the Location stays unresolved until `POST /v1/spaces/:spaceID/sync`.

A Space owns its name, icon, startup script, archive state, and default Project;
Clara stores the startup script but does not execute it. A Project owns
its canonical directory, label, default Location, and Locations; `PATCH /v1/spaces/:spaceID/projects/:projectID` updates a Project and
`PATCH /v1/spaces/:spaceID/projects/:projectID/locations/:locationID` updates one
Location. The web client does not expose an inline Project rename even though the
Project update endpoint accepts a label.

Location-scoped adapter calls use a flat `directory` query parameter. The
adapter translates it into its harness's own wire shape; the hub must not send
OpenCode's nested `location[directory]` form. A harness project record has one
Clara owner: if a Location resolves to a record already linked to another Clara
Project, the hub reports `project_conflict` and leaves the existing links and
threads alone. A successful sync removes links that the harness no longer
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

`GET /v1/threads?space=` and `GET /v1/worktrees?space=` accept a Clara Space ID
and fan out to every harness that owns a record linked to the Space's Projects
and their Locations; `?project=` narrows the same fan-out to one Project. Each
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
without a summary keeps the Inbox fallback until opened or observed.

`GET /v1/git/log` is the only host command Clara runs, and it runs on the
Location's harness, not on the hub host. The hub builds a fixed `git log`
command from validated timestamps and the thread directory, resolves the
harness that owns that directory, and forwards the command through that
adapter's shell capability. There is no arbitrary shell endpoint.

### Cross-harness activity

`GET /v1/activity/threads` is the read-only cross-harness view. Pass `space`
with a Clara Space ID to scope the fan-out to that Space: the hub resolves the
Space's Projects and Locations, reads only the harnesses that host them, overlays
the result with Clara Space, Project, title, archive, and snooze metadata, and
keeps only threads whose overlaid Space matches. Without `space`, the endpoint
keeps the legacy unscoped fan-out for older clients.

For each scoped harness it asks for `/threads/active`, pending
`/permissions`, and every page of non-archived `/threads`. The response contains
threads in the Inbox or Outbox; archived and snoozed threads are dropped.
Per-harness status stays in the response so offline or partially failing Space
harnesses do not hide results from the others. Each thread also carries the
hub's inline mailbox signals and, within the per-harness plan budget, its newest
completed `todowrite` plan from a bounded assistant-message page, falling back to
the thread context when the plan predates that page. Plan lookups are cached per
harness and thread; pass `?refresh=true` to bypass the plan cache. The browser
polls this endpoint rather than expecting a cross-harness event stream.

`GET /v1/activity/running` remains as a deprecated alias that returns only the
threads the harness reports as running and accepts the same optional space or
project scope, so an older cached client still works.

`GET /v1/activity/running-tools` returns in-flight tool rows plus per-harness
status. Each harness entry carries structured `hostInfo` and, when a live
sample is available, `resources` from the shared host-metrics cache also used
by the panel; the response carries `hubMachine` with the hub host's optional
hostname. Offline harnesses stay in the list for device status but contribute
no tool rows. The flat `host` summary remains for older clients.

### Cases

`POST /v1/cases` creates a manual draft Case with
`{ "title"?: string, "notes"?: string, "spaceID": string, "projectID": string }`
and returns its `ClaraCaseDetail` with `201`. A manual draft has no harness or
thread until `POST /v1/threads` attaches one. `GET /v1/cases` lists hub-owned
Cases, newest first. Filters are `space` (a Clara Space ID), `status` (`draft`,
`active`, or `closed`), and `limit`. Without `status`, the hub returns active
Cases; the web Cases view starts with every status and remembers the selected statuses per device.

`GET /v1/cases/:caseID` returns `ClaraCaseDetail`: a `ClaraCaseSummary`, the
primary request, owner notes, `ClaraCaseRevision` entries, `ClaraCaseThread`
cards for the primary thread and its linked subthreads, and `ClaraCaseStep`
rows. A manual draft omits `harnessID` and `threadID` on the summary. A thread
card carries its `role`, plan `todos`, and completion. A revision kind is
`intent`, `current`, or `outcome`; its state is `applied` or `invalid`.

`POST /v1/threads` accepts an optional `caseID`. The hub validates that the Case
is a draft, unlinked, in the same Space, and enabled, then creates the thread and
attaches it to the Case, merging any auto-created Case. The `caseID` and
`spaceID` are never forwarded to the adapter. Plan and lifecycle actions on an
unlinked draft return `409 case_unlinked`; creating or starting while Case
management is off returns `409 cases_disabled`; attaching a second thread returns
`409 case_linked`. Thread reads carry the hub-owned `caseID` for a primary thread
or linked subthread, and `/v1/info` reports `agent.casesEnabled`, so a client can
show a Case link only while Case management is on.

`PATCH .../notes` replaces owner notes. `POST .../plans/refresh` accepts no body
(or `{ "threadID": "..." }`) and rereads the Case plan or one linked thread's
plan. `.../plans/request` sends a synthetic plan-update prompt to `threadID`,
with an optional `instruction`. `.../close` archives every linked thread and asks
for an outcome revision when the Case was active; `.../reopen` restores them,
returns an archived draft to draft, and asks for a current revision when it
restores an active Case. `.../retry` handles close, reopen, and
summary steps; a delete step returns 400 `invalid_step`, so a failed delete is
retried with `DELETE /v1/cases/:caseID`. Delete removes every linked thread
before the Case and returns `204`; a partial delete returns
`case_partial_failure` with the Case detail. A Case delete or primary-thread
delete while another Case action runs returns 409 `case_busy`.

Only a configured summarizer target failure pauses summaries and raises the
panel warning; changing the target or retrying resumes. Invalid summary JSON
stores an invalid revision plus `summaryError` on that Case, keeps other
summaries running, and appears only in the revision timeline. Disabling Case
management refuses manual creation and Start thread, and stops new Cases, draft
activation, summaries, and lifecycle transitions; Case reads remain available.
Hidden summary threads are marked in
the hub on every adapter and created in Plan mode with deny-all permissions.
OpenCode and Claude enforce that restriction; Pi ignores permission payloads, so
the prompt guard is its fallback. The threads stay out of `/v1/activity/threads`,
panel threads, push, and Case tracking, and are archived or deleted after use.
Case reads work while the owning harness is offline; lifecycle actions and
summaries need it online. See [cases.md](../features/cases.md).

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

The served panel process on `127.0.0.1:8790` is a thin authenticated
BFF/gateway. It serves static assets and enforces loopback-only access,
`Host`/`Origin`/`Sec-Fetch-Site` checks, and the mutation guard
(`x-clara-panel: 1` with JSON content type). Public `/v1/*` requests require a
valid `clara_panel_login` cookie session, except the panel-auth setup flow. The
gateway translates the cookie to the hub panel-auth session, forwards to the
private loopback hub API host on `127.0.0.1:8792` (using the launch-token
handoff and internal trusted auth), and sets or clears the `HttpOnly` cookie on
sign-in, setup, password change, and logout. Auth responses from the served
gateway strip the raw `token` and `maxAgeSeconds` fields.

The private `127.0.0.1:8792` host still serves unmigrated legacy
`/panel/api/v1/*` handlers and works during first-run setup before transports
start. The bundled `/hub` route calls migrated hub `/v1` APIs directly over the
paired E2EE connection through `@clara/api-client`; it stores the panel login
token and sends it as `x-clara-panel-session` while the served panel keeps the
`HttpOnly` cookie. The legacy `/v1/hub-panel` tunnel and `/panel/api/v1/*`
remain only for unmigrated views.

Migrated panel views include panel auth/login/setup/password/logout, Overview
status and Logs events, the focused live client snapshot and browser pairing
(create/cancel), device alias/revoke/purge, adapter-pairing offer create/cancel,
engine routing reads/writes/catalog, and Store registry sources/catalog. The
legacy compatibility routes `/panel/api/v1/routing*`,
`/panel/api/v1/registries*`, `/panel/api/v1/store`, `/panel/api/v1/status`,
`/panel/api/v1/login`, `/panel/api/v1/setup`,
`/panel/api/v1/account/password`, `/panel/api/v1/devices*`,
`/panel/api/v1/devices/pairings*`, `/panel/api/v1/harnesses/pairings*`, and
`POST /panel/api/v1/install` were removed. Remaining Phase 4/5 panel routes stay
under `/panel/api/v1/*` for now: harness test/update/forget/delete and
offline-alerts, `GET` install info/targets and install jobs, SSH links, controls,
config, relay, push, sync, monitoring, history, cases, and threads.

## OpenAPI and Swagger

- `GET /openapi.json` returns the OpenAPI 3.1 document.
- `GET /docs` serves Swagger UI.
- Request params, queries, and bodies are zod-validated.
- Response schemas are Clara-owned zod schemas in `@clara/api-contract`,
  registered directly with `hono-openapi`'s resolver. There is no generated
  schema file or regeneration step.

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
`harness_ambiguous`, `upstream_error`, `upstream_invalid`, `project_unmapped`,
`space_exists`, `project_exists`, `project_conflict`, `invalid_project`,
`lab_unavailable`, `lab_control_unavailable`, `lab_control_failed`,
`invalid_path`, `case_not_found`, `case_busy`,
`case_partial_failure`, `cases_unavailable`, `invalid_step`, `thread_not_linked`,
and `not_found`.
`harness_ambiguous` includes the candidate
`harnessIDs` in `details` so a caller can retry with an explicit scope.

## Read-only MCP

`packages/api/mcp` is a stdio MCP bridge to the loopback API. It exposes only read
tools, sends `x-clara-readonly: 1`, and is intended for agents testing frontend
code against live data. It bridges `/v1` only: it has no registry-source tools,
and registry administration is outside its scope. The theme catalog and
theme-file routes are `/v1` reads but are not currently exposed as MCP tools.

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
