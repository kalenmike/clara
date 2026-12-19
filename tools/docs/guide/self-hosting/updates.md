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
clara adapters upgrade <kind>
```

Adapters version independently. A shared adapter change bumps every kind, but a
change to one harness bumps only that adapter, so one harness machine can be
ahead or behind another. `clara adapters upgrade <kind>` moves that adapter to the
newest version its recorded source publishes;
`clara registry install clara/adapters/<kind>@<version>` pins a listed version
when a harness needs an older release.

`pnpm task checkout rebuild` only reinstalls the adapters configured on the hub host. An
adapter on another machine, in a container, or on a second hub host upgrades
itself with `clara adapters upgrade <kind>`, or from **Update** on its row in the
hub panel when its recorded source publishes a newer release. The panel shows
**Outdated** on any adapter that is still behind the current harness protocol. A
web-only deploy against adapters that still report protocol 1 is not a supported
mix: it works through a one-release hub shim, and the next release removes that
shim. The order is hub and CLI first, then every adapter.

## Test a development registry

To build a signed host-only test release from this checkout into the local `dev`
store instead of deploying anything:

```bash
pnpm task release test --serve    # build, sign, refresh, and serve the dev store
clara update --registry dev --check
clara update --registry dev       # install the test command and restart
clara registry install clara/adapters/opencode
clara registry remove dev         # when finished
```

`pnpm task release test` builds all channels for the host platform by default
(or pass a subset such as `cli adapters`), signs the store with a local dev key
at `<config>/dev-signing-key.pem`, and configures the `dev` source with its
public key. It stamps monotonic prerelease versions such as
`0.1.6-dev.<timestamp>` that update over the current live release and stay below
the next stable live release, so a real release remains clearly newer. `--serve`
starts the local server when it is not already running, and the server reads the
refreshed store without a restart.

The legacy adapter-only flow is still available and stays unsigned:

```bash
pnpm build:adapters
pnpm dev:registry                 # build and serve http://127.0.0.1:8799/v1
```

`dev` defaults to priority `1000` and is trusted, so a package it publishes wins
over `official` while you test. It is never deployed. Bare `clara update` still
reads only the signed `official` source; `clara update --registry dev` verifies
the signed dev store, and the test command is installed through that path.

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

On the hub host, run:

```bash
clara update
```

It verifies the newest signed command, installs it, and restarts the running
stack from that new binary. `clara status` and `clara services status` should
then show the same version for the command and for each active service. A `*`
beside a service version means that service is still running a different build;
run `clara restart` to switch the stack after an update that could not restart
it. The per-user login service follows the active install, so signing out and
back in starts the same version.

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

Update the hub and CLI first, then run `clara adapters upgrade <kind>` for every
adapter on every machine and container. The panel row shows an **Outdated** badge
with `protocol 1 · needs 2` (or `protocol unknown · needs 2`), the **Logs** view
lists every outdated adapter, and its rail badge shows the count. The web client
shows a short banner with **Fix** only while the open Space has a linked location
on that adapter; it clears after the adapter reconnects with the current
protocol.

- Use **Update** on the adapter's row in **Harness Adapters** when its recorded
  source publishes a newer release, or run the CLI command on the harness
  machine when it cannot update itself.
- A web-only deploy against old adapters is not a supported mix. It works through
  a one-release hub shim, and the next release refuses protocol 1.
- Re-pairing is not required; the adapter keeps its credential and Clara
  metadata.

## Related

- [Local install](local.md)
- [Troubleshooting](../troubleshooting.md)
