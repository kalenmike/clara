# Harness adapters

## Summary

Clara reaches a harness through an adapter daemon on the harness machine. It
connects out over the same local or relay WebSocket and E2EE connection as a
browser client, then speaks the Clara Harness Protocol. The hub routes typed
`/v1` calls to the owning adapter by capability, not harness kind.

| Included adapter             | Harness             | Install                                           |
| ---------------------------- | ------------------- | ------------------------------------------------- |
| `@clara/adapter-opencode`    | OpenCode 2.5.x      | `clara-adapter-opencode install --pair <code>`    |
| `@clara/adapter-claude`      | Claude Code 2.1.325 | `clara-adapter-claude install --pair <code>`      |
| `@clara/adapter-pi`          | Pi 1.5.x            | `clara-adapter-pi install --pair <code>`          |
| `@clara/adapter-antigravity` | Antigravity 1.6.x   | `clara-adapter-antigravity install --pair <code>` |
| `@clara/adapter-codex`       | Codex CLI 0.180.0+  | `clara-adapter-codex install --pair <code>`       |

For a checkout build of the Codex adapter, run
`pnpm --filter @clara/adapter-codex build` and
`pnpm cli adapters install codex --from apps/adapters/codex`. To exercise
registry-based installation before the first official release, build the
local archive with `pnpm build:adapters --kind codex` and serve the dev
registry with `pnpm dev:registry`.

## User flow

1. In **Devices**, choose **Pair Harness**, pick a harness card, then a **Target** in the filterable Local/Remote list. Local lists **Hub machine** and the hub machine's Docker containers; Remote lists **BYO Network**, hub SSH hosts from the hub machine's `~/.ssh/config`, hub SSH links, and manual SSH. Empty sources are hidden, and the target list comes from the hub, not the panel's client machine.
2. **Advanced** holds **Connection mode**, the conditional **WebSocket URL**, and **Harness Configuration**. Relay is offered only when the hub has a configured, effective relay; SSH targets default to Relay when usable and otherwise Forward. Direct needs a hub listener and host/port. SSH reverse forward is offered for every SSH target (hub SSH hosts, hub links, manual SSH) with a remote-port field (default 8788). Manual SSH Forward creates or reuses one hub link and port, derives `ws://127.0.0.1:<remotePort>/ws`, and is controlled in **Devices**. Claude Code, Pi, Antigravity, Codex, and OpenCode binary paths and the OpenCode URL (default `http://127.0.0.1:4096`) are optional.
3. The hub resolves the manifest from the verified registry and returns a one-time code, command, and `clara://adapter` link in a collapsed **Pairing details**; it never accepts a manifest or command from the panel. For a hub target (Hub machine, a hub Docker container, or SSH), the panel starts a hub-server install job and streams its log; the install button reads **via SSH** for every SSH target, **in Docker** for a hub container, and **on the hub machine** for a local target. The job can be cancelled, times out, and reports the adapter state and log on failure. A browser-only or BYO Network user uses the generated command; Clara Desktop is not required for Hub machine, Docker, or SSH installs.
4. The script verifies and installs the archive, runs the installer, starts the adapter, and waits for an authenticated hub link.
5. The installer discovers the harness: OpenCode from flags/env/`service.json` or the installed `opencode` binary, Claude Code from the machine's login, Pi from the installed `pi` binary, and Antigravity from the installed `agy` binary, where a session check catches a signed-out machine before pairing.
6. The adapter enrolls, stores its credential, and starts a service or background process. The panel shows **Connected** only after an authenticated link; a failed start prints the adapter state and log in the install card.
7. Open the web client; threads and harness projects arrive through the
   adapter, and Clara groups them into its Spaces and Projects.
8. A newer release shows **Update** on the adapter's mini card in **Devices**; the adapter pulls, verifies, restarts, and reconnects, and older installs get a repair command. An adapter behind the current harness protocol shows **Outdated** in the panel and raises a short banner in the web client only when the open Space has a linked project location on it. The web banner's **Fix** opens **Logs** in the hub panel; each outdated adapter is listed there and links to **Devices**, where the adapter's card carries `protocol <reported or unknown> · needs <required>` and the repair command. The Logs rail badge counts every current issue.

## Core business rules

