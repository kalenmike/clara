---
title: Panel access
description: Clients, devices, harness adapters, and enrollment.
sidebar_position: 3
---

# Panel access

## Summary

The **Clients** and **Devices** views own identity and access in the panel. They show live
end-to-end encrypted browser connections and the devices that own them, the adapters enrolled with
their own credentials, the one-time codes that enroll either, and the hub runner and SSH link controls.
Every paired harness is a peer, so the panel lists and probes them without picking a default.
Revoking a device, testing, updating, deleting, or forgetting a harness, and editing a label
all take effect from this surface through hub APIs.

## User flow

1. Open **Clients** to review live browser connections and paired devices. The table
   shows transport, thread, device, fingerprint, connected, last seen, idle
   time, and traffic counters. A one-time pairing thread carries **Pairing** and
   is excluded from the active count; adapter connections stay under **Devices**.
2. Choose **Pair Client** in the page header. Pick **Relay** or **Local** before
   creating a code; the helper text explains where that code works. **Create
   pairing link** then shows a locally rendered 288 px QR, **Open Link**, the
   expiry, and **Copy code** and **Copy link**. The raw code is not printed.
3. The dialog watches the five-second snapshot and changes from **Waiting to
   connect** to **Connected** when enrollment succeeds. Closing while waiting
   cancels the unused code; closing after it reports connected leaves the device
   in place. An expired code offers **Create new link**.
4. Review **Paired devices**. Each row shows the display name, short device id,
   fingerprint, added and last-seen times, and live connection count. **Edit** sets
   an alias of up to 64 characters; the enrolled label stays as secondary text,
   and clearing the alias restores it. **Revoke** ends access; the revoked row
   stays listed and can then be deleted permanently.
5. Open **Devices** and choose **Pair Harness**. Pick a harness card and a **Target** from the filterable Local/Remote list. Local shows **Hub machine** and the hub machine's Docker containers; Remote shows **BYO Network** for a manual command, hub SSH hosts from the hub machine's `~/.ssh/config`, hub SSH links, and manual SSH entry. Expand **Advanced** for **Connection mode**, **WebSocket URL**, and **Harness Configuration**. Relay is offered only when configured and effective; SSH targets default to Relay when usable and otherwise Forward. Direct appears only when the target can reach a hub listener. SSH reverse forward is offered for every SSH target (hub SSH hosts, hub links, and manual SSH), with a remote-port field defaulting to 8788, and its Forward choice stays visible while the host fields are blank. A Direct pairing shows detected hub addresses or manual host-and-port entry and the complete URL. Forward pairing creates or reuses one host link and its forwarding port without storing keys, waits for that forward to connect before issuing a code or starting an SSH install, returns an explicit error without creating either when it cannot, and derives `ws://127.0.0.1:<remotePort>/ws`.
6. The hub resolves the manifest from the verified registry and returns a one-time code, copy command, and `clara://adapter` link. The endpoint, code, and command stay in the collapsed **Pairing details** section. Install actions are always offered here; there is no separate setup switch. A browser-only or BYO Network user runs the command on the harness machine. For a harness card with a hub target, the panel starts a hub-server install job: Local runs on the hub machine, Docker against Docker on the hub machine, and SSH from the hub machine using the hub user's SSH config and agent. The install button reads **via SSH** for every SSH target, **in Docker** for a hub container, and **on the hub machine** for a local target. The log streams below the install button, the job can be cancelled, times out, and waits for an authenticated adapter link; failure shows the adapter state and log. The hub cancels running jobs on shutdown. The panel never supplies a manifest or shell command, and keys and passphrases stay outside Clara. Browser-only and desktop panels use the same path; Clara Desktop is not required.
7. The pairing card waits for the adapter, then reports **Connected**; the new adapter appears as a
   mini card under its host in **Devices**, showing **Offline** until its credential authenticates,
   then **IN**/**OUT** data transfer (requests in the tooltip). The card carries the harness logo,
   name · harness version, the connection chip (**local**, **relay**, or **forward**) beside the
   adapter version as `v0.0.0` (the full text in a tooltip), an ellipsis for settings, **Outdated**
   or **Update** when they apply, **Last seen** with a refresh icon that tests the harness and reports the result as a
   bottom-right toast that closes on click or after a few seconds, and a **Start**/**Stop** button. On the hub machine (the **Hub** device) the button calls `POST /v1/adapters/:kind/:action` (`start` or `stop`), which runs the existing `clara adapters <kind> start|stop` lifecycle on the hub host with the hub's config and data directories; a hub host without the `clara` command returns `503`. For an adapter on a reverse forward the button drives it through `/v1/ssh-links/:id/adapters/:harnessId/start|stop`, and **Start** brings the forward up first when it is down; any other remote adapter shows the button disabled with the `clara adapters start|stop <kind>` command in its tooltip. Cards have a fixed width and wrap. No status dot: offline shows
   **Offline**, an unreachable harness **Error**, a forgotten adapter **Forgotten**, and cards sort online, then error, then offline.
