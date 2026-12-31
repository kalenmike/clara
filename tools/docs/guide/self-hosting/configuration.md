---
title: Configuration
description: Connect a harness, set the Web URL, and tune the hub.
sidebar_position: 3
---

# Configuration

Most settings live in the authenticated hub panel. A few deployment values can be
set with environment variables, which take precedence over the panel files.

## Create the owner account

The first run serves only the loopback setup screen. The local WebSocket, relay,
harness routing, push, orchestration, and pairing stay stopped until the owner
account exists. Create it in the panel, or from a shell:

```bash
node apps/hub/server/dist/index.js setup --password-stdin
```

For an unattended start, set `CLARA_ADMIN_USERNAME` and
`CLARA_ADMIN_PASSWORD` or `CLARA_ADMIN_PASSWORD_FILE` before the hub starts. The
environment owner is created before any transport starts and the setup screen is
skipped. The password must be at least 12 characters. A configured hub ignores
the environment values rather than overwriting its password. Prefer
`CLARA_ADMIN_PASSWORD_FILE` for CI because a plain environment value is
visible to process listings.

`CLARA_ADMIN_SETUP_TOKEN` or `CLARA_ADMIN_SETUP_TOKEN_FILE` is the explicit
remote setup path. When set, the setup form also asks for that token.

For a remote hub, prefer the environment owner or the headless setup command
before the first start. The setup page is loopback-only, so a client on another
machine cannot create the first owner. After the owner exists, pair Clara
Desktop and choose **Hub** in the app to use the panel over the encrypted
connection.

## Guided setup

After the owner account exists, the panel opens a dismissible Setup modal:

1. Choose **Local only** or **Remote via relay**. The relay path embeds the
   relay editor and the Web URL; it continues only when the relay is online and
   the Web URL is HTTPS.
2. Pair a harness. The setup path defaults to **Remote host** over **Relay**;
   change either under **Advanced**.
3. Pair a client. The pairing link uses the Web URL chosen in step 1.
4. Read **How Clara works**.

The modal can be skipped. While setup is incomplete, resume it from
**Settings → Setup → Finish setup**. After it is complete it never reopens
automatically; **Settings → Setup → Reconfigure** runs the same flow
with the current values, and **How Clara works** explains the parts. Changing the
relay or its room can require adapters and devices to pair again.

## Connect a harness

1. Start the hub and open the panel.
2. Open **Devices** and choose **Pair harness**. Pick a harness card and a
   **Target**: Local shows **Hub machine** and Docker containers on the hub
   machine; Remote shows **BYO Network** for a manual command, SSH hosts
   configured on the hub machine's `~/.ssh/config`, hub SSH links, and manual
   SSH entry. Expand **Advanced** for **Connection mode** and **WebSocket URL**
   when Direct needs a non-loopback address. Relay is offered only when
   configured and effective; Direct appears when the target can reach the hub,
   and SSH reverse forward appears for every SSH target, including a hub SSH
   host, a hub link, or manual SSH, with a remote port that defaults to 8788.
   SSH targets default to Relay when usable and otherwise Forward. Manual SSH
   shows Forward even before a host is entered, but needs a hostname before
   pairing. For SSH, the hub creates or reuses one host link and its forwarding
   port, and the adapter dials through that link. **Harness Configuration** holds
   optional harness binary paths and the OpenCode URL, which defaults
   to `http://127.0.0.1:4096`. The hub resolves the manifest from the verified
   registry and returns a one-time code and command in **Pairing details**.
3. For a Hub machine, Docker, or SSH target, the panel starts an install through
   the hub server and streams the log; you can cancel it, it times out if it
   stalls, and the hub cancels running installs on shutdown. The hub uses its
   own machine's SSH config, SSH agent, and Docker socket; keys and passphrases
   stay on the hub machine. Choose **BYO Network** or copy the command to run it
   yourself on the harness machine.
