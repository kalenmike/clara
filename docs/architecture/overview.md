# Architecture overview

Clara is a browser/PWA client for agent harnesses, plus a hub: a small service on
your machine that carries harness traffic over an end-to-end encrypted WebSocket.
The web app reads spaces, projects, threads, and messages; the hub owns
transport, adapter routing, the outbound relay connection, and Web Push delivery
while Clara is closed. A harness is reached through an **adapter** on the
harness machine.
This repository includes the OpenCode, Claude Code, Pi, and Antigravity adapters; the hub and
web client do not depend on any harness.

## Vocabulary

The home-side installation is the **hub**. Three names cover it:

| Name        | Meaning                                                                                                                                                                                                                                                                |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hub         | The Clara installation on the machine that runs the hub service: one hub-server process, one database, an optional panel service, and at most one relay room.                                                                                                          |
| Hub service | The Node process that implements the hub (`apps/hub/server`, `clara start`, the `clara-server` container). It owns state and control and exposes the complete `/v1` API, including every panel control, through a private loopback hub API host for the panel gateway. |
| Hub panel   | The authenticated dashboard rendered by `@clara/panel`: served on loopback by its own optional panel service process on `127.0.0.1:8790`, and bundled at `/hub` in the web and desktop clients over the paired E2EE connection.                                        |

The Clara data model has four nested nouns. [glossary.md](../glossary.md) is the
canonical vocabulary and wins when a page disagrees.

- **Space** — the Clara-owned container. A Space groups Projects and is the
  top-level unit in the sidebar and its selector. It owns its name, icon, avatar
  color, startup script, archive state, and default Project. Clara stores the
  startup script but does not execute it, and the adapter protocol does not
  consume it yet.
- **Project** — one directory or repository, grouped across devices and harnesses. A Project
  owns its canonical directory, label, and Locations.
- **Location** — one harness binding under a Project: a `(harness, directory)`
  pair. It is exposed as `project.locations` and is not a top-level UI noun.
- **Thread** — one Clara conversation with an agent, backed by exactly one
  harness session. It is the noun the sidebar lists, the composer steers, and
  the API names `threadID`.
- **Harness project** — the harness's own project record, identified by
  `harnessProjectID`. It is never a Clara Project.
- **Harness session** — the harness's own record for one conversation, such as
  an OpenCode session or a Claude Code session. Always qualify it; never use
  bare "session" for a Thread.
- **Directory** — a filesystem path, exactly as the harness reports it. It is
  never a synonym for a Space or Project.