1. The adapter connects out; the hub never dials an adapter port. Relay, Direct (local or Docker), and Forward (SSH reverse forward) are explicit connection modes chosen at pairing, separate from the install location: [panel/network.md](panel/network.md), [ssh-host-links.md](ssh-host-links.md).
2. Adapter pairing uses the same one-time code, fingerprint, expiry, E2EE handshake, replay guard, and revocation as browser pairing; a relay code carries a ten-minute enrollment grant, then a thirty-day refreshed grant.
3. Included installers place different pieces, all with `--pair <code>`: OpenCode installs the daemon and its
   binding; Claude Code, Pi, Antigravity, and Codex install only the daemon and a user service. An installed systemd or launchd user service appends stdout and stderr to the adapter's `adapter.log`, the same file read by `clara adapters log <kind>` and `clara-adapter-<kind> service logs`. `--no-service` and `--from <path>` select
   those pieces or a checkout build. The daemon publishes an `adapter:<kind>:<pid>` consumer to the device runner instead of owning a
   child; the consumer lists its live harness workspaces while automatic discovery is on, plus explicit `runner start --workspace` entries, minus device-disabled paths,
   so the hub runner and several adapters share one child on that device. The adapter consumer is engine-gated: it releases while the engine is unreachable or it has no desired workspace and registers again when both return, while an explicit `runner stop` remains off until `runner start`. A device-managed runner child reaps itself after a 12s grace period with no live consumers, draining in-flight work for up to 15s and removing its pid record before exit. The
   binding stamps that machine on the run origin and registers the policy plugin once in OpenCode's `plugins` config, so a running server reloads its Clara tools without a restart; an upgrade removes the older plugins-directory link that made OpenCode load the plugin twice, and that link is written only when the config cannot be read or written. The adapter
   resolves the engine from the hub after authentication and writes `engine.json`; the pairing code carries no endpoint or token.
4. On the target the adapter authenticates the harness, keeps its password in `config.json`, translates traffic into Clara frames, and samples its machine. It paces sealed frames below the hub and relay adapter budgets, treats a `rate_limited` or `frame_too_large` refusal as throttling (five-second backoff, halved rate, recovered after a stable connection), and caps a loopback engine request body at 1 MB. A live Claude Code session is one streaming-input SDK process per thread; a prompt result leaves it open. The adapter closes it after an idle timeout (default 15 minutes, `--idle-timeout`), when the thread is deleted, or on an agent or directory change; an unexpected exit or change reopens it with the native session resumed on the next prompt.
5. A stable harness identity means reinstall and re-pair reconnect the same threads and Clara metadata. **Forget** revokes the credential, ends its live connection, and keeps its identity and Clara metadata; **Delete** removes the record. The hub rechecks before every action.
6. The hub owns Clara metadata: adapters return harness-native data and never store snooze, archive, view, or Space and Project settings. Archive, unarchive, and delete are capability-gated per harness; OpenCode maps them to bulk harness session actions, while Claude Code, Pi, and Antigravity report unsupported and Clara applies its own state. A harness bump changes only that adapter.
7. Adapters are pulled, never shipped. The hub embeds no artifact; it resolves the adapter's registry package, verifies the manifest and hash chain, and returns its command and digest. The panels and CLI create adapter pairing offers through hub `POST /v1/harness/pairings` and cancel unused codes with `DELETE /v1/harness/pairings/:id`. For hub targets, the panels issue server-side install jobs through hub `/v1/install` routes (`GET /v1/install?refresh=`, `GET /v1/install/targets`, `POST /v1/install/jobs`, `GET|DELETE /v1/install/jobs/:id`) and the hub runs the validated install: `local` on the hub machine, `docker` against Docker on the hub machine, and `ssh` from the hub machine using the hub user's SSH config and agent. Harness test, update, offline-alerts, forget, and delete call `POST /v1/harnesses/:id/test`, `/update`, `/offline-alerts`, `/forget`, and `DELETE /v1/harnesses/:id`; the retired `/panel/api/v1/*` routes, including the old harness and install handlers, return `404`. Dev/local registry sources over HTTP on loopback or a private/local network are supported by installs, and install scripts allow HTTP when the installer URL is HTTP (for a dev store) while official stays HTTPS-only. Adapter install actions are always offered from **Devices**; registry sources and the verified catalog live in **Store**. A connected adapter pulls and verifies panel updates from the registry source it recorded at install; CLI upgrades use resolution.
8. Pi runs the user's own `pi` binary over `pi --mode rpc`, never the SDK, so
   Clara follows its version, auth, `models.json`, extensions, skills, packages,
   MCP servers, and project-level trust. It has one built-in agent, no harness session move,
   and no harness session lock; extension dialogs become Clara forms.
