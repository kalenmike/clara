---
title: Self-hosting
description: Run the hub service, web client, and optional relay yourself.
sidebar_position: 13
---

# Self-hosting Clara

Clara has two halves: the **hub** on the machine that runs the hub service, and
the **web client** that devices open. You can run both from one checkout with
Node or from the packaged command, and add the Cloudflare relay only when
devices need to connect from outside your network. A harness adapter connects
the harness machine to the hub.

```mermaid
flowchart LR
  O[Harness] -->|HTTP and SSE| A[Adapter]
  A -->|encrypted WebSocket| H[Clara hub]
  H -->|encrypted WebSocket| W[Browser or PWA]
  H -. optional .-> R[Cloudflare relay]
  R -. encrypted frames .-> P[Phone]
```

## What you need

- A machine that can run a harness and its adapter. This release includes the
  OpenCode 2.1.x adapter.
- Node 22 and pnpm 11 for a checkout install, or the packaged `clara` command.
- A checkout of this repository.
- Optional: a Cloudflare account and a domain for remote access.

## Choose how to run it

|          | Packaged command                               | Checkout                                     |
| -------- | ---------------------------------------------- | -------------------------------------------- |
| Best for | A normal install on one machine                | Development and existing Node setups         |
| Command  | `clara setup`                                  | `clara start`                                |
| Hub data | `~/.config/clara` and `~/.local/share/clara`   | `~/.config/clara` and `~/.local/share/clara` |
| Web      | `clara services web start` on `127.0.0.1:8080` | Static build on `127.0.0.1:8080`             |

Both use the same hub panel, pairing command, and data model.

If you do not want a checkout, install the packaged command and run
`clara setup`. It contains the hub-server, panel, engine, Lab, and web client,
creates the owner account, and can install a per-user login service. Optional
services — engine, Lab, panel, web, and voice — are off on a fresh install and are
enabled or disabled per service with `clara services`. See
[Install the Clara command](../get-clara.md).

## The short path

1. Install dependencies with `pnpm install`.
2. Start hub-server with `clara start`, or run `clara setup` for the packaged
   command.
3. Start and open the panel service with `clara services panel start --open`,
   then create the owner account. No other hub service starts until that account
   exists. For a headless local install, run
   `node apps/hub/server/dist/index.js setup --password-stdin` instead.
4. The Setup modal asks for the connection path. Choose **Local only** or set up
   the relay with an HTTPS Web URL.
5. Pair a harness in the modal; start a hub-targeted install from the panel for
   the Hub machine, a hub Docker container, or an SSH host, or run the printed
   command on the harness machine. A `clara://adapter` link opens the same
   pairing flow. Pair a client from the same modal and scan the QR or open the
   link. You can dismiss the modal and resume from **Settings → Setup**. You can
   also run `clara clients pair` for a terminal code.
6. Add the web app to your Home Screen or install it.

The detailed steps are in [Local install](local.md).

## Reach the panel

The panel service serves the hub panel page on the hub machine, on loopback only,
and forwards signed-in panel requests to the hub API. That page creates the first
owner account and remains the recovery surface if the usual client is unavailable.
It is also the place for controls that would cut a client's own connection; from
the hub host CLI, `clara network offline --yes` and `clara network online` cover
the connection switch. The panel is an optional service with its own process;
when it is off or unavailable, the served panel page is unavailable, while the
bundled **Hub** view in web and desktop clients still uses the hub API directly.

After the owner exists, pair [Clara Desktop](../desktop.md) and choose **Hub** in
the app. The app shows the same panel over its encrypted hub connection, so a
remote hub can be administered without a tunnel or an exposed panel port. Sign
in with the owner account; pairing a device alone does not grant panel access.

**A remote hub needs its owner before the first client pairing.** The loopback
page cannot be used from another machine. Set `CLARA_ADMIN_USERNAME` and
`CLARA_ADMIN_PASSWORD` or `CLARA_ADMIN_PASSWORD_FILE` before the first start, or
use the headless setup command described in
[Configuration](configuration.md#create-the-owner-account), then pair the app.
A hub on the same machine can create the owner in its own panel once.

## Ports

| Service             | Default          |
| ------------------- | ---------------- |
| Web client          | `127.0.0.1:8080` |
| Hub panel           | `127.0.0.1:8790` |
| Hub local WebSocket | `127.0.0.1:8788` |
| Engine service      | `127.0.0.1:8789` |
| Clara Lab           | `127.0.0.1:8791` |

The hub panel page is loopback-only. Do not expose it to the internet. Clara
Desktop reaches the same panel through the hub's encrypted connection; that does
not publish the panel port.

The Hub CLI reuses its previous panel and local ports and falls back to a free
port when one is busy; the desktop client follows the local port through the
hub's runtime file. See [Hub CLI](../hub-cli.md).

## Where to go next

- [Local install](local.md)
- [Headless server](headless.md)
- [Hub CLI](../hub-cli.md)
- [Configuration](configuration.md)
- [Remote access with the relay](relay.md)
- [Updates and backups](updates.md)
- [Orchestration](orchestration.md)
- [Security and privacy](../security.md)
