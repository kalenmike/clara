# Desktop app

## Summary

Clara runs as a native desktop app as well as a web PWA: the same web client in
a Tauri window, so spaces, projects, threads, chat, approvals, and settings
behave the same. It is a second build target, not a replacement — the web deploy keeps its
service worker and ships unchanged. See [install.md](install.md).

The same window carries the hub panel at `/hub` and Clara Lab at `/lab`,
both over the paired hub connection; the app runs neither service and has no
adapter install sidecar. Adapter installs run through hub-server.

## User flow

1. Run the one-line installer, download a desktop release installer, or build
   from the checkout. The installer adds the desktop app on GUI hosts.
2. Launch Clara. A first run [sets up the hub on this computer](desktop-setup.md).
3. Otherwise, paste a browser pairing code from the hub panel (or from `clara clients pair`) and
   connect.
4. Use Clara as usual: browse Spaces and Projects, start and steer threads, answer
   approvals, and read usage. A message link opens in the system browser.
5. Run `clara interfaces desktop install` to install or `clara interfaces desktop upgrade` to move an existing install to a newer release; Settings → Advanced shows the version.
6. Open **Hub** and use **Devices → Pair harness**. Installs run through the hub
   server with the same targets as any panel: **Hub machine**, hub Docker
   containers, hub SSH hosts, hub SSH links, **BYO Network**, and manual SSH. The
   install job streams its log in the panel. A `clara://adapter` link opens the
   same flow. See [harness-adapters.md](harness-adapters.md).
7. Open **Hub** from the connected app to use the hub panel in this window over
   the encrypted connection, without opening its loopback page.
8. Open **Clara Lab** from the sidebar to preview packages and drive a run by hand. The **Lab** link appears only while the hub reports the engine service reachable; a stopped lab offers **Start Lab** and a running error offers **Restart Lab** when the hub supervises a local lab, otherwise it shows the matching `clara services lab` command.

## Core business rules

1. One codebase, two artifacts. The web build writes `dist` with the service
   worker and manifest; the desktop build writes `dist-desktop` without them, so
   a native build cannot leak into a web deploy. The lab route is desktop-only:
   the web build omits it and Vite stubs the lab modules.
2. The app connects through the same hub and the same E2EE WebSocket as a
   browser. Its endpoint comes from the pairing payload, so relay and local-only
   codes both work without a desktop-specific URL.
3. Pairing, drafts, layout, and settings live in the webview's storage; installed
   themes live in `<config>/themes/` via the shell's file commands, shared with CLI
   installs and removed by Appearance delete.
4. Links are contained. Only `http`, `https`, and `mailto` leave the app: the
   desktop web client routes external anchor clicks through the shell's
   `open_external_url` command, while new windows stay denied and navigation interception keeps the same scheme gate as a fallback; the window keeps the deployed web CSP so no remote page is trusted inside the app.
5. A local hub can return on a different port after a conflict. The shell reads
   the shared runtime file and exposes it over Tauri IPC, and the client
   refreshes its stored local URL on boot and reconnect. Relay pairings keep
   their stored relay URL.
6. The app has no install runner of its own and stores no SSH keys or Docker
   credentials. Adapter installs are hub-server install jobs issued through the
   hub `/v1/install` API; the app only renders the panel, and host actions run on the hub host.
7. `clara://` is registered only for adapter links; the window is focused when
   one arrives, and a link received before the webview is ready is stored.
