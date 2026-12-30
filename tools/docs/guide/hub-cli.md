---
title: Hub CLI
description: Run the Clara hub as a single command-line executable.
sidebar_position: 10.5
---

# Hub CLI

The Clara hub can run as a single command-line executable named `clara-server`.
It contains the hub service, which owns state and control and exposes a private,
token-authenticated loopback hub API. The public hub panel is a separate
optional service process in the packaged `clara` command: it serves the panel
page and forwards its signed-in requests to the hub API, so it has its own state
and can be turned off independently. Every panel view uses the hub API, so the
Hub view in Clara Desktop or the web client keeps working while the panel
service is off. This is an alternative to running the stack from a checkout or
a local Node install; the web client and desktop client are separate downloads.

## Build the executable

From a checkout, run:

```bash
pnpm install
pnpm hub:binary
```

The build prints the path to the executable. Copy it somewhere stable, or run it
in place. Cross-builds accept a Bun target such as `bun-linux-x64` or
`bun-darwin-arm64`.

To build an archive with an install helper for a Linux systemd user unit, macOS
LaunchAgent, or Windows sign-in task, run:

```bash
pnpm task hub headless
```

The archive is written under `dist/headless`. Build each platform on its own
machine; a Linux machine cannot build the macOS or Windows executables.

## Run the hub

```bash
./clara-server serve
```

The hub service starts its private panel gateway host on `127.0.0.1:8792`
(`CLARA_PANEL_BACKEND_PORT`); it answers health checks and forwards signed-in
panel requests to the hub API. The public panel service serves the panel page
on `http://127.0.0.1:8790/` by default; in the packaged command start it with
`clara services panel start`, and open it with `clara services panel --open`.
When the panel service is off or unavailable, the served panel page is
unavailable; the bundled **Hub** view in Clara Desktop or the web client still
uses the hub API directly while the hub is up.

On first run the hub starts no transports. Create the hub owner account in the
panel, or from the command line while the hub and panel service are running:

```bash
./clara-server setup --username admin --password-stdin
```

The Setup modal then asks for the connection path. Choose **Local only** or set
up the relay with an HTTPS Web URL, pair a harness, and pair a client. It can be
dismissed and resumed from **Settings → Setup**.

Pairing a harness creates a one-time code and command. The hub can run validated
installs for the Hub machine, Docker containers on the hub machine, and SSH hosts
using the hub machine's own SSH config and agent, and the browser and desktop
panels share that path. You can also copy the command to the harness machine or
open the link in Clara Desktop. The adapter and theme packages come from registry
sources; manage them in the panel's **Store** or with `clara registry`, and
browse the verified catalog there.

From the panel, **Network → Services** lists the hub service and optional
engine, Lab, panel, web, and voice services on the hub host with state, endpoint,
version, protocol, Start/Stop/Restart, Open links, and a bounded log tail.
**Devices** lists the hub machine with a **Runner** card for its shared device
runner; start and stop that runner with `clara runners start` and
`clara runners stop`.
**Interfaces** installs, upgrades, or uninstalls Clara Desktop and the terminal
client on the hub host, shows their version, path, and provenance, and falls
back to exact CLI hints when a host command is unavailable. The panel calls hub
APIs for these controls and never spawns processes. The packaged command routes
`clara services`, `clara interfaces`, and `clara runners` through those hub APIs
while the hub runs; when hub-server is down they fall back to local behavior,
and actions that require a hub report a clear hub-down error.

For an unattended install, set `CLARA_ADMIN_USERNAME` and
`CLARA_ADMIN_PASSWORD` or `CLARA_ADMIN_PASSWORD_FILE` before starting the hub.

## Control the hub from the CLI

The packaged command controls the same hub settings as the panel. These
commands use the running hub only (there is no direct database or config file
fallback), print machine-readable output with `--json`, ask before destructive
actions (or accept `--yes`), and read tokens only from standard input with
`--token-stdin`:

```bash
clara features [--json]
clara features <harness|local|relay|push> <on|off> [--json]
clara yolo [status|on|off] [--json]
clara network status [--json]
clara network offline --yes | online [--json]
clara network config [set] [--local-access <mode>] [--bind-host <host>]
clara network relay set --url <url> [--token-stdin]
clara network relay room regenerate --yes
clara network relay clear --yes
clara network relay cloudflare accounts|zones|deploy|forget [--token-stdin]
clara network push retry | reset --yes
clara network monitoring [on|off]
clara network traffic [--json]
clara network sync [on|off] [--interval <seconds>]
clara history [--json]
clara history set [on|off] [--archive-seal-days <n>] [--retention-days <n>]
clara history clear [--thread <id>] [--yes]
clara cases agent-token create --harness <id> --thread <id> --name <name> [--json]
clara cases agent-token revoke <tokenID> [--json]
clara threads [--harness <id>] [--running] [--archived] [--search <text>] [--limit <n>]
```

`clara network offline` closes external connections while the hub and panel stay
running. It is hidden inside Clara's bundled Hub view because it would cut the
app's own connection, but it is always available from the hub host CLI or the
served panel. `clara network relay cloudflare` is present only in a hub build
that includes Cloudflare relay deployment. Local bootstrap and lifecycle
commands such as `clara start`, `clara stop`, `clara setup`, and `clara upgrade`
remain local.

## Panel appearance

Open **Settings → Appearance** to choose **Light**, **Dark**, or **System** for
the served hub panel. **System** follows the operating system setting. The choice
is stored in the panel on this device and also applies to the sign-in screen.

The panel uses the same palette, fonts, and text sizes as Clara. When you open it
from the web or desktop client at `/hub`, it follows that client's mode and color
theme instead, hides the panel's own switch, and lets the app header replace the
panel title bar.

Sensitive values such as device IDs, paths, endpoints, relay rooms, and thread
IDs are shown by default. Open **Settings → Sensitive data** and turn off
**Show sensitive data** to mask them, for example before a screen share. The
browser remembers the choice. **Refresh** is the first item
on the left of the status bar.

## Ports

The hub chooses its local WebSocket port instead of relying on a fixed one,
while the panel has a public port and a private gateway port.

- The public panel prefers `127.0.0.1:8790`; if another program has that port,
  the panel service picks a free one.
- Hub-server's private panel gateway host uses `127.0.0.1:8792` by default
  (`CLARA_PANEL_BACKEND_PORT`) and falls back to an ephemeral loopback port when
  it is busy.
- The local WebSocket port is reused across restarts. If it is busy, the hub
  chooses a free port and records it.
- The desktop client reads the current local port and reconnects. Devices and
  adapters that use the local connection may need a new pairing after a port
  change. Devices connected through the Cloudflare relay are unaffected.

The live public panel URL is written to the panel service registration. Use
`clara services status` to inspect every service, including the version and
protocol each reports, or `clara services panel --open` to open the panel.

## Remote clients

Pairing through the Cloudflare relay works the same as the local transport. The
hub does not serve the web client; run the web app where you host it and pair it
with the hub panel.

## Logs and troubleshooting

The hub and its services write timestamped diagnostic logs to their process
output and service log files. Each new line carries a UTC timestamp, a level, and
a scope, for example `2026-12-19T14:22:08.431Z INFO  [hub] paired harnesses: 5 (1 online)`.
Under a service manager, read the unit or container log, except that installed
adapter user services also append their output to the adapter log shown by
`clara adapters log <kind>` and `clara-adapter-<kind> service logs`. With the
packaged command, `clara log` follows the hub-server log,
`clara services panel log` follows the panel service, and `clara runners log`
follows the runner log. These
log commands show the stored timestamps. Status tables and `--json` output stay
untimestamped for people and scripts. Set `CLARA_LOG_LEVEL` to `debug`, `info`,
`warn`, or `error` (default `info`) to change what is recorded; older
untimestamped lines are still shown with their service prefix. If the hub exits,
the service manager or container restarts it; SQLite is checkpointed on shutdown.

A second start for the same data directory prints the running endpoints and
exits instead of starting another hub.

If the panel already has a relay URL but the hub token is missing, the hub still
starts and runs local-only. Save the hub token in **Network → Relay** to
connect the relay; no restart is needed.

## Related

- [Self-hosting overview](self-hosting/index.md)
- [Headless server](self-hosting/headless.md)
- [Configuration](self-hosting/configuration.md)
- [Remote access](self-hosting/relay.md)
- [Desktop client](desktop.md)