4. The adapter connects out to the hub. **Devices** shows the host with its CPU,
   memory, and disk bars once an adapter on it is online, and a small card for
   each adapter on it. The card shows **Offline** until the adapter connects,
   then its data transfer. Use the refresh icon beside **Last seen** to run a
   health check (the result appears as a short notification in the
   bottom-right corner) and the **⋯** button to review the adapter and set **Warn when
   offline**. When an adapter on that host was paired over Forward, the host
   also shows the shared reverse forward with one **Start forward** / **Stop
   forward** button, and the adapter card's **Start** button opens the forward
   for you when it is off. On the hub machine, an adapter card's
   **Start**/**Stop** button starts or stops that adapter through the hub, using
   the same lifecycle as `clara adapters <kind> start` and `clara adapters
<kind> stop`; the `clara` command must be installed on the hub machine. An
   adapter on another machine without a forward is started and stopped on its
   own machine with `clara adapters start` or `clara adapters stop`, and its
   card's button stays disabled with that command as a hint.

Every paired adapter is independent. Re-pairing keeps the adapter identity and
Clara thread metadata.

The adapter, not the hub, discovers and authenticates the harness. The hub never
contacts the harness and does not read OpenCode's `service.json`. Adapter
credentials live in the hub's SQLite database, encrypted at rest. The harness URL
and password stay in the adapter's own config on the harness machine.

In a container, the adapter connects to `ws://server:8788/ws` on the `clara`
network. `127.0.0.1` means the adapter container itself.

## Registry sources

Adapters, the desktop interface, and themes come from **registry sources**. The
CLI, hub, and panel share one file at `~/.config/clara/config.json` (or
`$CLARA_CONFIG_DIR/config.json`), so `clara registry` and the panel's **Store**
show the same list. Store also shows a read-only catalog of the verified
packages.

- **official** — the hosted source at
  `https://registry.kalenmichael.com/v1`. It is always present and cannot
  be removed or disabled, though its priority and trust may change.
- **dev** — an optional local source for development. Add a source named `dev`
  first. `pnpm task registry --build` builds signed host-only prereleases from a
  checkout into the dev store (all channels by default, or a selected subset)
  and serves it, while `pnpm task release test` builds without serving and
  `pnpm task registry` serves the existing store. They use that source's
  configured URL as the store base URL and serve port, update only that
  source's signing public key, and take no `--host` or `--port`. Before the
  first run, when no dev server is listening yet, add it in the hub panel's
  **Store** or with:

  ```bash
  clara registry add dev http://<host-ip>:8799/v1 --priority 1000 --trusted --no-check
  ```

  Once the server is serving, adding the source without `--no-check` (or running
  `clara registry check dev`) checks it normally. A loopback URL serves on
  loopback only; a concrete non-loopback URL (such as a LAN, Tailscale, or
  WireGuard address) listens on all interfaces for that port so reachable
  devices can connect, and startup warns that the server has no authentication.
  Wildcard hosts such as `0.0.0.0` and `https://` URLs are rejected. Test
  versions sort above the current live release and below the next stable
  release. The legacy `pnpm build:adapters` and `pnpm dev:registry` flow remains
  unsigned. Never deploy the dev store or point a normal install at it.

Source URLs must use HTTPS, except HTTP is allowed for loopback and
private/local network addresses; public HTTP addresses and non-local hostnames
require HTTPS. Higher priority wins the default install choice when two trusted
sources publish the same package; update checks and the Store use the newest
version across enabled sources and break exact ties by priority. An untrusted
source cannot publish the `clara` provider, so its packages are ignored; a
trusted source may shadow official. A source with a
configured Ed25519 public key must carry valid signatures, and a source without
one is reported as unsigned. See [Install the Clara command](../get-clara.md#registry-sources)
for the commands.

Adapter install actions are always offered from **Devices**. The hub resolves each
adapter manifest from the verified registry and runs validated install jobs for
hub-machine, Docker, and SSH targets; it never accepts a manifest or shell
command from the panel and never runs the adapter process itself. Local
development registry sources over HTTP on loopback or a private/local network
are supported by installs; installer scripts allow HTTP for those dev stores and
use HTTPS for official.

Do not set `CLARA_ADAPTER_REGISTRY_URL`; add a `dev` source with
`clara registry add` instead. The adapter installer records the resolved source
internally; panel updates use the active newest source and record it after the
update.

## Installed version retention

Clara keeps local copies of the command, Clara Desktop, the terminal client, and
each installed adapter on disk. After a successful install or update, it removes
older local copies for that package so that, by default, core keeps 3 versions,
desktop keeps 3, terminal keeps 3, and each adapter kind keeps 3 separately. The
active version is always kept, and the command also keeps its previous version
for `clara upgrade --rollback`. The newest remaining versions fill the limit.
Only version-shaped directories are removed; an adapter's configuration,
identity, logs, state, and runner control stay in place beside them, and cleanup
is best-effort after success and never fails an install.

This is local disk retention only. The official registry still lists every
published stable release, so a pinned older adapter, desktop, or terminal
version can be installed again.

To change the limit, add the optional `install` section beside `registries` in
`~/.config/clara/config.json` (or `$CLARA_CONFIG_DIR/config.json`):

```json
{
  "install": {
    "keepVersions": 5
  }
}
```

`keepVersions` must be a positive integer. When the section, setting, or config
file is missing or unreadable, Clara uses 3. There is no CLI command for this
setting yet; edit the file directly and keep the rest of it intact.

## Set the Web URL

Pairing links use the **Web URL** in **Settings → Web URL**. The default is
`http://127.0.0.1:8080`. Set it to your public HTTPS URL before pairing remote
devices.

From the hub host, `clara network config set --web-url <url>` sets the same value
and `clara network config set --clear-web-url` returns it to the default.
`CLARA_PAIRING_BASE_URL` overrides the panel value. `CLARA_WEB_PORT` changes the
default port used when no Web URL is set.

## Direct adapter access

The local WebSocket listener is loopback-only by default. The panel's
**Network → Local transport → Listen on** setting chooses which interfaces it
binds:

- **This machine only** — loopback.
- **This machine and local Docker containers** — loopback plus Docker bridge
  addresses.
- **All interfaces** — LAN, Docker, and loopback.
- **Custom address** — loopback plus an address you type.

`CLARA_LOCAL_ACCESS` (`loopback`, `docker`, `lan`, or `custom`) overrides the
panel value, and `CLARA_LOCAL_BIND_HOST` supplies the custom address. From the
hub host, `clara network config set --local-access <mode>` (and
`--bind-host <host>` or `--clear-bind-host`) changes the same setting. Changing
the setting restarts only the local listener; the panel stays up. All interfaces
exposes the hub WebSocket and API to your network, so keep the port behind your
firewall. For Docker Desktop, use **All interfaces** and `host.docker.internal`,
or use the relay. Public and cloud installs should use the relay.

## Push notifications

The panel's **VAPID contact** is the contact address sent with Web Push. It
defaults to `https://clara.local`. Set a real `mailto:` or HTTPS address, or run
`clara network config set --vapid-subject <value>` (or `--clear-vapid-subject`).
`CLARA_VAPID_SUBJECT` overrides the file. `clara network push retry` retries
reading the subscription file, and `clara network push reset --yes` deletes every
stored subscription.

VAPID keys are generated in the config directory. You can supply
`CLARA_VAPID_PUBLIC_KEY` and `CLARA_VAPID_PRIVATE_KEY` to keep them stable across
hosts.

## Shell policy

The panel's **Shell commands** switch controls whether Clara clients may ask the
adapter to run a host command for the harness. When it is on, **Filter commands**
is an optional allowlist; an empty list allows every command. **Allow Git
history** permits the read-only Git history query used by the Git dock in the
thread panel. File browsing and file reads are adapter routes, not host commands,
so this switch does not gate them.

The policy is a guardrail, not a sandbox. It does not restrict file writes, agent
prompts, or the harness API.

## Settings sync

**Settings sync** can be enabled or disabled for every paired client from
**Network → Client sync**, with a check interval. From the hub host,
`clara network sync [on|off] [--interval <seconds>]` changes the same setting.
When it is off, the web Sync tab is hidden and sync requests are rejected. Each
device keeps its own category choices; the hub stores the shared values.

## Control the hub from the CLI

The hub host CLI exposes the same switches and settings as the panel:
`clara features [--json]` lists the harness, local, relay, and push switches and
`clara features <harness|local|relay|push> <on|off>` changes one;
`clara network monitoring [on|off]` and `clara network traffic` control and read
traffic recording; `clara network offline --yes` closes external connections
while the hub and panel stay running and `clara network online` restores them;
`clara network status` summarizes connections, local access, relay, push,
monitoring, and sync. Retained thread history uses `clara history [set|clear]`,
Agent Case-log credentials use `clara cases agent-token create|revoke`, and the
cross-harness thread monitor uses
`clara threads` (filters: `--harness`, `--running`, `--archived`, `--search`,
`--limit`). These
commands talk only to the running hub, accept `--json`, ask before destructive
actions unless `--yes` is given, and read tokens only through `--token-stdin`.
Bootstrap and lifecycle commands such as `clara start`, `clara stop`, and
`clara upgrade` stay local.

## Environment variables

| Variable                                                   | Purpose                                                        |
| ---------------------------------------------------------- | -------------------------------------------------------------- |
| `CLARA_PANEL_PORT`                                         | Public hub panel port (default `8790`)                         |
| `CLARA_PANEL_BACKEND_PORT`                                 | Hub-server private panel backend port (default `8792`)         |
| `CLARA_PANEL_BIND_HOST`                                    | Panel service listener (default `127.0.0.1`)                   |
| `CLARA_PANEL_ALLOW_REMOTE`                                 | Permit a container bridge source; auth is still required       |
| `CLARA_PANEL_SECURE_COOKIE`                                | Use a secure cookie behind a loopback-preserving HTTPS proxy   |
| `CLARA_PANEL_DISABLED`                                     | Disable the hub-server private panel backend                   |
| `CLARA_LOCAL_ACCESS`                                       | Direct access: `loopback`, `docker`, `lan`, or `custom`        |
| `CLARA_LOCAL_BIND_HOST`                                    | Bind address for custom direct access                          |
| `CLARA_LOCAL_HOST`                                         | Advertised local host in pairing links                         |
| `CLARA_LOCAL_PORT`                                         | Local WebSocket port (default `8788`)                          |
| `CLARA_PAIRING_BASE_URL`                                   | Public web URL used in pairing links                           |
| `CLARA_VAPID_SUBJECT`                                      | Web Push contact                                               |
| `CLARA_WEB_PORT`                                           | Default web port for pairing links (default `8080`)            |
| `CLARA_WEB_HOST`                                           | Web client listener (default `127.0.0.1`)                      |
| `CLARA_DB_PATH`                                            | Move the SQLite database                                       |
| `CLARA_CONFIG_DIR`                                         | Move configuration files                                       |
| `CLARA_DATA_DIR`                                           | Move data files and logs                                       |
| `CLARA_SECRET_KEY` / `CLARA_SECRET_KEY_FILE`               | Encrypt adapter credentials instead of using `secrets.key`     |
| `CLARA_ADMIN_USERNAME`                                     | Owner username created at startup with a password              |
| `CLARA_ADMIN_PASSWORD` / `CLARA_ADMIN_PASSWORD_FILE`       | Create the owner before transports start; skip setup screen    |
| `CLARA_ADMIN_SETUP_TOKEN` / `CLARA_ADMIN_SETUP_TOKEN_FILE` | Require a host-supplied token on the setup form                |
| `CLARA_RELAY_URL`                                          | Relay endpoint; wins over the panel when set                   |
| `CLARA_RELAY_ROOM`                                         | Relay room; generated when omitted and never typed by hand     |
| `CLARA_AGENT_TOKEN`                                        | Relay hub token; signs grants and wins over the panel when set |

The relay variables are covered in [Remote access](relay.md). The relay token
must be 32 to 512 characters and cannot contain spaces or commas. Each variable
wins over the matching panel value when it is set; otherwise the panel is used.
Setting `CLARA_RELAY_URL` without the environment token is allowed when the
panel has saved it, so startup warns instead of blocking.

## Files worth backing up

- The hub database (`CLARA_DB_PATH` or `clara.db`).
- `secrets.key` (or `CLARA_SECRET_KEY`).
- `server.json` and `vapid.json`.
- `config.json` (registry sources and installed-version retention).
- `composition.json` (desired services, adapters, and runner).
- `relay-credentials.json` when the relay is configured in the panel.
- `subscriptions.json`.

Back up the config and data directories. See
[Updates and backups](updates.md).

## Related

- [Local install](local.md)
- [Remote access](relay.md)
- [Security and privacy](../security.md)