8. The ellipsis opens adapter details: identity, device and connection type, connected and added
   times, last seen, fingerprint, protocol, registry source, and **Warn when offline** with **Save**
   and **Forget**. A forgotten adapter sits in a trailing **Forgotten** group with the warning disabled and only **Delete**.
   Test, Update, Forget, offline alerts, and Delete call hub `/v1/harnesses/:id/*` routes.
9. **Devices** shows devices-online and adapters-online chips beside its title and a standalone full-width card for the hub machine and each host with an adapter, plus a **Forgotten** card when forgotten adapters remain. Each host card has a status dot (green online, orange error, red offline) before the hostname and connection type, then its reverse forward, then CPU, memory, and disk bars in a resource card no wider than two adapter cards, then its adapter mini cards. A host with no online adapter shows a red dot and no resource card; an online adapter without a sample shows an orange dot. The dot's tooltip names the state. The hub joins the local device whose hostname matches the snapshot's `agent.hostname` and gets a **Hub** badge; an SSH or Docker device never matches. A hub that runs alone gets its own device, shown online without resource bars. Forgotten adapters add no host. Every card stays expanded, adapter mini cards fill the row on phone widths, and devices sort online, then error, then offline. When an adapter on that host was paired over Forward, the card carries its shared reverse-forward section directly under the hostname: state, target and remote port, one toggle that reads **Start forward** or **Stop forward** for the next action, refresh, a collapsed **Logs** accordion, and **Remove forward…** in the **⋯** menu, all through `/v1/ssh-links*`; per-adapter Start/Stop sits on the adapter cards. Each host card ends with a **Runner** card the size of an adapter card: the device runner state (**Running**, **Idle**, **Shared** when another consumer such as the hub keeps it up, **Stopped**, **Offline**, **Unsupported**, or **Unavailable**), pid and lock owner, workspace and consumer counts, start time, refresh, and a Start/Stop button. It reads `/v1/harnesses/:id/runner` through the first online adapter when the view opens and every 60s while it is active, and sends Start/Stop to every online adapter on the device in turn, because each adapter publishes its own consumer. An offline device or an adapter without the runner route gets a disabled button with a hint. Runner Start and Stop are off on the hub machine, where the hub and local adapters share one child; its button names `clara runners start|stop` instead. The card's **⋯** button opens the details modal for every runner: process, engine URL and how the machine reached it, lock, workspaces with **Stop workspace**, consumers, that machine's engine registrations, and logs, plus hub control and managers on the hub machine. Details load when the modal opens and logs when their section expands; both stay cached for five minutes in the page, show their age, and reload with a refresh button. An adapter without `/runner/details` shows its basic status and an update note.

## Core business rules

1. **Device identity is logical, not hardware-bound.** The panel shows one row
   per stored device and one row per live connection. Multiple tabs share one
   device but appear as separate connections; a device with more than one live
   connection gets a warning badge.
2. **Pairing codes are one-time.** A browser uses a `clara1_` code from **Pair
   Client** or `clara clients pair`; an adapter uses a `clara-harness1_` code that
   only installs an adapter. The code is returned only by the authenticated
   request that creates it, expires, and cannot enroll twice.
3. **Adapters enroll like clients.** Adapter pairing uses the same fingerprint,
   expiry, E2EE handshake, replay guard, and revocation model. The credential is
   encrypted at rest and never returned; the table shows its fingerprint.
   Forgetting or deleting an adapter ends its live connection on the next action.
