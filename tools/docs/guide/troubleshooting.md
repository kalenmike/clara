---
title: Troubleshooting
description: Fix pairing, connection, update, and notification problems.
sidebar_position: 12
---

# Troubleshooting

Start with the exact message on screen. Clara reports the failing step instead of
a generic error.

## I cannot open Clara

- Confirm the URL with the host. A local URL such as `http://127.0.0.1:8080`
  only works on that machine or through an SSH tunnel.
- A remote page must be served over HTTPS. A plain `http://` page cannot open a
  secure context for the camera or push.
- If the page loads but stays blank, clear cached app data from
  **Settings → Advanced**, or reload once. The host can also check the web
  service status.

## The pairing code fails

| Message                   | Fix                                                                                                                                                |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Adapter pairing code      | Adapter codes (`clara-harness1_…`) install the adapter, not the browser. Use **Clients → Pair client** or `clara clients pair` for a browser code. |
| Invalid or truncated code | Paste the whole `clara1_…` value or scan the QR again.                                                                                             |
| Expired code              | Codes last 10 minutes. Ask for a fresh one.                                                                                                        |
| Code already used         | Each code enrolls one device. Ask for a new code.                                                                                                  |
| Fingerprint mismatch      | Do not trust the pairing. Ask the host for a fresh code and compare again.                                                                         |
| Device revoked            | The host revoked this browser. Pair again if access is still needed.                                                                               |

## The camera will not scan

- Allow camera access for the Clara site in the browser settings. On iPhone,
  use **Settings → Safari → Camera**; home-screen apps share Safari's permission.
- The camera only opens on HTTPS or `localhost`.
- If the preview stays black after resuming the app, close and reopen the
  scanner.
- If the camera is busy or missing, paste the code instead.
- A relay pairing QR carries more data than a local one. If nothing happens
  after a few seconds, move the phone closer so the code fills the middle of
  the frame, or use **Copy link** in the hub panel and paste it instead.
- If the terminal says the QR is too wide, widen the window or open the printed
  link; a wrapped QR cannot be scanned.

## Voice input is not available

- Voice input needs a browser with built-in speech recognition, such as Chrome,
  Edge, or Safari. Firefox does not offer it.
- Clara must be open on HTTPS or `localhost`.
- If microphone access is blocked, allow it for the Clara site in the browser
  settings, then turn the setting on again.
- On iPhone, speech recognition may be refused in the home-screen app. Try Clara
  in Safari, or use the microphone on the iPhone keyboard.
- The desktop app needs Hex on Linux. Open Hex, finish its setup, and make sure
  it is not already recording.

## Clara connects but shows no Spaces

Clara can reach the hub while the harness is unavailable. A short banner with
**Fix** opens the hub panel when the current Space has a linked location on that
harness.

- No harness is answering. Ask the host to open the hub panel and check that at
  least one adapter card in **Devices** shows traffic counters. A Space whose
  Project has a Location on an offline harness keeps working on the other
  harnesses.
- If the adapter row reads **Offline**, use **Start** on its card in **Devices**
  when it runs on the hub machine; otherwise start the adapter service on the
  harness machine.
- If the hub returns `harness_unconfigured`, no adapter is paired.
- If the page says **Off**, harness access is disabled in the hub's settings.
- A containerized adapter connects to the hub on the `clara` network, not to
  `127.0.0.1`.

## A thread's location folder is missing

If the folder a thread was using no longer exists, for example a deleted git
worktree, Clara automatically moves the thread to its Project's main or default
Location on the same harness and retries the action. If the automatic move
fails, choose **Move location…** in the error message, or open the right panel's
**Info** tab and choose **Directory** under **Thread info → Details**. Then pick an
online Location of the same Project. If no Location is listed, add or relink one
for that Project on the harness and try again.

## One Project spans several harnesses

A Project can hold a Location on more than one harness, of any kind, on any
machine. When one of them is offline:

- Thread lists keep the rows from the harnesses that answered. The Space page
  shows which Location is offline.
