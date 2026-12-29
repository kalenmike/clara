---
title: SSH host links
description: Hub-owned reverse forwards, remote adapter control, and logs.
sidebar_position: 6
---

# SSH host links

## Summary

An **SSH host link** is one hub-owned reverse forward to a machine. The hub runs one `ssh -T -R` child
from the hub machine, using the hub user's SSH config and agent, with a fixed remote readiness
marker/keepalive command, to make a configured remote loopback port reach the hub’s live local HTTP
port. A link starts in **Connecting** and is not marked reachable until SSH authenticates and sshd
confirms the remote forward. Adapters on that machine dial the forwarded port, so their traffic
reaches the hub through SSH instead of the relay. The link also owns fixed service control for
installed adapters and bounded logs for the forward and adapters.

## User flow

1. In **Devices → Pair Harness**, choose **Forward** and enter the SSH config alias or hostname,
   optional user and SSH port, and the remote port adapters dial (default 8788); hub SSH hosts come
   from the hub machine's `~/.ssh/config`. The first pairing creates the host link; later forward
   pairings for the same target reuse that link and remote port. Before issuing a pairing code or
   starting an SSH install, the hub waits for the forward to become ready; if it cannot be
   established, the panel shows an explicit error and creates no pairing or install. Relay and
   Direct pairings over SSH never create a link. SSH installs run from the hub machine against the
   same validated SSH target with the hub user's SSH config and agent.
2. The host link appears inside the matching **Devices** card once an adapter on that host is attached
   through its pairing fingerprint, directly under the hostname. One toggle shows the next action:
   **Start forward** opens the reverse forward, shows **Connecting** until ready, then starts every
   attached adapter; once the forward is up or desired up it reads **Stop forward**, which stops
   those adapters first, then closes the forward. **Remove forward…** sits in the card's **⋯** menu.
3. Stopping one adapter from the host card leaves the forward open. With no running adapter the
   link is **Open**; with an authenticated running adapter it is **Running**. A pending attempt
   shows **Connecting**, not **Not reachable**.
4. The hub derives the fixed `ws://127.0.0.1:<remotePort>/ws` URL and records the pairing
   fingerprint so the adapter appears under the link after enrollment.
5. The collapsed **Logs** accordion under the target fetches the SSH forward output and adapter
   log tail through a fixed service command only when opened; the view keeps the last fetched
   adapter entries and reports the error when the host cannot currently be read.

## Core business rules

1. **One link per host.** All forward adapters on an SSH target share one forward and remote port;
   a later forward pairing reuses it.
2. **Forward is an explicit pairing choice.** The pairing records `relay`, `local` (Direct), or
   `forward` separately from where the installer runs; an SSH install over Relay or Direct creates
   no host link. Desired and observed state stay separate: persisted configuration stores only the
   target and `desired: up | down`; process state, readiness, connecting state, last error, and logs
   are runtime observations. A hub restart resumes desired-up links, and pausing connections pauses
   every link without changing that state.
3. **Opening waits for readiness and closing is consistent.** Opening sets the link to
   **Connecting** and waits for SSH authentication and sshd confirmation of the remote forward
   before starting attached adapters; if the forward cannot be established it fails with an
   explicit error and starts no adapter. Forward pairing waits for the same readiness before
   issuing a pairing code or starting an SSH install, and creates neither on failure. Closing sets
   every attached adapter to stopped before closing the forward; stopping one adapter leaves the
   link open.
4. **Connecting and Not reachable are not stopped.** A pending attempt reports **Connecting** and
   is not reported **Not reachable**. When SSH, forwarding, or remote control fails, the link
   reports the error and **Not reachable** while retaining the last known adapter state; closing
   while unreachable records the desired stopped state and states that adapter stop could not be
   confirmed.
5. **Remote execution is allowlisted.** The link runs only validated SSH target arguments, the fixed
   readiness marker/keepalive remote command, and fixed
   `clara-adapter-<kind> service status|start|stop|logs --json` commands; kinds and log tails are
   validated, and no panel or API caller supplies a shell command or file path.
6. **SSH authentication stays outside Clara.** Batch mode prevents password prompts; keys and
   agents come from the hub process’s environment and SSH config with
   `StrictHostKeyChecking=accept-new`, so a new host key is accepted on first connection and a
   changed key fails. The systemd user unit passes the user manager’s `SSH_AUTH_SOCK` to the hub,
   so a login service can reach the session agent. Remote forwarding binds to loopback. The
   readiness command runs only after SSH authenticates and sshd confirms the remote forward. Keys
   and passphrases are never stored by the hub or sent from the panel.
7. **Logs are bounded and private.** Link logs use an in-memory ring; adapter log tails are capped
   and cached with fetch time. They are available only through the authenticated hub
   `/v1/ssh-links` API (used by the hub panel), not the browser thread API.

## Edge cases