8. The app is a client, not a hub host. It never hosts the hub service, a panel listener, or a relay; first-run setup only asks the installed `clara` command to start the hub. `/hub` uses the same E2EE connection as chat: every panel view calls hub `/v1` APIs directly through `@clara/api-client`, sending the stored panel login token as `x-clara-panel-session`; there is no panel tunnel or `/panel/api/v1/*` dependency. It holds a panel login token but neither the served panel's HttpOnly cookie nor harness credentials. The bundled panel hides its title bar under the app header, hides **Go offline** through its host capabilities and shows **Sign out** in its place, and hides the controls that would cut its own connection while keeping the rest; see [panel/index.md](panel/index.md). Closing the window or quitting stops running work through the hub's closing routes rather than per-thread interrupts: closing work includes primary threads, running subthreads, and harness background jobs, stops only stoppable work, and records a stopped subthread's top-level parent for resume while leaving background jobs stopped.
9. The lab is a route, not a sidecar. `/lab` renders `@clara/lab`, calls `/v1/lab`, and uses hub-owned `/v1/lab/service` for status and start/restart decisions; the app runs no lab process and holds no engine token. See [orchestration/lab.md](orchestration/lab.md).
10. Notifications are native. The shell's `show_desktop_notification` command
    uses `notify-rust` to attach the Clara icon, map Error and Needs Input to a
    persistent critical notification, and emit a click event that focuses the
    window and opens the thread. Web Audio keeps the per-state sounds; Web Push
    is not part of the app. [Voice input](voice-input.md) uses a dictation app; [voice output](voice-output.md) uses the same hub-backed speech service as the web client, with streamed Web Audio playback on this device or host-device playback through the hub, and the shell exposes no speech commands of its own. [Wake word](wake-word.md) uses the local Blab server through fixed host commands, captures audio only locally while listening, supports opt-in wake-started speech monitoring/silence endpointing while keeping manual dictation on pause/resume, reports monitoring state until resume, and releases wake listening and any page-owned recording on page load/navigation, window close, or app exit.

## Edge cases

- A build host without Rust or the platform WebView development packages cannot
  produce an installer. The web build and deploy are unaffected.
- The Docker builder targets Debian 12 and produces Linux bundles only; macOS
  and Windows installers need their own hosts. AppImage bundling sets
  `NO_STRIP` and extract-and-run so linuxdeploy survives without FUSE.
- The AppImage bundles its own WebKit, while a checkout install uses the
  system's. An older WebKit cannot open the pairing database a newer one has
  used; the app says so above the pair form, and a build that uses the newer
  WebKit still connects with the existing pairing. The local `dev` test store
  publishes the Linux desktop as the raw `clara-desktop` executable from the
  same build instead of the AppImage, so a test upgrade uses the system
  WebKitGTK and keeps the existing pairing.
- Installers are unsigned, so the operating system may warn on first launch.
- There is no service worker, so the PWA install prompt, update banner, and
  cache-recovery action do not appear; Settings reports updates as installed
  with the app. Web Push needs a worker, so that row is hidden. Native
  notifications still alert and hold phone pushes while the window runs.
- The QR camera path depends on the webview exposing a camera; pasting the code
  always works. WebCrypto must be available, and pairing fails rather than
  silently degrading outside a secure context.
- A remote hub with no owner cannot be set up from `/hub`, because it starts no
  transport until the owner exists; create the owner on the hub first.
- A panel login can expire while chat stays connected; the panel asks for owner
  credentials again. When the panel service is off or unavailable, the served panel
  page and its gateway are unavailable; `/hub` keeps working while the hub is up
  because it calls the hub API directly over E2EE.
- When the hub reports the engine service off, the sidebar **Lab** link is
  hidden and `/lab` says Lab needs the engine. A stopped or unreachable Lab says
  it must be started and offers **Start Lab** only for a local supervised Lab
  (`controllable: true`); a running Lab with an engine/token error shows the
  readable error and **Restart Lab**, or the `clara services lab` command when
  the hub is standalone or the Lab is remote. A bookmarked `/lab` in a browser or
  PWA shows nothing because the route is not registered there.

## Out of scope

- Signed and notarized installers and an auto-updater.
- `clara://` browser-pairing deep links and single-instance forwarding.
- Running the hub service, a panel listener, or a relay inside the app.
- Running adapter install tooling in the app; installs are hub-server jobs.
- Running the lab service in the app or as a bundled sidecar.
- Window-state persistence, tray behavior, and mobile targets.

## Known gaps

- The in-app update surface is a status text until the native updater replaces it; `clara interfaces desktop upgrade` updates the installed build from the CLI.
- Desktop notifications use the platform service: Windows reports a click only while the toast is visible; macOS may use the deprecated path. Linux/Windows honor critical persistence; macOS follows app and System Settings behavior.

## Technical appendix

<details>
<summary>Build wiring and code locations</summary>