- Counts on Space cards and the Space page stay visible but are marked partial
  and name the missing harness. **Counts unavailable** means no linked harness
  answered.
- **New thread** is disabled when no project in the Space is online. Reconnect a
  device, or add a project on another one.
- An amber project button in the composer means the project or device you last
  used is offline and Clara opened another. Open the button to see which.
- **Folder missing** means the device can't find a project's folder. Use
  **Relink** in Settings → Spaces to point at its new place.
- Two copies of a repository that Clara doesn't recognize as one usually have
  different remotes, or a device with an older adapter. Update the adapter, or
  choose the project under **Project** when you add the folder.

## The relay is offline

The browser can reach Cloudflare but not the hub. Ask the host to check the relay
card in the hub panel and confirm that the hub service is running and connected
to its room. A hub restart closes clients temporarily; Clara reconnects on its
own.

## Pairing over the relay times out

If pairing fails with **The home server did not finish the E2EE handshake**
while local pairing still works, the relay Worker is older than the hub's
protocol. Ask the host to redeploy the relay; see
[Remote access with the relay](self-hosting/relay.md).

## The connection drops repeatedly

- Check the hub and relay status on the host.
- A revoked device disconnects and needs a new pairing.
- A hub restart sends clients through a reconnect with the stored device key.
- **The relay is throttling this device** in **Settings → Server** means one
  device sent more than the relay allows in a second. Clara waits a few seconds
  and reconnects at a slower pace, then returns to normal after the connection
  stays up. Close extra tabs or a second copy of Clara on the same device if it
  keeps happening.
- **The hub is throttling this device** means the same thing on a local
  connection: the hub refused a frame that crossed its per-device budget even
  though no relay was involved. Clara backs off and slows down the same way. This
  is a volume signal, not a revoked device or a lost pairing.
- If only one network fails, try the other transport: local on the same machine,
  relay from a remote device.

## The relay keeps saying another hub connected

The Relay card reports **Another hub connected to this room** when a second hub
process uses the same hub token and room. The hub that was replaced waits at
least 30 seconds before it reconnects, so the two do not evict each other in a
tight loop, but remote clients still drop until you fix it.

1. Find and stop the second hub. Check other machines, old containers, and a
   copy started with a different config directory.
2. Rotate the Worker secret with `wrangler secret put CLARA_AGENT_TOKEN`, then
   save the same value in **Network → Relay**, or deploy the relay again
   from the panel.
3. Watch the Relay card until it stays online and the warning stops.
4. If the Cloudflare API token may have leaked, rotate it in Cloudflare and
   update the token saved in the panel.

Rotating the hub token does not require devices to pair again. Pair again only
when the relay URL or the room changes.

## Services still show an old version after an update

`clara status` marks a service version with `*` when it differs from the command
you ran. The stack is usually still running the previous build.

1. Run `clara restart`. If the services still show an old version, run
   `clara stop`, then `clara start`.
2. If a login service was installed before the update, run `clara setup` again
   (it is idempotent) so the login service points at the active install.

3. Run `clara status` again. The command and every active service should report
   the same version with no `*`.

## An update will not install

The update banner offers **Update** and **Later**. If the app seems stuck:

If Clara is not paired yet, use the reload control at the bottom of the pairing
screen. It sits beside the app version and protocol version, and on the web it
resets the cached app before reloading.

1. Close every Clara window. The next launch installs a deferred update.
2. Open **Settings → Advanced → Update and reload**.
3. If the app is wedged, use **Clear cached app data**. Pairing, settings, and
   drafts are preserved.

A client stuck on an old worker may need up to four hours for the worker script
to expire before it can recover remotely.

If Update leaves the banner up, the new worker has not taken over yet. Try
again, or close every Clara window so it can activate on the next launch. Clara
only offers an update once per deploy, so a second banner for the same deploy is
not expected; a rebuild of the same commit installs on the next launch instead
of prompting.

## Push notifications do not arrive

- Check the browser permission for Clara.
- On iPhone and iPad, add Clara to the Home Screen and open it from that icon
  before enabling push.
