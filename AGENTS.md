# AGENTS.md — Clara

Clara is a browser/PWA client for agent harnesses, plus a hub: a small service on
your machine that carries harness traffic over an end-to-end encrypted WebSocket.
The hub and web client are harness-neutral; they reach a harness through a paired
adapter. The repository includes the OpenCode adapter. This file is the contract
for every AI agent working in this repo.

## Workspace

```text
apps/cli                             Packaged `clara` command, supervisor, releases, and adapters
apps/web                             React/Vite SPA (Cloudflare Pages or the local stack)
apps/tui                             Full-screen terminal client (Ink + client SDK)
apps/registry                        Static Cloudflare Pages registry that emits the signed `v1` tree
apps/desktop                         Tauri shell that packages the web client for desktop
apps/hub/panel                       Hub panel entry that serves the shared panel package
apps/hub/server                      Hub service, CLI, Bun executable, local WS + outbound Cloudflare relay
apps/engine                          Loopback engine service, REST/SSE/MCP
apps/adapters/opencode               OpenCode harness adapter, binding, and standalone bin
apps/adapters/claude                 Claude Code harness adapter and standalone bin
apps/adapters/pi                     Pi harness adapter and standalone bin (RPC mode)
apps/adapters/antigravity            Antigravity harness adapter and standalone bin (ACP over `agy acp`)
tools/lab                            Standalone lab CLI and UI entry (clara-lab bin)
tools/docs                           User guide and internal documentation site
tools/cli                            Developer CLI for checkout and maintenance workflows
packages/contracts/shared-types      Wire frames, actions, states, pairing payloads
packages/client/sdk                 Framework-agnostic client runtime
packages/client/sdk-react           React providers, hooks, and query wiring
packages/client/sdk-onboarding      Headless first-run setup for clients on the hub machine
packages/contracts/api-contract      Hub API DTOs, zod schemas, and OpenAPI components
packages/contracts/harness-protocol  Clara Harness Protocol frames and client
packages/registry                    Registry config, wire schemas, verified client, and resolver
packages/api/api-client              Fetch-based hub API SDK
packages/api/mcp                     Read-only hub API MCP tools and stdio bridge
packages/orchestration/engine        Package loader, runtime, leases, and watchdog
packages/orchestration/engine/default Default routing config and classifier router
packages/orchestration/engine/std    Standard orchestration packages
packages/orchestration/policy        Step policy, budgets, and violation rules
packages/orchestration/control       Shared service paths, health, start, and stop helpers
packages/orchestration/mcp           Orchestration MCP tools and stdio bridge
packages/adapters/runtime            Harness-neutral adapter runtime and supervision
packages/adapters/binding            Orchestration binding client, delivery, and usage
packages/adapters/runner             Device script runner shared by the hub and adapters
packages/adapters/install            Adapter install planning, target discovery, and jobs
packages/panel                       Shared hub panel UI for the served and bundled routes
packages/theme                       Shared palette and theme tokens for the web, panel, and lab
packages/ui                          Shared component library for the web, panel, and lab
packages/lab                         Shared Clara Lab UI mounted by the desktop and the standalone entry
packages/lab-server                  Lab service: workspace preview, engine token, MCP/SSE, asset cache
packages/preview                     Pipeline preview, diagnostics, and snapshot diff SDK
packages/crypto                      Device-key derivation, AES-GCM envelopes, replay guard
examples/minimal-client             Framework-free SDK example
infra/relay                          Cloudflare Worker + RelayRoom Durable Object
infra/docker                         Desktop build image, OpenCode adapter container, and onboarding sandbox
```

## Tech stack

