# Hub service

## Summary

Clara ships the hub two ways: a single `clara-server` executable that runs the hub service with its private loopback panel backend, and the packaged `clara` command that runs that same hub next to the optional panel, engine, Lab, and web client services. Both use the same database, transports, pairing, and adapter routing.

## User flow

1. Install a release. Unpack the archive and run `clara-server serve`, or run the one-line installer to add `clara` and the desktop app, then run `clara setup`.
2. On first run the hub exposes only its loopback setup surface and starts no transports. Create the owner account in the panel, or run `clara-server setup --username <name> --password-stdin`.
3. Follow the Setup modal: choose Local only or configure the relay, pair a harness, then pair a client. Dismiss it and resume from **Settings → Setup**.
4. Open Clara on the paired device from the link or QR code the modal shows.
5. Pull a harness adapter with `clara adapters search` and `clara adapters install <kind>`; adapters are never bundled.
6. Watch the hub with `clara status` for the compact active-only overview, inspect live paired client connections in detail with `clara clients status`, read the full tables with `clara services status` and `clara devices status`, and work on one service with `clara services <service> start|stop|restart|status|log`. `clara log` follows only hub-server.
7. Check with `clara update` (or `clara update --registry <id>` for one configured signed source); `clara upgrade` installs newer core, interface, and adapter releases, and `clara upgrade --rollback` returns core to the previous version.
8. Stop with `clara stop` (or `clara-server` with `SIGINT` or `SIGTERM`).

## Core business rules

