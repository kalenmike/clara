---
title: Desktop app
description: Run Clara in its own native window instead of a browser tab.
sidebar_position: 11.5
---

# Desktop app

Clara can run in its own native window as well as in the browser. The desktop
app is the same client: your hub, Spaces, Projects, threads, chat, and settings
are unchanged. It is an extra way to open Clara, not a replacement for the web app
or the home-screen install.

Clara Desktop is the single GUI install for using Clara: the chat client and the
hub panel share one window. The hub itself is still a service you run
separately, with the [Hub CLI](hub-cli.md) or a checkout install. The desktop
app does not run the hub service.

## First launch

If the hub is installed on the same computer but has no account yet, the app
sets it up for you:

1. Open Clara Desktop. It finds the hub and asks for a username and password.
2. Choose them once and select **Create account**. The first start can take a
   minute.
3. Clara connects by itself. You stay signed in to **Hub** as well.
4. Clara lists the coding agents it finds on this computer, such as Claude Code or
   OpenCode. Select **Connect** for each one you want, or **Skip for now**. If one
   still needs you to sign in, Clara tells you how.
5. Select **Continue** and choose the folder you want to work in. Clara creates a
   Space for it and opens a new thread, ready for your first message.

Clara connects to coding agents but does not install them. Follow the link to
install one, sign in to it, and select **Check again**.

Leave **Start the hub when I sign in to this computer** on if you also use Clara
from your phone or another computer.

If no hub is installed, Clara shows the command to install it. Run it in a
terminal, then select **Check again**. If your hub is on another computer, select
**My hub is on another computer** and [paste a pairing code](connect.md). A hub
that already has an account always asks for a code.

## Download an installer

Desktop releases carry native installers built on each platform:

- **macOS:** a `.dmg` for Apple silicon and one for Intel.
- **Linux:** a `.deb`, an `.rpm`, and an `.AppImage`.
- **Windows:** an `.msi` and an `.exe` installer.

Download the file for your platform from the release's assets and check it
against the release's `SHA256SUMS`. Installers are unsigned for now, so the
system may ask you to confirm the first launch. After downloading the AppImage,
make it executable with `chmod +x`.

## Build an installer

Build from a checkout when you want to change the app or a release does not
cover your platform.

### Linux with Docker

Docker builds the Linux bundles and copies them to the `dist/desktop` folder.
This is the easiest path when the machine lacks the WebView development
packages.

```bash
pnpm task desktop docker                      # deb, rpm, and AppImage
pnpm task desktop docker --bundles deb,rpm    # narrower bundle set
pnpm task desktop docker --platform linux/amd64
```

The first build downloads the Rust toolchain and crate sources and takes a
while; later builds reuse the Docker cache. The container is based on Debian 12,
so the bundles target Debian 12 and newer distributions. Docker cannot produce
macOS or Windows installers.

### On the host

For macOS and Windows, build on that operating system. The machine needs the
Rust toolchain and the WebView development packages for its operating system
(WebView2 on Windows, WebKitGTK on Linux, the system WebKit on macOS).

```bash
pnpm install
pnpm desktop:build       # installer for the current operating system
pnpm desktop:build:app   # app bundle only, no installer
pnpm desktop:dev         # development window with hot reload
```

Installers from host builds are unsigned too, so the system may ask you to
confirm the first launch.

## Install from a build

On Linux, `pnpm task desktop install` installs the newest build for the current user
without root. It copies the app into `~/.local`, adds a menu entry and icons,
and registers `clara://` links:

```bash
pnpm task desktop install            # install from this checkout
pnpm task desktop install --dry-run  # print the plan first
pnpm task desktop uninstall          # remove it again
```

The script installs an existing build only. It uses `dist/desktop` from the
Docker build first, then the output of a build made on this machine; run
`pnpm task desktop docker` or `pnpm desktop:build` first. Use `--from <dir>` to
install another build and `--prefix <dir>` to install somewhere other than
`~/.local`.

Launch Clara from the application menu or with `clara-desktop`. Removing the app
keeps pairing and drafts; `pnpm task desktop uninstall --purge` removes those too.

Windows and macOS installers already install for the current user, so the script
does not handle them: open the `.exe` or `.dmg` from the build output.

## Pair the app

Pairing works the same way as the browser:

1. Open the hub panel and choose **Clients → Pair client**.
2. Copy the pairing code.
3. Open Clara, paste the code on the connect screen, and connect.

`clara clients pair` prints a code too. A pairing link opens the web app, so paste
the code when you are using the desktop app. The QR button needs a camera that
the system webview exposes; pasting the code always works.

## Open the hub panel

The app includes the hub panel for the hub you are connected to. Choose **Hub**
in the app and sign in with the hub owner's username and password. You do not
need to open the hub's loopback address, and a remote hub works the same way
once the app is paired.

**Keep me signed in** is on by default, so the app remembers the sign-in on this
computer until you choose **Sign out**, change the password, or the connection
expires after 30 days without use (90 days at most). The password itself is not
saved; your system password manager can save it for you.

The panel shows hub health, paired harnesses, threads, clients, network
transports and traffic, logs, the store, and settings in the same views as the
hub host's own page. The app header replaces the panel's own title bar. Adapter
installation works from the Devices view and runs through the hub server, with
the same Hub machine, Docker, SSH, and copy-command targets as a browser panel.
The **Interfaces** view manages Desktop and Terminal installs on the hub host,
and **Network → Services** controls optional host services. A `clara://adapter`
link opens the Devices view with the code ready.

