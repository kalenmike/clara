---
title: Local install
description: Run the hub and web client as Node processes on the host.
sidebar_position: 2
---

# Run Clara locally

The local target runs the hub service and web client as detached Node processes.
It is the fastest path when Node and the harness already run on the machine.

## Requirements

- Node 22 (`.nvmrc`).
- pnpm 11.
- A running harness and its adapter. This release includes the OpenCode 2.5.x
  adapter.

## First run

```bash
pnpm install
clara start
clara services panel start --open
```

In the panel:

1. Create the hub owner account. Until this exists, the hub exposes only its
   loopback setup surface; the local WebSocket, relay, and pairing stay stopped.
2. Choose **Local only** or set up the relay in the Setup modal. The relay path
   needs an online relay and an HTTPS Web URL; Local only needs no relay.
3. Pair a harness in the same modal. For a Hub machine, Docker, or SSH target,
   start the install from the panel; otherwise run the printed adapter install
   command on the harness machine. A `clara://adapter` link opens the same
   pairing flow in Clara Desktop.
4. Pair a client from the modal and open the link or QR on your device. The
   modal ends with a short guide. You can dismiss it and resume from
   **Settings → Setup**.
5. Set **Web URL** if devices should open something other than
   `http://127.0.0.1:8080`; the connection step also exposes it.

After pairing, [Clara Desktop](../desktop.md) can open the panel with **Hub** and
the owner credentials. The loopback page stays available for first run, headless
use, and recovery.

For a headless install, create the owner without a browser:

```bash
node apps/hub/server/dist/index.js setup --password-stdin
```

Or set `CLARA_ADMIN_USERNAME` and `CLARA_ADMIN_PASSWORD` before starting the hub.

Then pair from **Clients → Pair Client** in the panel, or run:

```bash
clara clients pair --no-relay
```

Open the link, or open `http://127.0.0.1:8080` and paste the code.

After pairing, open **Threads** in the panel (or run `clara threads`) to monitor
every running, waiting, and idle thread across each paired harness. Rows the hub
created for automation, such as Case summaries, are listed too and tagged
**automation**.

## Services and ports

| Service             | Default          |
| ------------------- | ---------------- |
| Web client          | `127.0.0.1:8080` |
| Hub panel           | `127.0.0.1:8790` |
| Hub panel gateway   | `127.0.0.1:8792` |
| Hub local WebSocket | `127.0.0.1:8788` |
| Orchestration       | `127.0.0.1:8789` |

Optional services — engine, Lab, panel, web, and voice — are off on a fresh install.
Start one with `clara services <service> start`; the panel is its own process
with its own PID. In the hub panel, **Network → Services** shows the hub service
and those optional services with Start/Stop/Restart, Open links, and log tails,
and the **Runner** card under **Devices** shows the shared device runner; open its
**⋯** menu for the details.

## Everyday commands

```bash
clara status
clara services status
clara log
clara restart
clara stop
```

When the hub is running, `clara services`, `clara interfaces`, and
`clara runners` use the hub's host APIs; when hub-server is down they fall back
to local behavior, and operations that need the hub report a clear hub-down
error.

Local processes keep a PID and log under `~/.local/share/clara`, so the same
stop, restart, status, and log commands find each service. Stop also finds a
service restarted by `pnpm task checkout rebuild`, or a web client whose PID file
is missing, and forces a process that ignores the normal stop signal. If the hub
runs under the `clara` systemd unit, use `systemctl --user stop clara`; Clara
will not signal a systemd-managed process.

## Data

- `~/.config/clara` — configuration, reset token, secrets, VAPID keys, and
  `composition.json` (your saved service, adapter, and runner choices).
- `~/.local/share/clara` — SQLite database, logs, and orchestration data.

Set `CLARA_CONFIG_DIR` and `CLARA_DATA_DIR` to move them. See
[Configuration](configuration.md).

## Update

```bash
pnpm task checkout rebuild
```

The rebuild installs dependencies, builds the checkout, restarts only the
services that were running, and verifies their health. For a quick restart after
pulling changes and building, use `clara restart`.

## Run it as a service

Install the per-user login service with the packaged command:

```bash
clara setup
```

On Linux this writes a `systemd --user` unit (or an XDG autostart entry when
systemd is unavailable); macOS uses a LaunchAgent and Windows a sign-in task. The
service starts the installed `clara` command, so it keeps working after you move
the checkout, and it never needs administrator rights. It starts hub-server plus
whatever optional services, adapters, and runner you have set to start. On
Linux the unit passes `SSH_AUTH_SOCK` from your systemd user session to Clara,
so SSH host links and installs use that session's agent. Re-run
`clara setup` to repair it, or run `clara uninstall` to remove it; `clara doctor`
shows its state.

A checkout host must install the packaged command first with `pnpm task cli install`
or a release, because the unit points at the installed `clara` binary rather than
Node and the checkout paths.

## Development mode

For front-end work, use `pnpm dev`. It starts the web app on `127.0.0.1:5173` and
the hub service on `127.0.0.1:8788`. The built panel runs as its own service in a
normal install; for panel development, run `pnpm dev:panel` on `127.0.0.1:5174`.

## Related

- [Configuration](configuration.md)
- [Updates and backups](updates.md)
- [Troubleshooting](../troubleshooting.md)