1. **One process, one hub.** `serve` starts the local WebSocket/API listener, the relay client, and a private token-authenticated loopback panel backend in one process and never spawns a child server. The public hub panel is its own optional service process with its own PID; it serves panel assets and proxies the API to the backend. A runtime lock makes one hub own a data directory; a second launch prints the running endpoints and exits.
2. **First run is setup-only.** Until the owner account exists the hub starts no transport and no pairing; the loopback setup surface and its two auth routes are the only surfaces. `--no-panel` skips the panel backend and needs that account.
3. **Ports are discovered, not hardcoded.** The public panel prefers its previous port, `CLARA_PANEL_PORT` (default `8790`), and falls back to an ephemeral one when busy; the private backend uses `CLARA_PANEL_BACKEND_PORT` (default `8792`). The local listener prefers `CLARA_LOCAL_PORT`, then an explicit `server.json` value, then the previous runtime port, then `8788`, then an ephemeral port. An auto-selected port is never written to `server.json`.
4. **The runtime file is the local discovery contract.** The hub writes the live ports, pid, paths, and version, and the panel service writes its public registration; the command, MCP, and desktop client read them, and remote relay clients never do. A stale file with a dead pid is ignored.
5. **Direct access picks interfaces.** The local listener binds **loopback**, **docker** (loopback plus Docker bridge addresses), **lan** (all interfaces), or **custom**. It lives in `server.json`, `CLARA_LOCAL_ACCESS` overrides it, and changing it rebinds only that listener. The panel stays on its own port. See [panel/network.md](panel/network.md).
6. **Shutdown is bounded.** The hub shuts down on `SIGINT`, `SIGTERM`, `shutdown` on stdin, or stdin EOF when `CLARA_CONTROL_STDIN=1`. It checkpoints SQLite on the way out. The `clara` supervisor gives every child one bounded stop window, then kills what is left, and always exits before its deadline.
7. **The panel is a separate optional surface.** Panel assets are served by the panel process and embedded at build time and extracted once per build into the cache directory. The shipped artifact is one file, and the panel page is a loopback HTTP surface with Host/Origin checks and no desktop IPC. When the panel is off or unavailable, web and desktop clients show an explicit unavailable state.
8. **Releases are signed.** `clara update` and `clara upgrade` verify an Ed25519 signature over `manifest.json` with the official public key compiled into the binary (or the selected source's configured key with `--registry <id>`), then verify the archive checksum. HTTP source URLs are allowed for loopback and private/local IP literals; public HTTP and ordinary non-local HTTP hostnames require HTTPS. A failed check never replaces the installed version, and a build without a required public key refuses to update.
9. **Autostart is per-user, never root:** a systemd user unit, a launchd LaunchAgent, a Windows logon task, or XDG autostart. `clara setup` installs it on request; a login service runs the same supervisor and follows the active install. With no service targets it starts the persisted desired composition — hub-server plus enabled optional services, adapters, and the hub runner. The unit restarts the supervisor only after a failure, so an intentional stop or a second supervisor that bows out does not loop.
10. **Adapters are pulled, not bundled.** The command resolves the adapter package from registry sources, verifies the artifact SHA-256, installs it, and runs the adapter's own installer with a code from the hub. The hub resolves the manifest from the verified registry and runs validated install jobs for hub-machine, Docker, and SSH targets; it cancels running jobs on shutdown, and installs start from **Hosts** while sources live in **Store**. The CLI and hub share `~/.config/clara/config.json`; see [registry](../architecture/registry.md).
11. **Composition and lifecycle are explicit.** Desired choices for optional services (engine, Lab, panel, web), adapters, and the hub runner persist in `composition.json` under the config directory; optional services are off on a fresh install. `clara start` starts hub-server plus the desired resources and `clara restart` stops and starts that same set. `clara stop` stops every local resource in order — adapters, the shared runner, optional services, and hub-server last — without changing intent. Scoped `clara services <service> start|stop` enables or disables that service and keeps the choice at boot. Global operations report unreachable remote resources gracefully and retain intent. Top-level stop also best-effort disables adapter-installed login services; full ownership transfer of those services remains future work.
12. **The status surface is split.** `clara status` is the compact active-only overview: a hub-server header, SERVICES, CLIENTS, DEVICES, and ADAPTERS sections, and a version-drift line. The CLIENTS section reads `CLIENTS x/y connected`, where `x` counts active paired client devices with at least one live connection and `y` counts active non-revoked paired client devices; pairing attempts and harness adapters are excluded, only connected devices get rows with their alias or label and unique transports, and the section reads `CLIENTS unavailable` instead of zero when live state cannot be read. `clara clients status` prints a focused versioned report of every paired client device: online connections first, then offline devices, then forgotten (revoked) records, with state-colored transports, state/transport/device-class breakdowns, separate pairing attempts, optional traffic counters, and last seen times for offline and forgotten devices; `--json` emits that focused report, not the full status snapshot. `clara status --json` is the full machine contract and carries the live client report in its `clients` field; `clara services status` and `clara devices status` print the full service and device tables. `clara log` is hub-server only and singular.
13. **The hub bridges the Lab; it does not host it.** `/v1/lab/*` is forwarded to `CLARA_LAB_URL` with the shared `CLARA_LAB_TOKEN`; the hub holds no engine token and runs no Lab process. `CLARA_LAB_URL=off` disables the bridge. `GET /v1/lab/service` classifies the configured Lab as running, stopped, disabled, unreachable, unauthorized, or error, and a reachable Lab whose engine connection has a `lastError` stays running with that error exposed. `POST /v1/lab/service/start|restart` persist `services.lab = true` and ask a live local supervisor to start or restart the Lab only when the Lab endpoint is loopback and the hub is not containerized; remote Labs, container-managed hubs, and standalone `clara-server` hubs report `controllable: false` and the desktop shows the matching `clara services lab` command instead.
14. **Diagnostic logs use one timestamped format.** Every runtime service logs through the shared logger as `YYYY-MM-DDTHH:mm:ss.SSSZ LEVEL [scope] message`, with UTC ISO-8601 timestamps, `DEBUG|INFO|WARN|ERROR` levels, and a scope such as `hub`, `engine`, `lab`, `panel`, `web`, `adapter`, `runner`, `supervisor`, or `mcp`. Errors and detail values append as `: detail`. `clara log`, `clara services <service> log`, `clara runners log`, adapter logs, and the panel log views show the stored timestamps; legacy untimestamped lines keep a scope prefix and are not assigned a fabricated time. Status tables, `--json`, help text, pairing codes, and command output are not timestamped. `CLARA_LOG_LEVEL` selects `debug`, `info`, `warn`, or `error` (default `info`), and `CLARA_ADAPTER_DEBUG=1` enables debug.
15. **The hub runner is the engine's companion.** While the engine is healthy and `hub.json` is enabled, the CLI supervisor publishes the `hub` device consumer; one script-runner child serves the engine workspace plus explicit workspaces and is shared with any adapter consumer on that device. Without a supervisor, `clara runners start` launches the detached `clara __runner-manager` to publish the same consumer. `hub.json` is `{ enabled, workspaces }`; `clara runners stop` disables the consumer until `clara runners start`, and `stop --workspace` disables one path instead. The panel's Orchestration switch only starts and stops the engine; with a live local supervisor the hub asks it through the shared service-control mailbox (the same path as Lab service controls) to start or stop the engine child, and the supervisor still reconciles engine health and the hub runner. Without a live supervisor, hub-server keeps the direct local-checkout engine start/stop fallback. A standalone hub with no supervisor and no available local engine reports an actionable unavailable message instead of a build instruction, telling the user to run `clara services engine start` or start the Clara stack. The switch saves only `orchestration.enabled` in the hub database and does not rewrite `composition.json`; container and external engine instances stay managed where they were started. Hub startup does not block hub health waiting on supervisor control, and orchestration status refreshes when the control settles. A panel-started engine uses the same `runnerWorkspace` as the hub runner. Moving orchestration fully into hub-server and finishing the panel backend handler migration remain future work.

## Edge cases

- **Panel port busy**: bind an ephemeral port and publish it in the panel registration. **Panel service off or backend unreachable**: clients show an explicit unavailable state while the hub keeps running.
- **Local port busy**: bind an ephemeral port. Direct adapters and local clients reconnect; relay clients are unaffected. The desktop client refreshes its local endpoint without re-pairing.
- **Docker access without Docker**: no bridge address exists, so the listener stays on loopback and the panel offers a direct address or the relay. Bridge addresses are read at startup, so restart after the daemon appears.
- **All interfaces selected**: the WebSocket and API are reachable on the network. The host firewall must allow only the intended sources.
- **Relay URL without a hub token**: the hub runs local-only, the panel marks the token missing, and saving it starts the relay without a restart.
- **Second launch on one data directory**: the runtime lock refuses it and prints the running endpoints.
- **Stale `services.json`**: a stop that could not finish keeps the recorded pids, the next `clara stop` retries them, and `clara start` clears them first.
- **One service stops while the rest run**: scoped start and stop change only that service; scoped stop records the service as disabled at boot.
- **A control start fails**: only that service fails; the rest keep running.
- **A child ignores `SIGTERM`**: the supervisor kills the set after a short grace and the command reports any survivor instead of claiming a clean stop.
- **Unsupported login manager**: setup skips autostart with a note; `clara start` still works.
- **Signature or checksum failure**: the update aborts before touching the installed version.
- **Update while the stack is running**: `clara upgrade` swaps the command in and restarts through it unless `--no-restart` is set. A `*` version means a previous build; run `clara restart`.
- **Orchestration control without a supervisor**: a standalone hub with no live supervisor and no available local engine reports an actionable unavailable message instead of a build instruction, pointing to `clara services engine start` or starting the Clara stack. A live supervisor handles panel start/stop through its service-control mailbox, and startup never blocks hub health on that control.
- **Lab unreachable or off**: `/v1/lab/*` returns `503 lab_unavailable` with a readable disabled/unreachable message while the hub keeps running. `/v1/lab/service` distinguishes a stopped local Lab, a disabled bridge, an unreachable remote Lab, a token mismatch, and a running Lab with an engine error; only a live local supervisor with a loopback Lab reports `controllable: true` for start and restart.
- **Live client state unavailable**: the hub is stopped, the running hub predates the status bridge, or the bridge is unreachable or returns invalid data. `clara status` shows `CLIENTS unavailable` and `clara clients status` names the reason; neither reports zero counts.
- **Several connections or pairing attempts**: one device with local and relay connections gets one CLIENTS row listing unique transports such as `local, relay`, while `clara clients status` shows one row per live connection; pairing attempts and harness adapter connections are excluded from the client count, and pairing attempts appear in their own section.
- **Offline and forgotten clients**: an active paired device with no live connection appears offline with its last transport in red and its last seen time; a revoked device appears as forgotten in muted state below offline devices. Client rows sort online, then offline, then forgotten, and live transports are green.
- **Traffic monitoring off**: `clara clients status` omits total requests, bytes in, and bytes out and notes that traffic counters are off while keeping in-flight requests.

## Out of scope

- A desktop shell, tray icon, or native window for the hub.
- A system-wide (root) service install or a second hub for one data directory.
- Bundling a harness adapter, runner, or Node runtime.
- Running the engine inside the hub process, or serving the web client from it.
- Signed macOS notarization; the binaries stay unsigned until that pipeline exists.

## Technical appendix

<details>
<summary>Commands, paths, and references</summary>

```text
clara-server serve [--no-panel] | setup | pair | pair-adapter | admin | health
clara start | stop | restart | status [--json] | log | setup | update | upgrade | doctor | version | uninstall
clara services status [--json] | <engine|lab|panel|web> start|stop|restart|status|log
clara services panel|lab|web --open | engine routing show|set|clear
clara clients status [--json]
clara devices status [--json]
clara adapters search|install <kind>|list|upgrade|verify|remove|start|stop|restart|status|log
clara adapters <kind> upgrade [--registry <id>] [--no-start] [--json]
clara registry add|list|remove|check|enable|disable|set-priority
clara registry install [<registry>/]<provider>/<section>/<product>[@<version>]
clara runners start|stop|restart|status|log
clara interfaces desktop|tui install|upgrade|status|uninstall
```

- `clara update` checks installed core, interfaces, and adapters (`--registry <id>`, `--json`, and the `--check` alias); `clara upgrade` installs newer releases with core first, then interfaces and adapters (`--registry <id>`, `--json`, `--no-restart`, `--force` for an unpackaged checkout), while `--rollback` and `--file <archive> --version <v>` are exclusive core-maintenance modes.
- Live client status comes from a read-only, loopback-only status bridge inside the hub process that exposes only the client snapshot and is cleared on shutdown; the CLI authenticates with a per-launch token from a private handoff file (`CLARA_CLIENT_STATUS_FILE` overrides its default under the Clara data directory). It is separate from the browser API, relay, and panel, and the snapshot it exposes includes all paired client devices (including offline and revoked records) plus live connections, while unavailable live state is reported as unavailable rather than derived as zero from stored devices.

- The hub runner commands manage the hub consumer and device state: `start` needs a reachable engine and uses the live supervisor or a detached manager; `stop` makes the hub consumer sticky-disabled and `stop --workspace` adds a device-disabled path; `status` reports the child, consumers, lock, disabled paths, and engine registrations.
- Default ports: public panel `8790`, private panel backend `8792`, hub local WebSocket `8788`, engine `8789`, Lab `8791`, web `8080`; config `~/.config/clara` (including `composition.json` and `config.json`), data `~/.local/share/clara`, cache `~/.cache/clara`.
- Runtime file: `$XDG_RUNTIME_DIR/clara/runtime.json` on Linux, `~/Library/Application Support/Clara/runtime.json` on macOS, `%LOCALAPPDATA%\Clara\runtime.json` on Windows; `CLARA_RUNTIME_FILE` overrides.
- Device runner: `<data>/clara/runner-managed/{machine.lock,workspaces.json,runner.pid,runner.log,disabled.json,hub.json,hub-manager.pid}`, with one heartbeat file per consumer under `consumers/`.
- Build: `pnpm hub:binary` embeds the panel backend and compiles one executable; `pnpm task hub headless` adds a service definition and install helper under `dist/headless`; `pnpm cli:build` builds the packaged command. See [installation](install.md), [adapters](harness-adapters.md), [registry](registry.md), [architecture overview](../architecture/overview.md), and [panel access](panel/access.md).

</details>
