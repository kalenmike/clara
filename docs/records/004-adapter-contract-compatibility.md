---
request: 4
slug: adapter-contract-compatibility
workspace: clara
pipeline: software@1
state: accepted
created: 2026-12-04T00:00:00.000Z
---

# 004 — Adapter contract compatibility

> **Historical record.** This record predates the Thread rename
> (2026-12-05) and uses the old vocabulary: "session" or "brief" here
> means a Clara **Thread**, and "E2EE session" means a **connection**.

## Status

Accepted for delivery. This record describes the Clara Harness Protocol
versioning and the one-release compatibility window for older adapters. It is the
design note for the protocol 2 payload change and the `outdated` signal in the
panel, web client, and CLI.

## Context

The Spaces work renamed the harness project payload: a session now names
`harnessProjectID` instead of `projectID`, `/locations` returns
`harnessProject` instead of `project`, and a location no longer carries
`workspaceID`. Those are wire-shape changes inside the sealed adapter session,
not a transport or handshake change.

Adapters are pulled and installed on their own machines, so they do not update in
lockstep with the hub or the web client. A browser can reach a hub that was
updated while an adapter on another machine, or in a container, still speaks the
old shape. Without a version, the hub either breaks on the old payload or keeps
guessing which shape it received. A web-only update against old adapters is
therefore an unsafe mix.

## Decision

The Clara Harness Protocol gets an explicit integer version, and Clara tells the
operator when an adapter is behind that version instead of failing silently.

### Version and constants

`@clara/harness-protocol` owns the constants:

- `HARNESS_PROTOCOL_VERSION = 2` — the current contract.
- `MIN_SUPPORTED_HARNESS_PROTOCOL_VERSION = 1` — the oldest contract the hub
  still serves through the shim.
- `isHarnessProtocolOutdated(version)` — true for a missing, non-finite, or
  older version. The panel treats a missing protocol as outdated because it
  cannot confirm the adapter speaks the current contract.
- `isHarnessProtocolSupported(version)` — true while a reported version is at
  least the minimum. The live routes can refuse an unsupported adapter with the
  same identity check.

The adapter reports its version as `protocol` in `/harness/v1/info` and in
`adapter.enroll`. `/harness/v1` remains the transport-family prefix; the integer
version is independent of it.

### Hub and shim

The hub stores the reported protocol with the adapter and exposes it in two
places:

- `PanelHarness` (panel DTO) carries `protocolVersion?`,
  `requiredProtocolVersion`, and `outdated`. `outdated` is required so the panel
  never has to re-derive it.
- `ClaraHarnessConnection` (browser `/v1/harnesses`) carries
  `protocolVersion?`, `requiredProtocolVersion?`, and `outdated?`. Those fields
  stay optional so a newer web client can talk to an older hub; absence means
  "not known to be outdated".

The hub normalizes a protocol 1 payload into the protocol 2 shape for one
release. It logs
`adapter <kind> reports harness protocol <version>; update it for Clara's current contract`
once per adapter and version, so an operator reading the hub log sees the same
problem the panel shows.

### Signals and upgrade path

- **Panel:** an **Outdated** badge on the paired-harness row, plus
  `protocol <reported or unknown> · needs <requiredProtocolVersion>`. The
  existing **Update** action stays; when the registry has no newer release, the
  row names `clara adapter upgrade <kind>` so the operator has a command.
- **Web:** a separate amber **Adapter outdated** banner that names the adapter,
  host, and required protocol. It does not replace the offline banner; a harness
  can be both offline and outdated.
- **CLI:** `clara adapter list` reads the optional `protocolVersion` from
  `state.json`, adds a **PROTOCOL** column (`unknown` when absent), warns when a
  running adapter is outdated, and includes `protocolVersion` and `outdated` in
  its JSON entries.

### Upgrade order

Upgrade the hub and CLI first, then every adapter on every machine and container.
The web client is served by the hub, so updating the web alone does not move any
adapter. The shim keeps a protocol 1 adapter usable during that window.

## Shim window and removal

The shim is deliberately one release long. In the release after next:

1. Raise `MIN_SUPPORTED_HARNESS_PROTOCOL_VERSION` to `2`.
2. Remove the version 1 payload normalization from the hub.
3. Let `assertHarnessProtocolSupported` refuse an adapter that still reports 1
   or unknown with `409 adapter_outdated`, its kind, the reported and required
   versions, and the `clara adapter upgrade <kind>` command.

At that point the panel and web `outdated` signals become an error path rather
than a warning. An adapter that has not reconnected since the upgrade keeps its
stored protocol and stays marked outdated until it reports again.

## Non-goals

- No transport, handshake, E2EE, pairing, or relay version change.
- No automatic adapter download from the hub.
- No requirement to re-pair after an adapter upgrade.
- No long-lived support for protocol 1 beyond the shim release.

## Test plan

- Protocol helpers: current, older, missing, and non-finite versions.
- Hub compatibility: a protocol 1 session and location payload normalize to the
  version 2 shape; a current payload passes through unchanged.
- DTOs: panel always exposes `requiredProtocolVersion` and `outdated`; browser
  JSON may omit the optional fields.
- Panel: an outdated row shows the badge, protocol line, and fallback command
  when no registry update is available.
- Web: the pure banner helper keeps offline and outdated copy separate, including
  a harness that is both.
- CLI: `state.json` protocol parsing, the **PROTOCOL** column, JSON fields, and an
  outdated warning that reads `unknown` without crashing.
- Docs: protocol constants, upgrade order, rate-limit wording, and the removal
  criterion are documented.
- `pnpm check` and `pnpm build` before land.

## Delivery

- Work in the `adapter-contract-hardening` task worktree.
- Land the constants and hub shim first, then the panel/web/CLI signal, then docs
  and capabilities.
- Keep the shim and its removal note in the same release train; do not leave an
  untracked compatibility path.
