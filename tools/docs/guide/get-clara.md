---
title: Install the Clara command
description: Install Clara as one signed command and run the stack without a checkout.
sidebar_position: 9.5
---

# Install the Clara command

The packaged `clara` command runs the hub-server and its optional services — the
panel, engine, Lab, and web client — from one executable. It is the fastest way
to run Clara on a machine you own. The checkout workflow still works for
development.

This is a breaking command surface: the old top-level `ps`, `logs`, `install`,
`adapter`, `runner`, `routing`, `desktop`, `tui`, and `service` commands are
removed.

## Install

```bash
curl -fsSL https://registry.kalenmichael.com/install | sh
```

The installer detects your platform, verifies the signed release manifest and
the archive checksum, puts `clara` in your user bin directory, records the
installed version and registry source for `clara update` and `clara upgrade`, and adds it to your `PATH`
when it is missing. On macOS, and on Linux with a desktop session, it also
installs the Clara desktop app. Pass `--no-desktop` to install only the
command, or `--desktop` to try the desktop app on a headless host:

```bash
curl -fsSL https://registry.kalenmichael.com/install | sh -s -- --no-desktop
```

On Windows, use PowerShell:

```powershell
irm https://registry.kalenmichael.com/install.ps1 | iex
```

Download `install.ps1` first when you need `-NoDesktop`:

```powershell
irm https://registry.kalenmichael.com/install.ps1 -OutFile install.ps1
./install.ps1 -NoDesktop
```

The registry stores the command, desktop, and terminal releases as separate
packages and serves a signed installer projection. The root `/install` and `/install.ps1`
URLs redirect to the current versioned files.

Every platform archive also lives on the matching GitHub release. You can point
the installer at a release directly with `--base-url`, or download the archive
and put `clara` on your `PATH` yourself.

The shell installer verifies an Ed25519 signature over the manifest when an
Ed25519-capable `openssl` is available, then verifies the archive checksum. On
macOS the system LibreSSL cannot verify Ed25519, so the installer prefers a
Homebrew OpenSSL and otherwise warns before falling back to the checksum. Set
`CLARA_REQUIRE_SIGNATURE=1` to refuse that fallback. The PowerShell installer
verifies the archive checksum; the installed command verifies the signed
manifest on every update.

## Set up

```bash
clara setup
```

Setup asks for the hub owner username and password, creates the Clara
directories, starts the hub-server, and offers to install a per-user login
service so what you set to start returns when you sign in. Optional services —
engine, Lab, panel, and web — are off on a fresh install; enable the ones you
want with `clara services <service> start`. It prints the panel and web addresses
when it is done.

For an unattended install:

```bash
printf '%s\n' "$CLARA_PASSWORD" | clara setup --non-interactive --username admin --password-stdin
```

Re-running setup repairs missing pieces without duplicating them.

## Registry sources

Clara installs the desktop and terminal interfaces, harness adapters, and themes
from **registry sources**. Two are built in:

- **official** — the hosted source at
  `https://registry.kalenmichael.com/v1`. It is always present and cannot
  be removed or disabled.
- **dev** — an optional local source for development. A checkout test release
  signs it, while the legacy local build stays unsigned. It is never used by a
  normal install.

```bash
clara registry list
clara registry add dev http://127.0.0.1:8799/v1 --priority 1000 --trusted
clara registry check dev
clara registry remove dev
```

