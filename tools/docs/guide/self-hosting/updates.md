---
title: Updates and backups
description: Rebuild Clara, update the PWA, and protect hub data.
sidebar_position: 5
---

# Updates and backups

## Update the host

From the checkout:

```bash
pnpm task checkout rebuild
```

The rebuild captures the running services, installs dependencies, builds the
checkout, reinstalls the configured harness adapters (the included OpenCode
adapter in this release), and restarts only the services that were running. It
then verifies their health and retries a failed restart once.

After the hub and CLI are updated, upgrade every adapter on every harness
machine and container too:

```bash
clara adapters <kind> upgrade
```

`clara upgrade` upgrades the command first and then interfaces and adapters that
have a newer published version, choosing the newest version across enabled
registry sources. Adapters version independently. A shared adapter
change bumps every kind, but a change to one harness bumps only that adapter, so
one harness machine can be ahead or behind another.
`clara adapters <kind> upgrade` moves that adapter to the newest version active
sources publish and also reinstalls the same version from the saved pairing and
install flags; the compatibility form `clara adapters upgrade <kind>` still
works. Upgrading keeps your saved start/stop choice and never turns a stopped
adapter back on. Updates never downgrade automatically. When the active latest is lower
than an installed version, `clara update` explains the drift and
`clara upgrade --allow-downgrade` asks before replacing it; non-interactive use
requires `--yes`. `clara registry install clara/adapters/<kind>@<version>` pins a
listed version when a harness needs an older release. A container-backed adapter
is not upgraded from the host: the single-kind command explains how to rebuild
the container, and `clara upgrade` skips it with a warning.

`pnpm task checkout rebuild` only reinstalls the adapters configured on the hub host. An
adapter on another machine, in a container, or on a second hub host upgrades
itself with `clara adapters <kind> upgrade`, or from **Update** on its row in the
hub panel when its recorded source publishes a newer release. The panel shows
**Outdated** on any adapter that is still behind the current harness protocol. A
web-only deploy against adapters that still report protocol 1 is not a supported
mix: it works through a one-release hub shim, and the next release removes that
shim. The order is hub and CLI first, then every adapter.

## Test a development registry

To build a signed host-only test release from this checkout into the local `dev`
store instead of deploying anything, add a source named `dev` first. Before the
first run, when no dev server is listening yet, add it in the hub panel's
**Store** or with `--no-check`:

```bash
clara registry add dev http://<host-ip>:8799/v1 --priority 1000 --trusted --no-check
pnpm task registry --build        # build, sign, refresh, and serve at the dev URL
pnpm task registry                # serve the existing dev store without rebuilding
pnpm task release test [channels...] # build only, without serving
clara update --registry dev       # check test components in the dev store
clara upgrade --registry dev      # install newer test components and restart
clara registry install clara/adapters/opencode
clara registry remove dev         # when finished
```

`pnpm task release test` builds all channels for the host platform by default
(or pass a subset such as `cli adapters`), signs the store with a local dev key
at `<config>/dev-signing-key.pem`, and updates only the existing `dev` source's
public key while preserving its URL, priority, trust, and enabled settings. If
`dev` is missing or disabled, the task fails before building. Its configured URL
is the source of truth for the store base URL and serve port, and the tasks take
no `--host` or `--port`. It stamps monotonic prerelease versions such as
`0.1.6-dev.<timestamp>` that update over the current live release and stay below
the next stable live release, so a real release remains clearly newer.
After a successful test build, only the newest two staging builds in
`dist/test-release` are kept; older ones are deleted. `pnpm task registry`
serves the existing store at that address and reuses a running server;
`pnpm task registry --build` refreshes all channels (or a selected subset)
first, and the server reads the refreshed store without a restart. It fails clearly when no dev store has been built. A loopback URL serves on loopback only; a
concrete non-loopback URL (such as a LAN, Tailscale, or WireGuard address)
listens on all interfaces for that port and warns that it has no authentication.
Wildcard hosts such as `0.0.0.0` and `https://` URLs are rejected. On Linux the
dev store publishes the desktop app as the raw `clara-desktop` executable from
the same build that the checkout install uses, not the AppImage, so test
upgrades keep using the system WebKitGTK and the existing pairing.

The legacy adapter-only flow is still available and stays unsigned:

```bash
pnpm build:adapters
pnpm dev:registry                 # build and serve http://127.0.0.1:8799/v1
```

A trusted `dev` source added at priority `1000` lets a package it publishes win
over `official` while you test. It is never deployed. `clara update` and
`clara upgrade` check the newest version across your enabled trusted sources, so
a dev build stays selected while `dev` is enabled; `--registry dev` restricts one
check or upgrade to the signed dev store. Disable or remove `dev` when finished:
the active latest returns to the official release, and because the dev version
is usually higher, `clara update` reports the drift and
`clara upgrade --allow-downgrade` prompts before replacing it with official. The
test command is installed through `clara upgrade`.