- Node 22 (`.nvmrc`), pnpm 11 workspaces
- Turborepo 2 for cached workspace builds and dependency-aware rebuilds
- Vite 8, TypeScript 6, React 19, React Router 8
- Tailwind CSS 4 + shadcn/ui (`radix-nova` preset)
- TanStack Query 5 + a small external chat store
- `@opencode/client@2.1.1` — pinned to the targeted OpenCode server version; used only by the OpenCode adapter
- `@anthropic-ai/claude-agent-sdk@0.3.325` — pinned to Claude Code 2.1.325; used only by the Claude Code adapter
- Pi 1.5.x — driven as the user's installed `pi` binary over `--mode rpc`; the Pi SDK is not a dependency
- Antigravity 1.6.x — driven as the user's installed `agy` binary over `agy acp`; no Google SDK is a dependency
- Tauri 2 and Rust for the web desktop app; `@tauri-apps/cli` and the `tauri` crates live only in `apps/desktop`
- Bun 1.4+ for the hub executable; `@clara/sqlite` selects `better-sqlite3` on Node and `bun:sqlite` under Bun
- `rig` CLI for developer worktrees, configured per project in `~/.config/rig/config.json`
- `ws`, WebCrypto, Cloudflare Workers/Durable Objects, Wrangler

## Commands

