---
request: 3
slug: hub-auth-authority
workspace: clara
pipeline: software@1
state: accepted
created: 2026-12-03T00:00:00.000Z
---

# 003 — Hub auth authority

> **Historical record.** This record predates the Thread rename
> (2026-12-05) and uses the old vocabulary: "session" or "brief" here
> means a Clara **Thread**, and "E2EE session" means a **connection**.

## Status

Accepted for delivery. This record describes the authority model and is the
design note for moving client and adapter authentication, authorization,
session binding, revocation, and limits into the hub. The relay stays as an
outer gate and defense in depth. No direct or overlay transport is added.

## Context

Clara has two transports, local and relay, and both terminate at the same hub
service. The relay verifies grants before upgrading a socket, tags client frames
with a relay-assigned peer id and verified grant id, and applies room and
per-grant rate limits. The hub currently consumes some of that relay metadata as
if it were authoritative.

That coupling is a problem for a future direct or overlay transport: a new
transport would either have to reproduce the relay's grant and peer semantics or
the hub would have to trust transport-supplied identity. The hub must instead be
able to authenticate and authorize every peer by itself, on every transport,
with the relay kept as an additional layer rather than a dependency.

## Current state

### 1. Where the hub authenticates a browser and an adapter

`Agent.establishSession` in `apps/hub/server/src/agent.ts` resolves the hello
identity and the static key:

- A browser presents `deviceId` (or `enrollId` while pairing). The hub calls
  `DeviceRegistry.findActiveDevice` or `findPairingToken`.
- An adapter presents `adapterId` with `adapter: true` (or `enrollId` while
  pairing). The hub calls `AdapterSessionHandler.credential` or
  `pairingToken`.

The v4 handshake then derives session keys from the static key and a fresh
P-256 ECDH secret. The hub sends a MAC over the transcript; the client verifies
it before adopting keys. The hub verifies possession of the client key when the
first sealed frame decrypts. There is no separate access gate and no client MAC
in the hello.

### 2. Which relay-provided inputs the hub trusts

The hub does not see the Worker's headers. It sees `route` v3 frames:

- `route.p` is the relay-assigned peer id. The hub uses it as the session owner
  (`session.peer`, `pendingPeers`) and to reject a hello or sealed frame from a
  different peer. This is an authorization input today.
- `route.i` is the verified grant id. The hub requires it to equal the hello
  identity (`grantId !== identity` rejects the handshake) and stores it as
  `session.grantId` for audit and logs. This is an authorization input today.
- `route` shape itself selects relay framing.
- `x-clara-role`, `x-clara-grant-id`, `x-clara-grant-kind`, and the room are
  consumed by `infra/relay` and never reach the hub.

### 3. How local mode authenticates without a relay grant

The local listener uses bare frames (`envelope = plain`). It authenticates by
device or adapter lookup plus the same v4 E2EE handshake, and it checks
`devices.isActive` on each browser action. That path already gets the important
part right: the key is the authentication factor and E2EE is mandatory.

What local mode lacks is connection binding and limits. `LocalTransport` records
which sids appeared on a socket only so it can disconnect them when the socket
closes; the agent never checks that a frame came from the socket that owns its
sid. A local socket can reuse another live `sid` in a hello and close that
session.

### 4. Where session-to-peer binding and revocation are enforced

- Session binding exists only on relay: `session.peer !== peer` in
  `handleMessage`, and `existing.peer` / `pendingPeers` in `handleHello`.
- Device revocation is enforced twice: `RuntimeController.revokeDevice` aborts
  live sessions through `abortDevice`, and each browser action checks
  `devices.isActive`.
- Adapter revocation is incomplete. `HarnessManager.forget` revokes the stored
  credential and clears the live fetch, but the agent session is not closed and
  adapter actions are not rechecked. A forgotten adapter can keep its sealed
  session open until idle timeout or reconnect.

### 5. Rate and connection limits today

The relay enforces:

- 32 client sockets per room and 8 per `cf-connecting-ip`.
- 60 frames/s and 512 KiB/s per browser grant; 600 frames/s and 4 MiB/s per
  adapter grant, with one-second frame and two-second byte bursts.
- A 128 KiB client frame cap, a 1 MB buffered-output cap, and close codes
  `4008` / `4009` that stop forwarding after the refusal.

