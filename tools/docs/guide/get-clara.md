---
title: Install the Clara command
description: Install Clara as one signed command and run the stack without a checkout.
sidebar_position: 9.5
---

# Install the Clara command

The packaged `clara` command runs the hub, the panel, the engine, and the web
client from one executable. It is the fastest way to run Clara on a machine you
own. The checkout workflow still works for development.

## Install

```bash
curl -fsSL https://registry.kalenmichael.com/install | sh
```

The installer detects your platform, verifies the signed release manifest and
the archive checksum, puts `clara` in your user bin directory, records the
installed version for `clara update` and rollback, and adds it to your `PATH`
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
directories, starts the engine, hub, and web client, and offers to install a
per-user login service so the stack starts when you sign in. It prints the panel
and web addresses when it is done.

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
- **dev** — an optional local source for development. It is partial and
  unsigned, and is never used by a normal install.

```bash
clara registry list
clara registry add dev http://127.0.0.1:8799/v1 --priority 1000 --trusted
clara registry check dev
clara registry remove dev
```

Every package is published by the `clara` provider, except the core command. Use
`clara install [<registry>/]<provider>/<section>/<product>[@<version>]` to
resolve one by coordinate, for example `clara install clara/adapters/opencode`,
`clara install clara/interfaces/tui`, or `clara install themes/aurora`. The hub
panel's **Store** manages the same source list and shows a read-only catalog of
available packages, and **Settings → Appearance → Browse themes** reads verified
themes through the hub.

## Everyday commands

```bash
clara ps                 # what is running, with version, protocol, and uptime
clara logs -f            # follow every service
clara logs hub -f        # follow one service
clara pair hub           # print a browser pairing code and QR
clara start web          # start one service, or add it to a running stack
clara stop web           # stop one service without stopping the rest
clara restart web        # restart one service in place
clara restart            # restart the stack
clara stop               # stop the stack
clara doctor             # paths, versions, ports, and login service
```

`clara status` asks each running service which version and protocol it loaded,
so a stack that is still on the previous build after an update is visible before
you restart it. A build from a checkout reports its commit as well, such as
`0.1.0-dev+abc1234`, so the exact local build is visible. A value marked with `*`
differs from the installed command; a service that does not report one shows `-`.
When a service listens on every interface, the endpoint column shows the most
obvious reachable address instead of loopback and marks the row with `*`.
`clara status --json` is the machine-readable form for scripts. Colors and the
spinner are disabled automatically when the output is not a terminal.

Below the services, `clara status` prints a device table and then an adapter
table. The device table has one row per machine, with `DEVICE`, `RUNTIME`,
`RUNNER`, `WORKSPACES`, `VERSION`, `PLATFORM`, `PID`, and `UPTIME`. `RUNNER` is
`live`, `stale`, `stopped`, or `-`, and `WORKSPACES` is a count. A remote device
is named by its hostname, and a container device shows the container runtime.
The adapter table lists every paired adapter, including ones on other machines,
with its state, version, platform, runtime, pid, and uptime; runner and workspace
details stay on the device row. A version that differs from the installed command
carries the same yellow `*` marker. Workspace paths are not printed; use
`clara runner status` or `clara runner status --json` when you need them.
`clara status --json` adds `devices`, `consumers`, `device`, and `hub` beside the
existing fields.

`clara stop` stops every service within a bounded window and names any service
that refused to stop; run it again to retry the pids it kept. An interrupted
stop never becomes a second stack on the same ports — the next `clara start`
cleans up first.

Name a service to work on it alone. `clara stop web` stops only the web client,
`clara start web` starts it again, and `clara restart web` restarts it in place;
the supervisor and every other service keep running. `clara start` with no
service adds every missing service, so it always leaves you with the full
stack. Stopping the last supervised service stops the stack.

## Pair a harness

Adapters are downloaded when you ask for them; none ship in the command.