```bash
pnpm task                     # Workflow index: checkout, deploy, release, and artifacts
pnpm task scripts             # Show grouped direct pnpm scripts
rig session start <name>      # Create a task worktree under ../clara-worktrees
rig session list              # List task worktrees
rig session attach <name>     # Link an existing task worktree to the current Clara thread
rig session finish            # Run session gates from inside the task worktree
rig session close <name>      # Merge and remove a finished task worktree
rig project show              # Show the resolved rig config for this repository
pnpm dev            # Web on :5173 and the hub service on :8788
pnpm dev:web        # Web only
pnpm tui            # Full-screen terminal client
pnpm tui:build      # Build the terminal client entry
pnpm tui:binary     # Build the Bun `clara-tui` binary for the host
pnpm tui:test       # Terminal client tests
pnpm task tui build|install|uninstall|smoke|reinstall # Manage the terminal build
pnpm task release tui <major|minor|patch> # Bump, tag, and push a terminal release
clara interfaces tui           # Launch the installed terminal client
clara interfaces tui install|status|uninstall # Install or manage the terminal client
pnpm dev:panel      # Hub panel only
pnpm dev:lab        # Clara Lab (Vite :5175, lab server :8791)
pnpm dev:server     # Hub service only
pnpm dev:relay      # Local wrangler dev for the Worker/DO
pnpm build          # Build stale workspace packages (Turborepo)
pnpm build:force    # Rebuild every workspace package with a fresh cache entry
pnpm build:changed  # Build packages affected by the current branch
ENABLE_CLOUDFLARE_DEPLOYMENT=true pnpm build # Include the optional Cloudflare relay deployment
pnpm cli            # Run the packaged command from source
pnpm cli:build      # Build the Bun `clara` binary for the host
pnpm task cli install   # Install that build for the current user
pnpm task cli smoke     # Build and smoke the packaged binary
pnpm task cli uninstall # Remove the installed command
pnpm task cli reinstall # Build, stop, install, and start the command
clara start|stop|restart|status [--json] # Packaged hub-server lifecycle; global ops use the persisted desired composition
clara log           # Follow the hub-server log (singular; hub-server only)
clara services status [--json] # Full service table
clara services <engine|lab|panel|web|voice> start|stop|restart|status|log # Scoped service lifecycle; scoped start enables and scoped stop disables at boot
clara services engine routing show|set|clear # Manage engine adapter, provider, and model defaults
clara services panel --open # Open the panel service (panel|lab|web support --open)
clara clients status [--json] # Focused live client snapshot from GET /v1/clients
clara clients pair [--no-relay] [--no-qr] [--cancel <pairing-id>] [--json] # Print or cancel a browser pairing code
clara devices status [--json] # Full observed device table
clara devices list [--json] # Paired browser devices
clara devices alias <id> [<name> | --clear] [--json] # Set or clear a device alias
clara devices revoke <id> [--json] # Revoke a paired browser device
clara devices revoke --all [--json] # Revoke every paired browser device
clara devices purge <id> [--json] # Delete a revoked device record
clara setup         # Create the owner account, start, and optionally add a login service
clara onboard status|start|claim # JSON first-run setup for client apps on the hub machine
clara update        # Verify and install a signed release (--check, --rollback)
clara adapters search|install|list|upgrade|verify|remove # Pull and manage harness adapters
clara adapters start|stop|restart|status # Global adapter lifecycle
clara adapters start|stop|status|log|verify <kind> # Kind-scoped adapter lifecycle
clara adapters install <kind> --from <path> # Install a checkout adapter build
clara adapters pair <kind> [--harness <kind>] [--transport local|relay|docker] [--ws-url <url>] [--install] [--json] # Print an adapter pairing code
clara adapters pair --cancel <pairing-id> [--json] # Cancel an adapter pairing code
clara features [--json] | <harness|local|relay|push> <on|off> [--json] # Read or change hub feature switches via the hub API
clara network status|offline|online|config [set]|relay [set|room regenerate|clear|cloudflare ...]|push [retry|reset]|monitoring [on|off]|traffic|sync [on|off] [--interval] [--json] # Hub connectivity, configuration, relay, push, monitoring, traffic, and sync controls
clara history [--json] | set [on|off] [--archive-seal-days] [--retention-days] | clear [--thread <id>] [--yes] [--json] # Retained thread history settings and clearing
clara cases settings [set] [--json] | catalog --adapter <id> [--json] # Case management settings and adapter model catalogs
clara threads [--harness <id>] [--running] [--archived] [--search <text>] [--limit <n>] [--json] # Read-only cross-harness thread monitor
clara registry add|list|remove|check|enable|disable|set-priority # Manage registry sources
clara registry install [<registry>/]<provider>/<section>/<product>[@<version>] # Install from the registry
clara doctor|uninstall|version
clara interfaces desktop install|status|uninstall # Install or manage the desktop app
pnpm task checkout mcp install [--api] # Checkout-only MCP bridge
clara runners start [--workspace <path>] # Enable the hub device runner
clara runners stop [--workspace <path>] # Disable the hub device runner
clara runners status [--workspace <path>] [--json] # Inspect the device runner and consumers
clara runners log [--tail <n>] [--no-follow] # Follow the device runner log
pnpm task checkout lab check [--target <ref>] # Validate a package target for CI
pnpm docs           # Start the documentation site on :5176
pnpm docs:check     # Check guide and internal doc indexes and links
pnpm docs:typecheck # Typecheck the documentation site
pnpm task checkout rebuild # Snapshot, rebuild, recover services, inspect, and verify health
pnpm check:boundaries # Dependency graph and residual source boundary checks
pnpm build:adapters # Build host adapter artifacts under dist/adapters for a local dev registry
pnpm task release status # Compare published artifacts with main and report pending releases
pnpm task release adapters <major|minor|patch> [--kinds ...] # Bump, tag, and dispatch per-kind adapter releases
pnpm task release desktop|tui|cli <major|minor|patch> # Bump, tag, and push a desktop, terminal, or command release
pnpm task release all <major|minor|patch> # Bump every channel in one commit
pnpm task release registry # Re-dispatch the registry build without a release
pnpm task registry [--build] # Serve the local dev registry; --build refreshes it with test releases first
pnpm build:registry # Build the signed official registry tree from every published release
pnpm check:registry # Verify the registry tree: hash chain, signatures, headers
pnpm dev:registry   # Build and serve a local dev registry on 127.0.0.1:8799
pnpm task deploy registry # Rebuild, verify, and deploy the registry tree
clara-adapter-claude install --pair <code> # Standalone Claude Code adapter install
clara-adapter-pi install --pair <code> # Standalone Pi adapter install
clara-adapter-antigravity install --pair <code> # Standalone Antigravity adapter install
clara-adapter-opencode install --pair <code> [--mcp] # Standalone OpenCode adapter install
pnpm typecheck      # tsc -b
pnpm lint           # ESLint
pnpm format         # Prettier write
pnpm format:check   # Prettier check
pnpm test           # All package tests
pnpm knip           # Unused files, exports, and dependencies
pnpm check          # typecheck + lint + format:check + knip + test
pnpm commitlint     # Lint the last commit message (also enforced on commit)
pnpm task deploy web   # Build then Pages-deploy the web client
pnpm task deploy relay # Build then deploy the Worker
pnpm desktop:dev    # Desktop window with the Vite desktop mode
pnpm desktop:build  # Native installer for the host OS (needs Rust + WebView dev packages)
pnpm desktop:build:app # App bundle without installers
pnpm task desktop docker # Linux bundles in Docker, extracted to dist/desktop
pnpm task desktop package # Release installers for this platform
pnpm task desktop reinstall # Build and install the desktop app (Linux)
pnpm task desktop install|uninstall # Install or remove the desktop app
pnpm task desktop icons # Regenerate the desktop icons from the web mark
pnpm task icons # Regenerate the PWA, desktop, and docs icons from SVG
pnpm task sandbox start # Clean Linux machine in Docker for testing onboarding, dev registry by default (--official, --fresh)
pnpm task sandbox shell|remove # Reopen or delete the onboarding sandbox
pnpm hub:binary     # Build the embedded-panel Bun hub executable
pnpm task hub headless # Headless hub archive with install helpers, under dist/headless
```