- Use **Send test** in **Settings → Notifications**.
- A visible desktop Clara window can hold mobile pushes for five minutes by
  default. Hide or close it, or change **Hold phone alerts**.
- If the subscription was dropped, clear cached app data and subscribe again.

## The hub reports a push storage error

The Push card in the hub panel can show **Subscription storage: Unavailable**.
The VAPID key is separate, so it can still read **Configured**; only saving new
subscriptions is blocked.

- Make sure the account that runs the hub service can read the subscriptions
  file in the hub's config directory. A container or login service that runs as
  a different user sees a different permission set than your terminal.
- After fixing the file's permissions, choose **Retry storage** in the panel.
  If the hub started before the file was readable, restart the hub service.
- If the file is corrupt or cannot be repaired, choose **Reset subscriptions**.
  This deletes every stored push subscription, so each device must enable
  notifications again.

## Desktop notifications work but sounds do not

Attention sounds and UI sounds are separate. Check the Attention sounds switch, the
per-state mutes, the volume, and the UI sounds switch. With Simplify settings on,
the single Attention switch controls all four states.

## A local browser rejects the WebSocket

Browsers share cookies across every port on the same host. A large local cookie
jar can exceed the proxy's header buffer. Open `http://localhost:8080` instead of
`127.0.0.1`; it uses a separate cookie jar.

## Threads disappear or look stale

The sidebar keeps the last list visible when a background refresh fails and shows
a compact notice. Use the refresh action, or reconnect from Settings. The thread
list is scoped to the selected Space, which can draw threads from several
harnesses; a failed lookup for one harness does not empty the list.

## An adapter is outdated and threads do not load

Clara updated the hub or web client but an adapter on another machine is still on
an older contract. The hub panel's **Logs** view lists every outdated
adapter and its rail badge shows the count; the **Devices** view shows the adapter's card with
an **Outdated** badge and a line such as `protocol 1 · needs 2`. The web client
shows a short **Adapter outdated** banner with **Fix** only when the current
Space has a linked location on that harness. Threads, Projects, or harness
sessions for that harness can fail while the rest of Clara keeps working.

1. Update the adapter on the machine or container that hosts it:

   ```bash
   clara adapters <kind> upgrade
   ```

   Or use **Update** on the adapter's card in **Devices** when its
   source publishes a newer release.

2. Wait for the adapter to reconnect. It keeps its pairing and Clara metadata, so
   no new pairing code is needed.
3. If the adapter row reads **Offline** after the upgrade, check the adapter
   service or container on that host; the protocol warning clears once it
   reconnects and reports the current version.

Upgrade the hub and CLI before the adapters. A web-only update against adapters
that still report protocol 1 is not a supported long-term mix: it works through a
one-release hub shim, but the next release drops that shim.

## An agent cannot find an installed tool

When an adapter starts, it reads `PATH` from your login shell, so agents find the
same tools you do. This works with any tool manager, or none. If an agent still
reports that a command such as `pnpm` is missing:

1. Restart the adapter while no threads are running. It reads `PATH` only when it
   starts, so it misses tools you set up later:

   ```bash
   clara adapters stop <kind>
   clara adapters start <kind>
   ```

2. Run `clara adapters log <kind>`. A warning that it could not read `PATH` means
   your shell failed or took more than five seconds to start.
3. Check that your shell startup files set `PATH` themselves. Setup that waits
   for the first prompt is not picked up.

Agents get your default tool versions, not versions chosen per project. To keep
the adapter from running your shell, set `CLARA_ADAPTER_SHELL_PATH=off` in its
environment.

## A registry source is unavailable

The hub panel's **Store** shows a status for every source; the CLI
shows the same with `clara registry list`.

- **Unreachable** — the host or URL did not answer. Check the URL, the network,
  and a local `dev` server on `127.0.0.1:8799`. Choose **Check** to retry.
- **Invalid** — a document, hash, or signature failed. Fix or republish the
  source, or remove it. A source with a configured public key must be signed.
- **Unsigned** — the hash chain verified but no key is configured. That is
  expected for the local `dev` source; add a key only if you control it.
