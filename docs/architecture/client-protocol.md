# Clara client protocol

This is the normative, language-independent description of what a Clara client
must do to pair with a hub, open an end-to-end encrypted connection, and use the
hub API. It is the client-side companion to [E2EE](e2ee.md) and the
[harness protocol](harness-protocol.md). A browser, PWA, native app, or TUI
written in any language can implement this document without reading the
TypeScript SDK.

The reference implementation lives in `packages/client/sdk`, the wire types in
`packages/contracts/shared-types`, and the crypto in `packages/crypto`. Where
this document and those packages disagree, treat the packages as authoritative
and fix this document.

Read [E2EE](e2ee.md) for the threat model, key storage rules, revocation, and
the reasoning behind the v4 handshake. This document does not repeat that
material; it fills in the exact byte-level contract a new client needs.

## Pairing

A pairing link or code carries a **one-time enrollment capability**, never a
long-lived key. The hub consumes it after one device enrolls.

### Code format

```text
clara1_<base64url(UTF-8 JSON payload)>
```

- `clara1_` is `PAIRING_CODE_PREFIX`. It is not part of the encoded payload.
- The payload is UTF-8 JSON.
- Encoding is base64url **without padding**: `+` → `-`, `/` → `_`, and no `=`.
  Every binary field in this protocol uses the same alphabet.
- A decoder should strip a leading `clara1_` if present and reject an empty or
  non-base64url remainder.

### Payload fields

| Field         | Type   | Required | Meaning                                                                  |
| ------------- | ------ | -------- | ------------------------------------------------------------------------ |
| `v`           | number | yes      | Protocol version. Must equal `PROTOCOL_VERSION` (currently `5`).         |
| `wsUrl`       | string | yes      | `ws://` or `wss://` endpoint, including `/room/<room>` for a relay.      |
| `room`        | string | yes      | Relay room, or the literal `local` for a hub without a relay.            |
| `enrollId`    | string | yes      | Public enrollment id; also the id inside the one-time grant.             |
| `enrollToken` | string | yes      | Base64url 32-byte one-time key used as the enrollment connection key.    |
| `grant`       | string | relay    | One-time relay grant presented as `clara.auth.<grant>`. Omitted locally. |
| `fingerprint` | string | yes      | Short, human-comparable fingerprint of the enrollment token.             |
| `expiresAt`   | number | yes      | Unix milliseconds when the enrollment token expires.                     |

Validation rules from `validatePairing`:

- `v` must be exactly `4`.
- `wsUrl` must start with `ws://` or `wss://`.
- `room`, `enrollId`, `enrollToken`, and `fingerprint` must be non-empty.
- `expiresAt` must be a positive safe integer.
- `room !== "local"` requires a non-empty `grant`.
- Unknown fields are not required to be rejected, but a client must not invent
  meaning for them.

