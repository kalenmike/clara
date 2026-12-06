<div align="center">

<a href="https://clara.kalenmichael.com">
  <img src="assets/clara-mark.png" alt="Clara" width="96" height="96" />
</a>

<h1>Clara</h1>

<p><strong>Your workflow. Your rules. Fully yours.</strong></p>

<a href="https://github.com/kalenmike/clara/releases">
  <img src="https://img.shields.io/github/v/tag/kalenmike/clara?label=latest%20version&style=flat-square" alt="Latest version" />
</a>

<hr />

<p>The modular workspace for multi-harness coding agents.</p>

<img src="assets/clara-desktop.png" alt="Clara Desktop showing a thread, activity sidebar, and conversation panel" width="900" />

</div>

## What's included

Clara is a browser, home-screen, and desktop client for agent harnesses. A small
**hub** on your machine carries the connection to a paired **adapter**, which
owns the harness connection and keeps the harness password on its own host.
Traffic is end-to-end encrypted over a local WebSocket or the optional Cloudflare
relay.

| Component         | What it gives you                                                                                                                     |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| **Hub**           | Local service that pairs adapters and clients, stores state in SQLite, and carries encrypted traffic over a local WebSocket or relay. |
| **Web and PWA**   | Installable browser client for desktop and iPhone with an offline app shell, notifications, and themes.                               |
| **Clara Desktop** | Tauri shell around the web client with native notifications.                                                                          |
| **Terminal**      | Full-screen terminal client built on the client SDK.                                                                                  |
| **Adapters**      | Included adapters for OpenCode 2.1.x, Claude Code 2.1.325, and Pi 1.5.x, paired from the hub panel.                                   |
| **Registry**      | Signed sources for adapters, interfaces, and themes, with a hosted `official` source and a local `dev` source.                        |
| **Orchestration** | Optional deterministic pipelines, step policy, and Clara Lab.                                                                         |
| **Client SDK**    | Framework-agnostic runtime and React bindings for building another Clara client.                                                      |

### Interfaces

<div align="center">
  <table>
    <tr>
      <td align="center" valign="middle">
        <img src="assets/clara-app.png" alt="Clara on a phone" width="300" /><br />
        <sub>Clara on a phone</sub>
      </td>
      <td align="center" valign="middle">
        <img src="assets/clara-tui.png" alt="Clara in the terminal" width="560" /><br />
        <sub>Clara in the terminal</sub>
      </td>
    </tr>
  </table>
</div>

## Install

```bash
curl -fsSL https://registry.kalenmichael.com/install | sh
```

The installer detects your platform, verifies the signed release manifest and
archive checksum, and installs the `clara` command. On macOS, and on Linux and
Windows with a desktop session, it also installs Clara Desktop. Use
`--no-desktop` for a terminal-only install:

```bash
curl -fsSL https://registry.kalenmichael.com/install | sh -s -- --no-desktop
```

On Windows, use PowerShell:

```powershell
irm https://registry.kalenmichael.com/install.ps1 | iex
```

See [Install the Clara command](tools/docs/guide/get-clara.md) for the Windows
flags, direct release downloads, and signature details.

### What you need

- A machine to run the hub and the `clara` command.
- A harness machine with one of the included adapters, or your own adapter.
- A browser, installed PWA, or Clara Desktop.
- Optional: a Cloudflare account and domain if devices connect from outside your
  network.

## Setup

```bash
clara setup
clara status hub --open
```

Setup creates the hub owner account, starts the hub, engine, and web client, and
offers to install a per-user login service. In the hub panel, pair a harness,
then pair the browser or desktop client you want to use. You can dismiss the
Setup modal and return from **Settings → Setup**.

For a terminal pairing code instead:

```bash
clara pair hub
```

Self-hosting details, relay setup, and headless installs are in the
[self-hosting guide](tools/docs/guide/self-hosting/index.md).

### Everyday commands

| Command                        | What it does                              |
| ------------------------------ | ----------------------------------------- |
| `clara start` / `clara stop`   | Start or stop the local stack             |
| `clara status`                 | Show service health and versions          |
| `clara logs -f`                | Follow every service log                  |
| `clara pair hub`               | Print a browser pairing code              |
| `clara adapter install <kind>` | Install and pair a harness adapter        |
| `clara install <package>`      | Install a package from a registry source  |
| `clara desktop install`        | Install or update Clara Desktop           |
| `clara update`                 | Verify and install a newer signed release |

`clara status`, `clara adapter verify`, and `clara adapter search` against a
live hub:

<img src="assets/clara-cli.gif" alt="The Clara CLI showing hub status, adapter verification, and adapter search" width="900" />

`clara doctor` prints paths, versions, login service state, and the installed
desktop version. Adapters, the desktop interface, and themes come from
**registry sources**: the hosted `official` source, plus a local `dev` source
for development. The CLI, hub, and panel share `~/.config/clara/config.json`.
See the [registry guide](docs/features/registry.md) for coordinates and source
management.

## Documentation

- [User guide](tools/docs/guide/index.md) — pairing, threads, chat, settings,
  notifications, and desktop.
- [Install and self-host](tools/docs/guide/self-hosting/index.md) — the hub,
  adapters, relay, backups, and updates.
- [Internal documentation](docs/README.md) — architecture, feature specs, and
  development.
- [Shipped scope](docs/features/capabilities.md) — what is implemented, partial,
  or missing.
- [AGENTS.md](AGENTS.md) — the repository contract for coding agents.

Run the documentation site locally with `pnpm docs`; it serves the user guide at
`/guide/` and the internal docs at `/internals/`.

## Contributing

Clara is a pnpm workspace on Node 22, with Bun 1.4+ for the packaged command and
Tauri/Rust for the desktop shell.

```bash
pnpm task session start my-change
pnpm check
pnpm build
pnpm task session close my-change
```

Work happens in a task worktree under `../clara-worktrees`. The full workflow,
workspace layout, release commands, and tooling live in
[docs/development.md](docs/development.md). Agent-specific rules are in
[AGENTS.md](AGENTS.md).

## License

The source code in this repository is released under the
[MIT License](LICENSE.md).

The Clara name, logo, application icons, screenshots, and other brand assets are
not covered by that license.