A few controls belong only to the hub host: **Go offline**, the local
connection switch that carries this app, and relay target or room changes.
**Go offline** is hidden in the app by its host capabilities and **Sign out**
appears in its place; the transport switch and relay edits are hidden because
they would cut or redirect the app's own connection. Use the hub host's own
served panel or `clara network offline --yes` from the hub host CLI when you
need to take connections offline. **Show sensitive data** lives under
Settings, and **Refresh** sits first in the status bar.

### First run

- **A hub on this machine:** create the owner account once in the hub's own
  panel, then pair this app.
- **A remote hub:** the host creates the owner before pairing. The app cannot
  create the first owner over a remote connection.

## Open Clara Lab

Clara Lab is a developer workbench for the orchestration engine. It previews a
package's steps, prompts, policy, and source files, and it lets you drive a run
by hand. It is for people writing custom pipelines, not for everyday chat. It
follows Clara's theme and mode, so it matches the window around it.

Clara Lab needs a lab service running next to the engine; the **Lab** link in
the sidebar appears only while your hub reports the engine service reachable.
Start the lab on the engine host:

```bash
clara services lab start
```

When you open **Lab** and the service is stopped, the page says it must be
started. If your hub manages a local Lab service, use **Start Lab** there;
otherwise run the command above on the engine host. If the Lab is running but
reports an engine or token error, the page shows that error and offers **Restart
Lab** when the hub can control the local service, or shows `clara services lab
restart` for a remote Lab or standalone hub.

The app reaches that service through your hub, so Clara Lab works with a remote
hub and a remote engine as long as the hub can reach the lab service. When the
hub and the lab service are on different machines, set the hub's lab address and
shared token and allow the remote bridge on the lab host. The
[Orchestration](self-hosting/orchestration.md) page has the steps.

Clara Lab is not part of the browser app or the home-screen install. It is
available in Clara Desktop only.

## Close with running threads

**Settings → Preferences → Closing with running threads** decides what happens
to active work when you close the window or quit Clara. Active work includes
running threads, subthreads that an agent started, and background jobs such as
backgrounded shell commands, monitors, and background subagents:

- **Ask every time** checks every connected adapter and asks if any work is still
  running.
- **End all threads** stops running threads and subthreads, and background jobs
  that can be stopped, without asking, then closes.
- **Leave running** closes without asking and lets the work continue. This is the
  default.

When Clara asks, you can choose:

- **End all threads** stops every running thread and subthread, including work
  started from another device, plus background jobs that can be stopped, and then
  Clara closes.
- **Leave running** lets Clara close and leaves the work running.
- The **X** dismisses the prompt and returns to Clara without closing.
- **Don’t ask again** saves the option you close with, so Clara does the same
  next time. Change it in Settings at any time.

If Clara could not stop some threads or subthreads, it says how many are still
running and lets you try again or leave them running. Some background jobs cannot
be stopped by their adapter; Clara says they will keep running instead of offering
to try again or close anyway.

If **Resume interrupted threads** is on and closing stops a subthread, Clara
remembers the top-level parent thread and resumes it the next time you open Clara
Desktop with a message to continue and restart any stopped delegated work.
Subthreads are never resumed on their own, background jobs stay stopped, and
forked threads count as top-level threads that may resume. With Resume interrupted
threads off, everything stopped stays stopped. The setting applies to this app
installation only; browser tabs and the home-screen app do not ask.

## Dictate with Hex

On Linux, the composer's microphone button can use Hex,
a dictation app that turns speech into text on your computer.

1. Open Hex and finish its setup.
2. In Clara, open **Settings → Voice → Voice input**, choose **Hex**, and
   turn on **Use voice input**.
3. In the composer, hold the microphone button while you talk, then release to
   send, or tap it to start and again to keep the words in the draft.

Hex sends the text straight to Clara, so it does not matter which field is
focused. The microphone menu changes the microphone Hex uses everywhere. If you
leave the thread while dictating, that recording is discarded.

## Read replies aloud with Blab

Voice output is available in Clara Desktop only. Install and start the separate
Blab speech server on the same computer, then turn it on in
**Settings → Voice → Voice output**. Blab plays audio on this computer,
and the audio never goes to your hub. See [Voice output](voice-output.md).

## What is different

- The app has its own window, taskbar or dock icon, and install location.
- Build and version details, including the `Clara Desktop` label, live in
  **Settings → Advanced**; hover the header's Clara mark to see the surface,
  version, and build time in place.
- Links in messages and other external links open in your default browser
  instead of replacing Clara.
- There is no install prompt, service worker, offline shell, or update banner.
  To update, install a newer build or run `clara interfaces desktop upgrade`
  (it resolves the newest release for this platform and only installs when it is
  newer). The reload control on the pairing screen reloads the bundled app; it
  cannot fetch a newer one.
- Clara uses your operating system's notifications. Turn them on in Settings,
  and click one to focus the app on that thread. Attention sounds still play while
  the window is running.
- Web Push is not available, because the app has no service worker; the push row
  is hidden. A visible window holds mobile pushes while you are at the desk.
- Pairing and drafts belong to the app installation. Removing the app removes
  them, so pair again after reinstalling.

Everything else, including end-to-end encryption, approval prompts, and cost
reporting, matches the web client.

To run the hub itself as a local service, see the [Hub CLI](hub-cli.md).