9. A container-backed record describes an adapter already running in Docker. The
   install reads its version and pairing inside the container and writes an
   `adapters.json` record with no host path or pid, so lifecycle commands address
   the container. The panel can ask it to self-update; an image rebuild is the fallback, and host upgrades skip it: an explicit upgrade explains rebuilding the container.
10. The adapter reports its hostname, platform, architecture, container state, and install time; the hub keeps the latest report so identical kinds stay distinguishable, refreshing it from `/info`. The panel groups reports into one **Devices** card: each host shows CPU, memory, and disk bars and the **Offline** and **Error** states described in panel/access.md, then the shared reverse-forward controls when an adapter on that host was paired over Forward, then a fixed-width mini card per adapter. Host samples use the tightest finite cgroup v2 limit across the process hierarchy, exclude reclaimable inactive file cache from cgroup memory, and otherwise read Linux `/proc/meminfo` directly so a container's visible memory is not replaced by Bun's host-level `sysinfo` total. Adapter cards have no status dot: connection (`local`, `relay`, or `forward`), traffic, or **Offline**/**Error**/**Forgotten**; hosts and adapters sort online, error, offline, and forgotten adapters collect in a trailing **Forgotten** group. The runner card's Start/Stop is off on the hub machine because the hub and local adapters share one runner; its button names `clara runners start|stop` instead. Adapter lifecycle stays outside the hub process: on the hub machine, the **Devices** adapter card's Start/Stop button calls `POST /v1/adapters/:kind/:action` (`start` or `stop`), which runs `clara adapters <kind> start|stop` on the hub host with the hub's config and data directories and returns `503 host_command_unavailable` when `clara` is missing; reverse-forward adapters keep `/v1/ssh-links/:id/adapters/:harnessId/start|stop`, and remote adapters without a forward keep the button disabled with the `clara adapters start|stop <kind>` hint.
11. An adapter updates only itself: default resolution uses configured sources
    (a trusted `dev` source shadows `official`), `--registry <id>` restricts or
    switches the source, and provenance is recorded. It verifies a newer artifact and hands restart to a detached supervisor that restores the old version if the new one fails.
    Reinstalling with `--reuse-pairing` preserves the saved harness configuration, including the Claude Code path, instead of rediscovering it from the supervisor `PATH`. Legacy provenance that recorded a `providers/<provider>/<section>/<product>` directory is repaired to its registry base before normalization.
    For `-dev+<hash>` builds the registry publish time decides which release is newer, never the hash.