- `desktop.json` in the Clara config directory records the installed app. Registry installs write it with their source: Linux `dev` test builds install the raw `clara-desktop` executable as a `binary`, while official releases use `appimage`, `dmg`, `nsis`, or `msi`. `pnpm task desktop install` and `reinstall` replace it with a `binary` record that has no registry source, unless `--prefix` is set.
- `apps/desktop` owns the shell, Tauri configuration, and committed icons. It has no `build` script, so `pnpm build` stays a web/Node build. Build and install workflows are `pnpm task desktop ...`; see [../development.md](../development.md).
  The release workflow runs one platform per host; artifacts include
  `clara-desktop`. The registry maps DMG, AppImage, and NSIS installers onto
  official `desktop` interface artifacts, and the `dev` test store maps the raw
  Linux `clara-desktop` binary from the same build; `clara registry install clara/interfaces/desktop` reads that package; `clara interfaces desktop upgrade` resolves the newest candidate for the installed platform, installs only when newer, and records registry provenance. See [registry](registry.md).
- Vite's `desktop` mode disables `vite-plugin-pwa`, sets
  `build.outDir = dist-desktop`, and defines `CLARA_DESKTOP`; the web build is
  the default. `apps/web/scripts/check-bundle.mjs` asserts the split: `sw.js`
  and the manifest only in the web artifact, no harness SDK symbols, no chunk
  over budget, lab markers only in the desktop artifact.
- The window is created in Rust so navigation can be intercepted; CSP, window
  size, frontend path, and bundle identifier live in `tauri.conf.json`. The
  shell registers `show_desktop_notification` (`notification.rs`) and
  `focus_main_window`; the identifier is `com.kalenmichael.clara`, and changing
  it resets the webview's stored pairing. Notifications embed
  `icons/128x128.png` in the app cache for a `file://` URI and emit
  `notification-action` on click. The close guard owns `set_close_guard`, `acknowledge_close_request`, `cancel_close_request`, and `finish_close`; window close and app quit share one pending request and emit `clara-close-requested` with its ID, allowing an unacknowledged close after a two-second fallback so an unresponsive webview cannot trap the app. When the preference arms the guard, the web client checks `GET /v1/threads/closing` for running primary threads, running subthreads, and harness background work across online adapters and stops via `POST /v1/threads/closing/stop`; stops that fail keep the dialog open with retry or leave running, non-stoppable background work shows an advisory instead of retry or close anyway, and the shell fallback covers an unresponsive page. A closing stop marks a stopped subthread's top-level root closed for resume on the next client open while forks stay top-level, subthreads never resume independently, and background jobs stay stopped.
- The shell exposes `hub_runtime` through `withGlobalTauri`, and `apps/web/src/lib/desktop-runtime.ts` asks for the live local `wsUrl` on boot and reconnect. `local_hostname` feeds `desktopHostname()`, cached per app session with failures uncached, for Running's local match; browsers never read hostnames.
- The desktop web build installs a document-level external-link router from `apps/web/src/lib/desktop-links.ts`. It resolves `http`, `https`, and `mailto` anchors outside the app origin and sends them through the shell's `open_external_url` command with `withGlobalTauri`, covering chat Markdown, tool output, forms, onboarding, the hub panel, and Lab; browsers keep their `target="_blank"` new-tab behavior. `open_external_url`, navigation interception, and the new-window handler share the same scheme gate in `lib.rs`.
- `/hub` renders `@clara/panel`; every view calls hub `/v1/*` directly over E2EE via
  `@clara/api-client` with the stored panel token as `x-clara-panel-session`, and
  neither adds a listener or a panel tunnel. `/lab`
  renders `@clara/lab` and calls `/v1/lab`, which forwards to the lab service's `/api/*`;
  hub-owned `/v1/lab/service` status and start/restart routes sit before that tunnel. Both
  routes are registered only when `CLARA_DESKTOP` is set.
- Adapter installs are hub-server install jobs. The shell's `clara://adapter` watcher receives a link and forwards its code to the web client's pairing flow. Related: [hub service](hub-service.md) · [harness adapters](harness-adapters.md) · [panel](panel/index.md) · [lab](orchestration/lab.md) · [install](install.md) · [voice input](voice-input.md) · [voice output](voice-output.md) · [wake word](wake-word.md). Voice output no longer lives in the shell; the web client uses the hub voice API (`/v1/voice/*`) and Web Audio. Wake word lives in `apps/desktop/src-tauri/src/wake.rs` (`wake_check`, `wake_start`, `wake_monitor`, `wake_pause`, `wake_resume`, `wake_stop`, and normalized `wake-event` payloads including `monitoring`, `speech`, and `silence`), sharing Blab config in `blab.rs`. Its listener remains single-session, idempotent, latched while monitoring until `resume`, and released on disable, failure, page load/navigation, window close, or exit.

</details>
