<div align="center">

<a href="https://clara.kalenmichael.com">
  <img src="assets/clara-mark.png" alt="Clara" width="96" height="96" />
</a>

<h1>Clara</h1>

<p><strong>Your workflow. Your rules. Your agents.</strong></p>

<a href="https://github.com/kalenmike/clara/releases">
  <img src="https://img.shields.io/github/v/tag/kalenmike/clara?label=latest%20version&style=flat-square" alt="Latest version" />
</a>

<hr />

<p>The modular workspace for multi-harness coding agents.</p>

<img src="assets/clara-desktop.png" alt="Clara Desktop showing a thread, activity sidebar, and conversation panel" width="900" />

</div>

## What's included

Clara brings your coding agents together — on your machine, on a remote host, or
in a container — and lets you reach them from wherever you are.

- **Every agent, one place.** OpenCode, Claude Code, Pi, and Antigravity
  share the same Spaces and threads. More adapters are on the way.
- **Remote access without opening ports.** Reach your hub from anywhere through
  an end-to-end encrypted relay. No public IP, no port forwarding, no exposed
  machine.
- **Self-hosted by default.** The hub runs on your hardware. Your code,
  conversations, and credentials stay under your control.
- **Use our clients or build your own.** Start with the web, desktop, or
  terminal app — or build exactly what you need on the SDK and headless server.
- **Agents wherever they run.** Start and steer work locally, over SSH, or inside
  Docker containers from the same client.
- **Make it yours.** Install adapters, interfaces, and themes from signed
  registry sources, with plugin support on the roadmap, and keep the stack
  current with signed updates.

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
clara services panel start --open
```

Setup creates the hub owner account, starts the hub-server, and offers to install
a per-user login service. Optional services — engine, Lab, panel, web, and voice — are
off on a fresh install and are enabled or disabled per service with
`clara services <service> start|stop`. In the hub panel, pair a harness, then
pair the browser or desktop client you want to use. You can dismiss the Setup
modal and return from **Settings → Setup**.

For a terminal pairing code instead:

```bash
clara clients pair
```

Self-hosting details, relay setup, and headless installs are in the
[self-hosting guide](tools/docs/guide/self-hosting/index.md).

### Everyday commands

| Command                             | What it does                              |
| ----------------------------------- | ----------------------------------------- |
| `clara start` / `clara stop`        | Start or stop the local resources         |
| `clara status`                      | Show the compact active-only overview     |
| `clara services status`             | Show the full service table               |
| `clara log`                         | Follow the hub-server log                 |
| `clara services panel start --open` | Start the optional hub panel              |
| `clara clients pair`                | Print a browser pairing code              |
| `clara adapters install <kind>`     | Install and pair a harness adapter        |
| `clara registry install <package>`  | Install a package from a registry source  |
| `clara interfaces desktop install`  | Install or update Clara Desktop           |
| `clara update`                      | Verify and install a newer signed release |

`clara status`, `clara adapters verify`, and `clara adapters search` against a
live hub:

<p align="center">
  <img src="assets/clara-cli.gif" alt="The Clara CLI showing hub status, adapter verification, and adapter search" width="900" />
</p>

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

Contributions are welcome. Fork the repository, create a branch, make your
change, and open a pull request. For larger changes, open an issue first so we
can agree on the approach.

Please run the checks before opening the pull request:

```bash
pnpm install
pnpm check
pnpm build
```

Use [Conventional Commits](https://www.conventionalcommits.org/) for commit
messages. Repository layout and release tooling are covered in
[docs/development.md](docs/development.md).

## License

The source code in this repository is released under the
[MIT License](LICENSE.md).

The Clara name, logo, application icons, screenshots, and other brand assets are
not covered by that license.