- **Host unreachable** — a pending attempt shows **Connecting**, not **Not reachable**; early SSH
  exit, failed readiness, or timeout reports the latest error and retries with capped backoff while
  desired up. Closing records the desired down state even when adapter stop cannot be confirmed.
- **Remote port in use** — `ExitOnForwardFailure` ends SSH quickly, readiness fails, the link
  reports the forwarding error, and it retries while desired up.
- **No usable key or agent** — batch mode fails without prompting, so readiness fails and a forward
  pairing or install creates nothing; unlock the key for the hub process or fix its SSH
  configuration.
- **SSH host key changed** — `accept-new` accepts a new host on first connect but rejects a changed
  key; update the hub machine's `known_hosts` only after verifying the new key.
- **Forward pairing cannot establish the forward** — the hub waits for readiness before issuing a
  pairing code or starting an SSH install; failure returns an explicit panel error and creates no
  pairing or install. Fix SSH access, then start the forward or retry the pairing.
- **SSH install job fails or times out** — the install job log and adapter state are shown in the
  panel, and the job can be cancelled; a hub shutdown cancels running install jobs. An SSH install
  over Relay or Direct still creates no host link.
- **Adapter stopped while the link is open** — the link remains **Open**.
- **Second forward adapter on the same host** — reuses the existing link and remote port, waits for
  it to be ready, and attaches a second pairing fingerprint.
- **Pairing canceled before enrollment** — the auto-created link remains available for the next
  forward pairing to that host; no adapter is shown under it until enrollment attaches one.
- **Hub port changes** — newly opened forwards use the live local port; the remote configured port
  stays unchanged.
- **Adapter log unavailable** — return the last cached tail with an error.

## Out of scope

- Arbitrary remote commands, file browsing, or interactive shells.
- Binding a forward beyond remote loopback (sshd `GatewayPorts`).
- Unvalidated install targets, or panel-supplied shell commands, paths, or manifests.

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Hub API: `GET|POST /v1/ssh-links`, `GET|PATCH|DELETE /v1/ssh-links/:id`, `POST /v1/ssh-links/:id/open|close|refresh`, `POST /v1/ssh-links/:id/adapters/:harnessId/start|stop`, and `GET /v1/ssh-links/:id/logs?source=link|adapter&harnessId=...&limit=...` (limit 1–500). `open` and ensure paths wait for readiness before starting attached adapters and error on failure. Unknown links return `404 ssh_link_not_found`; a missing service returns `503 ssh_links_unavailable`; invalid query values return `400 invalid_query`. The panel **Devices** view calls these routes directly through the hub API; the retired `/panel/api/v1/*` routes, including `/panel/api/v1/ssh-links*`, return `404`.
- Pairing: `POST /v1/harness/pairings` with `transport: "forward"` takes the SSH target in
  `forward` (`alias` or `hostname`, optional `user`, `port`, and `remotePort`, default 8788),
  reuses or creates the host link, waits for the forward to become ready, and derives
  `ws://127.0.0.1:<remotePort>/ws`. If readiness fails, it returns an explicit error and
  creates no pairing or install. The pairing records `forward` as the connection transport;
  `DELETE /v1/harness/pairings/:id` cancels an unused code. Every retired
  `/panel/api/v1/*` route, including the old install and SSH-link handlers,
  returns `404`.
- SSH installs: hub `GET /v1/install/targets` lists hub SSH hosts from the hub machine's
  `~/.ssh/config`; `POST /v1/install/jobs` runs a validated SSH installer with the hub user's
  SSH config and agent, and the hub resolves the manifest from the verified registry;
  `GET|DELETE /v1/install/jobs/:id` reads and cancels the job (`{ ok: true }`). Relay or Direct
  SSH installs create no host link. Forward pairings wait for the forward to be ready before
  issuing a code or starting an SSH install job, creating neither on failure. Jobs stream logs,
  can be cancelled, time out, and are cancelled on hub shutdown.
- Persistence: `ssh-links.json` in the hub config directory stores targets, remote ports, desired
  state, and pairing fingerprints; process, connecting readiness, and error state are runtime
  observations. The database pairing row records the chosen connection transport.
- Process: one `ssh -T -R` child per open link with batch mode, `StrictHostKeyChecking=accept-new`,
  `ExitOnForwardFailure=yes`, `ServerAliveInterval=30`, and `ServerAliveCountMax=3`. It runs the
  fixed remote readiness marker/keepalive command; the link stays **Connecting** and is not
  reported **Not reachable** until SSH authenticates and the marker confirms sshd accepted the
  remote forward. Early exit, failed readiness, or a readiness timeout reports an error and retries
  while desired up. Shutdown terminates the process and waits.
- Adapter runtime: `clara-adapter-<kind> service status|start|stop|logs --json` backs status,
  lifecycle, and bounded log tails.
- Related: [panel/network.md](panel/network.md), [harness-adapters.md](harness-adapters.md),
  [hub-service.md](hub-service.md), [overview.md](../architecture/overview.md).

</details>