## Worktrees

Every new unit of work starts in a rig session worktree. Do not edit the
primary checkout or commit on `main`.

1. From the primary checkout, run `rig session start <name>`. This creates
   `../clara-worktrees/<name>` on branch `task/<name>`, installs dependencies,
   and prunes stale worktree metadata. A name is optional and slugified, but
   name parallel work explicitly.
2. Move the OpenCode agent session (the harness session) into the printed directory (or `cd` there) and do
   all edits, tests, and commits there. In a Claude Code, Pi, or Antigravity thread, `start`
   links the worktree to the thread so Clara's Git panel follows it. When you
   continue an existing worktree from another thread, run
   `rig session attach <name>` first.
3. Commit your edits, then run `rig session finish` from inside the worktree.
   It runs the configured session gates (`pnpm check` and `pnpm build`) and
   requires a clean tree.
4. Move back to the primary checkout and run `rig session close <name>`. It
   requires a finished session, merges into `main` with a no-ff commit, and
   removes the worktree and deletes the branch. It skips gates that already
   passed for the current commit and does not push. If it is run from inside
   the worktree, cleanup is left pending; run `rig session cleanup <name>` from
   the primary checkout afterwards.

Never merge by hand, never reuse a task worktree for unrelated work, and never
create a task worktree outside `../clara-worktrees` (override through the rig
project config `worktreesDir` or `RIG_WORKTREES_DIR`). See
[docs/development.md](docs/development.md) and run `rig project show` for the
resolved project settings.

## Harness contract

- Clara targets OpenCode 2.1.x through the included adapter and the v2 HTTP API
  under `/api`, Claude Code 2.1.325 through the Agent SDK in the Claude Code
  adapter, Pi 1.5.x by driving the installed `pi` binary in RPC mode, and
  Antigravity 1.6.x by driving the installed `agy` binary over ACP.
- The OpenCode harness SDK is `@opencode/client`, version-matched to the server
  and used only inside `apps/adapters/opencode`. Do not swap it
  for `@opencode-ai/sdk` (v1 API) or import `@opencode/sdk` into the browser
  (embedded Node server). The Claude Code harness SDK is
  `@anthropic-ai/claude-agent-sdk`, pinned inside `apps/adapters/claude`. Neither
  SDK may appear in the hub, web, shared packages, or the other adapter. The Pi
  adapter has no Pi SDK dependency: it runs the user's binary over JSONL RPC. The
  Antigravity adapter likewise runs the user's `agy` and never reads its login or
  its conversation databases.
- The hub API contract in `packages/contracts/api-contract` owns the Clara DTOs and
  OpenAPI components. The web, `@clara/api-client`, and `@clara/api-contract`
  must not import or depend on a harness SDK. The hub itself has no harness
  SDK; adapters connect out over the Clara Harness Protocol.
- A Clara **Thread** is one conversation; the harness keeps its own **harness
  session**, and the wire names the Clara object with `threadID`. Use
  `/v1/threads` on the hub API, `/v1/threads/monitor` for the read-only
  cross-harness panel monitor, `/harness/v1/threads` on the adapter protocol,
  and `/s/:spaceId/t/:threadId` in the web client. The hub panel calls `/v1`
  directly through `@clara/api-client`; there is no `/panel/api/v1/*` route or
  `/v1/hub-panel` tunnel.