When no local dev server is listening yet, add `dev` with `--no-check` (or from
the hub panel's **Store**); once it is serving, the normal check works. Source
commands use the running hub when it is up and fall back to the same local
config file when it is not; package installs, `clara update`, and `clara upgrade`
always work without a running hub.
`pnpm task release test` builds the local dev store and `pnpm task registry`
serves it (`--build` rebuilds first). Both require an existing `dev` source,
use its URL and port, and take no `--host` or `--port`.

Every package is published by the `clara` provider, except the core command. Use
`clara registry install [<registry>/]<provider>/<section>/<product>[@<version>]`
to resolve one by coordinate, for example
`clara registry install clara/adapters/opencode`,
`clara registry install clara/interfaces/tui`, or
`clara registry install themes/aurora`. Domain shortcuts such as
`clara adapters install <kind>` and `clara interfaces tui install` remain
available, and the same active-source resolution applies to `clara update`,
`clara upgrade`, and interface upgrades. Updates and the Store use the newest
version across enabled sources; normal updates never downgrade, and
`clara update` reports when the installed version is newer than the active
latest. Use `clara upgrade --allow-downgrade` to replace it after a confirmation
prompt (`--yes` is required for non-interactive use). The hub panel's **Store** manages the same source list and shows a
read-only catalog of available packages, **Interfaces** manages Desktop and
Terminal installs on the hub host with Install, Upgrade, Uninstall, provenance,
and exact CLI hints, and **Settings → Appearance → Browse themes** reads
verified themes through the hub. Installing a theme package writes a validated
JSON file under `~/.config/clara/themes`, where Clara Desktop detects it
automatically; only the active theme is shared through Theme sync.

## Everyday commands

```bash
clara status             # compact active-only overview
clara clients status     # paired clients, connections, and their states
clara clients pair       # create a browser pairing link and QR code
clara services status    # full service table, with version, protocol, and uptime
clara devices status     # full observed device table
clara devices list       # paired browser devices
clara log                # follow the hub-server log
clara services web start # enable and start one optional service
clara services web stop  # stop one service and keep it off at boot
clara services web restart # restart one service in place
clara restart            # restart hub-server and the desired resources
clara stop               # stop every local resource without changing intent
clara doctor             # paths, versions, ports, and login service
clara services panel start --open # start and open the hub panel
clara services web --open # open the web client in a browser
clara features            # hub feature switches
clara yolo                # approve every permission request: on, off, or status
clara network status      # connections, local access, relay, push, monitoring, sync
clara history             # retained thread history settings
clara cases agent-token create --harness <id> --thread <id> --name <name> # agent Case log credential
clara threads             # read-only cross-harness thread monitor
```

`clara services`, `clara interfaces`, and `clara runners` use the running hub's
host APIs when the hub is up; when hub-server is down they fall back to local
CLI behavior, and actions that require a hub report a clear hub-down error.
Hub-control commands — `clara features`, `clara yolo`, `clara network`, `clara history`,
`clara cases`, and `clara threads` — use the running hub only with no local
fallback, accept `--json`, confirm destructive actions (or take `--yes`), and
read tokens only from standard input with `--token-stdin`. See
[Hub CLI](hub-cli.md#control-the-hub-from-the-cli) for the full command list.

`clara status` prints a compact overview of what is active: a hub-server header,
**SERVICES**, **CLIENTS**, **DEVICES**, and **ADAPTERS** sections, and a
version-drift line when a running service is on a different build than the
command. It asks each running service which version and protocol it loaded, so a
stack that is still on the previous build after an update is visible before you
restart it. A build from a checkout reports its commit as well, such as
`0.1.0-dev+abc1234`, so the exact local build is visible. A value marked with `*`
differs from the installed command; a service that does not report one shows `-`.
When a service listens on every interface, the services table shows the most
obvious reachable address instead of loopback and marks the row with `*`.
`clara status --json` is the full machine-readable contract for scripts.
`clara services status [--json]` prints the full service table, and
`clara devices status [--json]` prints the full observed device table. Colors and
the spinner are disabled automatically when the output is not a terminal.

The **CLIENTS** section sits before **DEVICES** and reads `CLIENTS x/y connected`:
`x` is the number of active paired client devices with at least one live
connection, and `y` is the number of active, non-revoked paired client devices.
Pairing attempts and harness adapter connections are not counted. Only connected
devices get rows: the device alias or label, then `● transport`. When one device
has several connections, it appears once with its unique transports, such as
`local, relay`. If live client state cannot be read — because the hub is stopped,
a running hub cannot report it, or the report is invalid — the section reads
`CLIENTS unavailable` instead of showing counts. It never reports zero for
unavailable state.

`clara clients status [--json]` prints a focused report with `x/y connected`,
the active connection count, offline and forgotten counts, the pairing-attempt
count separately, breakdowns by state, transport, and device class, and the
paired client table. The table lists live connections first, then offline
devices, then forgotten records. Each row shows the client, state, transport,
class, connection id, connected time, last seen time, and in-flight requests;
live transports are green, offline transports are red, and forgotten transports
are muted. Offline and forgotten devices show their last known transport and
last seen time. When traffic monitoring is available the table adds total
requests, bytes in, and bytes out; otherwise it omits those columns and notes
that traffic counters are off. Pairing attempts appear in their own section.
`--json` prints this focused report rather than the full status snapshot, and
`clara status --json` includes the live client report in its `clients` field.
When live client state is unavailable, `clara clients status` reports the reason
instead of zero counts.

`clara clients pair` creates a browser pairing link and prints its QR, link, and
code through the hub API. Pass `--no-relay` for a local-only code, `--no-qr` to
skip the QR, `--cancel <pairing-id>` to cancel an unused code, or `--json` for
machine-readable output. It requires a running hub.

`clara devices list [--json]` lists paired browser devices with aliases,
fingerprints, live session counts, and revoked records. `clara devices alias
<id> <name>` sets a display alias, and `clara devices alias <id> --clear`
restores the enrolled label. `clara devices revoke <id>` revokes one device and
clears its push routes, `clara devices revoke --all` revokes every device, and
`clara devices purge <id>` deletes a revoked record. These commands manage
paired browser devices through the hub API and require a running hub;
`clara devices status` remains the observed host, runner, and adapter table.

`clara devices status` lists one row per machine, with `DEVICE`, `RUNTIME`,
`RUNNER`, `WORKSPACES`, `VERSION`, `PLATFORM`, `PID`, and `UPTIME`. `RUNNER` is
`live`, `stale`, `stopped`, or `-`, and `WORKSPACES` is a count. A remote device
is named by its hostname, and a container device shows the container runtime.
`clara adapters status` lists every paired adapter, including ones on other
machines, with its state, version, platform, runtime, pid, and uptime; runner and
workspace details stay on the device row. A version that differs from the
installed command carries the same yellow `*` marker. Workspace paths are not
printed; use `clara runners status` or `clara runners status --json` when you
need them. `clara status --json` includes `devices`, `consumers`, `device`, and
`hub` beside the service fields.

`clara stop` stops every local Clara resource — adapters, the shared device
runner, optional services, and hub-server last — within a bounded window and
names any resource that refused to stop; run it again to retry the pids it kept.
It does not change what you set to start. `clara start` starts hub-server plus
everything you set to start, and `clara restart` stops and starts that same set.
An interrupted stop never becomes a second stack on the same ports — the next
`clara start` cleans up first. Global operations report an unreachable remote
resource without giving up your saved intent. If the engine is off or unhealthy
and the hub runner is set to start, a global `clara start`, `clara restart`, or
the restart phase of `clara upgrade` still succeeds: the hub runner waits for the
engine to become healthy and starts on its own when it does, and your saved intent
is kept. Running `clara runners start` explicitly still needs a reachable engine.
When a restart cannot start a resource, the error names that resource first.

Use the `services` namespace to work on one service. `clara services web start`
enables the web client and starts it; `clara services web stop` stops it and
keeps it off at boot; `clara services web restart` restarts it in place;
`clara services web log` follows its log. The hub-server and every other service
keep running. Optional services — engine, Lab, panel, and web — are off on a
fresh install, and each scoped start or stop records your choice. `--open` opens
the panel, Lab, or web client in a browser and works with the service commands.

## Pair a harness

Adapters are downloaded when you ask for them; none ship in the command.

```bash
clara adapters search                 # kinds, latest version, size, platforms
clara adapters list                   # what is installed on this machine
clara adapters install opencode       # pull, verify, install, pair, and start
clara adapters pair opencode          # print an adapter pairing code and command
clara adapters pair claude --transport relay # choose local, relay, or docker
clara adapters pair opencode --install # include install instructions
clara adapters pair --cancel <pairing-id> # cancel an unused code
clara registry install clara/adapters/opencode # resolve the winning registry source
clara adapters install claude --pair ABC-123
clara adapters remove pi --purge
```

`clara adapters pair <kind>` asks the running hub for a one-time adapter pairing
offer. `--harness <kind>` is accepted as an alias for the kind argument;
`--transport local|relay|docker` and `--ws-url <url>` choose how the adapter
reaches the hub; `--install` includes install instructions, and `--json` prints
machine-readable output. `clara adapters pair --cancel <pairing-id>` cancels an
unused code. `clara adapters install <kind>` without `--pair` also issues its code
through the hub API; an explicit `--pair <code>` installs without contacting the
hub.

`clara registry install` resolves a registry coordinate across your sources and
delegates to the adapter installer; `clara adapters install <kind>` uses the
winning adapter source unless you pass `--registry <id>`. The hub still prints a
copy command for adapters you install on another machine.

## Run adapters only

A machine can carry a harness adapter without running the Clara services. Get a
pairing code on the hub host, then install the adapter here:

```bash
clara adapters install opencode --pair <code>
```

If the machine has only the adapter, the installer links
`clara-adapter-opencode` into `~/.local/bin`. Use it for local status and
updates, or download the full command on demand:

```bash
clara-adapter-opencode status
clara-adapter-opencode upgrade --check
clara-adapter-opencode clara install   # fetch the signed `clara` command
clara-adapter-opencode clara status
```

The installer writes the same local record as `clara adapters install`, so
`clara status` shows the adapter once the command is present.

`clara status` recognizes the adapter-only machine, shows the hub's reported web,
hub, and engine endpoints, and lists the local adapters.
`clara services web --open` opens the hub's web client when an adapter has
reported it.

The hub-host commands stay on the hub host. `clara start`, `clara stop`,
`clara restart`, `clara log`, `clara clients pair`, `clara devices
list|alias|revoke|purge`, and the `clara services` lifecycle commands refuse here
and explain where to run them. `clara setup` is the
explicit way to create a hub on this machine as well. Adapter search, install,
start, stop, log, and `clara adapters <kind> upgrade` remain local.

## Run scripts

Scripts run in one runner per device. The hub and the adapters on that machine
share the runner, so an engine and an adapter installed side by side use the
same process and serve every workspace either one needs.

On the hub host, the Clara command manages the hub's consumer of that runner:

```bash
clara runners start                     # enable the hub consumer
clara runners start --workspace ~/src/clara
clara runners status [--workspace <path>] [--json]
clara runners log
clara runners stop                      # disable the hub consumer
clara runners stop --workspace ~/src/clara
```

An explicit `clara runners start` needs a reachable engine. With no workspace it
enables the hub consumer, which serves the engine workspace; with `--workspace`
it also adds that workspace. It uses a running supervisor when one is up, and
otherwise starts a detached manager; add `--foreground` to keep the manager in
this terminal. When the engine is off or unhealthy, a hub runner that is set to
start waits for engine health instead of failing `clara start` or `clara restart`,
and starts once the engine becomes reachable; your saved intent is kept.
`stop` with no workspace disables the hub consumer until the next `start`, while
`stop --workspace` only stops serving that one workspace, and `start --workspace`
brings it back. `restart` restarts the hub consumer. `status` shows the hub
control, managers, the device child, live consumers, desired and disabled
workspaces, the runner lock, and the log path; add `--json` for scripts. `log`
follows the device runner log. In the hub panel, the **Runner** card on
the hub machine shows the same consumers, workspaces, and log behind its **⋯**
button and can stop single workspaces; starting and stopping the hub runner itself
is a command-line action for now.

The runner serves the hub and every adapter on the machine. Stopping an adapter
releases only its consumer: the runner keeps running while the hub or another
adapter still needs it, and stops with the last one. The reverse holds too, so
releasing the hub consumer leaves the runner up for any adapter that is still
registered. An adapter also releases its consumer while the engine is
unavailable or it has no workspace to serve, and registers again when the
engine returns; an explicit adapter `runner stop` stays off until
`runner start`. If the last consumer disappears because an adapter crashed, the
runner notices after a short grace period, finishes in-flight work within a
bounded wait, and exits.

An existing single-workspace setup carries over on first use: the old runner
process is stopped, and the workspace it saved becomes an explicit hub
workspace.

A harness machine without the Clara command uses
`clara-adapter-<kind> runner start|stop|status` to control that adapter's
consumer of the same device runner.

## Update

```bash
clara update                          # check core, interfaces, and adapters; install nothing
clara update --check                  # compatibility alias for the same check
clara update --registry dev           # restrict the check to one configured source
clara upgrade                         # install newer core, interface, and adapter releases
clara upgrade --no-restart            # install core without restarting the running stack
clara upgrade --registry dev          # run the upgrade against one configured source
clara upgrade --rollback              # return the command to the previous version
clara upgrade --file <archive> --version <v>  # install a downloaded core archive
clara interfaces desktop install      # install the desktop app
clara interfaces desktop upgrade      # update an existing desktop install when newer
clara interfaces desktop status       # show the installed desktop version
clara interfaces tui install          # install the terminal client
clara interfaces tui upgrade          # update an existing terminal install when newer
clara interfaces tui status           # show the installed terminal version
```

`clara update` checks the installed command, harness adapters, and desktop and
terminal interfaces through your enabled registry sources and their priority. A
trusted higher-priority source shadows `official`; `--registry <id>` restricts
the check to one configured source, and `--json` prints the report for scripts.
It prints `All up to date` or a table of upgradable components with the installed
version, latest version, and source. It exits 0 when the checks succeed even if
upgrades are available, and 1 when a check fails. `clara update` never installs;
the old `--rollback`, `--file`, `--version`, and `--no-restart` flags are
rejected.

`clara upgrade` installs a newer published version for every installed component.
It upgrades the command first, then interfaces and adapters, and restarts a
running stack on the new command unless you pass `--no-restart`. The login
service follows the active install. Up-to-date components are skipped, and any
per-component failure is reported with exit status 1. When an adapter upgrades
but reports a warning or does not start, a footer names the adapter and the log to
check. `--registry <id>` restricts the upgrade to one configured source, and `--json` prints the report for scripts.
`clara upgrade --rollback` and `clara upgrade --file <archive> --version <v>`
(with optional `--no-restart`) are exclusive core-maintenance modes.

For one adapter, run `clara adapters <kind> upgrade`. It uses the resolved
registry source by default, accepts `--registry <id>`, and also reinstalls the
same version from the saved pairing and original install flags; `clara upgrade`
only upgrades adapters with a newer published version. The compatibility form
`clara adapters upgrade [kind...]` still works. A container-backed adapter is
not upgraded from the host: the single-kind command explains how to rebuild the
container, and `clara upgrade` skips it with a warning.

`clara interfaces desktop upgrade` and `clara interfaces tui upgrade` require an
existing install and fetch the newest candidate for this platform only when it
is newer; otherwise they report up to date. Both accept `--registry <id>` and
`--json`, and installs record the registry source. (`--base-url <url>` works for
a one-off source.)

Updates verify an Ed25519 signature over the release manifest and the archive
checksum before replacing anything. `clara update` reads your configured registry
sources and reports an error when they cannot be checked; there is no separate
fallback host. `--registry <id>` uses another configured source only when that
source has a signing key. HTTP source URLs are allowed for loopback and
private/local network addresses; public HTTP addresses and non-local hostnames
require HTTPS.

The official registry publishes only completed stable versions and keeps every
published stable version; prereleases remain in local development sources.
`clara interfaces desktop install --version <version>` and
`clara interfaces tui install --version <version>` pin a listed interface
version, while `clara upgrade` follows the newest stable command.

Successful installs and updates prune older local copies per package (core,
desktop, terminal, and each adapter kind separately), keeping 3 versions by
default, always keeping the active version and the command's previous rollback
version. The official registry still lists every published stable release. Set
`install.keepVersions` in [Configuration](self-hosting/configuration.md#installed-version-retention)
to change the limit.

## Autostart

`clara setup` offers to install a per-user login service; run `clara setup`
again to repair or reinstall it, and `clara uninstall` removes it. `clara doctor`
shows its state.

The login service is always per-user and never needs administrator rights. On
Linux it uses `systemd --user` when available and falls back to XDG autostart for
desktop sessions. macOS uses a LaunchAgent and Windows uses a logon task. On boot
it starts hub-server plus whatever optional services, adapters, and runner you
have set to start, and it follows the active command after an update. The login
service restarts the stack only after a crash, so `clara stop` stays stopped
until your next sign-in or `clara start`. Stopping also asks any adapter-installed
login service to stay stopped until then.

## Remove Clara

```bash
clara uninstall            # stop, remove autostart, command, desktop, and terminal
clara uninstall --purge    # also remove config, data, and cache
```

## Related

- [Self-hosting overview](self-hosting/index.md)
- [Configuration](self-hosting/configuration.md)
- [Harness adapters](harness-adapters.md)
- [Remote access](self-hosting/relay.md)
