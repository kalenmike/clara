# Desktop first-run setup

## Summary

On a first run the desktop app finds the hub on the same computer, creates its
owner account, connects without a pairing code, signs in to the hub panel,
connects a first harness, and opens a first project.
`clara setup`, `clara clients pair`, and the panel's own setup are unchanged.

## User flow

1. Open Clara Desktop. With no stored pairing, it looks for a hub on this computer.
2. A hub with no account shows **Create your hub account**. **Create account**
   starts the hub, creates the owner, adds the login service unless **Start the
   hub when I sign in to this computer** is off, and connects.
3. A hub whose owner was reset on this computer asks for a new password, then
   connects the same way.
4. A stopped hub offers **Start hub**. One too old for this shows `clara upgrade`.
5. With no hub, a dialog shows the install command and **Check again**.
6. After the account is created, **Connect a coding agent** lists the harnesses
   installed on this computer. **Connect** installs that adapter and waits until it
   is online. Missing harnesses link to their own install page. **Skip for now**
   leads to the app.
7. **Continue** asks for a project folder, typed or browsed. **Open project**
   creates a Space named **My space** with this device and the folder, then opens a
   new thread.
8. A hub that already has an account, or **My hub is on another computer**, leads
   to the pairing-code form in [connection](connection.md).

## Core business rules

1. Pairing without a code happens only while creating the hub account or
   completing an owner reset. Every other hub needs a code, so a disconnected or
   revoked app cannot pair itself again.
2. Creating the account and issuing the code are one action. Nothing the app can
   call issues a code for a hub that already has an owner.
3. Success is silent; only problems are shown. A login service that could not be
   installed is a warning and does not stop setup.
4. The app keeps the revocable panel login, never the password.
5. The app only asks the installed `clara` command to act. The hub runs as its own
   service and outlives the app.
6. Setup is desktop-only. The web build replaces the screens with a stub, and the
   bundle check fails if any of it reaches the web artifact.

7. Clara installs adapters, never a harness. Detection reads the PATH the user's
   shell sets up and the directories harness installers use, because a hub started
   at login has neither. Local adapter installs run with the same PATH.
8. A reset hub skips the harness step; it was set up before.

## Edge cases

- **Harness connected but not usable**, such as Claude Code signed out: its row
  shows the reason the hub reports and **Check again**.
- **Adapter install fails**: the row shows the reason, the install log, and **Try
  again**. Leaving the step does not stop an install that is running on the hub.
- **Folder cannot be added**: the reason shows and the next try reuses the Space.
- **No connected harness can work yet**: the project opens on the Space's start view
  instead of a thread.
- **Hub without harness detection**: nothing is listed; connect one in **Hub**.
- **Account created but not connected**: **Try again** reuses the same code for its
  ten minutes. Closing the app first means pairing with a code.
- **Hub started with a setup token**: the form asks for the token.
- **Hub in Docker, under another OS user, or without the `clara` command**: it is
  not detected; use a code.
- **Computer that only runs an adapter**: it shows the code form.
- **Unreadable pairing store**: setup does not run and the connection error shows.

## Out of scope

- Installing the hub from the app.
- Installing or signing in to a harness.

## Technical appendix

<details>
<summary>Code and commands</summary>

- Headless logic: `packages/client/sdk-onboarding`; see
  [SDK](../architecture/sdk.md#first-run-setup).
- Screens: `apps/web/src/components/desktop-onboarding`, mounted by `ConnectPage`.
  The web stub is `apps/web/src/lib/desktop-onboarding-absent.tsx`.
- Shell: `apps/desktop/src-tauri/src/onboarding.rs` exposes `onboarding_status`,
  `onboarding_start`, and `onboarding_claim`. Each runs `clara onboard` with fixed
  arguments and returns its JSON. The password goes over stdin.
- Command: `clara onboard status|start|claim [--no-service]`. `status` reports
  `needs-owner`, `reset-pending`, `stopped`, `ready`, or `adapter-host`. `claim`
  reads `{ username, password, token? }` from stdin and returns the panel login
  with a local pairing code. It is a separate command, so an older CLI rejects it
  instead of running setup.
- Harnesses: `GET /v1/install/harnesses`, then the pairing and install-job routes in
  [harness adapters](harness-adapters.md). A Windows hub installs with
  `clara adapters install`, because it has no `sh`.
- Related: [desktop](desktop.md) · [connection](connection.md) · [hub service](hub-service.md)

</details>