- The browser connects only through the hub over the local or relay
  WebSocket, and only to the hub API under `/v1` through `@clara/api-client`.
  The adapter adds harness authentication; the browser never receives the
  harness password and has no generic harness proxy.
- Harness adapters are paired from the authenticated hub panel and stored in
  the hub's SQLite database. Each adapter discovers its harness on its own
  machine; the hub never reads OpenCode's `service.json`, contacts the harness,
  or stores the harness password. It stores only the adapter identity,
  capability set, versions, and encrypted adapter credential.
- Registry packages come from **sources**, not one adapter URL. `official` is
  the hosted source; `dev` is a local development source. Every package is owned
  by the `clara` provider except the provider-less core command. The CLI, hub,
  and panel share `~/.config/clara/config.json`; the browser reads verified
  adapter manifests and theme files through the hub and never contacts a source
  directly.
- Thread lists are scoped by Space and Project. A thread record names
  `spaceID`, `projectID`, and `harnessProjectID`; `workspaceID` is gone. A
  harness can report `harnessProjectID: "global"`; always build links from the
  selected Space ID and resolve the Clara Project when the record names one.

Read [docs/architecture/overview.md](docs/architecture/overview.md) before
changing connection, auth, streaming, or version pins. Read
[docs/architecture/api.md](docs/architecture/api.md) before changing the hub
API, OpenAPI document, or read-only MCP. Read
[docs/architecture/relay.md](docs/architecture/relay.md) and
[docs/architecture/e2ee.md](docs/architecture/e2ee.md) before changing the
transport, Worker, Durable Object, or crypto.

## Conventions

- Use **hub** for the home-side installation, **hub service** for its process,
  and **hub panel** for its dashboard. Reserve **agent** for LLM agents.