- **Untrusted** — an untrusted source cannot publish the `clara` provider, so its
  packages are ignored. Add it with `--trusted` only if you trust it.
- **Shadowed** — a trusted source with a higher priority wins the same package.
  Raise this source's priority or remove the other source.

```bash
clara registry list
clara registry check dev
clara registry set-priority dev 1000
clara registry remove dev
```

## A theme is missing from the gallery

- The gallery only lists themes the hub can verify. Choose **Refresh** and check
  **Store**.
- An empty gallery means no enabled source publishes a theme. Add a source in
  the panel's **Store**, or import a theme file instead.
- A **shadowed** theme was beaten by a higher-priority source. It cannot be
  imported; raise the other source or remove it.
- An **unsigned** theme can still be imported, but the hub verified only its hash
  chain. An **invalid** theme lists the failing paths and is refused.
- Themes already saved as JSON files in `~/.config/clara/themes` appear in
  Clara Desktop without importing them. Invalid files there are skipped and
  reported. Browser and installed PWA clients cannot save theme files and use
  only Clara or the active theme shared through Theme sync.
- If the gallery says it cannot reach the hub, reconnect Clara and try again.

## Orchestration is not available

Orchestration is optional. If the service is stopped, orchestration runs and
worker sessions are unavailable. The host can start it from **Plugins →
Orchestration** in the hub panel or with `clara services engine start`. See
[Orchestration](self-hosting/orchestration.md).

If the panel's Orchestration switch reports that the engine is unavailable, no
supervisor is running and this hub has no local engine it can start. Run
`clara services engine start` on the host, or start the Clara stack there with
`clara start`, then refresh the panel. Container or externally managed engines
are started and stopped where they were installed.

## The panel cannot run a host action

If **Network → Services**, a runner's details or an adapter card's
**Start**/**Stop** on the hub machine in **Devices**, or **Interfaces** reports
that the `clara` command is unavailable, the hub host has no `clara` executable
the hub can call. Run the matching `clara services`, `clara adapters`,
`clara interfaces`, or `clara runners` command on the hub host, or install the
packaged command there. A standalone `clara-server` can use `CLARA_CLI_COMMAND`
or the `clara` command on `PATH`; when that command is missing, run the matching
command on the host. An adapter card for another machine without a reverse
forward keeps **Start**/**Stop** disabled and shows the command to run there.

## A service keeps restarting

`clara start` waits for each service health endpoint and prints the recent log
lines when one does not become healthy. If a service still keeps restarting:

- Read the printed log tail, or run `clara log` for hub-server,
  `clara services web log`, or `clara services engine log`.
- A `CLARA_RELAY_URL` without `CLARA_AGENT_TOKEN` stops the hub at startup only
  when the panel has not saved the token. Startup warns about the gap.
- Check that any directory override (`CLARA_CONFIG_DIR`, `CLARA_DATA_DIR`,
  `CLARA_SERVER_CONFIG_DIR`, `CLARA_SERVER_DATA_DIR`) is an absolute path and is
  writable by the user running Clara.

## The login service exits with "No services selected"

An older command could start the login service with no service targets and then
exit, so the supervisor kept restarting in a loop.

1. Run `clara upgrade`.
2. Restart the login service, for example `systemctl --user restart clara.service`
   on Linux.
3. Run `clara status` to confirm every service is healthy.

A current command starts the persisted desired composition — hub-server plus
whatever optional services, adapters, and runner you set to start — when the
login service names no services. If the host cannot update, repair the login
service with `clara setup --no-start`.

## A service stops with EACCES

A timestamped `ERROR [hub] fatal: EACCES: permission denied, mkdir
'/data/runtime.json.lock'` line means the config or data directory is not
writable by the Clara process. Stop the stack and fix ownership of
`~/.config/clara` and `~/.local/share/clara` for the user that runs Clara:

```bash
clara stop
chown -R "$USER" ~/.config/clara ~/.local/share/clara
```

## Still stuck

Ask the host for the hub panel status and the service logs. The panel shows
harness, local transport, relay, push, and orchestration health without exposing
secrets.