A Space may be empty. The person adds Devices to it, then folders on them. A
Project holds one Location per harness on each Device, so it can be reachable on
more than one machine. [Scoping](#space-project-and-directory-scoping) has the
matching rules.

Other terms:

- **Harness** — the agent runtime Clara connects to. OpenCode is the harness used
  by the included adapter.
- **Adapter** — the process on the harness machine that speaks the Clara Harness
  Protocol, translates harness requests and events, and connects out to the hub.
  It owns harness authentication.
- **Adapter host** — the machine that runs a harness and its adapter. It may be
  the hub host or a separate machine; the adapter connects out in both cases.
- **Agent** — an LLM worker, prompt, or agent definition in a harness or
  orchestration package. It never means the hub.
- **Engine** — the deterministic pipeline service (`@clara/engine`,
  `clara-engine`, the `clara-engine` container). It owns run state, leases,
  budgets, and policy, and it is never an LLM or an agent. The feature and
  package domain remain **orchestration**. `CLARA_ORCHESTRATION_*` is a
  compatibility name for one release.
- **Client** / **device** — the browser, installed PWA, or desktop app.
- **Relay** — the Cloudflare Worker and Durable Object that forward encrypted
  frames from browsers and adapters.
- **Registry source** — a base URL that serves a signed registry `v1` tree. The
  built-in sources are `official` (hosted) and `dev` (local).
- **Provider** — the publisher of registry packages. The only provider today is
  `clara` (display name **Clara**); the core command is provider-less.

Wire and configuration names keep the historical `agent` role: the relay
authenticates the hub as `clara.role.agent` with `CLARA_AGENT_TOKEN`, frames use
`agent.status` and `ready.agent`, and shared types expose `AgentInfo`. Those are
compatibility names, not prose.

## Stack

| Layer        | Choice                                                                                                                              |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| Workspace    | pnpm 11 workspaces                                                                                                                  |
| Build        | Vite 8, TypeScript 6                                                                                                                |
| Web          | React 19, React Router 8, Tailwind CSS 4, shadcn/ui (radix-nova)                                                                    |
| Server state | TanStack Query 5                                                                                                                    |
| Stream state | A small external store (`chatStore`) read with `useSyncExternalStore`                                                               |
| Adapter SDK  | `@opencode/client` **2.5.1** (OpenCode) and `@anthropic-ai/claude-agent-sdk` **0.3.325** (Claude Code), each inside its own adapter |
| Hub service  | Node 22, `ws`, `node:http`, WebCrypto                                                                                               |
| Relay        | Cloudflare Worker + `RelayRoom` Durable Object                                                                                      |
| Crypto       | Device key → HKDF-SHA-256 → AES-256-GCM (WebCrypto)                                                                                 |

### Version contract

Clara pins `@opencode/client` to the OpenCode server version it targets (2.5.1)
inside `apps/adapters/opencode` and `tools/lab`, and pins
`@anthropic-ai/claude-agent-sdk` (0.3.325, bundling Claude Code 2.1.325)
inside `apps/adapters/claude`. The Pi adapter has no versioned SDK dependency:
it runs the installed `pi` binary over JSONL RPC, so it follows the user's Pi
release. The Antigravity adapter does the same with `agy acp`, tested on 1.6.x. Codex uses the installed Codex CLI 0.180.0 or later via
`codex app-server` over stdio. The OpenCode adapter uses the machine's local
OpenCode background service (`opencode serve --service`, registered in the
user's OpenCode state `service.json`) for local sources, starting it with
`opencode service start` when needed and following service replacements or
upgrades. It starts the installed `opencode` command as a managed private
server only as a fallback when no local background service can be started or a
configured server is unreachable, and returns to the reachable configured or
local background server on health probes. It attempts any version and logs an
experimental warning outside the tested 2.5.x line. The hub has no harness
SDK. The `/v1` DTOs and OpenAPI components are Clara-owned in
`@clara/api-contract`; the
web and SDK never import the harness client. Before bumping either side:

1. Check the server's `/openapi.json` for endpoint or payload changes.
2. Update the harness client in `apps/adapters/opencode` and `tools/lab` to the
   same version.
3. Update the Clara schemas and the adapter's mapping when the upstream
   payloads changed.
4. For OpenCode, set the tested line in `apps/adapters/opencode/src/version.ts`
   to the new client version; a test fails when the two differ. Then run
   `clara-adapter-opencode verify --write` against a server of that version.
5. Run `pnpm check` and re-test connect, stream, send, and switch flows through
   both the local WebSocket and relay transports.

`@opencode-ai/sdk` is not used: that package targets the v1 API and does not
match the v2 server. `@opencode/sdk` bundles an embedded Node server and is not
browser-safe, so Clara uses the browser client from the same family.

## Workspace

```text
apps/
  web/                 React SPA, deployed to Cloudflare Pages or the local stack
  registry/            Static registry site that generates the signed v1 tree
  hub/
    server/            Node hub service, private loopback hub API host, outbound relay client, local WS listener, /v1 API
    panel/             Loopback dashboard served by the optional panel service as an authenticated gateway
  engine/              Loopback engine service and CLI
  adapters/
    opencode/          OpenCode harness adapter, binding, and standalone bin
    claude/            Claude Code harness adapter and standalone bin
tools/
  cli/                 Developer CLI for the stack, worktrees, and docs
  lab/                 Loopback pipeline preview and agent probe
  docs/                User guide and internal documentation site
packages/
  contracts/           shared-types, api-contract, harness-protocol
  api/                 api-client, mcp
  orchestration/       engine, policy, control, mcp
  adapters/            runtime, binding, runner
  preview/             Pipeline preview, diagnostics, and snapshot diff SDK
  ui/                  Shared web, panel, and lab component library
  theme/               Shared palette and type tokens
  registry/            Registry config, schemas, verified client, and resolver
  crypto/              device-key derivation, AES-GCM envelopes, replay guard
infra/
  relay/               Cloudflare Worker + RelayRoom Durable Object
  docker/              Desktop build image and OpenCode adapter container
docs/                  Internal documentation
```

## Topology

```text
Harness HTTP/SSE
      ▲
      │ local network, adapter only
      ▼
adapter ──outbound WSS──▶ hub ◀──outbound WSS── web / PWA / desktop
      │                    │
      └── Clara Harness Protocol over E2EE ──┘
                           │
                           ├── /v1 API ──▶ routed adapter
                           └── Web Push (VAPID) ──▶ push service

Local mode: web ──WSS──▶ hub /v1 API ──▶ routed adapter ──▶ harness
Local tools: MCP ──HTTP 127.0.0.1:8788──▶ hub /v1 API
Panel: browser ──HTTP 127.0.0.1:8790──▶ panel gateway (assets, /health, /v1 cookie session) ──launch token loopback 127.0.0.1:8792──▶ hub API
Hub CLI: clara-server serve (hub service + private loopback hub API host, no public panel page)
Harness: panel ──▶ SQLite harness identity/pairing ──▶ adapter connection (E2EE)
Local stack: hub-server and optional panel, engine, Lab, and web client host processes; an optional harness can run in an adapter container
```

The relay forwards opaque frames. It does not parse, store, or replay payloads.
Push subscriptions travel through the E2EE channel, but delivery uses the Web
Push protocol directly from the hub to the browser vendor's push service.

The hub owns a versioned `/v1` API. The browser reaches it over the same E2EE
WebSocket; local tools and the read-only MCP reach it over a bearer-token
loopback listener. OpenAPI is at `/openapi.json` and Swagger UI at `/docs`. See
[api.md](api.md), [relay.md](relay.md), [e2ee.md](e2ee.md), and
[notifications.md](../features/notifications.md).

## Registry

The CLI, hub, and registry site share `@clara/registry` for config, schemas, the
hash chain, the verified client, and resolution. A **registry source** is a base URL under `/v1`; the built-in sources are
`official` (hosted at `https://registry.kalenmichael.com/v1`) and `dev`
(a local checkout build). Packages are grouped into `core`, `interfaces`,
`adapters`, `plugins`, and `themes`, and every package is owned by the `clara`
provider except the provider-less core command.

```text
~/.config/clara/config.json
  └─ registries: official (always on), dev, or another trusted id
       └─ RegistrySet ──▶ CLI install / hub panel / Settings theme gallery
            ├─ master index → section → provider → package → version → artifact
            └─ SHA-256 chain + detached Ed25519 signatures
```

The browser never contacts a registry directly. The hub loads every enabled
source, isolates failures, verifies each document, and serves adapter manifests
and theme files over `/v1`. The panel manages the same `config.json` that
`clara registry` writes. Priority and trust decide which trusted source wins when
two publish the same package; an untrusted source's `clara` packages are ignored.
See [registry.md](registry.md) and [registry behavior](../features/registry.md).

## Connecting

Clara supports two transports, both through the hub:

| Mode  | Selected by                        | Auth                                                     |
| ----- | ---------------------------------- | -------------------------------------------------------- |
| Relay | `VITE_CLARA_WS_URL` + pairing code | Hub-verified device key; relay grant is defense in depth |
| Local | Pairing payload URL (`local` room) | Hub-verified device key                                  |

The connect screen first proves any pairing link or stored device behind a
branded splash. If none connects, it shows the pairing form. There is no direct
HTTP option: every browser connection goes through the hub. Pairing is
described in [connection.md](../features/connection.md).

The harness password never reaches the browser. The adapter adds harness
authentication and is the only process that talks to the harness. The browser
uses `@clara/api-client` against `/v1`; the hub routes each call to the harness
that owns the thread or Project, requires an explicit harness for a request
that names neither, and never exposes a generic harness proxy or picks a
default adapter.

## Runtime shape

```text
ConnectionProvider
  └─ creates the Clara SDK client
       └─ createClaraClient({ fetch: relayFetchOverWebSocket })
            ├─ TanStack Query: spaces, projects, threads, messages, catalog, approvals
            └─ EventProvider: one SSE subscription per online harness
                 ├─ chatStore: applies streaming deltas per thread
                 └─ query invalidations: durable events and list changes
```

- The SDK returns Clara DTOs from `@clara/api-contract`; harness domain types
  stay in the adapter and lab.
- The relay transport is a `fetch`-compatible shim over one WebSocket. It maps
  HTTP requests to encrypted action frames, streams responses back through a
  `ReadableStream`, and supports abort, binary bodies, and SSE.
- **`chatStore`** keeps a snapshot per thread (messages, status, cost, tokens)
  and batches notifications with `requestAnimationFrame`. Snapshots are
  immutable: an event replaces only the part and message it changes, and
  everything else keeps its identity. Transcript rows are memoized on that
  identity, so never write to a message or part taken from a snapshot. Read one
  slice with `useChatSelector`; only a view that shows the transcript should
  take the whole snapshot.
- **TanStack Query** owns everything requested on demand. Event handlers
  invalidate keys instead of duplicating server state.
- **EventProvider** reconnects with jittered exponential backoff, treats 45s
  without a heartbeat as a dead stream, and invalidates cached queries after a
  reconnect. It tolerates unknown event types.
- The hub keeps one E2EE connection per browser client. The hub access gate binds
  each connection to the transport connection that completed its handshake, so a
  local socket, relay peer, or future transport cannot act on another connection.
  Relay clients are independent; the Durable Object broadcasts hub frames and
  clients drop frames for other connections.
- For push, the hub keeps one harness event stream per online harness and stores
  Web Push subscriptions at `~/.config/clara/subscriptions.json`. VAPID keys
  live in `~/.config/clara/vapid.json`. A connected adapter whose harness fails
  `/harness/v1/health` is online but unreachable: the hub pauses that harness's
  event stream, retries the probe, and restarts the stream on recovery. Stream
  backoff only resets after the stream survives a stability window, so a
  head-then-error upstream keeps backing off instead of spinning.
- The hub panel is its own optional service process with its own PID. Hub-server
  owns state and control and exposes a token-authenticated private loopback hub
  API host on `127.0.0.1:8792` (`CLARA_PANEL_BACKEND_PORT`); that host answers
  only `/health` and forwards launch-token-authenticated `/v1` requests to the
  hub API, with no panel API routes. The public panel process on `127.0.0.1:8790`
  (`CLARA_PANEL_PORT`) serves static assets, health, and a browser-session
  gateway for `/v1`: it requires a `clara_panel_login` cookie session for public
  `/v1/*` calls except the setup flow, translates it to the hub panel-auth
  session, forwards to the private host, and sets or clears the HttpOnly cookie;
  `/panel` paths and legacy routes return `404`, and there is no tunnel. The hub
  API owns panel auth under `/v1/panel-auth/*`, the composite status and log
  reads under `/v1/status` and `/v1/logs`, the focused live client snapshot under
  `/v1/clients`, paired browser devices and browser pairing under `/v1/devices*`,
  adapter pairing offers under `/v1/harness/pairings*`, engine routing, Store
  registry sources/catalog, orchestration control under `/v1/orchestration`,
  adapter install under `/v1/install*`, harness controls under
  `/v1/harnesses/:id/*`, SSH host links under `/v1/ssh-links*`, host service,
  interface, and runner controls under `/v1/services*`, `/v1/interfaces*`, and
  `/v1/runners*`, and the remaining control plane under `/v1/controls`,
  `/v1/features/:feature`, `/v1/agent/stopped`, `/v1/monitoring`, `/v1/sync`,
  `/v1/config`, `/v1/relay*`, `/v1/push/storage/*`, `/v1/history/settings`,
  Case collection routes under `/v1/cases*`, and `/v1/threads/monitor`. The
  bundled `/hub` calls every one of those APIs directly through
  `@clara/api-client` over E2EE with its stored login token as
  `x-clara-panel-session`. The panel provides first-run owner setup and harness
  configuration, reads allowlisted status and redacted logs (without panel auth,
  secrets, or file contents), and exposes guarded controls for the four external
  features, the Go offline control, monitoring, the client-sync gate and cadence,
  config, relay and optional Cloudflare deployment, push storage, retained
  history, Case collections and logs, the thread monitor, local orchestration, host
  services, interfaces, runners, SSH links, install jobs, and harness controls;
  it never spawns host processes. For orchestration, a live local supervisor is
  asked through the shared service-control mailbox to start or stop the engine;
  without one the hub falls back to direct local-checkout start or stop, and a
  standalone hub with neither reports an actionable unavailable message. The
  switch persists only `orchestration.enabled` in the hub database and does not
  rewrite `composition.json`; container and external engines stay managed where
  they started, and hub startup does not block hub health on supervisor control.
  Host service, interface, and runner actions are allowlisted `clara` CLI calls
  on the hub host with fixed arguments, bounded logs, and timeouts; the CLI uses
  those hub routes when running and falls back locally only when the hub is down,
  while hub-required mutations report a clear hub-down error. First run is a
  blocker: only health and panel-auth status/login/setup are allowed, the served
  gateway permits only the setup flow, and no transport or pairing starts until
  the owner account exists. After that, a dismissible setup modal chooses the
  connection path, pairs a harness and a client, and derives its progress from
  the snapshot; it never auto-opens once complete. When the panel service is off
  or unavailable, the served panel page and its gateway are unavailable; the
  bundled `/hub` keeps working while the hub is up because it calls the hub API
  directly. See [panel/index.md](../features/panel/index.md) and
  [panel/controls.md](../features/panel/controls.md).
- A CLI that does not know an adapter kind rejects a `composition.json` that names
  it and treats every choice as off, so upgrade the CLI before installing a new
  kind.
- Desired resource choices live in `composition.json` under the config directory:
  engine, Lab, panel, web, and voice are off by default on a fresh install, and scoped
  service starts enable while scoped stops disable and stay off at boot. Top-level
  stop stops all local resources (adapters, runner, services, hub-server last)
  without changing intent; top-level start/restart starts hub-server plus the
  desired resources. Global operations fail gracefully for unreachable remote
  resources and retain intent. All panel control-plane handlers live in the hub
  API; the panel service serves assets, health, and the `/v1` browser-session
  gateway, with no business handlers or tunnel.
- Harness adapters live in SQLite. Any number can be paired and online at once;
  one is **active**, the default backend for requests that name neither a
  thread nor a Project. Each adapter connects out to the hub over the same
  local or relay WebSocket as a browser client.
  `HarnessManager` routes Clara Harness Protocol requests over each adapter's own
  E2EE connection, so the hub never contacts a harness directly and needs no adapter
  port.
  The included OpenCode adapter installs its daemon and orchestration binding
  together; the Claude Code adapter installs only its daemon and relies on the
  machine's Claude Code login; the Pi adapter installs only its daemon and runs
  the machine's Pi in RPC mode against the same session store, extensions, and
  commands; the Antigravity adapter installs only its daemon and runs the
  machine's `agy`. Thread and harness project metadata is keyed by a stable harness
  identity, so a reinstall or re-pair reconnects the same threads.
- Feature choices, the stopped flag, monitoring, the orchestration switch, the
  client-sync gate and interval, panel users, and harness connections live in a
  `better-sqlite3` database at
  `CLARA_DB_PATH` or `<data dir>/clara.db`. Desired state is persisted first;
  effective state also requires the transport to start. The same database holds
  the non-secret client sync namespace, described in
  [sync.md](../features/sync.md).
- The web `SettingsSyncProvider` pulls enabled categories on connect, pushes
  debounced local edits, and checks a lightweight namespace revision on the
  server-selected cadence. A revision match skips the full pull.

## Routing

| Route                     | Screen                                                  |
| ------------------------- | ------------------------------------------------------- |
| `/connect`                | Pairing and stored-device connection                    |
| `/`                       | Start view for the last Space                           |
| `/s/:spaceId`             | Space start view                                        |
| `/s/:spaceId/t/:threadId` | Chat                                                    |
| `/settings`               | Appearance, preferences, notifications, sync, shortcuts |
| `/settings/spaces`        | Space list and Space detail                             |
| `/spaces`                 | Redirect to `/settings/spaces`                          |

The start view is reused inside `/s/:spaceId/t/:threadId` when the thread has
no messages. Its action opens the composer pinned below the thread instead of
creating another thread.

The active Space is the one named by the route. The root start view resolves the
last Space opened on the device, then the first Space when none has been used.
Thread actions such as snooze, archive, or delete never change the active
Space, and a route that names a Space never falls back to another Space when that
ID cannot be resolved.

## Space, Project, and directory scoping

Threads belong to a Clara Space and, when resolved, a Clara Project. A Space is
the container and owns the container metadata; a Project is one directory or
repository grouped across harnesses, and each of its Locations stores one
`(harness, directory)` pair. A Project can hold Locations on any number of paired
harnesses, of any kind, on any machine.
Clara lists threads with `GET /v1/threads?space=<clara-id>`, which fans out to
every harness that owns a linked record and merges the pages, so threads moved
to a worktree stay in the Space view and threads on two machines appear
together. A `project=<clara-id>` filter narrows the same fan-out to one Project.
The `directory` filter is exact and is not used for the thread list.

Adding a Project takes a Device and a directory, and creates a Location for every
harness on that Device that can open it. A harness paired there later is bound
in the background. Within one Space, a folder is matched in this order:

1. The person's choice: join a named Project, or keep the folder separate.
2. The same path on the same Device.
3. The same repository: the normalized `origin` (or only) remote plus the folder's
   path inside it. This saves nothing and returns `repository_match`, so the
   person decides.

One path on two Devices is two Projects. Clara never merges existing Projects on
its own: when copies turn out to share a repository, the Space reports a merge
suggestion, and a refusal is stored on the Project. A merge cannot be undone.
Moving a Project to another Space combines it only with a Project that has the
same path on the same Device, after the dialog says so.

Adapters of one user on one machine share a random `deviceID` from
`device.json` in the Clara config directory. The hub derives `hostID` from it,
or from the hostname and install method for older adapters. That key can change
when an adapter is upgraded, so Space membership is stored by harness ID.

A Project's default Location and a Thread's own Location are its execution
target; local, SSH, and Docker are shown as Device metadata, never as a Space.

A Location's canonical directory is used to create threads and to scope location-specific
data such as skills, references, and pending approvals. For an open thread, its
`location.directory` wins when it differs from the Location's stored directory.
Thread creation takes an optional `harnessID`; without one, the hub resolves the
owning harness from the parent thread or a unique directory Location. If neither
names one, it returns `harness_required`.

There is no active or default harness. Every paired harness is a peer, and every
request is scoped explicitly:

- A thread-scoped call resolves its harness from the thread record, or from an
  explicit `harnessID` when the record is missing.
- A directory-scoped call resolves the Location that links that path. If no
  Location matches, or the same path exists on more than one harness, the hub
  returns `harness_required` or `harness_ambiguous` and lists the candidates
  instead of guessing.
- A context-free catalog or info call must name its harness.
- A Space-scoped or Project-scoped list always fans out and never narrows to one
  harness.

A harness can keep more than one harness project record for the same canonical
path, for example before and after `git init`, and a harness can re-key a project
when its VCS identity changes. Clara links one Location to every matching harness
project and merges their threads, so duplicate records cannot hide work. A scoped
list re-resolves each Location through its harness first, at most once a minute, and runs a full reconcile when a fresh list comes back empty, so a
record that moved its sessions to a new id is linked before the next read. When a
Location has no links yet, the hub resolves it through the harness location once
and retries; `project_unmapped` means the Clara Project has no linked harness
record on any paired harness, not that one harness lacks it. Harness project
lists never create Clara Spaces or Projects, and harness archive state never
hides one.

A harness can report `harnessProjectID: "global"`; Clara then leaves the Clara
Project unresolved. Thread rows build links from the route/selected Space ID;
notifications resolve the owning Space and Project, preferring the thread's
project ID and falling back to a Location directory.

Thread-scoped endpoints (`messages`, `prompt`, `command`, `switchAgent`,
`switchModel`, `context`) take only the thread ID; the server resolves the
directory and harness from the thread record. Moving a thread to a worktree
changes only `location.directory`; its Space and Project stay the same.

## Host command policy

The browser has no generic shell path. Git history is the only host command
Clara runs, and it runs on the Location's harness rather than on the hub host:
`/v1/git/log` takes the thread directory and a validated base commit hash,
builds a fixed `git log <base>..HEAD -n 10` with a machine-readable `--format`,
resolves the harness that owns that directory, and sends it through that
adapter's shell capability. The hub returns parsed commits. See
[thread-panel.md](../features/thread-panel.md).

## Streaming model

The event stream is the source of truth while a run is active:

- `thread.step.started` creates the assistant message.
- `thread.text.*` and `thread.reasoning.*` append to content parts by ordinal.
- `thread.tool.*` maintains tool cards and their input/output.
- `thread.usage.updated` and `thread.step.ended` update cost and tokens.
- `thread.status`, `thread.execution.*`, and `thread.idle` drive the run badge
  and the active-thread map.
- Durable events trigger a debounced message refetch.
- `thread.step.failed` and `thread.execution.failed` attach the provider error
  to the assistant turn.

A refetch on idle reconciles the stream with persisted history. On the WebSocket
transport a dropped socket errors the SSE response, and the existing EventProvider
loop re-subscribes through the transport.

Each stream carries one harness. A tab that needs events from another harness
opens its own stream, or asks the hub to forward a named one with `harnessID`.
The hub's push monitor keeps a stream per online harness while no client is
guaranteed to be connected, so alerts still reach a closed app.

## Security notes

- The hub only exposes the typed `/v1` API. The browser has no generic harness
  proxy or shell path; the one host command is the fixed Git history endpoint,
  and the hub forwards it to the Location's own harness.
- Never commit `service.json`, passwords, pairing codes, device keys, the relay
  token, `secrets.key`, or `admin-setup.txt`.
- The hub's config is `~/.config/clara/server.json` (mode `0600`).
  Settings, client sync data, panel users, and harness connections live in
  `~/.local/share/clara/clara.db` (mode `0600`). Adapter credentials are
  encrypted with `secrets.key` (mode `0600`) or `CLARA_SECRET_KEY`, so the
  database alone does not expose them. The harness URL and password stay in the
  adapter's `config.json` (mode `0600`) on the adapter machine, not in the hub
  database. `vapid.json`, `subscriptions.json`, and the temporary
  `admin-setup.txt` remain in `~/.config/clara` with the same mode, next to the
  `composition.json` desired resource choices and `config.json` registry
  sources. The hub writes a `runtime.json` discovery file with the live local
  port, and the panel service writes its own public registration; the desktop
  client and local tools read them, and remote relay clients never do.
- The relay sees metadata only; all payloads are E2EE. Web Push payloads use
  Web Push encryption to the browser subscription, not Clara's device envelope.
- The web stores a non-extractable device key in IndexedDB; no raw connection
  key is written to `localStorage`. `_headers` ships a CSP, but XSS on the Pages
  origin can still use the key while the page is open.
- The hub is the authorization authority on every transport. It authenticates
  the device or adapter key, binds each E2EE connection to the connection that
  opened it, rechecks revocation before every action, and applies per-identity
  limits shared across transports. Relay grants, roles, and peer ids are hints
  and defense in depth, not proof of identity.
- The Worker accepts the shared hub token only for the agent role and a signed
  per-device grant for clients, so a paired client cannot impersonate the hub.
  Grants name one device, adapter, or enrollment and expire. The Worker also
  keeps its room and per-grant limits as an outer gate.
- The hub panel service and its private hub API host are loopback-only by
  default. The panel requires a superadmin login. It
  checks the socket address when remote access is not explicitly allowed, plus
  `Host`, `Origin`, and fetch metadata, and never returns device keys, adapter
  credentials, harness password, tokens, push endpoints, sync values, or file
  contents. First-run owner setup is local-only by default and starts no hub
  transport; an environment owner (`CLARA_ADMIN_*`) provisions CI, and a
  host-supplied setup token is the explicit remote path. A lost password is
  reset by a host-only command, never over HTTP. Authentication is not host
  isolation; keep the database and `secrets.key` private.

## Related

- [Relay](relay.md)
- [E2EE](e2ee.md)
- [Connection](../features/connection.md)
- [Feature guide](../features/GUIDE.md)
- [Capabilities](../features/capabilities.md)
- [Connection](../features/connection.md)