The token and grant are opaque strings on the wire. Do not parse the grant;
the relay owns its format ([Relay](relay.md#grant-format-and-lifetime)).

### Link form

The same payload travels in a URL fragment so a browser or camera scan can open
the app directly:

```text
https://clara.example/#pair=<base64url payload>
```

- Read the fragment with a normal query-string parser after removing `#`.
- The `pair` value is the encoded payload; a leading `clara1_` is optional and
  must be accepted.
- The canonical writer (`buildPairingUrl`) emits the value **without** the
  prefix.
- Never put a pairing code in the query string or path. The fragment is not sent
  to the server, so the enrollment capability stays out of logs.

A client must also accept a raw `clara1_...` code pasted from a terminal.

### Relay and local pairings

| Mode  | `room`  | `wsUrl`                          | `grant` | Transport auth                   |
| ----- | ------- | -------------------------------- | ------- | -------------------------------- |
| Relay | room id | `wss://<relay-host>/room/<room>` | yes     | `clara.auth.<grant>` subprotocol |
| Local | `local` | `ws://<hub-host>:<port>/ws`      | no      | none; the hub listener is local  |

A local pairing uses the hub's own loopback/LAN listener. It skips the relay
but uses the same v4 connection crypto. A relay pairing requires the grant because
the Worker verifies it before the WebSocket upgrade.

### One-time token and expiry

- The pairing token is valid for 10 minutes (`PAIRING_TOKEN_TTL_MS = 600000`)
  and is consumed by exactly one device.
- A relay pairing also carries a 10-minute enrollment grant scoped to
  `enrollId`. The one-time token is consumed only after enrollment succeeds;
  until then the grant is a bearer credential valid for its enrollment window,
  so an enrollment attempt can be retried.
- `expiresAt` is Unix **milliseconds**. A client should refuse a code whose
  `expiresAt` has passed before opening a socket.
- A consumed or expired token fails with `enrollment_used` or
  `enrollment_expired`; re-pairing requires a new code.
- `fingerprint` is a truncated SHA-256 of the token (8 bytes, base64url). It lets
  a person compare the code on the hub with the device being enrolled; it is not
  a secret and not an authentication factor.

## Transport

### Relay

Open `wsUrl` (which already ends in `/room/<room>`) with these
`Sec-WebSocket-Protocol` values, in order:

```text
clara.v1
clara.role.client
clara.auth.<grant>
```

- `clara.v1` is `RELAY_SUBPROTOCOL`.
- `clara.role.client` selects the client role (`RELAY_ROLE_PREFIX` + `client`).
- `clara.auth.<grant>` presents the one-time enrollment or device grant.
- The Worker verifies the grant's HMAC, room, role, lifetime, and id before the
  upgrade. An expired or unknown grant answers HTTP `401`; retrying cannot help.
- Do not send an `Authorization` header; browsers cannot set one on a WebSocket
  and the relay reads the subprotocols instead.

If a deployment supplies a relay base URL without `/room/<room>`, append the
room. If `room` is `local`, never rewrite the URL to a relay; use the pairing
payload's own endpoint.

### Local

Open `wsUrl` (`ws://<host>:<port>/ws`). The local listener does not require
subprotocols, so a bare upgrade works. The reference client still offers
`clara.v1` and `clara.role.client` for symmetry and never sends a
`clara.auth.*` value locally, because a local pairing has no grant. The local
socket is still metered by the hub, so pace it as described below.

### The relay route envelope is not client-sent

The relay wraps each client frame in route envelope v3 before forwarding it to
the hub:

```json
{ "t": "route", "v": 5, "p": "<peer>", "i": "<grant id>", "b": true, "m": "…" }
```

A client never sends this frame. It is internal to the Worker and Durable
Object. The `v` inside the route envelope is the E2EE `PROTOCOL_VERSION`; the
envelope version itself is `3` and is advertised as
`x-clara-relay-version: 3` on the upgrade response. Because the Worker stamps
its own build's protocol version, a Worker deployed before a `PROTOCOL_VERSION`
bump is incompatible with the hub even when the envelope version still matches.
Clients send hello and sealed frames; the hub may also send plaintext error
frames. All are described below and behave the same on both transports.

## Frames

Every frame is one JSON text message. A client must ignore frames whose `sid`
does not match its own connection before replay checking or decryption.

### Client hello (v4)

Sent once, immediately after the socket opens. The frame keeps the v4 name from
the key schedule; `v` is `PROTOCOL_VERSION` (currently `5`).

| Field       | Type   | Required     | Notes                                                    |
| ----------- | ------ | ------------ | -------------------------------------------------------- |
| `t`         | string | yes          | `"hello"`.                                               |
| `v`         | number | yes          | `PROTOCOL_VERSION` (currently `5`).                      |
| `sid`       | string | yes          | Fresh random 128-bit connection id, base64url.           |
| `nonce`     | string | yes          | Fresh random client nonce.                               |
| `role`      | string | yes          | `"client"`.                                              |
| `eph`       | string | yes          | Base64url uncompressed P-256 public point (65 bytes).    |
| `deviceId`  | string | device       | Stable logical device id, generated during enrollment.   |
| `enrollId`  | string | enrollment   | Public enrollment id from the pairing payload.           |
| `adapter`   | `true` | adapter only | Marks a harness adapter connection instead of a browser. |
| `adapterId` | string | adapter only | Long-lived adapter credential id.                        |

- `sid` and `nonce` are 1–128 characters and must not contain `|`, because the
  transcript uses `|` as its delimiter.
- `eph` is the raw uncompressed point, not a DER/SPKI blob: 65 bytes whose first
  byte is `0x04`. Every connection generates a fresh P-256 key pair; the private
  key is memory-only.
- A browser sends exactly one of `deviceId` (reconnect) or `enrollId`
  (enrollment), never both and never with `adapter`.
- An adapter sends `adapter: true` with `adapterId`, and may also send
  `enrollId` while it is enrolling. See
  [harness-protocol.md](harness-protocol.md#transport-and-handshake).

### Hub hello (v4)

The hub answers with the same `sid` and its own fresh nonce and ephemeral point.
The frame keeps the v4 name from the key schedule; `v` is `PROTOCOL_VERSION`
(currently `5`).

| Field   | Type   | Required | Notes                                                  |
| ------- | ------ | -------- | ------------------------------------------------------ |
| `t`     | string | yes      | `"hello"`.                                             |
| `v`     | number | yes      | `PROTOCOL_VERSION` (currently `5`).                    |
| `sid`   | string | yes      | Must equal the client's `sid`.                         |
| `nonce` | string | yes      | Fresh hub nonce.                                       |
| `role`  | string | yes      | `"agent"`. The hub keeps the historical `agent` name.  |
| `eph`   | string | yes      | Base64url uncompressed P-256 point (65 bytes).         |
| `mac`   | string | yes      | Base64url HMAC-SHA-256 over the transcript (32 bytes). |

**The client must verify `mac` before sending or accepting any sealed frame.**
A failed MAC means the peer does not hold the static key; close the socket
rather than falling back to a nonce-only or plaintext connection.

### Sealed frame

| Field | Type   | Required | Notes                                                          |
| ----- | ------ | -------- | -------------------------------------------------------------- |
| `t`   | string | yes      | `"sealed"`.                                                    |
| `v`   | number | yes      | `4`. This is the E2EE version, not the relay envelope version. |
| `sid` | string | yes      | The connection id.                                             |
| `seq` | number | yes      | Non-negative safe integer, strictly increasing.                |
| `iv`  | string | yes      | Base64url 12-byte AES-GCM nonce.                               |
| `ct`  | string | yes      | Base64url ciphertext including the 16-byte GCM tag.            |

- `seq` is independent per direction: the client's `c2s` sequence starts at `0`
  and increments by one for every sealed frame it sends; the hub's `s2c`
  sequence does the same. A duplicated, skipped, or replayed value is rejected
  **before** decryption.
- The plaintext is UTF-8 JSON containing one action or state object.
- The hub's first sealed frame is always `ready` (`s2c`, seq 0); during
  enrollment it carries no relay grant. The client replies with `ready.ack`
  (`c2s`, seq 0). A new device connection then sends `device.enroll` (`c2s`,
  seq 1), answered by `device.enrolled`, after which the hub retires the
  connection.
- Every sealed frame is decrypted only after its `sid` matches and its `seq` is
  accepted by the replay guard.

### Error frame

Plaintext, broadcast to the room, and not encrypted.

| Field     | Type   | Required | Notes                                             |
| --------- | ------ | -------- | ------------------------------------------------- |
| `t`       | string | yes      | `"error"`.                                        |
| `v`       | number | yes      | `4`.                                              |
| `sid`     | string | yes      | The affected connection. Filter on it.            |
| `code`    | string | yes      | One of the device error codes below.              |
| `message` | string | yes      | Human-readable detail. Never trusted for control. |

Because error frames are unauthenticated in the room, a client must treat them
as hints: filter by `sid`, and require a credential-dead code to repeat before
discarding a stored device.

## Key schedule

The full derivation is documented under
[E2EE forward secrecy](e2ee.md#forward-secrecy). The exact client contract:

```text
static       = the raw 32-byte device key, or the base64url-decoded enrollment token
ecdh         = ECDH(own ephemeral private, peer ephemeral public)          // 32 bytes
transcript   = UTF-8("clara/v4|" + sid + "|" + nonceC + "|" + nonceS +
                     "|" + ephC + "|" + ephS)
salt         = SHA-256(transcript || ecdh)
c2s          = HKDF-SHA-256(base = static, salt, info = "clara/v4/c2s", 32 bytes)
s2c          = HKDF-SHA-256(base = static, salt, info = "clara/v4/s2c", 32 bytes)
macKey       = HKDF-SHA-256(base = static, salt, info = "clara/v4/mac", 32 bytes)
helloMac     = HMAC-SHA-256(macKey, transcript)
```

- `HKDF-SHA-256` means HKDF-Extract with SHA-256 followed by HKDF-Expand with
  SHA-256.
- `info` labels are UTF-8, used exactly as written, with no length prefix.
- `||` is byte concatenation with no separator. The transcript itself is UTF-8
  bytes.
- `nonceC`, `nonceS`, `ephC`, and `ephS` are the exact strings sent on the wire.
  Both sides compute the same transcript from the client hello and hub hello.
- `c2s` and `s2c` are 32-byte AES-256-GCM keys. `macKey` is a 32-byte
  HMAC-SHA-256 key. The reference implementation lets a browser hold the static
  key as a non-extractable `CryptoKey`.

### Envelope encryption

For every sealed frame:

```text
aad = UTF-8("clara/v1|" + sid + "|" + direction + "|" + seq)
iv  = 12 random bytes
ct  = AES-256-GCM(key = c2s or s2c, iv, additionalData = aad, plaintext)
```

- `direction` is literally `c2s` or `s2c`.
- `seq` is the decimal sequence number in the frame (no zero padding).
- The AAD string always starts with `clara/v1`, even though the handshake key
  schedule is v4 and the frame `v` is `PROTOCOL_VERSION`. Do not derive it from
  `PROTOCOL_VERSION`.
- `iv` and `ct` are base64url on the wire.
- The reference client targets about **32 KiB** of plaintext per sealed frame,
  which stays comfortably under the relay's 128 KiB text-frame limit after
  base64 and JSON overhead. This is not a protocol cap: the hub accepts sealed
  plaintext up to 10 MiB, though each transport imposes its own smaller frame
  limit. The hub splits response bodies into `http.chunk` frames of at most
  32 KiB decoded, but a request has no chunk continuation, so keep a single
  `http.request` body within the relay frame limit when connecting through a
  relay.

### Verification order

1. Parse JSON; drop if it is not a recognized frame.
2. For an error frame: filter on `sid`, then handle the code.
3. For the hub hello: check `sid` and that a handshake is pending, then verify
   the MAC. Only then derive keys.
4. For a sealed frame: check `sid`, then the replay guard, then decrypt. A
   decryption failure closes the socket; do not keep the connection.
5. Discard the ephemeral private key once the connection keys exist. That discard
   is what gives v4 forward secrecy.

## Enrollment

The first connection uses the one-time token as the static key.

```text
client
  -> opens the relay socket with clara.auth.<enrollment grant>, or the local /ws
  -> sends hello { enrollId, eph, nonce, sid }
hub
  -> answers hello { eph, nonce, mac }
  -> sends sealed ready (s2c seq 0); no relay grant during enrollment
client
  -> verifies the MAC using enrollToken as the static key
  -> derives c2s/s2c
  -> sends sealed ready.ack (c2s seq 0)
  -> sends sealed device.enroll (c2s seq 1) { deviceId, key, label }
hub
  -> stores the device and its encrypted key
  -> marks the token used
  -> sends sealed device.enrolled { deviceId, fingerprint, label, relayGrant? }
  -> retires the enrollment connection
client
  -> stores the device key and device id
  -> reconnects with hello { deviceId } and clara.auth.<device grant>
```

### `device.enroll`

| Field      | Type   | Required | Meaning                                                          |
| ---------- | ------ | -------- | ---------------------------------------------------------------- |
| `type`     | string | yes      | `"device.enroll"`.                                               |
| `deviceId` | string | yes      | Client-generated random 128-bit id (base64url), stable on retry. |
| `key`      | string | yes      | Base64url raw 32-byte device key.                                |
| `label`    | string | no       | Human label shown in the hub panel.                              |

- Generate the device key with a cryptographically secure random source. It is
  exactly 32 bytes (43 base64url characters with no padding).
- Generate `deviceId` from 128 random bits (16 bytes, 22 base64url characters).
  It is a logical identity, not a hardware fingerprint, and the relay sees it.
- Generating the id on the client means a lost `device.enrolled` response can be
  retried with the same identity. The hub rejects a second device that reuses a
  consumed token.
- The reference client stores the key as a non-extractable `CryptoKey` in
  IndexedDB and never writes raw key bytes to `localStorage`. A non-browser
  client must use an equivalent protected store.

### `device.enrolled`

| Field         | Type   | Required | Meaning                                           |
| ------------- | ------ | -------- | ------------------------------------------------- |
| `type`        | string | yes      | `"device.enrolled"`.                              |
| `deviceId`    | string | yes      | The stored device id (normally the one sent).     |
| `fingerprint` | string | yes      | Device-key fingerprint for the panel.             |
| `label`       | string | yes      | Stored label.                                     |
| `relayGrant`  | object | relay    | First device grant: `{ grant, expiresAt }` in ms. |

After `device.enrolled` the hub closes the enrollment connection. The client
reconnects with `hello { deviceId }` and the new device grant, receives a sealed
`ready`, and sends `ready.ack`.

- The device grant lasts 30 days. The hub refreshes it on every accepted
  connect and returns it in the sealed `ready` action; persist the newest grant.
- A revoked device cannot complete a new handshake. See
  [E2EE revocation](e2ee.md#revocation).
- Adapter enrollment uses `adapter.enroll`/`adapter.enrolled` instead and is
  documented in [harness-protocol.md](harness-protocol.md#transport-and-handshake).

## HTTP mux

All hub API traffic rides the sealed channel as small JSON actions and states.
This is the transport under `@clara/api-client`; a client can implement the same
behavior with any HTTP client surface.

### Client to hub

| State/action   | Fields                                                 | Notes                                   |
| -------------- | ------------------------------------------------------ | --------------------------------------- |
| `http.request` | `id`, `method`, `path`, `search?`, `headers?`, `body?` | `body` is base64url; omit for GET/HEAD. |
| `http.abort`   | `id`                                                   | Cancels a live request.                 |

- `id` is client-generated and unique for the connection.
- `method` is one of `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS`.
- `path` is the absolute API path, normally starting `/v1/`. The reference
  client also permits `/api/`; other paths are rejected locally and never sent.
- `search` is the raw query string including the leading `?`, for example
  `?harnessID=abc`. Omit it when there is no query.
- `headers` is a flat string map. Header names are lower-case in the reference
  client.
- `body` is base64url bytes, not text.

### Hub to client

| State           | Fields                                  | Notes                                                          |
| --------------- | --------------------------------------- | -------------------------------------------------------------- |
| `http.response` | `id`, `status`, `statusText`, `headers` | Response head. May be followed by chunks.                      |
| `http.chunk`    | `id`, `data`                            | Base64url body bytes, at most 32 KiB decoded.                  |
| `http.end`      | `id`                                    | Body complete.                                                 |
| `http.error`    | `id`, `message`, `code?`                | Terminal failure; `code` may be `aborted` or `upstream_error`. |

Ordering:

1. Exactly one `http.response` or `http.error` settles the request head.
2. Zero or more `http.chunk` frames follow a response, in order.
3. `http.end` closes the body. `http.error` may replace a body mid-stream.
4. `204`, `205`, and `304` responses have no body and no chunks.
5. `http.abort` produces an `http.error` with `code: "aborted"` while the
   request is live.

Limits:

- The reference client keeps at most **20** requests in flight and queues the
  rest. The hub allows 64 live requests per connection and 10 MiB per request body.
- The hub splits response bytes into `http.chunk` frames of at most 32 KiB
  decoded. There is no chunk continuation for requests, so keep a single
  `http.request` body under the relay's 128 KiB frame limit when connecting
  through a relay. The hub's 10 MiB body allowance applies after the transport
  accepts the frame; it does not create a request-chunking protocol.
- A request that never receives a head should time out (the reference client
  uses 30 seconds) and send `http.abort`.
- The hub attaches harness authentication after routing; a client never holds a
  harness password and cannot proxy arbitrary harness hosts.

## Events

The event stream is an ordinary `http.request` over the mux:

```text
GET /v1/events?harnessID=<harness id>
accept: text/event-stream
```

Omitting `harnessID` opens the hub-wide stream of public events, such as
hub-originated `thread.deleted` with a public thread ID; it needs no online
harness and requires hub access to be enabled.

The response is `text/event-stream` and arrives as `http.response`, then
`http.chunk`, then `http.end`. Parse it as standard Server-Sent Events:

- Split on a blank line (`\n\n` or `\r\n\r\n`).
- Concatenate every `data:` line in the event with `\n`; ignore lines that start
  with `:` (comments/keepalives).
- `event:`, `id:`, and `retry:` fields may be ignored; Clara payloads are JSON
  in `data:`.
- Parse each payload as a Clara event. An unparsable event is skipped, not fatal.
- Keep **one stream per harness** plus at most one hub-wide public stream.
  Opening a second subscription duplicates events; resubscribe instead of
  stacking streams.
- After a reconnect, open a new stream and refresh cached lists. The relay keeps
  no backlog, so a gap is recovered by refetching, not by replay.
- Abort the stream by cancelling the request, which sends `http.abort` and
  closes the response body.

## Pacing, heartbeats, and errors

### Frame budgets

The relay and the hub enforce frame and byte budgets, so clients pace below
them. The reference client budgets:

| Transport | Client rate | Burst | Server budget (browser grant)                            |
| --------- | ----------- | ----- | -------------------------------------------------------- |
| Relay     | 25 frames/s | 10    | 60 frames/s and 512 KiB/s, 128 KiB max frame             |
| Local     | 60 frames/s | 30    | 120 frames/s and 2 MiB/s per identity, 2 MiB max message |

- Pacing covers every sealed frame, including `ready.ack`, pings, and aborts.
- A budget is per identity, so every tab paired as the same device draws on one
  bucket.
- A `4008`/`4009` close or a hub `rate_limited` error is throttling, not a lost
  socket: wait about 5 seconds, halve the send rate down to 5 frames/s, and
  climb back to the base rate after 45 seconds on one stable connection.
- A single frame over 128 KiB closes the relay socket with `4009`; the local
  listener caps a WebSocket message at 2 MiB. Neither is a chunking mechanism:
  send a smaller frame. The hub already splits response bodies; reduce a request
  body or move the payload out of one frame instead of raising the limit.
- The adapter applies the same rule with its own budgets: 600 frames/s and
  6 MiB/s with a 600-frame and 12 MiB burst locally, and 300 frames/s and
  3 MiB/s with a 300-frame and 6 MiB burst over a relay. Its `ping`, `pong`, and
  `ready.ack` frames use a control lane so a large response cannot delay the
  heartbeat.

### Heartbeat

- Send a sealed `ping { at }` every **15 seconds** while open.
- The hub answers with a sealed `pong { at }`.
- If no frame at all arrives from the hub for **45 seconds**, close and reconnect.
  The reference client closes with `4004`.
- `ping` may carry a `presence` snapshot (device class, visibility, idle time)
  used for notification routing. Presence is client policy; a client that does
  not implement it can send a bare ping.
- `ready.ack` carries the client `agent` descriptor:
  `{ type: "ready.ack", agent: { version, protocol: 4 } }`.

### Reconnect

- Reconnect on an abnormal close or a stalled heartbeat. Use jittered
  exponential backoff: start near 1 second, double the cap up to 15 seconds, and
  multiply by a random factor around `0.8–1.2`.
- Reset the backoff counter only after an authenticated `ready`. A relay that
  accepts and immediately closes must not cause a one-second flap loop.
- Every reconnect is a brand-new connection: fresh `sid`, nonce, and ephemeral key
  pair. Do not reuse connection keys.
- Authenticate relay upgrades separately: a reachable relay that refuses the
  upgrade means the grant expired or was revoked, so stop retrying and ask for
  a new pairing code.

### Close codes

| Code   | Source           | Meaning and action                                            |
| ------ | ---------------- | ------------------------------------------------------------- |
| `1000` | either           | Normal close.                                                 |
| `1012` | relay            | Hub restarted; re-handshake with backoff.                     |
| `1013` | relay            | Relay offline or no hub; retry when it returns.               |
| `4002` | relay            | Another socket took over this grant; the replaced one closes. |
| `4008` | relay or hub     | Frame/byte budget refused; throttle and retry.                |
| `4009` | relay or hub     | One sealed frame exceeded the cap; split the body.            |
| `401`  | relay (upgrade)  | Grant expired or unknown; stop retrying and pair again.       |
| `4000` | reference client | Handshake timed out.                                          |
| `4001` | reference client | Handshake failed (bad MAC or a credential dead code).         |
| `4002` | reference client | Frame sequence error.                                         |
| `4003` | reference client | A sealed frame failed to decrypt.                             |
| `4004` | reference client | Heartbeat timed out.                                          |

### Error codes

| Code                 | Meaning                                               | Client action                        |
| -------------------- | ----------------------------------------------------- | ------------------------------------ |
| `unknown_device`     | Device id is not in the hub.                          | Re-pair.                             |
| `revoked_device`     | Device was revoked.                                   | Re-pair.                             |
| `enrollment_expired` | Pairing code expired.                                 | Generate a new code.                 |
| `enrollment_used`    | Pairing code already consumed.                        | Generate a new code.                 |
| `enrollment_invalid` | Hub rejected the pairing code.                        | Generate a new code.                 |
| `device_limit`       | Hub reached its device limit.                         | Remove a device, then re-pair.       |
| `invalid_device`     | Malformed device or enrollment request.               | Fix the request; do not blind-retry. |
| `not_allowed`        | Action is invalid for this connection (often enroll). | Stop and surface the error.          |
| `rate_limited`       | Hub refused a frame above its budget.                 | Throttle and retry after a pause.    |
| `frame_too_large`    | Hub refused one frame above its size cap.             | Send a smaller frame; do not retry.  |
| `protocol_error`     | Frame or handshake version is wrong.                  | Update the client and hub together.  |

Credential-dead codes (`unknown_device`, `revoked_device`, `enrollment_expired`,
`enrollment_used`, `enrollment_invalid`, `device_limit`) stop retrying only
after they repeat (the reference client uses three in a row), so a hub restart
or a stale broadcast cannot strand a healthy device.

## Versioning

- `PROTOCOL_VERSION` is **5**. It covers the hello shape, the v4 key schedule,
  and the sealed envelope. The frame type names and key schedule keep the `v4`
  label even though the wire value is now `5`.
- `RELAY_WIRE_VERSION` is **3**. It describes the route envelope between the
  Worker/Durable Object and the hub. It is independent of `PROTOCOL_VERSION`,
  and a client neither sends nor parses it.
- The E2EE `PROTOCOL_VERSION` is also embedded in pairing payloads and in the
  `v` field of every relay route frame. The Worker uses its own build's value,
  so raising `PROTOCOL_VERSION` makes a previously deployed relay incompatible
  even when `RELAY_WIRE_VERSION` is unchanged. Redeploy the Worker with the hub.
  The user-visible symptom is pairing or reconnect over the relay failing after
  about ten seconds with **The home server did not finish the E2EE handshake**,
  while local pairing still works.
- Probe `GET /v1/info` for `server.protocol`. It must equal `PROTOCOL_VERSION`
  before the client treats the hub as compatible:
  `{ server: { version, protocol, startedAt, pid }, ... }`.
- A mismatch means the client and hub are from different protocol generations.
  Update both to the same release and pair again; do not attempt a downgrade.
  The handshake rejects the wrong version with `protocol_error`.
- `ready.agent.protocol` also carries the hub's protocol, and `ready.ack` sends
  the client's, so a live connection reports a mismatch even if the probe was
  skipped.
- The `/v1` URL prefix is the API family, not the version; it does not change
  with `PROTOCOL_VERSION`.

## Protocol-required vs client policy

Protocol-required behavior is what another implementation must match to
interoperate. Client policy is a product decision that the protocol does not
constrain.

| Area                       | Protocol-required                                                   | Client policy                                                                                                                           |
| -------------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Pairing                    | Code prefix, base64url, payload fields, validation, one-time/expiry | QR presentation, clipboard handling, fingerprint UI                                                                                     |
| Transport                  | Relay subprotocols, local `/ws`, TLS for relay                      | Which platform WebSocket API to use                                                                                                     |
| Handshake                  | Hello fields, fresh keys, MAC verification before sealed frames     | Whether to probe `/v1/info` before connecting                                                                                           |
| Crypto                     | Key schedule, AAD string, IV length, replay order                   | Key storage backend (IndexedDB, OS keychain, file permissions); the reference client targets about 32 KiB of plaintext per sealed frame |
| Enrollment                 | `device.enroll`/`device.enrolled` fields, random key and device id  | Label text, retry UX, when to reveal the fingerprint                                                                                    |
| HTTP mux                   | Frame shapes, ordering, ids, base64url, abort semantics             | At most 20 in-flight requests, request timeouts, cache strategy                                                                         |
| Events                     | SSE format, one stream per harness, resubscribe on reconnect        | Which events to render, how to merge them into local state                                                                              |
| Pacing                     | Respect the server budgets and each transport's frame limit         | The exact client rate below the budget (25/60 frames per second) and the ~32 KiB reference frame size                                   |
| Heartbeat                  | Ping/pong frames; recover from a stall                              | Exact 15-second cadence and 45-second timeout                                                                                           |
| Reconnect                  | New connection per attempt; do not reuse keys                       | Backoff curve, jitter, and how to surface connection status                                                                             |
| Errors                     | Filter error frames by `sid`; honor credential-dead codes           | How many repeats before giving up, and the user-facing message                                                                          |
| Versioning                 | `PROTOCOL_VERSION` check; `protocol_error` is terminal              | Whether to warn before upgrading                                                                                                        |
| Chat store & notifications | None; these are not on the wire beyond the sealed actions           | Conversation model, presence, notification preferences, sounds                                                                          |

Anything that affects bytes on the wire, identity, ordering, or crypto is
protocol-required. Anything that affects only what the user sees or how the
client schedules its own work is policy.

## Conformance vectors

Cross-language vectors live beside the reference tests:

- `packages/crypto/test/vectors/v4.json` — fixed static key, client and hub
  ephemeral key pairs, `sid`, nonces, expected `c2s`/`s2c`/`mac` raw key bytes,
  expected hello MAC, and a sealed-frame ciphertext with fixed key, direction,
  sequence, IV, plaintext, and AAD.
- `packages/contracts/shared-types/test/vectors/pairing.json` — a `clara1_`
  pairing code and its expected decoded fields, plus HTTPS link forms with
  `#pair=`.

The tests that consume them are
`packages/crypto/test/conformance.test.ts` and
`packages/contracts/shared-types/test/pairing-vector.test.ts`. The keys are
test-only and protect nothing; never use them with a real hub.

To validate a new implementation, reproduce the vectors byte for byte:

1. Decode the pairing code and compare every field.
2. Import the static key and both ephemeral key pairs, derive the transcript,
   salt, and HKDF outputs, and compare the raw key bytes and MAC.
3. Verify the hello MAC with `verifyV4HelloMac` semantics.
4. Recompute the sealed ciphertext with the fixed IV and AAD, and open the
   provided ciphertext to recover the plaintext.

## Related

- [E2EE](e2ee.md)
- [Relay](relay.md)
- [Harness protocol](harness-protocol.md)
- [Architecture overview](overview.md)
- [Connection](../features/connection.md)