- Use **Space** for the Clara container, **Project** for one directory or
  repository, and **Location** for the `(harness, directory)` binding. Write
  **harness project** for a harness record, and never use "workspace" for the
  Clara domain. See the canonical [glossary](docs/glossary.md) and the
  [vocabulary](docs/architecture/overview.md#vocabulary).
- Use **Thread** for the Clara conversation object, and **harness session** for
  the harness's native record. Use **connection** for auth and transport and
  **panel login** for panel auth. The `rig session` command is the developer
  worktree command; never use "session" or "Brief" for a Clara conversation.
- Use **engine** for the deterministic pipeline service (`@clara/engine`,
  `clara-engine`, the `clara-engine` container) and **orchestration** for the
  feature, packages, and pipelines. The engine is never an LLM or an agent.
- Write platform behavior as **harness** and **adapter**. Name OpenCode only for
  the included adapter, its install commands, or a fact specific to OpenCode.
- Web components live under `apps/web/src/components`; web hooks under
  `apps/web/src/features`. Server code lives under `apps/hub/server/src`.
- Use the shared components in `packages/ui` (`@clara/ui`) before adding a
  surface-local primitive; add new shadcn components from `packages/ui` with
  `pnpm dlx shadcn@latest add <name>` and keep the generated aliases. Surface
  layout and shell frames stay in their own package.
- Path alias: `@/` maps to `apps/web/src/`.
- Prefer `type` imports. No `any`; use the SDK's exported types.
- Keep server state in TanStack Query and live stream state in `chatStore`.
  Invalidate queries from `EventProvider` instead of polling.
- Use `packages/contracts/shared-types` for wire types and `packages/crypto` for E2EE.
  Use Clara DTOs from `packages/contracts/api-contract` outside the hub service and lab;
  keep OpenCode domain types inside `apps/hub/server`.
- The Worker/DO must not parse or persist encrypted payloads.
- Never store credentials outside `sessionStorage`/`localStorage` (the latter
  only when the user opts in). Never commit pairing codes, device keys, tokens, or
  `.env`/`.dev.vars`.
- Keep files focused; split a component once it carries more than one concern.
- Run workspace tests with Vitest; do not add `node:test` suites.
- The desktop shell lives in `apps/desktop` and consumes the web client built in
  desktop mode. The hub is a CLI service built in `apps/hub/server`, including
  its Bun executable. Keep Tauri dependencies out of the web, hub server, and
  shared packages; desktop-only web behavior sits behind the build-time surface
  flag.
- Commit incrementally with Conventional Commits; see [Commits](#commits).

## Planning

- Do not turn a plan into tasks until the user confirms it. While planning,
  keep the plan in the conversation.
- Once the user confirms the plan, record it in the agent todo list and keep
  that list current: mark the active task `in_progress` when work starts and
  `completed` as soon as it is finished. Create the rig worktree before making
  changes (see [Worktrees](#worktrees)).
- Update the todo list after every commit so it always shows what is done and
  what is next. Add follow-ups the user accepts and drop work they cut.
- Keep the list to deliverables from the confirmed plan, not a scratch pad for
  unrelated ideas.

## Commits

Commit as you work. Do not leave a whole feature request as one uncommitted
change, and do not commit every file edit. A feature request should normally
land as a handful of coherent commits (typically 2–6), each one a reviewable
step.

- Commit when a coherent unit is complete and the tree is runnable: a vertical
  slice, a refactor, a test batch, a docs update, or a tooling change.
- Split by concern, not by file. If the subject needs "and" to join unrelated
  work, split the commit.
- Keep every commit buildable. Run `pnpm typecheck` (or the affected package
  test) before intermediate commits and `pnpm check` before the final commit of
  a feature request.
- Use Conventional Commits: `<type>(<scope>): <subject>`. A `commit-msg` hook
  runs commitlint on every commit and rejects a non-conforming header.
  - Types: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `perf`, `build`,
    `ci`.
  - Scopes are optional: `web`, `server`, `relay`, `crypto`, `types`, `docs`.
  - Subject: imperative, lowercase, no trailing period, 72 characters or less.
  - Body: explain why and any user-visible behavior change; wrap at 72.
- Add the harness and yourself as co-authors on every commit you create, in a
  trailer block after a blank line below the body:
  - `Co-authored-by: OpenCode <noreply@opencode.ai>` comes first, then
  - `Co-authored-by: <model name> <model address>` using the name the harness
    reports in its model section, not the provider or model ID. Derive the
    address from the vendor's convention; for example
    `DeepSeek V4.1 Flash <flash-v41@deepseek.ai>`.
  - Never add a co-author for a human who did not work on the change.
- Commit separable docs and capability updates on their own, e.g.
  `docs(chat): describe the plan-ready panel`. Fold docs into the feature commit
  only when they are not separable.
- Stage explicit paths. Do not use `git add -A`; never commit secrets, generated
  output, or unrelated work.
- Update the agent todo list after each commit (see [Planning](#planning)).
- Do not force-push, rewrite published history, or amend commits unless the user
  asks.

Examples:

```text
feat(web): show plan-ready panel in the thread side panel

Keep the plan summary visible while the user reviews the task list.

Co-authored-by: OpenCode <noreply@opencode.ai>
Co-authored-by: DeepSeek V4.1 Flash <flash-v41@deepseek.ai>
```

Subject-only examples:

```text
fix(server): keep push subscriptions across reconnects
test(web): cover timeline gap detection
docs(threads): document archived thread filters
```

## Documentation map

Clara has two documentation sets. Keep them separate:

- **User guide** — `tools/docs/guide/`, indexed by
  [tools/docs/guide/index.md](tools/docs/guide/index.md). Written for people using
  or hosting Clara. No source paths, database columns, or internal routes.
- **Internal documentation** — `docs/`, indexed by
  [docs/README.md](docs/README.md). Written for contributors and agents. This is
  the authoritative behavior reference.

The Docusaurus site renders both together: the guide at `/guide/` and the
internal set at `/internals/` behind a visible "Internal" banner. `docs/records/`
is never published.

### User guide

| Before you touch…                   | Read                                                                             |
| ----------------------------------- | -------------------------------------------------------------------------------- |
| Using Clara, pairing, threads, chat | [tools/docs/guide/index.md](tools/docs/guide/index.md)                           |
| Hosting the hub, relay              | [tools/docs/guide/self-hosting/index.md](tools/docs/guide/self-hosting/index.md) |

### Internal documentation

| Before you touch…                      | Read                                                                           |
| -------------------------------------- | ------------------------------------------------------------------------------ |
| Writing or updating a feature spec     | [docs/features/GUIDE.md](docs/features/GUIDE.md)                               |
| Clara vocabulary and naming rules      | [docs/glossary.md](docs/glossary.md)                                           |
| Developer commands and worktrees       | [docs/development.md](docs/development.md)                                     |
| Repository layout, modes, auth         | [docs/architecture/overview.md](docs/architecture/overview.md)                 |
| Hub API, OpenAPI, read-only MCP        | [docs/architecture/api.md](docs/architecture/api.md)                           |
| Relay Worker, DO, remote access        | [docs/architecture/relay.md](docs/architecture/relay.md)                       |
| Registry sources, packages, signatures | [docs/architecture/registry.md](docs/architecture/registry.md)                 |
| E2EE, device keys, envelopes           | [docs/architecture/e2ee.md](docs/architecture/e2ee.md)                         |
| Harness protocol frames and transport  | [docs/architecture/harness-protocol.md](docs/architecture/harness-protocol.md) |
| What ships and what does not           | [docs/features/capabilities.md](docs/features/capabilities.md)                 |
| Shared components and patterns         | [docs/ui.md](docs/ui.md)                                                       |
| Connection, pairing, credentials       | [docs/features/connection.md](docs/features/connection.md)                     |
| Hub executable, ports, lifecycle       | [docs/features/hub-service.md](docs/features/hub-service.md)                   |
| Harness adapters and adapter install   | [docs/features/harness-adapters.md](docs/features/harness-adapters.md)         |
| Registry sources, installs, themes     | [docs/features/registry.md](docs/features/registry.md)                         |
| Hub panel, controls, network           | [docs/features/panel/index.md](docs/features/panel/index.md)                   |
| Thread panel, Git, terminal, plan      | [docs/features/thread-panel.md](docs/features/thread-panel.md)                 |
| Spaces, Projects, threads, lifecycle   | [docs/features/threads/index.md](docs/features/threads/index.md)               |
| Messages, tools, approvals, composer   | [docs/features/chat/index.md](docs/features/chat/index.md)                     |
| Engine, packages, runs, Lab            | [docs/features/orchestration/index.md](docs/features/orchestration/index.md)   |
| Install, updates, offline caching      | [docs/features/install.md](docs/features/install.md)                           |
| Desktop shell and native build         | [docs/features/desktop.md](docs/features/desktop.md)                           |
| Desktop first-run setup                | [docs/features/desktop-setup.md](docs/features/desktop-setup.md)               |
| Inbox notifications and sounds         | [docs/features/notifications.md](docs/features/notifications.md)               |
| Master Control command panel           | [docs/features/master-control.md](docs/features/master-control.md)             |
| Keyboard behavior                      | [docs/features/shortcuts.md](docs/features/shortcuts.md)                       |
| Voice input and dictation              | [docs/features/voice-input.md](docs/features/voice-input.md)                   |
| Everything else                        | [docs/README.md](docs/README.md)                                               |

## Definition of done

1. `pnpm check` passes.
2. `pnpm build` succeeds. The desktop shell is outside that build; run
   `pnpm desktop:build` when your change touches the client shell and
   `pnpm hub:binary` when it touches the hub executable.
3. The touched screen works against a live target harness, through the
   affected transport. For the included adapters, that means OpenCode 2.1.x,
   Claude Code 2.1.325, Pi 1.5.x, or Antigravity 1.6.x.
   A desktop shell change is verified by building the app on the affected
   platform and pairing it once.
4. Shipped-scope changes update
   [docs/features/capabilities.md](docs/features/capabilities.md) in the same
   change. User-visible changes also update the matching page under
   `tools/docs/guide/`.
5. No secrets, generated output, or unrelated files are staged.
6. Work is committed as coherent Conventional Commits, each carrying the
   OpenCode and model co-author trailers; `git status` shows only intentionally
   uncommitted follow-up work.
7. The work was done in a rig session worktree and landed with
   `rig session close`; no task worktree or `task/*` branch remains.