For a smaller change, build the checkout and restart the affected resource:

```bash
pnpm build
clara restart
clara services web restart
```

## Inspect or recover

```bash
pnpm task checkout rebuild status --json
pnpm task checkout rebuild health --json
pnpm task checkout rebuild inspect --json
pnpm task checkout rebuild recover --json
```

`recover` restores services from the current snapshot without rebuilding. It is
the right command after a failed restart, because re-capturing would record dead
services as stopped. A new `rebuild` is the only thing that takes a new snapshot.

## Update the packaged command

On the hub host, check and then upgrade:

```bash
clara update
clara upgrade
```

`clara update` checks the installed command, harness adapters, and desktop and
terminal interfaces against the newest version across your enabled registry
sources and reports the upgradable components, a drift hint when an installed
version is newer than the active latest, or `All up to date`; it does not install
anything (`--check` is a compatibility alias). `clara upgrade` verifies and
installs newer releases: the command first, then interfaces and adapters, and
restarts the running stack from the new binary unless you pass `--no-restart`.
Use `clara upgrade --allow-downgrade` to replace installed components with the
active latest when that version is lower; it explains the replacement and asks
for confirmation, and `--yes` is required for non-interactive use. If an adapter reports a warning or
does not start, a footer after the results names it and the log to check. The per-user login service follows
the active install, so signing out and back in starts the same version.
`clara upgrade --rollback` returns the command to the previous version;
`clara upgrade --file <archive> --version <v>` installs a downloaded core archive.
`clara status` and `clara services status` should then show the same version for
the command and for each active service. A `*` beside a service version means
that service is still running a different build; run `clara restart` to switch
the stack after an upgrade that could not restart it.

To update an installed desktop app or terminal client, run
`clara interfaces desktop upgrade` or `clara interfaces tui upgrade`. Each
requires an existing install, resolves the newest release for this platform from
your configured sources, and installs newer versions by default; a lower active
version is reported as drift and needs `--allow-downgrade` plus confirmation
(`--yes` non-interactively). Both accept `--registry <id>` and `--json`.

Successful installs and updates prune older local copies per package — core,
desktop, terminal, and each adapter kind separately — keeping 3 versions by
default. The active version is always kept, and the command also keeps its
previous version for rollback. The official registry still lists every published
stable release; retention only affects local disk use. To change the limit, set
`install.keepVersions` in the shared `config.json`; see
[Installed version retention](configuration.md#installed-version-retention).

## Update the installed app

The web app checks for a new service worker on launch and when it returns to the
foreground. When a deploy is newer, a banner offers **Update** or **Later**.

- **Update** waits for the new worker to take over, then reloads onto the new
  build. It never reloads onto the build that is already running.
- **Later** keeps the current build until you close every Clara window; the
  update installs on the next launch.

One deploy asks once. Rebuilding the same commit is not treated as an update,
and an older deploy served out of order never prompts. If Clara is open in more
than one window, the window that accepts the update reloads and the others pick
up the new build the next time they navigate.

If the app is wedged, use **Settings → Advanced → Clear cached app data**. It
resets the service worker and caches but keeps pairing, settings, and drafts. A
device that is not paired yet uses the reload control at the bottom of the
pairing screen, beside the app and protocol versions.

## Back up

Stop the stack, then archive the config and data directories:

```bash
clara stop
tar -czf ~/clara-backup.tar.gz ~/.config/clara ~/.local/share/clara
```

The important files are the hub database, `secrets.key`, `server.json`,
`vapid.json`, and `subscriptions.json`.

Do not copy the database while the hub is running if you can avoid it; stop the
hub first for a consistent snapshot.

## Restore

```bash
clara stop
tar -xzf ~/clara-backup.tar.gz -C ~
clara start
```

Put the files back in the config and data directories and restart. Replace the
directories rather than merging them if the backup came from another host.

## Check the result

```bash
clara status
clara services status
clara log
clara services web log
```

Open the hub panel and confirm the harness, local transport, relay, push,
orchestration, and storage health. Pair a device again only if the device key or
database was replaced.

## A harness shows Outdated after an update

Update the hub and CLI first, then run `clara adapters <kind> upgrade` for every
adapter on every machine and container. The panel row shows an **Outdated** badge
with `protocol 1 · needs 2` (or `protocol unknown · needs 2`), the **Logs** view
lists every outdated adapter, and its rail badge shows the count. The web client
shows a short banner with **Fix** only while the open Space has a linked location
on that adapter; it clears after the adapter reconnects with the current
protocol.

- Use **Update** on the adapter's card in **Devices** when its recorded
  source publishes a newer release, or run the CLI command on the harness
  machine when it cannot update itself.
- A web-only deploy against old adapters is not a supported mix. It works through
  a one-release hub shim, and the next release refuses protocol 1.
- Re-pairing is not required; the adapter keeps its credential and Clara
  metadata.

## Related

- [Local install](local.md)
- [Troubleshooting](../troubleshooting.md)
