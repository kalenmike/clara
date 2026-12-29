---
title: Security and privacy
description: What is encrypted, what the hub and relay can see, and how devices are revoked.
sidebar_position: 11
---

# Security and privacy

Clara keeps the harness password on the adapter machine and encrypts the
WebSocket payloads between each browser or adapter and the hub. This page
explains the boundary in plain language.

## The short version

- The browser never receives the harness password.
- The adapter adds harness authentication and is the only process that talks to
  the harness. The hub carries typed API requests to the harness that owns each
  thread or Project.
- Prompts, replies, tool output, and file content travel inside an encrypted
  WebSocket.
- Cloudflare and the relay see encrypted frames, frame sizes, timing, room
  metadata, and connection metadata. They do not see your conversation.
- Each paired device has its own key and can be revoked on its own.
- The hub, not the relay, authenticates each device or adapter and binds it to
  the connection that opened it. A relay grant is an extra outer
  check, not the identity.

## Where the keys live

When you pair a device, the browser generates a 256-bit key and stores it as a
non-extractable `CryptoKey` in IndexedDB. The raw key bytes are not written to
`localStorage`. The hub stores each device key encrypted at rest.

A pairing link carries a one-time enrollment token, not a long-lived key. The
token is valid for 10 minutes and enrolls one device. A second device cannot
reuse it.

The device fingerprint is a truncated hash of the key. The host can compare the
fingerprint in the hub panel with the terminal output after enrollment.

## What each party can see

| Party              | Can see                                                          | Cannot see                                         |
| ------------------ | ---------------------------------------------------------------- | -------------------------------------------------- |
| Browser            | Your threads, prompts, replies, and device key                   | The harness password                               |
| Adapter            | Harness URL and password, connection traffic, adapter credential | Other devices' keys                                |
| Hub service        | Connection traffic, device records, encrypted adapter credential | The harness password                               |
| Hub panel          | Status, device list, and configuration (sensitive values masked) | Decrypted messages in the panel                    |
| Relay / Cloudflare | Ciphertext, frame sizes, timing, room id, connection metadata    | Request bodies, prompts, replies, harness password |
| Push service       | A notification payload supplied by the hub                       | Your thread history                                |

The hub is a trust boundary: whoever runs it can read traffic in transit because
it routes requests between the browser and the adapter, and can start validated
adapter installs on the hub machine and its SSH targets. The adapter machine is
the other boundary: it holds the harness credentials and talks to the harness.
Pair only with a hub and adapter you trust.

## Installs and SSH access

The hub panel can start adapter installs on the hub machine, in Docker
containers on the hub machine, and over SSH from the hub machine. The hub
resolves the installer from a verified registry source and accepts only
validated harness kinds, targets, and install options from the panel; the panel
cannot supply a manifest, shell command, or arbitrary path.

SSH installs and host links use the hub machine's own SSH configuration and SSH
agent in batch mode. A new host key is accepted on first connection and a
changed key fails. Keys and passphrases stay on the hub machine and never reach
the browser or Clara Desktop. There is no password prompt, so unlock the key in
the hub machine's agent before installing over SSH. On Linux, a hub started by
its login service sees the SSH agent from your systemd user session, not one
that exists only in a terminal; load the key into that agent, or point your
shell at the same agent, before starting the forward. Copying the pairing
command with **BYO Network** still works when the hub has no SSH or Docker
access.

## Local and remote connections

A local pairing connects directly over `ws://` and never leaves the trusted
network. A relay pairing goes through Cloudflare and is still end-to-end
encrypted between the browser and the hub.

A page loaded over HTTPS cannot open a `ws://` socket. That is why remote
devices use the relay.

## Device revocation

The host can revoke one device or every device from the hub panel, with
`clara devices revoke <id>` or `clara devices revoke --all` on the hub host. A
revoked device is rejected on its next handshake or action, and its live
connection ends and its push routes are cleared. Deleting the record permanently removes it; later connections
are rejected as an unknown device. Forgetting or deleting a paired harness
revokes its adapter credential and ends its live adapter connection in the same
way.

If you lose a device, ask the host to revoke it. Disconnecting in Clara only
forgets the device locally; it does not revoke the key on the hub.

## Limits worth knowing

- Handshake v4 uses fresh P-256 ephemeral keys per connection, so recorded traffic
  cannot be decrypted later with the static device key alone.
- The relay accepts a signed grant per device or adapter, not a shared client
  token. A grant gates relay socket access but is not the encryption key. An
  attacker with a grant and no device or adapter key can open sockets and cause
  noise until it expires, not read traffic. Grants last thirty days and refresh
  on each connect.
- The hub also applies a per-device or per-adapter frame, byte, connection, and
  request budget on every transport. The budget is shared across reconnects and
  local or relay connections, so switching transports does not reset it. The
  relay keeps its tighter outer limits.
- Push delivery depends on the browser push service. A notification preview may
  show on a locked screen depending on your operating system settings.
- Voice input is off by default. When it is on, your browser may send the audio
  to its own speech service, such as Google for Chrome or Apple for Safari,
  outside Clara's encryption. The audio never goes to the hub; only the text you
  send does. In the desktop app, the dictation app you choose handles the audio.
- The hub panel is loopback-only. Do not expose it to the internet.

## Practical advice

- Use HTTPS for any remote Clara deployment.
- Revoke devices you no longer use.
- Keep the hub machine and Clara updated.
- Do not share pairing codes; they are single-use and short-lived for a reason.
- Treat the hub host as trusted infrastructure.

## Related

- [Connect a device](connect.md)
- [Self-hosting overview](self-hosting/index.md)
- [Relay setup](self-hosting/relay.md)