The hub enforces:

- 64 live sessions and 10 hellos per 10 seconds per relay peer, relay only.
- 64 concurrent requests per session.
- A 10 MiB decrypted payload cap.
- A 90-second idle sweep.

Local mode bypasses the relay limits and most of the hub limits. A device can
also open a second transport or reconnect to get fresh per-socket accounting.

### 6. The E2EE handshake and replay protection

The v4 handshake uses fresh P-256 ephemeral key pairs. The static device or
adapter key is the HKDF base; the ECDH secret enters the salt. The transcript
covers `sid`, both nonces, and both ephemeral points. Both directions get
AES-256-GCM keys and an HMAC key. The hub MACs the transcript and the client
verifies it before use. A client with the wrong static key cannot produce
sealed frames the hub will open.

`ReplayGuard` rejects a replayed or out-of-order sequence number before
decryption. Fresh nonces and ephemeral keys prevent replaying an old handshake.
The only proof of client possession is the first successfully decrypted sealed
frame; the gate must not pretend a hello alone authenticates a peer.

## Decision

The hub owns authorization. Every transport feeds the same transport-agnostic
access gate. The relay remains a valuable outer gate but is no longer an
authority for identity or session ownership.

### Authority model

- **Identity** comes from the authenticated hello and the credential lookup:
  `deviceId` or `enrollId` for a browser, `adapterId` or `enrollId` for an
  adapter. `adapter: true` selects the adapter path. The key is the
  authentication factor.
- **Role and capabilities** come from the resolved identity, not from a header
  or route field. A browser gets the client action set; an adapter gets the
  adapter and engine action set; an enrollment session gets only enrollment
  actions.
- **Session ownership** is the authenticated connection. The gate binds an
  E2EE `sid` to the connection that completed its handshake and checks every
  later frame against that binding.
- **Revocation** is checked at handshake and again before every action.
  Revoking a peer closes its live sessions and aborts in-flight work.
- **Limits** are keyed by identity (`client:<deviceId>`,
  `adapter:<adapterId>`), shared by every transport and every reconnect, with a
  per-transport outer limit where the relay already provides one.

### The gate

```ts
type PeerKind = 'client' | 'adapter'
type TransportKind = 'local' | 'relay'

interface Connection {
  readonly id: string // transport-assigned, never client-supplied
  readonly transport: TransportKind
  readonly hints: {
    role?: string
    grantId?: string
    peerId?: string
  }
  send(frame: WireFrame): void
  close(code: number, reason: string): void
}

interface PeerIdentity {
  kind: PeerKind
  id: string
  capabilities: readonly string[]
}

interface AccessGate {
  authenticate(connection: Connection, hello: ClientHelloFrameV4): Promise<PeerCredential>
  authorize(identity: PeerIdentity, action: AccessAction): boolean
  bindSession(identity: PeerIdentity, connection: Connection, sid: string): void
  assertSessionOwner(connection: Connection, sid: string): void
  releaseSession(sid: string): void
  releaseConnection(connection: Connection): void
  revoke(kind: PeerKind, id: string): void
  admit(connection: Connection, identity: PeerIdentity | undefined, bytes: number): boolean
}
```

`PeerCredential` carries the resolved identity, static key material, and
enrollment/adapter metadata. `authenticate` resolves identity and revocation;
the first successfully decrypted sealed frame remains the proof of possession.

### Identity inputs

- The hub derives identity only from the hello and the credential store.
- `route.p`, `route.i`, `x-clara-role`, and grant ids are hints. They never
  grant access. A hint that conflicts with the authenticated identity rejects
  the connection fail-closed; a matching hint adds nothing.
- The transport assigns the connection id. `LocalTransport` generates one per
  socket; `RelayClient` takes the relay-assigned `route.p`. A future direct
  transport must do the same. A payload `sid` is never ownership proof.
- A relay `route` frame is only meaningful on the relay connection. Local mode
  does not unwrap it.

### Session binding rule

The gate stores `sid -> { connectionId, identity }`. It checks the binding
before decrypting any sealed frame and before accepting a hello that reuses an
existing `sid`. A frame or hello from another connection is dropped and the
owner is left untouched. The binding is released on close, transport close, or
idle sweep.