```bash
clara adapter search                 # kinds, latest version, size, platforms
clara adapter list                   # what is installed on this machine
clara adapter install opencode       # pull, verify, install, pair, and start
clara install clara/adapters/opencode # resolve the winning registry source
clara adapter install claude --pair ABC-123
clara adapter remove pi --purge
```

`clara install` resolves a registry coordinate across your sources and delegates
to the adapter installer; `clara adapter install <kind>` uses the winning
adapter source unless you pass `--registry <id>`. The hub still prints a copy
command for adapters you install on another machine.

## Run adapters only

A machine can carry a harness adapter without running the Clara services. Get a
pairing code on the hub host, then install the adapter here:

```bash
clara adapter install opencode --pair <code>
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

The installer writes the same local record as `clara adapter install`, so
`clara status` shows the adapter once the command is present.

`clara status` recognizes the adapter-only machine, shows the hub's reported web,
hub, and engine endpoints, and lists the local adapters. `clara status --open`
opens the hub's web client when an adapter has reported it.

The service commands stay on the hub host. `clara start`, `clara stop`,
`clara restart`, `clara logs`, and `clara pair` refuse here and explain where to
run them. `clara setup` is the explicit way to create a hub on this machine as
well. Adapter search, install, start, stop, logs, and upgrades remain local.

## Run scripts

Scripts run in one runner per device. The hub and the adapters on that machine
share the runner, so an engine and an adapter installed side by side use the
same process and serve every workspace either one needs.

On the hub host, the Clara command manages the hub's consumer of that runner:

```bash
clara runner start                      # enable the hub consumer
clara runner start --workspace ~/src/clara
clara runner status [--workspace <path>] [--json]
clara runner logs -f
clara runner stop                       # disable the hub consumer
clara runner stop --workspace ~/src/clara
```

`start` needs a reachable engine. With no workspace it enables the hub consumer,
which serves the engine workspace; with `--workspace` it also adds that
workspace. It uses a running supervisor when one is up, and otherwise starts a
detached manager; add `--foreground` to keep the manager in this terminal.
`stop` with no workspace disables the hub consumer until the next `start`, while
`stop --workspace` only stops serving that one workspace, and `start --workspace`
brings it back. `status` shows the hub control, managers, the device child, live
consumers, desired and disabled workspaces, the runner lock, and the log path;
add `--json` for scripts. `logs` follows the device runner log.

The runner serves the hub and every adapter on the machine. Stopping an adapter
releases only its consumer: the runner keeps running while the hub or another
adapter still needs it, and stops with the last one. The reverse holds too, so
releasing the hub consumer leaves the runner up for any adapter that is still
registered.

An existing single-workspace setup carries over on first use: the old runner
process is stopped, and the workspace it saved becomes an explicit hub
workspace.

A harness machine without the Clara command uses
`clara-adapter-<kind> runner start|stop|status` to control that adapter's
consumer of the same device runner.

## Update

```bash
clara update --check     # current and latest version
clara update             # verify and install the newer release
clara update --rollback  # return to the previous version
clara desktop install    # install or update the desktop app
clara desktop status     # show the installed desktop version
clara tui install        # install or update the terminal client
clara tui status         # show the installed terminal version
```

Updates verify an Ed25519 signature over the release manifest and the archive
checksum before replacing anything. The running stack restarts on the new
version. The command reads the official registry source and reports an error
when it is unreachable; there is no separate fallback host.

The registry keeps every published version. `clara desktop install --version
<version>` and `clara tui install --version <version>` pin a listed interface
version, while `clara update` still follows the newest stable command.

## Autostart

`clara setup` offers to install a login service. You can manage it later:

```bash
clara service status
clara service install
clara service uninstall
clara service print      # show the unit for a host without a supported manager
```

The login service is always per-user and never needs administrator rights. On
Linux it uses `systemd --user` when available and falls back to XDG autostart for
desktop sessions. macOS uses a LaunchAgent and Windows uses a logon task. It
starts the default stack (engine, Lab, hub, and web) and follows the active
command after an update. The login service restarts the stack only after a crash,
so `clara stop` stays stopped until your next sign-in or `clara start`.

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
