---
title: Panel access
description: Clients, devices, harness adapters, and enrollment.
sidebar_position: 3
---

# Panel access

## Summary

The **Clients** and **Hosts** views own identity and access in the panel. They show live
end-to-end encrypted browser connections and the devices that own them, the adapters enrolled with
their own credentials, and the one-time codes that enroll either. Every paired harness is a peer,
so the panel lists and probes them without picking a default. Revoking a device, deleting or
forgetting a harness, and editing a label all take effect from this surface.

## User flow

1. Open **Clients** to review live browser connections and paired devices. The table
   shows transport, thread, device, fingerprint, connected, last seen, idle
   time, and traffic counters. A one-time pairing thread carries **Pairing** and
   is excluded from the active count; adapter connections stay under **Hosts**.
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
5. Open **Hosts** and choose **Pair Harness**. Pick a harness card and a **Target** from the filterable Local/Remote list: This machine or a Docker container when Clara Desktop can install, BYO Network for a manual command, a Desktop or hub SSH host, or manual SSH entry. Expand **Advanced** for **Connection mode**, **WebSocket URL**, and **Harness Configuration**. Connection mode always offers Relay, adds Direct only when the target can reach a hub listener, and adds SSH reverse forward for every SSH target: device SSH hosts, hub links, and manual SSH, whose Forward choice stays visible while the host fields are blank. A Direct pairing shows detected hub addresses or manual host-and-port entry and the complete URL. Forward pairing creates or reuses one host link and its forwarding port without storing keys.
6. The hub returns a one-time code, registry manifest, copy command, and
   `clara://adapter` link. The endpoint, code, and command stay in the collapsed
   **Pairing details** section. Install actions are always offered here; there is
   no separate setup switch. A browser-only user runs the command on the
   harness machine. Clara Desktop starts the install automatically on **This
   computer**, an **SSH host**, or a local **Docker container**, streams the log
   below the install button, and can cancel; the hub host never receives SSH
   keys, Docker access, or a route to the harness machine.
7. The pairing card waits for the adapter, then reports **Connected**; the new adapter appears in
   **Harness Adapters** showing **Offline** until its credential authenticates, then traffic in
   **Requests** and **Data transfer**. Its two rows share the harness logo; the first carries name ·
   version, **Connection** (**local**, **relay**, or **forward**), last seen, requests, **IN**/**OUT** transfer, and a
   settings icon, the second the adapter version as `v0.0.0`, **Update** for a newer release, and a
   refresh icon. No status dot: offline shows **Offline**, an unreachable harness **Error**, a
   forgotten adapter **Forgotten**, and rows sort online, then error, then offline, then forgotten.
8. The settings icon opens adapter details: identity, device and connection type, connected and added
   times, last seen, fingerprint, protocol, registry source, and **Warn when offline** with **Save**
   and **Forget**. A forgotten adapter sits at the bottom with the warning disabled and only **Delete**.
9. **Hosts** shows one card per adapter host with hostname, connection type, CPU, memory, and disk bars, and the adapter logos on it. A host with no online adapter reads **Offline**; an online adapter without a sample reads **Error**. Forgotten adapters add no card. Every card stays expanded, and Hosts sort online, then error, then offline. When an adapter on that host was paired over Forward, the Host card carries its shared reverse-forward section with **Start forward** and **Stop forward**, target and remote port, state, logs, and per-adapter controls.

## Core business rules

1. **Device identity is logical, not hardware-bound.** The panel shows one row
   per stored device and one row per live connection. Multiple tabs share one
   device but appear as separate connections; a device with more than one live
   connection gets a warning badge.
2. **Pairing codes are one-time.** A browser uses a `clara1_` code from **Pair
   Client** or `clara pair`; an adapter uses a `clara-harness1_` code that only
   installs an adapter. The code is returned only by the authenticated request
   that creates it, expires, and cannot enroll twice.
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
6. **The hub issues installs, it does not run them.** The served panel returns
   the code, manifest, command, and link; only the bundled desktop panel can run
   an install through the app's loopback adapter host.
7. **Threads are read-only.** The view fans out to every paired harness for its
   newest threads, including automation rows it tags **automation**. It filters
   by search, harness, running, and archived, and adds no event stream or write.

## Edge cases

- **A code is cancelled or expires** — it cannot enroll a device. Create a new
  code; a cancelled token is removed and an expired one is pruned later.
- **The adapter is paired but offline** — **Harness Adapters** replaces the
  **Requests** and **Data transfer** columns with **Offline**, no probe runs, and
  harness-backed `/v1` calls return `harness_offline`.
- **Harness access is disabled** — the status says **Off**, no probe runs, and
  proxied requests fail with a disabled error while local and relay clients stay
  connected.
- **The adapter credential cannot be opened** — the connection stays listed but
  cannot authenticate. Re-pair the adapter; the rest of the hub keeps running.
- **An adapter is connected** — its two-row entry under **Harness Adapters** shows its harness name,
  version, fingerprint, and traffic counters, or **Error** when its harness is unreachable.
- **Host resources are stale or missing** — a probe keeps the last sample for up to thirty seconds.
  A host with no online adapter reads **Offline**; an adapter without a sample reads **Error**.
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

- Browser pairing: `POST /panel/api/v1/devices/pairings` with
  `{ "localOnly": true }`; `DELETE .../devices/pairings/:id` cancels an unused
  code. Devices: `DELETE /panel/api/v1/devices/:id` revokes; `PATCH` sets
  `{ "alias": "..." }` or `null`; `POST .../purge` deletes a revoked record.
- Harness pairing: `POST /panel/api/v1/harnesses/pairings` creates a code and
  `DELETE .../pairings/:id` cancels it. `POST /panel/api/v1/harnesses/:id/test`,
  `/update`, and `/forget` act on one adapter; `/test` backs the **Last seen**
  refresh icon. `DELETE /panel/api/v1/harnesses/:id` deletes a forgotten record.
- Install entry: `GET /panel/api/v1/install` returns registry manifests; pass
  `?refresh=true` or `registryId` to bypass the cache or resolve one source. A
  `POST` returns the offer without running it; there is no install enablement
  switch. Sources and the read-only catalog are in [store.md](store.md).
- Threads: `GET /panel/api/v1/threads` accepts `harnessID`, `running`,
  `archived`, `q`, and `limit` (1–500) and returns one status per paired harness.
- QR rendering uses `qrcode.react` at the lowest error-correction level; the
  dialog reads the same five-second status snapshot as the rest of the panel.
- Related: [index.md](index.md), [controls.md](controls.md), [store.md](store.md),
  [network.md](network.md), [connection.md](../connection.md), and [harness-adapters.md](../harness-adapters.md)

</details>