12. A standalone install writes the host record and launcher and can download the signed CLI.
13. Clara Harness Protocol version 2 is current; version 1 is accepted through a one-release hub shim. Upgrade the hub and CLI first, then every adapter on every machine and container. A web-only update against adapters that still report protocol 1 is not a supported mix: the panel marks them **Outdated**, the web warns when the open Space uses one, and the shim is removed in the next release. Re-pairing is not required for a protocol upgrade.
14. Install jobs stream logs in the panel, can be cancelled, and have a timeout; the hub cancels running jobs on shutdown. SSH forwards and remote commands run from the hub machine with `StrictHostKeyChecking=accept-new` and batch auth; keys and passphrases stay outside Clara. The panel never supplies a manifest, shell command, or credentials, and install jobs never prompt for a password.
15. OpenCode uses the machine's local OpenCode background service (`opencode serve --service`, registered in the user's OpenCode state `service.json`) whenever the configured source is local: no configured URL, a URL discovered from that service registration, or the local default service URL. If the background service is not running, the adapter starts it with OpenCode's own `opencode service start` and connects to the freshly registered URL and password rather than spawning a private server. The adapter reads the local registration dynamically, so when OpenCode restarts, replaces, or upgrades the background service (new PID, URL, or password), the adapter follows the new endpoint and emits a backend change. The adapter logs whether the active backend is the configured server, the local service, or a managed private server, including the service or managed server's PID and URL when available; connection status messages are logged at INFO and fallback and experimental warnings at WARN. A private managed `opencode serve --hostname 127.0.0.1 --port 0` child from the installed `opencode` command (`--opencode-path`, `OPENCODE_BIN`, or PATH) is only a fallback when no local background service can be started (for example an older or unsupported OpenCode CLI or a disabled service) or when an explicit configured server URL is unreachable. The fallback is not sticky: the adapter re-probes the configured or local background server on health probes and switches back when it becomes reachable, waiting until the private fallback has no active runs so active runs are not orphaned. Authentication and HTTP errors do not trigger fallback. When the active backend changes, the adapter closes its long-lived event streams and the hub reconnects to the new server. Any OpenCode version is attempted, and the adapter logs an experimental warning when the reported version is outside the tested 2.5.x line. The adapter owns and stops only the private server it started.
16. **Agents get the user's shell PATH.** systemd and launchd start adapters with a system PATH, so before its first probe `serve` runs the user's shell (`$SHELL`, then the account's shell) once as an interactive login shell and reads `PATH` from it. Shell entries come first, current entries are kept, and relative entries are dropped. Only `PATH` is imported and shell output is never logged. The adapter does not know about any tool manager. A shell that fails or takes over 5 seconds logs a warning and leaves the current PATH. Windows, a foreground run in a terminal, and `CLARA_ADAPTER_SHELL_PATH=off` skip it.
17. Antigravity runs the user's own `agy` through `agy acp`, never a Google SDK, and never reads its login or conversation databases. Clara follows its account, settings, permission rules, skills, and MCP servers. The adapter turns off `agy`'s automatic update in the processes it starts and warns outside the tested 1.6.x line. Act is Antigravity's Auto mode: it approves edits in the thread's directory and runs commands in a sandbox, and Antigravity's own reviewer can clear a command to run outside the sandbox without asking. **Default** asks before each edit and command.

## Edge cases

- **Harness not reachable** — when no OpenCode server answers and no local
  binary is found, OpenCode prompts for URL and credentials, then retests; when
  the local background service cannot be started and the binary exists, the
  adapter logs the fallback and starts its own private local server. A
  connected adapter whose harness fails `/health` shows **Error** in the
  traffic columns, pauses its stream, and clears on recovery.
- **Wrong or stale code** — an expired, used, or wrong-kind code is rejected and
  the web points to the harness machine or **Clients → Pair Client**.
- **Adapter offline** — the panel replaces traffic columns with **Offline**, `/v1` returns
  `harness_offline`, and the adapter retries with backoff. Turning **Warn when offline** off reads
  **Expected offline**; protocol warnings stay active. The open Space raises a **Harness unavailable**
  toast with **Open panel** → **Devices** naming the offline device, single adapter, or count, once per diagnosis.
- **Harness access off** — cards show **Off**; the hub stops proxying until enabled.
- **A registry source is unreachable** — the panel cannot read the
  manifest or issue a code and names the error. Check the source in **Store**, or
  use the checkout path.
- **Adapter behind the registry** — the adapter's card offers **Update**; missing provenance
  or a failed update names a no-CLI repair command. Updates reuse the saved adapter configuration and harness path, and repair legacy product-path registry records to the registry base. The hub never runs the artifact; a container can
  try the in-container self-update.
- **Adapter behind the hub contract** — the adapter reports an older harness protocol (or none) and the panel shows **Outdated** with `protocol 1 · needs 2`. The web shows **Adapter outdated** with a **Fix** link only while the open Space has a linked location on that harness; the panel banner stays visible on every tab. Run `clara adapters <kind> upgrade` on that harness machine, or use **Update** in the panel when a newer release is published; the adapter reconnects with no new pairing. If the adapter cannot connect at all because it is too old, the CLI command still works from that machine. The hub serves protocol 1 through a shim until the next release, so upgrade the hub and CLI before the adapters.
- **Container-backed adapter** — `--pair` refuses a stopped container; the panel
  update restarts it inside the container; host upgrades skip it with a warning, explicit upgrade explains a rebuild, and `verify --directory` reads inside it.
- **SSH alias missing or key locked** — the alias is missing from the hub machine's `~/.ssh/config` and is rejected, and installs use the hub user's key or agent auth with batch mode and `StrictHostKeyChecking=accept-new`, so unlock the key in the hub's agent first. New host keys are accepted on first connection; a changed host key fails.
- **Install job fails or times out** — the panel shows the install log, adapter state, and error; the job can be cancelled. A hub shutdown cancels running jobs. Missing downloads, unsupported platforms, and an adapter that never connects fail before reporting success. A hub host without the `clara` command returns `503 host_command_unavailable` for hub-machine adapter Start/Stop; run `clara adapters <kind> start|stop` on the hub host or install the command there.
- **Checksum mismatch or unsupported target** — the script and archive digests
  are verified, and an unknown platform stops before anything runs.
- **Relay grant expired** — `401`; the adapter stops and reports the reinstall.

## Out of scope

- Running the adapter or its lifecycle inside the hub process, opening an inbound adapter port, or controlling a remote adapter without an SSH forward.
- A direct public `wss://` hub endpoint, a hub-wide default harness, or one
  active adapter per hub.
- One-click installs into a remote Docker host; copy or SSH the command. Docker
  installs target Docker on the hub machine.
- A Claude Code, Pi, or Antigravity orchestration binding, or a shipped container image; every
  adapter daemon on a device shares its one device runner.
- Attaching to an already-running Pi TUI process; Pi exposes no attach API.

## Known gaps

- Claude Code sends no event when it names a harness session, so its adapter reads the title every two seconds during a turn and once just after, then sends `thread.renamed`. A title set in Clara wins. A name changed in Claude Code between turns shows on the next list refresh.
- Claude Code subagents appear as read-only child Threads: they can be opened and stopped, but not prompted, forked, or deleted, and an adapter restart forgets how a finished run ended. Subagent definitions are read-only; it keeps no per-step cost and one API backend per process.
- Pi exposes no harness session lock or move: concurrent writes create branches,
  and a harness session is bound to its working directory.
- A Pi extension confirmation maps to a permission card, but **Always** behaves
  as **Once** because the extension owns the policy.
- Antigravity cannot rename a conversation through its protocol, so a title set in Clara does not show in `agy`. It forks only after a finished reply, and it does not enforce the deny-all permissions of automation threads.
- PATH is read once per adapter start, from the home directory: per-project versions (`.nvmrc`, a project `mise.toml`) and prompt-only shell setup are not picked up.

## Technical appendix

<details>
<summary>Commands, data, and references</summary>

- Config: `<config>/clara/adapters/<kind>/config.json`; data: `<data>/clara/adapters/<kind>/{identity.json,adapter.log,adapter.pid,state.json,update.json,update.log,install.log,runner-control.json}`. The device runner keeps `{machine.lock,workspaces.json,runner.pid,runner.log,disabled.json,hub.json,hub-manager.pid}` under `<data>/clara/runner-managed/`, with one heartbeat file per consumer under `consumers/<id>.json`; `hub.json` belongs to the hub consumer. `runner-control.json` holds `{ auto, workspaces }`. Old per-workspace `runner-*.pid` children are stopped on first start, and the legacy machine `state.json` seeds the adapter control and device-disabled list once. Claude keeps `catalog.json`; Pi keeps `prompt-ids.json`; Antigravity keeps `threads.json`.
- Commands: `clara-adapter-<kind> install --pair <code>` (plus `--no-service`), `serve|start|stop|status|logs`, `service status|start|stop|logs`, `runner status|start|stop [--workspace <path>]`, `upgrade [--check]`, and `clara <command…>`. A bare invocation prints help and exits non-zero; only an explicit `serve` or `start` starts the daemon. For the adapter, `runner start` without a workspace enables automatic discovery, `runner start --workspace` adds an explicit entry and clears its device-disabled mark, `runner stop --workspace` makes that path stay stopped on the device, and `runner stop` without a workspace disables discovery and releases this adapter's consumers. Hub-facing: `clara registry install clara/adapters/<kind>`, `clara registry add|list|remove|check|enable|disable|set-priority`, `clara adapters pair <kind> [--harness <kind>] [--transport local|relay|docker] [--ws-url <url>] [--install] [--json]` and `clara adapters pair --cancel <pairing-id> [--json]`, `clara adapters install|list|status|start|stop|log|verify|remove <kind>`, `clara adapters <kind> upgrade [--registry <id>] [--no-start] [--json]`, and the compatibility form `clara adapters upgrade [kind...]`. `clara adapters pair` issues adapter pairing offers through the hub API; `clara adapters install <kind>` without `--pair` issues its code through the hub API, while an explicit `--pair <code>` install stays hub-independent. `clara adapters list` adds a **PROTOCOL** column from the adapter's recorded `state.json` and warns when an adapter reports a protocol below 2 or no protocol at all; `clara adapters <kind> upgrade` fixes it. Explicit single-kind upgrade also reinstalls at the same version with the saved pairing and install flags; top-level `clara upgrade` upgrades only newer versions and skips container-backed adapters with a warning. `install` writes its full step trace to `install.log` and prints a short summary; `--verbose` prints every step and `--quiet` shows only warnings and errors.
  The panel update posts to `/harness/v1/maintenance/update`; the hidden
  `apply-update --plan <path>` supervisor performs the switch. The panel
  **Devices** runner card drives `/harness/v1/runner` and `/runner/start|stop`
  through the hub; those match `runner status`, `runner start`, and `runner
stop` without a workspace. Its details modal reads `/runner/details` and
  `/runner/logs` on demand and stops one workspace through
  `/runner/workspaces/stop`, which matches `runner stop --workspace`. For an adapter on the hub machine, the card's Start/Stop button posts to `POST /v1/adapters/:kind/:action` (`start` or `stop`), a hub host action that runs `clara adapters <kind> start|stop` on the hub host with the hub's config and data directories; a missing `clara` command returns `503 host_command_unavailable`. An adapter on a reverse forward still uses `POST /v1/ssh-links/:id/adapters/:harnessId/start|stop`, and a remote adapter without a forward has no hub route and keeps the disabled CLI hint.
- Registry: a source base (`…/v1`) resolves `provider/section/product`; adapters
  publish `providers/clara/adapters/<kind>/<version>/install.sh`. `clara registry`
  and **Store** manage `~/.config/clara/config.json`; see [registry](../architecture/registry.md).
  Local `dev` sources over HTTP on loopback or a private/local network are accepted by installs; install scripts allow HTTP only when the installer URL is HTTP.
- Hub pairing offers: `POST /v1/harness/pairings` accepts `kind`, optional `method` (`local|ssh|docker`), `transport` (`local|relay|docker|forward`), `wsUrl`, `harnessPath`, `registryId`, and SSH `forward` target fields (`alias`/`hostname`/`user`/`port`/`remotePort`), returning `pairing` (transport includes forward, optional `installMethod`, code, wsUrl, room, fingerprint, expiry, createdAt), optional `manifest`, `command`, `deepLink`, and resolved registry metadata; `DELETE /v1/harness/pairings/:id` cancels an unused code. The hub resolves the manifest from the verified registry and never accepts a manifest or command from the panel.
- Harness controls: `POST /v1/harnesses/:id/test`, `/update`, `/offline-alerts` (`{ enabled }`), `/forget`, and `DELETE /v1/harnesses/:id` act on one adapter; mutation responses carry `{ harnesses, harness }`, unknown ids return `404 harness_not_found`, and the retired `/panel/api/v1/*` routes return `404`. Hub-machine adapter Start/Stop is the host action `POST /v1/adapters/:kind/:action` (`start` or `stop`), which runs `clara adapters <kind> start|stop` on the hub host with the hub's config and data directories and returns `503 host_command_unavailable` when `clara` is missing; reverse-forward adapters keep `/v1/ssh-links/:id/adapters/:harnessId/start|stop`.
- Install routes: `GET /v1/install?refresh=true|false` returns registry availability and resolved manifests (`invalid_query` for any other value), `GET /v1/install/targets` returns the hub SSH hosts and Docker containers, `POST /v1/install/jobs` starts a validated install job (kind, method, pairing code, optional host/container/opencodeUrl/harnessPath/registryId), `GET /v1/install/jobs/:id` polls status and logs, and `DELETE /v1/install/jobs/:id` cancels and returns `{ ok: true }`. The hub resolves the verified manifest and rejects panel-supplied manifests, commands, paths, or keys; a failed job start cancels the pairing code. Jobs time out and are cancelled on hub shutdown. SSH jobs and forwards run from the hub machine with `StrictHostKeyChecking=accept-new` and batch auth; Forward pairings derive `ws://127.0.0.1:<remotePort>/ws` (default remote port 8788). The browser and desktop panels use the same hub routes and install jobs; every retired `/panel/api/v1/*` route, including `/panel/api/v1/install*`, returns `404`.
- Protocol frames, capabilities, and limits:
  [harness-protocol.md](../architecture/harness-protocol.md); identity
  [E2EE](../architecture/e2ee.md); routing [overview](../architecture/overview.md);
  client pairing [connection.md](connection.md); panel [panel/access.md](panel/access.md).

</details>
