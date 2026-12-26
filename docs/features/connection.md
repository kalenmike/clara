# Connection

## Summary

Connects a browser, installed PWA, or desktop client to one Clara hub over an
end-to-end encrypted WebSocket, through the hub's local listener or the
Cloudflare relay. Each device enrolls its own revocable key from a one-time
pairing link, so there is no shared browser credential and the harness password
never reaches the browser.

## User flow

1. On the hub, sign in to the panel and choose **Clients → Pair Client**, or run
   `clara clients pair` on the hub machine. Choose **Relay** or **Local** (or pass
   `--no-relay`) and create the link: the dialog or terminal shows a QR, **Open
   Link**, the expiry, and **Copy code** / **Copy link**, and reads **Waiting to
   connect** until a device enrolls.
2. Open Clara on the device. The connect screen offers **Scan QR code** and a
   paste field; a pairing link opened directly is consumed from its URL
   fragment behind a branded splash.
3. Clara validates the payload and expiry, checks that this browser can store a
   non-extractable key, and opens the socket with the one-time enrollment token
   plus, for a relay code, its enrollment grant.
4. The hub consumes the token, stores the device key encrypted, and returns the
   device id, fingerprint, and first device grant. Clara keeps the key in
   IndexedDB, reconnects with the device id, and probes `/v1/info` through the
   tunnel.
5. Compare the fingerprint Clara shows with the one in the panel's
   paired-devices table before trusting the enrollment.
6. On success Clara opens the last Space, or the first the hub returns. With
   no paired adapter, or every adapter offline, the app stays connected instead
   of failing the connect screen; an affected open Space surfaces its offline
   adapters through an error toast, and the hub panel owns the repair actions.
7. **Settings → Reconnect** re-proves the current transport without forgetting
   the device. **Settings → Disconnect** forgets it in this browser and returns
   to the connect screen.
8. Revoke a device in the panel, or run `clara devices revoke <id>`; `clara devices revoke --all` revokes every device and clears push subscriptions. `clara devices purge <id>` deletes a revoked record.

## Core business rules

1. Pairing is the only way to obtain a device credential. The desktop app can use a code it receives while creating the hub account on the same computer ([first-run setup](desktop-setup.md)); every other client is given one. The link carries
   `{ v, wsUrl, room, enrollId, enrollToken, grant?, fingerprint, expiresAt }`
   in the URL fragment, so the Pages origin and Cloudflare never see it. The
   token and its grant expire after ten minutes and enroll exactly one device; a
   retry with the same device id is idempotent, and a second device reusing the
   token is rejected.
2. The browser generates the device key and stores it as a non-extractable
   `CryptoKey` in IndexedDB; the hub stores the same key encrypted with
   `secrets.key`. The fingerprint is a truncated SHA-256 of that key. There is
   no shared browser key, and the transport never carries the harness password:
   the adapter adds harness authentication. The hub authenticates the device key
   itself on every transport; a relay grant or role is only defense in depth.
3. Clara talks to one hub at a time. Connecting again replaces the client,
   clears cached queries when the target changes, and restarts the stream.
   `VITE_CLARA_WS_URL` retargets relay-room payloads only; a `local` pairing
   keeps the endpoint from its own payload.
4. Health is measured from traffic, not from the socket being open. The hub sends
   a heartbeat every 15 seconds and 45 seconds of silence is treated as dead, so
   the transport aborts the half-open socket and reconnects with backoff. The
   connect screen holds its splash until the boot attempt settles, but a
   12-second watchdog reveals the form. The web transport also queues requests
   above a small in-flight cap, so query bursts wait instead of hitting the
   hub's 64-request ceiling.
5. Each device is revocable on its own. A revoked device is rejected on its
   next handshake or action, its live connections end, and its push subscriptions
   are removed. The hub binds each E2EE connection to the transport that
   opened it and applies one per-device limit across local and relay, so a
   guessed `sid` or a reconnect cannot reset another connection's budget.
6. Pairing and device mutations require a running hub. Browser pairing codes, aliases, revocation, and purge use the hub `/v1` API with no direct SQLite fallback; `clara clients pair` and `clara devices list|alias|revoke|purge` refuse when the hub is not running.

## Adapter pairing

Harness adapters use the same one-time code, fingerprint, expiry, E2EE handshake,
and revocation model, but a `clara-harness1_…` code installs an adapter and
cannot enroll a browser. See [harness adapters](harness-adapters.md) for install
paths, transport choices, and adapter failure modes.

## Edge cases

- **Expired or used code** — Clara rejects it before connecting or the hub
  refuses enrollment; create a fresh code in the panel.
- **Adapter code pasted** — the connect screen names it and points at
  **Clients → Pair Client** or `clara clients pair`; adapter codes only install
  an adapter.
