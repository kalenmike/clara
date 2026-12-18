---
title: SSH host links
description: Hub-owned reverse forwards, remote adapter control, and logs.
sidebar_position: 6
---

# SSH host links

## Summary

An **SSH host link** is one hub-owned reverse forward to a machine. The hub runs
`ssh -N -R` to make a configured remote loopback port reach the hub’s live local
HTTP port. Adapters on that machine dial the forwarded port, so their traffic
reaches the hub through SSH instead of the relay. The link also owns fixed
service control for the installed adapters on that host and bounded logs for the
forward and adapters.

## User flow

1. In **Network → SSH host links**, add a link with an SSH config alias or an
   explicit hostname, optional user and SSH port, and the remote port adapters
   will dial. The local target is always the hub’s current local port.
2. **Open** starts the reverse forward and starts every adapter attached to the
   link through that adapter’s fixed service command. **Close** stops those
   adapters first, then closes the forward.
3. Stopping one adapter from the link card leaves the forward open. With no
   running adapter the link is **Open**; with an adapter running on the host and
   authenticated to the hub it is **Running**.
4. In **Hosts → Pair Harness**, choose **SSH forward** and select a link. The
   hub ensures the link is open, configures the adapter to dial
   `ws://127.0.0.1:<remotePort>`, and records the pairing fingerprint so the
   adapter appears under the link after enrollment.
5. **Logs** fetches the SSH forward output and the adapter log tail through a
   fixed service command. The view keeps the last fetched adapter entries and
   reports the error when the host cannot currently be read.

## Core business rules

1. **One link per host and remote port.** All adapters on that host share the
   forward. Duplicate host and remote-port combinations are rejected.
2. **Desired and observed state stay separate.** Persisted configuration stores
   only the target and `desired: up | down`; process state, last error, and logs
   are runtime observations. A hub restart resumes links whose desired state is
   up, and pausing connections pauses every link without changing that state.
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
   config. Remote forwarding binds to loopback. Keys and passphrases are never
   stored by the hub.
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
- **Adapter stopped while the link is open** — the link remains **Open**.
- **Hub port changes** — newly opened forwards use the live local port; the
  remote configured port stays unchanged.
- **Adapter log unavailable** — return the last cached tail with an error.

## Out of scope

- Arbitrary remote commands, file browsing, or interactive shells.
- Binding a forward beyond remote loopback (sshd `GatewayPorts`).
- Executing adapter install jobs from the hub; the existing install path still
  runs the installer.

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Panel API: `GET|POST /panel/api/v1/ssh-links`, `PATCH|DELETE
/panel/api/v1/ssh-links/:id`, `POST .../:id/open|close|refresh`,
  `POST .../:id/adapters/:harnessId/start|stop`, and `GET
.../:id/logs?source=link|adapter&harnessId=...&limit=...`.
- Pairing: `POST /panel/api/v1/install` accepts `transport: "ssh-forward"` and
  `hostLinkId`; the hub derives the fixed `ws://127.0.0.1:<remotePort>` URL.
- Persistence: `ssh-links.json` in the hub config directory stores targets,
  remote ports, desired state, and pairing fingerprints.
- Process: one `ssh -N -T` child per open link with batch mode, exit on forward
  failure, and keepalives. Shutdown terminates the process and waits.
- Adapter runtime: `clara-adapter-<kind> service status|start|stop|logs --json`
  backs status, lifecycle, and bounded log tails.
- Related: [panel/network.md](panel/network.md), [harness-adapters.md](harness-adapters.md),
  [hub-service.md](hub-service.md), [overview.md](../architecture/overview.md).

</details>
