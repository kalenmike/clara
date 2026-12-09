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
- A running harness and its adapter. This release includes the OpenCode 2.1.x
  adapter.

## First run

```bash
pnpm install
clara start --build
clara status hub --open
```

In the panel:

1. Create the hub owner account. Until this exists, the hub starts only the
   loopback panel; the local WebSocket, relay, and pairing stay stopped.
2. Choose **Local only** or set up the relay in the Setup modal. The relay path
   needs an online relay and an HTTPS Web URL; Local only needs no relay.
3. Pair a harness in the same modal, then run the printed adapter install
   command on the harness machine, or open the link with Clara Desktop.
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
clara pair --no-relay
```

Open the link, or open `http://127.0.0.1:8080` and paste the code.

After pairing, open **Threads** in the panel to monitor every running, waiting,
and idle thread across each paired harness. Rows the hub created for automation,
such as Case summaries, are listed too and tagged **automation**.

## Services and ports

| Service             | Default          |
| ------------------- | ---------------- |
| Web client          | `127.0.0.1:8080` |
| Hub panel           | `127.0.0.1:8790` |
| Hub local WebSocket | `127.0.0.1:8788` |
| Orchestration       | `127.0.0.1:8789` |

## Everyday commands

```bash
clara status
clara logs hub
clara restart --build
clara stop
```

Local processes keep a PID and log under `~/.local/share/clara`, so the same
stop, restart, status, and logs commands find each service. Stop also finds a
service restarted by `pnpm task checkout rebuild`, or a web client whose PID file is
missing, and forces a process that ignores the normal stop signal. If the hub
runs under the `clara` systemd unit, use `systemctl --user stop clara`; Clara
will not signal a systemd-managed process.

## Data

- `~/.config/clara` — configuration, reset token, secrets, and VAPID keys.
- `~/.local/share/clara` — SQLite database, logs, and orchestration data.

Set `CLARA_CONFIG_DIR` and `CLARA_DATA_DIR` to move them. See
[Configuration](configuration.md).

## Update

```bash
pnpm task checkout rebuild
```

The rebuild installs dependencies, builds the checkout, restarts only the
services that were running, and verifies their health. For a quick restart after
pulling changes, use `clara restart --build`.

## Run it as a service

Install the per-user login service with the packaged command:

```bash
clara service install
```

On Linux this writes a `systemd --user` unit (or an XDG autostart entry when
systemd is unavailable); macOS uses a LaunchAgent and Windows a sign-in task. The
service starts the installed `clara` command, so it keeps working after you move
the checkout, and it never needs administrator rights.

```bash
clara service status
clara service uninstall
clara service print   # show the unit for a host without a supported manager
```

A checkout host must install the packaged command first with `pnpm task cli install`
or a release, because the unit points at the installed `clara` binary rather than
Node and the checkout paths.

## Development mode

For front-end work, use `pnpm dev`. It starts the web app on `127.0.0.1:5173` and
the hub service on `127.0.0.1:8788`. The built panel is served by the hub
service; for panel development, run `pnpm dev:panel` on `127.0.0.1:5174`.

## Related

- [Configuration](configuration.md)
- [Updates and backups](updates.md)
- [Troubleshooting](../troubleshooting.md)