4. **Adapters are peers.** There is no hub-wide default. The Harness tile
   reports the online count, and context-free requests must name a harness. An
   intentionally offline adapter counts as expected, not unhealthy.
5. **Forget and Delete differ.** **Forget** revokes the connection, ends the live session, and keeps
   the adapter identity and Clara thread metadata, so the row can be paired again. **Delete** removes
   a forgotten record permanently.
6. **The hub owns installs.** Both browser and desktop panels use the same
   hub-server install path through `/v1/install*` routes. The hub resolves the manifest
   from the verified registry and never accepts a manifest, command, or key from the
   panel. Local installs run on the hub machine, Docker installs use Docker on the hub
   machine, and SSH installs run from the hub machine with its SSH config and agent;
   the copy-code path remains for BYO targets. The panel calls hub APIs for install
   jobs, harness controls, SSH links, host adapter lifecycle, and host controls such as the hub
   runner; it never spawns host commands. Hub-machine adapter Start/Stop runs
   `clara adapters <kind> start|stop` on the hub host through the allowlisted host-action service
   rather than inside the hub process; remote adapters without a reverse forward still start on
   their own machine.
7. **Threads are read-only.** The view fans out to every paired harness for its
   newest threads, including automation rows it tags **automation**. It filters
   by search, harness, running, and archived, and adds no event stream or write.

## Edge cases

- **A code is cancelled or expires** — it cannot enroll a device. Create a new
  code; a cancelled token is removed and an expired one is pruned later.
- **The adapter is paired but offline** — its adapter card replaces the
  data transfer bars with **Offline**, no probe runs, and
  harness-backed `/v1` calls return `harness_offline`.
- **Harness access is disabled** — the status says **Off**, no probe runs, and
  proxied requests fail with a disabled error while local and relay clients stay
  connected.
- **The adapter credential cannot be opened** — the connection stays listed but
  cannot authenticate. Re-pair the adapter; the rest of the hub keeps running.
- **An adapter is connected** — its mini card under **Devices** shows its harness name,
  versions, and traffic counters, or **Error** when its harness is unreachable.
- **Host resources are stale or missing** — a probe keeps the last sample for up to thirty seconds.
  A host with no online adapter shows a red status dot; an adapter without a sample shows an orange one.
- **An install job fails, times out, or the hub shuts down** — the panel shows the
  install log, adapter state, and error; a job can be cancelled, and hub
  shutdown cancels running jobs instead of leaving them orphaned.
- **A runner cannot be read or the engine is down** — the details modal reports the
  error or the unreachable engine and keeps the last report it loaded.
- **A host action cannot run** — host service, interface, runner, and hub adapter routes return
  `503 host_command_unavailable` with CLI guidance, or `503 host_actions_unavailable` when the
  host-action service is absent; the panel shows the error instead of spawning a process.
- **A remote adapter has no reverse forward** — its card keeps Start/Stop disabled with the
  `clara adapters start|stop <kind>` command to run on that machine.
- **A thread is archived or capped** — archived rows stay hidden until **Show
  archived**; a harness above the per-harness cap marks the view **capped**.

## Out of scope

- Non-superadmin users or per-device panel permissions
- Kicking a live client without revoking its device
- Per-client harness selection in the panel header
- Steering, cancelling, or archiving a thread from **Threads**

## Known gaps

- Harness online counts come from live adapter connections and can briefly lag a
  restart or a credential change.