- **Fingerprint mismatch** — the enrollment reports it; request a fresh code.
- **Hub unreachable** — a relay `401` means the grant is wrong, expired, or
  rotated, so retrying is pointless; a `1013` close means the room has no hub.
- **Local-only code on HTTPS** — the transport reports local-only instead of a
  bare socket close; create a relay code for that device.
- **Device revoked** — the hub sends `revoked_device`, the client disconnects,
  and the panel shows the device as revoked until its record is deleted.
- **Stored device cannot connect** — Clara falls back to the pair form; revoke
  the stale entry in the panel.
- **Device store cannot be opened** — an older browser engine can refuse a
  database that a newer one upgraded. The connect screen says so above the pair
  form. Pairing again fails too, because it writes to the same database; run a
  build with the newer engine. The stored pairing is left untouched.
- **Harness offline** — when the open Space has a linked location on an
  offline adapter that still warns, the app shows one standard **Harness unavailable**
  error toast. It names the device when every paired adapter on it is offline, names the
  adapter when it is the only offline one on an online device, or counts several offline
  adapters on that device; an older hub without a device ID falls back to the adapter
  label. **Open panel** opens **Devices** in the hub panel. The toast uses the normal
  dismissal and does not repeat the same diagnosis in that app session; the sidebar
  warning dot remains.
- **Camera unavailable** — a denied, missing, or busy camera is named with retry
  and paste; `http://` hides scanning, and a non-Clara QR never connects.
- **Throttled by the relay or hub** — a `4008` or `4009` relay close is
  throttling, not a lost socket: wait five seconds, halve the send rate, and
  recover after 45 stable seconds. A hub per-identity limit ends the thread with
  `not_allowed`; the next connect keeps the same budget.

## Out of scope

- Per-device relay targets; every device uses the hub's configured relay
- Multiple saved hub profiles, or switching hubs without disconnecting
- OAuth or provider credential management
- A public HTTP proxy shipped with Clara
- Scanning a QR from a screenshot, camera torch or switching, or barcode formats
  other than QR
- Panel approval of new devices

## Known gaps

- A stolen but unused pairing link can enroll one device until it expires or is
  used. The panel shows the new device and can revoke it.
- A relay device grant lasts thirty days and is refreshed on each connect, so a
  device offline longer than that must pair again.
- The device id and grant id are visible to the relay, which can correlate a
  device's connections.
- A copied browser profile may still use a non-extractable key; there is no
  passkey binding.

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Route `/connect`; client `apps/web/src/lib/client.ts` (WebSocket only) and `apps/web/src/lib/transport/relay.ts` (relay plus local listener).
- Hub API: `POST /v1/devices/pairings` with optional `{ "localOnly": true }` creates a link, code, and fingerprint; `DELETE /v1/devices/pairings/:id` cancels one; `GET /v1/clients` returns the focused live client snapshot and `GET /v1/devices` the paired devices; `PATCH /v1/devices/:id` sets or clears an alias; `DELETE /v1/devices/:id` revokes a device and clears its push routes; `POST /v1/devices/:id/purge` deletes a revoked record; `POST /v1/devices/revoke-all` revokes every device. Codes are returned only by the authenticated creation request, never in the snapshot. The panels and CLI use these routes through the hub API; the retired `/panel/api/v1/*` routes return `404`.
- CLI: `clara clients pair [--no-relay] [--no-qr] [--cancel <pairing-id>] [--json]` creates or cancels a browser pairing code; `clara devices list [--json]`, `clara devices alias <id> [<name> | --clear]`, `clara devices revoke <id>`, `clara devices revoke --all`, and `clara devices purge <id>` manage paired browser devices. Pairing and device mutations require a running hub.
- Pairing URL: `<webUrl>/#pair=<base64url(JSON)>`; payload `{ v, wsUrl, room, enrollId, enrollToken, grant?, fingerprint, expiresAt }`. `grant` is required for a relay payload and absent for a local one.
- Probe: `GET /v1/info` over the WebSocket transport, 8s on connect and 5s on reconnect; `/v1/harness/info` loads separately for the harness banner.
- Boot gate: `ConnectionProvider` exposes `booting` and `bootSource`; the page shows a splash until boot settles, with a 12s watchdog.
- Storage: IndexedDB `clara-devices` / `device` holds the non-extractable key; `localStorage` holds non-secret metadata only.
- Hub data: `devices` and `device_keys` (encrypted with `secrets.key`), `pairing_tokens` for unused codes, and per-device entries in `subscriptions.json`; `clara clients status` reads `GET /v1/clients` through the resolved hub API client and reports `hub_down`, `unreachable`, or `unsupported` when live state is unavailable.
- Related: [harness adapters](harness-adapters.md), [hub service](hub-service.md), [panel](panel/index.md), [architecture overview](../architecture/overview.md), [relay](../architecture/relay.md), [E2EE](../architecture/e2ee.md)

</details>