This binds the E2EE connection session (`sid`), not a harness chat session.
Clara has no per-device chat-session ACL today and this change does not add one.

### Rate-limit composition

The hub and relay compose as two layers:

| Layer | Scope | Purpose |
| ----- | ----- | ------- |
| Relay | One room, one grant, one socket | Outer abuse gate before frames reach the hub; unchanged |
| Hub | One identity across every transport and reconnect | Authority backstop and the only limiter for non-relay transports |

Hub defaults are at or above the relay budgets so relay mode is not
double-penalized: the relay still refuses first for relay traffic, while local
and future transports get the hub policy. Because the hub bucket is keyed by
identity, reconnecting or opening a second transport does not reset it.

The hub applies:

- 120 frames/s and 2 MiB/s for a browser identity, with 120-frame and 4 MiB
  bursts.
- 1200 frames/s and 8 MiB/s for an adapter identity, with 1200-frame and 16 MiB
  bursts.
- A 2 MiB frame cap (the relay's 128 KiB cap remains the outer relay limit).
- 64 live connections per browser identity, 8 per adapter identity.
- 256 concurrent requests per browser identity, 512 per adapter identity.
- 64 live sessions per transport, 10 hellos per 10 seconds per connection, 64
  per identity, and the existing 90-second idle sweep.

Limits are configurable through a typed policy and a validated
`CLARA_ACCESS_LIMITS` JSON override. There is no panel UI for them.

### Revocation

- Device revoke or purge calls `gate.revoke('client', id)`.
- Adapter forget or delete calls `gate.revoke('adapter', id)`.
- The gate marks the identity revoked and notifies both agents, which send the
  existing error frame, close the session, and abort requests.
- `authorize` also rechecks the device or adapter store, so a missed close still
  fails on the next action.

### Non-goals

- No direct-public or overlay transport.
- No relay removal or weakening.
- No optional E2EE, plaintext mode, crypto change, or pairing UX change.
- No panel or web-client behavior change.
- No harness adapter change beyond hub-side revocation checks.
- No new product feature, billing, or multi-tenancy.
- No package publishing.

## Consequences

- The relay can keep its current checks without being an identity authority.
- Local mode gains the same session binding and limits as relay mode.
- A revoked adapter now loses its live session on forget/delete, not only on its
  next handshake.
- A future transport plugs into `Connection` and the gate; auth does not change.
- Relay mode remains the same for legitimate clients: the relay's outer limits
  are still tighter, and the hub budgets are backstops.
- The hub must maintain per-identity counters and clean them up. The sweep and
  connection release paths own that cleanup.

## Test plan

- Gate unit tests: token-bucket refill, identity-keyed accounting, connection
  caps, request caps, binding, release, and revocation listeners.
- Conformance suite parameterized over local and relay: pair, connect,
  authorize, act, revoke, reconnect; spoofed role/grant/peer; cross-peer session
  access; replayed sequence; revoked client and adapter; per-identity limits
  across two connections and a reconnect.
- Existing agent, local-server, relay-client, device, and harness tests updated
  for the new seam.
- `pnpm check` and `pnpm build`.
- Manual local and relay flows where the environment has a live harness and
  relay: pair, chat, approvals, revoke, reconnect.

## Delivery

- Work in the `hub-auth-authority` task worktree.
- Commit the design note first, then the connection seam, identity and
  revocation, binding and limits, conformance tests, and docs/capabilities.
- Land through `pnpm task session close hub-auth-authority`.

## Delivery report

- **What moved:** identity lookup, role and capability checks, session ownership,
  revocation, and frame/byte/connection/hello/request limits now live in the
  shared hub access gate. Local and relay both pass a transport-owned
  `Connection`; the relay client unwraps route frames before the gate sees them.
- **What the relay still does:** verifies the hub token and per-device grants
  before upgrade, isolates rooms, applies its tighter room and per-grant limits,
  terminates TLS, and tags frames with a peer and grant hint. Those checks remain
  valuable but no longer decide identity or authorization.
- **What remains before direct/overlay:** implement the new transport against
  `Connection` (transport-assigned id, send, close, hints), let it feed the same
  gate, and add one conformance row. No auth, binding, revocation, or limit code
  needs to change for that transport.