- The Threads view reads up to 200 rows per harness, capped at 500, and does
  not paginate; active threads missing from that page are looked up by id.

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Browser pairing and devices: `POST /v1/devices/pairings` with optional `{ "localOnly": true }` creates a one-time browser link, code, and fingerprint; `DELETE /v1/devices/pairings/:id` cancels an unused code. `GET /v1/clients` returns the focused live snapshot; `GET /v1/devices` lists paired browser devices. `PATCH /v1/devices/:id` sets `{ "alias": "..." }` or `null` (trimmed, max 64 characters); `DELETE /v1/devices/:id` revokes and disconnects sessions and clears push routes; `POST /v1/devices/:id/purge` deletes a revoked record; `POST /v1/devices/revoke-all` revokes every device. CLI equivalents are `clara clients pair`, `clara devices list|alias|revoke|purge`, and `clara devices revoke --all`; all mutations require a running hub.
- Harness pairing: `POST /v1/harness/pairings` creates the one-time adapter offer (code, transport, manifest, command, `clara://adapter` link, and resolved registry metadata) and `DELETE /v1/harness/pairings/:id` cancels an unused code. `clara adapters pair <kind>` and `clara adapters install <kind>` use the same hub API. Harness controls act on one adapter through hub routes: `POST /v1/harnesses/:id/test`, `/update`, `/offline-alerts` (`{ enabled }`), and `/forget`, plus `DELETE /v1/harnesses/:id` for a forgotten record; `/test` backs the **Last seen** refresh icon, mutation responses carry `{ harnesses, harness }`, and unknown ids return `404 harness_not_found`.
- Adapter lifecycle: on the hub machine, an adapter mini card's Start/Stop calls `POST /v1/adapters/:kind/:action` with action `start` or `stop`; the hub host action runs `clara adapters <kind> start|stop` on the hub host with the hub's config and data directories. A hub host without the `clara` command returns `503 host_command_unavailable` (or `503 host_actions_unavailable` when the host-action service is absent). Adapters on a reverse forward keep `/v1/ssh-links/:id/adapters/:harnessId/start|stop`, and remote adapters without a forward have no hub route. Lifecycle stays outside the hub process.
- Retired routes: the former `/panel/api/v1/*` handlers for devices, pairing, harnesses, install, SSH links, orchestration, features, agent, monitoring, sync, config, relay/Cloudflare, push, history, and threads all return `404`, as does `/v1/hub-panel`; public `/panel` paths also return `404`. Every panel view calls hub `/v1` APIs directly through `@clara/api-client`.
- Install entry: `GET /v1/install` returns registry manifests and install info; pass `?refresh=true|false` to force or skip a fresh read (another value returns `400 invalid_query`), with `registryId` selecting one source. There is no install enablement switch. `GET /v1/install/targets` lists the hub machine's SSH hosts and Docker containers. `POST /v1/install/jobs` starts a server-side install job with the validated kind, target, and pairing options; `GET /v1/install/jobs/:id` polls status and logs and `DELETE /v1/install/jobs/:id` cancels and returns `{ ok: true }`. The hub resolves the manifest from the verified registry and rejects panel-supplied manifests, commands, paths, or keys; a failed job start cancels the pairing code. Jobs stream logs, time out, and are cancelled on hub shutdown. Local origins run on the hub machine, Docker targets use Docker there, and SSH targets use the hub user's SSH config and agent with `StrictHostKeyChecking=accept-new` and batch auth; SSH links derive `ws://127.0.0.1:<remotePort>/ws`. Dev/local registry sources over HTTP on loopback or a private/local network are supported. Sources and the read-only catalog are in [store.md](store.md). Errors include `invalid_kind`, `invalid_method`, `invalid_pairing_code`, `invalid_ssh_target`, `invalid_container`, `invalid_opencode_url`, `invalid_field`, and `install_unavailable`.
- Hub runner: `GET /v1/runners?workspace=` reads the report; `POST /v1/runners/start|stop|restart` with optional `{ workspace }` controls the hub consumer; `GET /v1/runners/logs?tail=` returns a bounded log tail. The runner modal on the hub machine reads the report and logs and stops single workspaces through these routes. Other devices use `GET /v1/harnesses/:id/runner/details`, `GET /v1/harnesses/:id/runner/logs?tail=`, and `POST /v1/harnesses/:id/runner/workspaces/stop`.
- Threads: `GET /v1/threads/monitor` accepts `harnessID`, `running`,
  `archived`, `q`, and `limit` (1–500), returning one status per paired harness
  and thread rows; `clara threads` prints the same read-only snapshot.
- QR rendering uses `qrcode.react` at the lowest error-correction level; the
  dialog reads the same five-second status snapshot as the rest of the panel.
- Related: [index.md](index.md), [controls.md](controls.md), [store.md](store.md),
  [network.md](network.md), [connection.md](../connection.md), and [harness-adapters.md](../harness-adapters.md)

</details>
