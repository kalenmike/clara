---
title: SSH host links
description: Hub-owned reverse forwards, remote adapter control, and logs.
sidebar_position: 6
---

# SSH host links

## Summary

An **SSH host link** is one hub-owned reverse forward to a machine. The hub runs
`ssh -N -R` from the hub machine, using the hub user's SSH config and agent, to
make a configured remote loopback port reach the hub’s live local HTTP port.
Adapters on that machine dial the forwarded port, so their traffic reaches the
hub through SSH instead of the relay. The link also owns fixed service control
for the installed adapters on that host and bounded logs for the forward and
adapters.

## User flow

1. In **Hosts → Pair Harness**, choose **Forward** as the connection mode and
   enter the SSH config alias or explicit hostname, optional user and SSH port,
   and the remote port adapters will dial (default 8788). Hub SSH hosts come from
   the hub machine's `~/.ssh/config`. The pairing creates the host link the first
   time a host is used; later forward pairings for the same SSH target reuse that
   link and its remote port. Relay and Direct pairings over SSH never create a
   link. SSH installs run from the hub machine against the same validated SSH
   target, using the hub user's SSH config and agent.
2. The host link appears inside the matching **Hosts** card once an adapter on
   that host is attached through its pairing fingerprint. **Start forward**
   starts the reverse forward and every adapter attached to the link; **Stop
   forward** stops those adapters first, then closes the forward.
3. Stopping one adapter from the host card leaves the forward open. With no
   running adapter the link is **Open**; with an adapter running on the host and
   authenticated to the hub it is **Running**.
4. The hub derives the fixed `ws://127.0.0.1:<remotePort>/ws` URL for the adapter
   and records the pairing fingerprint so the adapter appears under the link
   after enrollment.
5. **Logs** fetches the SSH forward output and the adapter log tail through a
   fixed service command. The view keeps the last fetched adapter entries and
   reports the error when the host cannot currently be read.

## Core business rules

1. **One link per host.** All forward adapters on that SSH target share the one
   forward and its remote port. A later forward pairing reuses the link instead
   of creating another.
2. **Forward is an explicit pairing choice.** The pairing records `relay`,
   `local` (Direct), or `forward` separately from where the installer runs. An
   SSH install over Relay or Direct creates no host link. Desired and observed
   state stay separate: persisted configuration stores only the target and
   `desired: up | down`; process state, last error, and logs are runtime
   observations. A hub restart resumes links whose desired state is up, and
   pausing connections pauses every link without changing that state.
3. **Opening and closing are consistent.** Opening sets every attached adapter
   to running; closing sets every attached adapter to stopped before closing the
   forward. Stopping a single adapter leaves the link open.
4. **Not reachable is not stopped.** When SSH, forwarding, or remote control
   fails, the link reports **Not reachable** and retains the last known adapter
   state. Closing while unreachable records the desired stopped state and states
   that the adapter stop could not be confirmed.
5. **Remote execution is allowlisted.** The link runs only validated SSH target
   arguments and fixed `clara-adapter-<kind> service status|start|stop|logs
--json` commands. Adapter kinds and log tails are validated; no panel or API
   caller supplies a shell command or file path.
6. **SSH authentication stays outside Clara.** Batch mode prevents password
   prompts; keys and agents come from the hub process’s environment and SSH
   config, with `StrictHostKeyChecking=accept-new`, so a new host key is accepted
   on first connection and a changed key fails. Remote forwarding binds to
   loopback. Keys and passphrases are never stored by the hub or sent from the
   panel.
7. **Logs are bounded and private.** Link logs use an in-memory ring; adapter
   log tails are capped and cached with fetch time. They are available only
   through the authenticated hub panel API, not the browser thread API.

## Edge cases

- **Host unreachable** — the forward retries with capped backoff while desired
  up; the link shows the latest SSH error. Closing records the desired down state
  even when adapter stop cannot be confirmed.
- **Remote port in use** — `ExitOnForwardFailure` ends SSH quickly and the link
  reports the forwarding failure.
- **No usable key or agent** — batch mode fails without prompting; unlock the key
  for the hub process or fix its SSH configuration.
- **SSH host key changed** — `accept-new` accepts a new host on first connect but
  rejects a changed key; update the hub machine's `known_hosts` only after
  verifying the new key.
- **SSH install job fails or times out** — the install job log and adapter state
  are shown in the panel, and the job can be cancelled; a hub shutdown cancels
  running install jobs. An SSH install over Relay or Direct still creates no
  host link.
- **Adapter stopped while the link is open** — the link remains **Open**.
- **Second forward adapter on the same host** — reuses the existing link and
  remote port, attaching a second pairing fingerprint.
- **Pairing canceled before enrollment** — the auto-created link remains
  available for the next forward pairing to that host; no adapter is shown under
  it until enrollment attaches one.
- **Hub port changes** — newly opened forwards use the live local port; the
  remote configured port stays unchanged.
- **Adapter log unavailable** — return the last cached tail with an error.

## Out of scope

- Arbitrary remote commands, file browsing, or interactive shells.
- Binding a forward beyond remote loopback (sshd `GatewayPorts`).
- Unvalidated install targets, or panel-supplied shell commands, paths, or
  manifests.

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Panel API: `GET|POST /panel/api/v1/ssh-links`, `PATCH|DELETE
/panel/api/v1/ssh-links/:id`, `POST .../:id/open|close|refresh`,
  `POST .../:id/adapters/:harnessId/start|stop`, and `GET
.../:id/logs?source=link|adapter&harnessId=...&limit=...`.
- Pairing: `POST /panel/api/v1/install` with `transport: "forward"` takes the
  SSH target in `forward` (`alias` or `hostname`, optional `user`, `port`, and
  `remotePort`, default 8788), reuses the host target's link or creates it, and
  derives the fixed `ws://127.0.0.1:<remotePort>/ws` URL. The pairing records
  `forward` as the adapter's connection transport.
- SSH installs: `GET /panel/api/v1/install/targets` lists hub SSH hosts from the
  hub machine's `~/.ssh/config`; `POST /panel/api/v1/install/jobs` runs a
  validated SSH installer from the hub machine with the hub user's SSH config and
  agent, and the hub resolves the manifest from the verified registry. Relay or
  Direct SSH installs create no host link. Jobs stream logs, can be cancelled,
  time out, and are cancelled on hub shutdown.
- Persistence: `ssh-links.json` in the hub config directory stores targets,
  remote ports, desired state, and pairing fingerprints. The database pairing
  row records the chosen connection transport.
- Process: one `ssh -N -T` child per open link with batch mode,
  `StrictHostKeyChecking=accept-new`, exit on forward failure, and keepalives.
  Shutdown terminates the process and waits.
- Adapter runtime: `clara-adapter-<kind> service status|start|stop|logs --json`
  backs status, lifecycle, and bounded log tails.
- Related: [panel/network.md](panel/network.md), [harness-adapters.md](harness-adapters.md),
  [hub-service.md](hub-service.md), [overview.md](../architecture/overview.md).

</details>
