---
title: Harness adapters
description: Pair a harness adapter with your Clara hub.
sidebar_position: 7
---

# Harness adapters

Clara reaches a harness through an adapter. The adapter runs on the harness
machine, connects out to the hub, and carries your threads. Normally the hub
never opens a port on the harness machine; when you pair an adapter in **Forward**
connection mode, the hub opens an SSH reverse forward to the host’s loopback port
and the adapter connects through that link. This release includes the OpenCode,
Claude Code, Pi, and Antigravity adapters; the hub and web client are harness-neutral.

| Harness     | Install                                           |
| ----------- | ------------------------------------------------- |
| OpenCode    | `clara-adapter-opencode install --pair <code>`    |
| Claude Code | `clara-adapter-claude install --pair <code>`      |
| Pi          | `clara-adapter-pi install --pair <code>`          |
| Antigravity | `clara-adapter-antigravity install --pair <code>` |
| Codex       | `clara-adapter-codex install --pair <code>`       |

Inside the Clara repository you can use
`clara adapters install opencode --pair <code>`,
`clara adapters install claude --pair <code>`, or
`clara adapters install pi --pair <code>` instead. You can also resolve a package
by coordinate across your registry sources:

```bash
clara registry install clara/adapters/opencode
clara registry install clara/adapters/opencode --registry dev
```

## Pair an adapter

1. Open the hub panel's **Devices** view and choose **Pair harness**.
2. Pick the harness card: OpenCode, Claude Code, Pi, or Antigravity. No harness is selected
   by default. Then choose a **Target** in the filterable Local/Remote list. The
   target list comes from the hub machine, not from the browser or desktop
   running the panel. Local shows **Hub machine** and the hub machine's Docker
   containers. Remote offers **BYO Network** for a manual install, SSH hosts
   configured on the hub machine's `~/.ssh/config`, hub SSH links, and
   **SSH - Enter manually**. Empty target sources are hidden; manual entry
   remains.
3. Expand **Advanced** to choose a **Connection mode** and, when needed,
   **WebSocket URL**. **Relay** is offered only when the hub has a configured,
   effective relay; SSH targets default to Relay when usable and otherwise
   **SSH reverse forward**. **Direct** appears when the target can reach a hub
   listener. A local adapter on the hub machine uses loopback automatically.
   Otherwise choose a detected hub address under **WebSocket URL**, or **Enter
   manually** to enter a hostname or IP and port; the complete address is shown
   below the fields. If the hub listens only on loopback, non-local targets
   cannot use Direct. Open **Network → Local transport → Listen on** to add a
   reachable listener. For an SSH target, **SSH reverse forward** uses the hub
   machine's SSH connection and has a remote-port field (default 8788).
   Entering SSH details manually creates a host link on first use; later
   pairings to the same host reuse that link and its forwarding port. The link
   and its Start/Stop controls appear under **Devices**. Keys and passphrases stay
   on the hub machine; the hub uses its SSH config and agent in batch mode, with
   no password prompt, and accepts a new host key on first connection while
   rejecting a changed key.
4. **Harness Configuration**, also in **Advanced**, holds harness-specific settings. Every
   harness accepts an optional binary path or command, and OpenCode also
   accepts an optional server URL. Paths are interpreted on the target, so leave
   a path blank to discover the harness on its PATH. If no OpenCode
   server answers, the adapter starts its own local server from that command.
5. For a hub target, start the install from the panel. When the target uses
   **SSH reverse forward**, Clara first waits for the forward to connect; if it
   cannot connect, the panel shows the error and starts no install. The hub runs
   the install as a job and shows **Installing via SSH**, **Installing in
   Docker**, or **Installing on the hub machine** while it runs, with the
   streamed install log below the button. You can cancel the job; it times out
   if it stalls, and the hub cancels running jobs when it shuts down. The hub
   uses its own machine's SSH config and agent for SSH installs and its own
   Docker socket for containers; keys and passphrases never enter Clara or reach
   the browser or desktop. Unlock the key in the hub machine's agent first,
   because there is no password prompt. Choose **BYO Network** to skip automatic
   installation and go straight to the code and command.
6. Open **Pairing details** to copy the command, including when choosing
   **Generate Code** instead of an automatic install. Run it on the machine that
   hosts the harness. For a container, run it inside the container. The install
   command resolves the adapter from its registry source; the repository
   command works from a Clara checkout.
7. If the code cannot be created, check the adapter's source in **Store**. A
   hub without SSH or Docker access can still pair **BYO Network** and run the
   command where the harness is.
8. The installer looks for the harness and starts a user service, or a
   background process when systemd is not available. A hub-machine, Docker, or
   SSH install also starts the adapter itself and waits for an authenticated link
   before it reports success. Return to Clara: the pairing card changes to
   **Connected** when the adapter registers. If the adapter cannot start or
   connect, the install card shows the adapter state and log and the install
   fails instead of claiming success. When it connects it appears in **Harness
   Adapters** and its traffic counters start. If harness access is disabled, the
   page shows **Off** instead of a live state.

The installer keeps its output short. It prints the download, then a short
summary for the harness, pairing, plugin, and service. The full step trace is
written to `install.log` beside the adapter's runtime log; the summary names the
path. Pass `--verbose` to the install command to print every step instead, or
`--quiet` to show only warnings and errors.

On the hub host, `clara adapters pair <kind>` issues an adapter pairing offer
through the hub API without installing anything. `--harness <kind>` is accepted
as an alias for the kind argument. Use `--transport local|relay|docker` and
`--ws-url <url>` to choose how the adapter reaches the hub, `--install` to
include install instructions, and `--json` for machine-readable output.
`clara adapters pair --cancel <pairing-id>` cancels an unused code.
`clara adapters install <kind>` without `--pair` also asks the running hub for
its code, while an explicit `--pair <code>` installs without contacting the hub.

Adapter codes are only for the installer. To pair a browser, use
**Clients → Pair client** in the panel, or the separate code or link printed
by `clara clients pair`. An adapter code starts with `clara-harness1_`; a browser
code starts with `clara1_`.

### SSH reverse forwards

A Forward pairing creates one reverse forward for its SSH host; later adapters
on the same host reuse that forward and remote port (default 8788). Before
issuing a pairing code or starting an SSH install, Clara waits for the reverse
forward to connect. The link shows **Connecting** while SSH authenticates and
the remote host confirms the forward; **Connecting** is not reported as **Not
reachable**. If the forward cannot be established, the pairing stops with an
explicit error in the panel and no pairing code or install is created. Check
that the host is reachable and your SSH key or agent is unlocked on the hub
machine, then choose **Start forward** on the host link when it is shown or
retry the pairing; a failed forward keeps retrying while it is desired up. A
hub started by its Linux login service uses the SSH agent from your systemd
user session, so load the key there rather than only in a terminal.

The forward appears inside the host’s **Devices** card, just below the host
name. Its one button shows the next action: **Start forward** opens the
forward, waits for it to become ready, and then starts every adapter attached to
that link; once the forward is up it reads **Stop forward**, which stops those
adapters and then closes the forward. To remove the forward, open the **⋯** menu
in its corner and choose **Remove forward…**. Stopping one adapter from the host card leaves the forward open, which
is shown as **Open**; **Running** means an adapter is running on the host and
connected to the hub. If an attempt exits early, fails, or times out, the link
shows the error and retries while desired up. Open the **Logs** heading under the forward to see the SSH connection
output and bounded adapter log tails; the last fetched adapter log stays visible
if the host becomes unreachable. Installing over SSH with Relay or Direct does
not create a forward.

### The Harness Adapters table

The **Harness Adapters** card lists every paired adapter and is always
expanded. Each adapter takes two rows, with the harness logo spanning both. The
first shows the harness name and version, whether it connects **local**, over
the **relay**, or through a **forward**, when it was last seen, its request count, separate **IN**
and **OUT** data-transfer rows in MB, and a settings icon. The second shows the adapter
version as `v0.0.0`, an **Update** button only when a newer release is published,
and a refresh icon under **Last seen**.

The table has no status dot. An online adapter shows traffic in **Requests** and
**Data transfer**. An adapter you stopped and that has confirmed it is no
longer connected shows **Offline**, and that state stays quiet. An adapter you
asked to start but which does not connect in time shows **Error**, as does one
that stays connected after you stop it, comes back after it was confirmed
stopped, or loses its connection while it should be running. **Error** replaces
the traffic columns and explains the reason in the adapter details. Starting
and Stopping appear while those requests are being confirmed. Adapters you
stopped earlier are recognised from Clara's local service choices as already
**Offline**, without needing a fresh Start and Stop. A forgotten
adapter shows **Forgotten**. Rows are sorted online first, then error, then
offline, with forgotten adapters at the bottom.

The refresh icon runs a health check against that adapter's harness. The
settings icon opens the adapter details: identity, device and connection type,
connected and added times, last seen, fingerprint, protocol, registry source, and a
**Warn when offline** checkbox with **Save** and **Forget**. Turn the warning off
for an adapter you start only when you need it; it does not hide a Start or Stop
request that failed, or an adapter that returned after being stopped. **Forget** revokes the credential
and keeps the identity and Clara metadata, so the adapter moves to the bottom of
the table with the warning disabled and only **Delete** available. **Delete**
removes the forgotten record permanently.

### Registry sources and provenance

Adapters install from **registry sources**: the hosted `official` source plus
any source you add. The CLI, hub, and panel share one list, so a source you add
with `clara registry` appears in the panel's **Store**, and the
reverse. Store shows each source's status, priority, trust, signature, and
package counts, plus a read-only catalog of the verified packages.

The adapter records the source it came from. When Clara offers **Update**, the
adapter downloads from that source, verifies it, and reconnects with the same
pairing. A trusted source with a higher priority wins when two sources publish
the same adapter; the others are shown as shadowed. An untrusted source cannot
publish the `clara` provider, so its adapter packages are ignored.

Each adapter has its own version line. The official registry keeps every
published stable version, so `clara registry install clara/adapters/<kind>@<version>` installs a listed
version when a harness needs an older release. See
[Install the Clara command](get-clara.md#registry-sources).

### Which host is this harness on?

Each adapter reports the machine it runs on. The **Devices** cards group
adapters by host and mark each as **local**, **SSH**, or **Docker**; the adapter
settings show the same connection type, and the new-thread directory
picker shows the hostname beside the harness name. An adapter inside a container
reports the container hostname and is marked as a container. This tells two
adapters of the same kind on different machines apart. An offline adapter keeps
the last hostname it reported.

### Direct access

By default the hub accepts local adapters on loopback only. To pair a local
Docker container, a machine on the same network, or a container on another
machine without the relay, open **Network → Local transport** and choose:

- **This machine only** — loopback. A harness on the same computer works.
- **This machine and local Docker containers** — loopback plus the Docker
  bridge. A local container can reach the hub; other machines cannot.
- **All interfaces** — the LAN, Docker, and loopback. Use this for an SSH host
  or a container on another machine on your network. Open the local WebSocket
  port in your firewall and only expose it to networks you trust.
- **Custom address** — loopback plus an address you type.

The same choice can be set at startup with `CLARA_LOCAL_ACCESS` (`loopback`,
`docker`, `lan`, or `custom`) and `CLARA_LOCAL_BIND_HOST` for a custom address.
Changing it from the panel restarts only the local listener; already paired
devices reconnect. For Docker Desktop, use **All interfaces** and the
`host.docker.internal` address, or use the relay. For a container on a remote
Docker host, run the install command inside the container over SSH, for example
`ssh user@docker-host "docker exec -i <container> sh -lc '<command>'"`; the
container still needs a reachable hub address, so use the LAN address or the
relay. Public or cloud installs should use the relay.

### Manage the adapter from its machine

The adapter installer links `clara-adapter-<kind>` into your user bin directory
(`~/.local/bin`, or `%LOCALAPPDATA%\Clara\bin` on Windows), so you can run its
local commands from a terminal even when the full Clara command is not installed:

```bash
clara-adapter-opencode status
clara-adapter-opencode upgrade --check
clara-adapter-opencode upgrade
```

The installer also writes the same local install record `clara adapters install`
writes, so `clara status` shows the adapter when the Clara command is installed.

Run `clara-adapter-<kind> serve` to run the adapter in the foreground, or
`clara-adapter-<kind> start` to start its installed user service or background
process. Running the adapter command with no subcommand prints help and exits
non-zero; it does not start the adapter.

An installed user service appends its stdout and stderr to the adapter log. Both
`clara adapters log <kind>` and `clara-adapter-<kind> service logs` read that
log, so they show startup, connection, and warning messages for a running
service as well as for one started as a background process.

On a machine that only carries an adapter, you can also bring the full command
in on demand:

```bash
clara-adapter-opencode clara install   # download and verify the signed CLI
clara-adapter-opencode clara status    # run the real `clara status`
```

After that, `clara status` shows the hub endpoints reported by the adapter, lists
every adapter paired with the hub (including ones on other machines), and gives
each machine a device row with its runtime and shared runner state. `clara update`
checks the command and installed components; `clara upgrade` installs newer
releases. To manage the adapter through Clara
from the start, use `clara adapters install <kind> --pair <code>` with a code from
the hub host. `clara adapters list`, `start`, `stop`, `log`, and
`clara adapters <kind> upgrade` stay local (the compatibility form
`clara adapters upgrade <kind>` still works). The service commands belong to the hub host; run `clara start`,
`clara stop`, or `clara restart` there. `clara setup` is the explicit way to
create a hub on the adapter machine too.

Restarting the hub does not require restarting the adapter. A running adapter
keeps retrying the link and returns to **Online** on its own once the hub is
back; `clara adapters start <kind>` is only for an adapter process that is
actually stopped. Global `clara adapters stop` stops every installed adapter
without changing which ones start with the stack; `clara adapters start` and
`clara adapters restart` act only on adapters you have turned on.

### Adapter in Docker

When the adapter runs in a container, the hub panel still shows it as paired and
online. To see it in `clara status` and manage it from the host, record the
container once:

```sh
clara adapters install opencode --container clara-adapter-opencode
```

Clara reads the container's entrypoint and config location, asks the adapter
for its version inside the container, and records it without a host install
path. `clara status`, `clara adapters list`, `start`, `stop`, `log`, `status`,
and `verify` then address the container. Upgrading means rebuilding and
recreating the image; `clara adapters remove opencode` stops the container and
forgets the record but leaves the container and its volumes in place.

A panel install starts the adapter inside the container and waits for it to
connect. That process lasts as long as the container; to keep the adapter
running when the container is recreated, run it as the container's command or
under a supervisor.

### OpenCode

The adapter uses the machine's local OpenCode background service
(`opencode serve --service`, registered in OpenCode's `service.json`) for local
sources: the optional URL or `OPENCODE_URL` left unset, a URL discovered from
that registration, or the local default service URL. If the background service
is not running, the adapter starts it with `opencode service start` and
connects to the freshly registered URL and password. It reads the registration
dynamically, so when OpenCode restarts, replaces, or upgrades the service, the
adapter follows the new endpoint and live updates reconnect. The adapter log
states whether the active server is the configured server, the local service,
or a managed private server, with PID and URL where available. Connection
status changes are logged at info level, and fallback and experimental-version
warnings at warn level.

A managed private server on loopback is only a fallback when no local
background service can be started (for example an older or unsupported OpenCode
CLI or a disabled service) or when an explicit configured server URL is
unreachable. If neither a server nor a binary is found, the installer asks for
the OpenCode URL, username, and password, then retests before saving. The
fallback is not permanent: on health probes the adapter rechecks the configured
or local background server and switches back when it is reachable, waiting for
active runs on the private server to finish first. Authentication and HTTP
errors do not trigger fallback, and the adapter stops only the private server it
started. Any OpenCode version is attempted, but the adapter logs that support is
experimental when the reported version is outside the tested 2.5.x line.

The same command also installs the Clara orchestration binding: the `clara`
agent, the policy plugin, and an entry for that plugin in the OpenCode
configuration, so a running OpenCode server reloads the plugin — and the Clara
tools in the `clara` agent — without a restart. If OpenCode is reachable but has
not loaded the plugin, the install prints a warning telling you to restart
OpenCode. The adapter also joins the
machine's shared device runner, which serves every workspace the hub and the
adapters on that machine need. After the adapter
authenticates, the hub supplies the engine endpoint: the adapter uses a
reachable direct address when it can, and otherwise routes engine traffic
through the same sealed hub connection. Docker and SSH installs therefore need
no engine URL or engine token in the environment. Use `--no-service` to write
the config without installing a user service.

### Claude Code

Install the adapter on the machine where Claude Code is installed and signed in.
The adapter uses the existing Claude Code login, so there is no harness password
to enter. If the machine uses an API key, start the adapter with
`ANTHROPIC_API_KEY` in its environment, or sign in with `claude auth login`
first.

The Claude Code installer accepts the same pairing flow. It installs only the
adapter and its user service; it does not install the Clara orchestration
binding. Use `--claude-path` to target a specific Claude Code binary, `--model`
to choose a default model, and `--permission-mode` to set the initial permission
mode. Clara maps Plan to Claude's native plan mode and Act to the configured write
baseline, which is Claude's Auto mode unless `--permission-mode` names another
write mode; the thread settings list also offers Default, Accept Edits, Don't
Ask, and Bypass Permissions when the install allows it. Answering an approval
with **Always allow** applies Claude Code's own "don't ask again" rules, which
often cover only that exact command. Approving a plan moves the thread to Act.
Approvals and clarifying questions
appear in Clara while a thread is open. A thread keeps one live Claude Code
process between prompts, and the adapter releases an idle process after 15
minutes by default (`--idle-timeout <minutes>` adjusts it).

Clara lists the slash commands, skills, and subagents your Claude Code
installation already has. User, project-level, and plugin skills are read from
their `SKILL.md` files; built-in skills also appear as slash commands. Subagents are
listed read-only in the thread settings because Claude invokes them through its
delegation tool. The runs it starts appear under **Sub-agents** in the thread's
**Activity** tab. Commands that belong to the local terminal are hidden. For
Claude models, Clara uses the context and output limits reported by a turn once
available, with standard fallbacks before the first turn.

To use a local Ollama server, give the adapter its Anthropic-compatible endpoint
and a provider name:

```bash
clara-adapter-claude install --pair <code> \
  --base-url http://localhost:11434 \
  --provider-id ollama --provider-name Ollama \
  --model gemma4:26b
```

Start the adapter with `ANTHROPIC_AUTH_TOKEN=ollama` in its environment; Ollama
accepts any value. Clara reads the models installed on the server and lists them
under **Ollama**, including their context length and tool, vision, or audio
support. If `--model` is omitted, the first installed model with tool support
becomes the default. On Docker, use `host.docker.internal` instead of
`localhost` when Ollama runs on the host.

If **Harness Adapters** shows **Offline** for the adapter, start it with:

```bash
clara adapters start claude
clara adapters log claude
```

### Pi

Install the adapter on the machine where Pi is installed and signed in. The
adapter runs your existing `pi` binary in RPC mode, so it uses the same login,
model configuration, extensions, skills, prompt templates, packages, and MCP
servers as the Pi terminal. There is no harness password to enter.

```bash
clara-adapter-pi install --pair <code>
```

The installer finds `pi` on `PATH`, under `~/.pi/agent/bin`, or under
`~/.local/bin`. Use `--pi-path` for another location. `--no-service` writes the
config without installing a user service. In the panel, choose **Hub machine**
unless Pi itself runs inside the `clara` Docker network.

Pi harness sessions are shared: Clara lists the harness sessions already in Pi's
session store, and threads you start in Clara appear in `pi --resume`. Renaming
in either place updates the same harness session. Clara keeps its own archive,
snooze, and view state, and Pi keeps its trust decisions for project-local
extensions and skills. Pi has no session lock, so avoid driving the same harness
session from Clara and the Pi terminal at the same time; if the file changed
while a session was idle, Clara reloads it before the next prompt.

Pi has one built-in agent and does not move harness sessions between directories.
If **Harness Adapters** shows **Offline** for the adapter, start it with:

```bash
clara adapters start pi
clara adapters log pi
```

### Antigravity

Install the adapter on the machine where Google Antigravity's `agy` command is
installed. Sign in there first with `agy login`. The adapter runs your own `agy`,
so it uses the same account, models, permission rules, skills, and MCP servers,
and it never reads your Google login.
The model picker shows the models and thinking levels available to your account
when you start a new Thread.

```bash
clara-adapter-antigravity install --pair <code>
```

The installer finds `agy` on `PATH` or under `~/.local/bin`. Use `--agy-path` for
another location. `--model` and `--effort` set the default for new threads.

**Act is Antigravity's Auto mode.** It approves edits in the thread's directory and
runs commands in a sandbox. Antigravity reviews a command that needs to leave the
sandbox and can allow it without asking you. To approve every edit and command
yourself, choose **Default** in the model settings.

Conversations are shared: Clara lists the ones you started in `agy`, and deleting
a thread in Clara deletes the conversation. A few things differ from other
harnesses:

- A title you set in Clara stays in Clara. `agy` keeps its own.
- A fork can only start after a finished reply, so use **Fork from here** on a
  reply rather than on your own message.
- There is no to-do list, so Plan on **Info** stays empty. Plan mode works.
- Clara turns off automatic updates in the `agy` processes it starts. Run
  `agy update` yourself; Clara is tested with 1.6.

Avoid driving the same conversation from Clara and the `agy` terminal at the same
time. If it changed while the thread was idle, Clara reloads it before the next
prompt. If **Harness Adapters** shows **Offline**, start the adapter with:

```bash
clara adapters start antigravity
clara adapters log antigravity
```

### Codex

Install Codex CLI 0.180.0 or later on the adapter machine and sign in there
with `codex login`. In the hub panel or Clara Desktop, open **Devices → Pair
Harness**, select **Codex**, and choose the machine running Codex. Use the
Codex executable field under **Advanced** if it lives outside the machine's
PATH. For a manual install, use the command the panel issues or pass the
pairing code to the standalone adapter.

```bash
clara-adapter-codex install --pair <code> --codex-path /path/to/codex
```

Link the Codex folder to a Project, then select its Location when you start
a Thread in Clara Web, Desktop, or the terminal client. Use the model picker
to select a Codex model and reasoning effort. **Default** uses the effort
recommended by Codex for the selected model when available. Use the composer’s mode control
to switch between Plan and Act. A follow-up that changes mode waits for the
current turn to finish. You can send, steer, queue,
interrupt, rename, archive, delete, and fork Threads, see tool calls and usage, and
answer command and file approvals. If a turn fails before writing a reply,
Clara records an agent error message and keeps the Thread in Attention. Codex applies the account, model,
sandbox, and approval settings configured on the adapter machine. The Info sidebar shows the latest context window, thread token totals, and
the cost or estimate when Codex reports a dollar amount for the signed-in
account. The Git sidebar follows a linked worktree when Codex runs a command
there and keeps following it after later commands run from main, until the
worktree is removed. Focusing a fork on a message copies the completed Codex turns
before its turn.

In the browser and desktop app, open a Codex **Guardian review** from the
Thread’s subagents to read the approval decision. The review shows the
Guardian’s rationale, risk level, user authorization, and outcome. The
**Automation** message lists the requested action. Expand **Review context**
to read the supporting details.

## Pair more than one harness

Repeat the same flow for every machine or harness you want to reach. Clara keeps
each adapter separate: a Project can hold a Location on each one, and a thread
always runs on the harness that owns its Location.

- **Labels follow the harness type.** Two adapters of the same kind both read
  OpenCode, so Clara appends a short id to tell their Locations apart. Give each
  Location its own label when you add it and menus stay easy to read.
- **No harness is the default.** Harnesses are peers, and every thread
  runs on the harness that owns its Location. Settings shows all of them, so you
  do not switch back and forth.
- **One offline harness does not stop the others.** Lists keep the rows from
  harnesses that answered and mark the rest; count cards say the counts are
  partial.
- **A path that exists on two machines is ambiguous.** Clara refuses to guess: the
  request says the path matches more than one harness. Pick the Location you
  mean, and label the Locations clearly.

## Devices

The **Devices** view shows how many devices and adapters are online next to its
title, then a separate full-width card for the hub machine and each host with an adapter.
The hub machine carries a **Hub** badge and is listed even with no adapter. A card names
the host and its connection type — **local**, **SSH**, or **Docker** — with a
status dot in front: green when online, orange on an error, red when offline.
When an adapter on that host was paired over Forward, the shared reverse forward
comes next, with its state, target, remote port, a **Start forward** / **Stop
forward** button, a **Logs** heading you can expand, and a **⋯** menu. CPU,
memory, and disk bars follow in a compact card, then the adapters on that host.
Each adapter card has a **Start**/**Stop** button. On the **Hub** machine it
starts or stops the adapter through the hub, which runs the same lifecycle as
`clara adapters <kind> start` and `clara adapters <kind> stop` on the hub
machine with the hub's configuration; the adapter still runs as its own
service, not inside the hub. The hub machine needs the `clara` command for this
button, and if it is unavailable the panel reports the error. An adapter paired
over Forward uses its forward link, where **Start** opens the forward first
when it is down; an adapter on another machine without a forward keeps the
button disabled and shows the command to run there.
The last card on each device is its **Runner**: whether the device's script
runner is **Running**, **Idle** (on, waiting for a workspace), **Shared** (another
service such as the hub keeps it up), or **Stopped**, with its workspaces, start
time, and a **Start** or **Stop** button. Stop releases the runner for every
adapter on that device. When no adapter on the device is online, or an adapter
is too old to control its runner from the panel, the button is disabled and its
tooltip says what to run or update instead. A forgotten adapter adds no
host card; it appears in a **Forgotten** card at the end of the list instead. Every card stays
expanded.

Select **⋯** on a **Runner** card for its details: the process, the engine URL
that device uses and whether it answers, live consumers, engine registrations,
desired and disabled workspaces, and logs. **Stop workspace** keeps one path
stopped while the rest go on; the modal shows the command that resumes it.
Details load when you open the modal and stay for five minutes, with their age
next to a refresh button. Logs load when you expand them. If an adapter is too old
to send details, the modal shows its basic status and asks you to update it.

For the **Runner** card, **Start** and **Stop** are off on the hub machine
because the hub and the adapters there share one runner. Use
`clara runners start` and `clara runners stop` on that machine.

A host with no online adapter shows a red dot and no resource bars, except the hub
machine, which stays green. If an
adapter on the host is online but no resource sample is available, the dot is
orange. Hover the dot to see the state. Devices are
sorted online first, then error, then offline. Samples describe the machine or
container that runs the adapter, and they do not measure the disk where your
Project directories live. When the adapter runs in a container, memory follows
the container's visible memory and cgroup limit rather than the bare host's
physical total.

## Verify native access

Run `clara adapters verify opencode` (or `claude`, or `pi`) to check an installed
adapter against the harness on its machine. Add `--directory <path>` to inspect
native sessions for a specific directory. The
report probes the harness, lists its models, agents, commands, and skills, and
reads an existing session, so you can confirm that Clara is using the same
harness as your terminal. For OpenCode it also checks that the Clara policy
plugin — the source of the `clara` agent's Clara tools — is loaded.

The command is read-only by default. Add `--write` to create one scratch session,
confirm the harness sees it, and remove it again; this is the only mode that
writes to the native store. Use `--json` for a machine-readable report. If an
adapter is not installed, its section is skipped.

The report also carries a `runner` line: pipeline scripts run only in a
workspace that has a live runner registered with the engine, so the check fails
when the directory you verify has none and names the workspaces that live
runners do serve. Adapters on the same machine share one device runner.
`clara-adapter-<kind> runner start|stop` controls that adapter's consumer of the
runner: `start --workspace <path>` asks it to serve one workspace, `start` with
no workspace turns automatic discovery back on, and `stop` without a workspace
releases the adapter's consumer. The consumer also releases while the engine is
unavailable or it has no workspace to serve and returns automatically when both
are back; an explicit stop stays off until `runner start`. A stopped adapter
does not stop the runner while the hub or another adapter still needs it, and a
runner whose last consumer disappears exits by itself after a short grace
period and bounded drain of in-flight work.
`clara runners status` and `clara-adapter-<kind> runner status` list the
registrations.

## Update an adapter

When a newer version of that adapter is published, **Devices → Harness
Adapters** shows an **Update** button on the adapter's second row beside the
installed and published versions. Other adapters are unaffected; each kind
releases independently. The adapter downloads the release from the registry
source it was installed from, verifies it, restarts its service or background
process, and reconnects with the same pairing. Your threads and Spaces stay
attached.

From the CLI, run `clara adapters <kind> upgrade` on the harness machine. It
resolves your enabled registry sources and their priority by default (a trusted
`dev` source shadows `official`), accepts `--registry <id>` to restrict or switch
the source, and records the installed registry source. It also reinstalls the
same version from the saved pairing and original install flags, so it repairs a
build without a new pairing code; `clara upgrade` instead upgrades only adapters
with a newer published version. The compatibility form
`clara adapters upgrade [kind...]` still works. Upgrading never turns on an
adapter you stopped: it keeps your saved start/stop choice, restarts an adapter
that was on, and leaves one that was off stopped and disabled. `--no-start`
leaves an upgraded adapter stopped even if it was on; use Start or
`clara adapters <kind> start` to turn it back on. A container-backed adapter is
not upgraded from the host: the single-kind command explains how to rebuild and
recreate the container, and `clara upgrade` skips it with a warning.

After a successful install, upgrade, or panel update, old local versions of that
adapter kind are pruned, keeping 3 by default and always keeping the active
version. Only version directories are removed; the adapter's configuration,
identity, logs, state, and runner control stay in place. Each adapter kind keeps
its own versions, and the official registry still lists every published stable release. Adjust
the limit with `install.keepVersions` in
[Configuration](self-hosting/configuration.md#installed-version-retention).

An adapter installed before Clara recorded its registry or a failed update
cannot use the action. The panel then shows a one-line repair command that
reuses the saved pairing, so no new code or `clara` command is needed on the
harness machine. A container-backed adapter can try the update in place; if the
container cannot restart it, rebuild the image.

An update or reinstall with the saved pairing keeps the adapter's existing
configuration, including the Claude Code binary path, so it still works when
the service manager does not put your user binary directory on `PATH`.
Clara also repairs older install records that named the adapter's registry
directory instead of the registry root, without requiring another pairing code.

Development builds carry a commit hash such as `0.1.0-dev+8809f65`. Clara uses
the release publish time, not the hash, to decide which build is newer.

## Reinstall and reconnect

The adapter keeps a stable identity. If you uninstall and install it again, or
pair it again, it reconnects the same threads and Clara metadata. **Forget**
disconnects it and keeps that state, so you can pair it again. A forgotten
adapter moves to the bottom of **Harness Adapters**, keeps its warning disabled,
and offers only **Delete**, which removes it and its metadata permanently.

## Troubleshooting

- **The harness is not found** — run the installer again. For OpenCode, install
  it on the machine and leave the binary path blank or pass `--opencode-path`,
  or enter the URL, username, and password; for Claude Code, install it on the
  machine and sign in with `claude auth login`.
- **Claude Code says it is not signed in** — sign in on the harness machine. The
  adapter does not store an API key.
- **An agent cannot find `node`, `pnpm`, or another tool** — see
  [An agent cannot find an installed tool](troubleshooting.md#an-agent-cannot-find-an-installed-tool).
- **The code expired** — create a new code in the panel.
- **The hub is hosted on another machine** — choose a hub target to install from
  the hub machine, its Docker containers, or its SSH hosts, or copy the command
  and run it on the harness machine, or open the link with Clara Desktop. The
  hub runs only validated installs for its own machine, Docker, and SSH targets;
  it does not run arbitrary commands.
- **The host is missing from the SSH list** — it is not in the hub machine's
  `~/.ssh/config`. Choose **Enter manually** and type the user, host, and port.
- **The install log says the container has no downloader** — the container has
  neither `curl` nor `wget`. Select a different container, or copy the code and
  run the installer by hand.
- **The adapter release is unavailable** — the pinned registry source could not
  be read or does not publish that adapter. Check **Store**, then choose
  **Check** on the source; Store shows when the last check finished.
- **The adapter is behind the registry** — **Harness Adapters** shows the
  installed and published versions when they differ. Use **Update**; the
  adapter pulls and verifies the release itself. If the source it recorded was
  removed, add it again or reinstall the adapter from another source. If an
  update fails, run the repair command the panel shows on the harness machine.
- **OpenCode needs a password over SSH** — the automatic install cannot prompt.
  Set `OPENCODE_PASSWORD` on the target, or run the manual installer
  interactively.
- **The Clara agent has no tools** — OpenCode has not loaded the Clara policy
  plugin. Rerun the OpenCode adapter install, or restart OpenCode, then check
  `clara adapters verify opencode`; its `plugin` line should say it is loaded.
- **The browser rejects a panel code** — adapter codes install the adapter, not
  the browser. Use a browser code from **Clients → Pair client** or
  `clara clients pair`, then paste that link or code in Clara.
- **The adapter is offline** — **Harness Adapters** replaces the **Requests**
  and **Data transfer** columns with **Offline**.
  A hub restart marks it offline for that moment only; a running adapter retries
  and registers again by itself. If it stays offline, start the adapter service;
  on the hub machine, use **Start** on its card in **Devices**. Use the refresh
  icon under **Last seen** to run a health check. Clara shows
  a short **Harness unavailable** error toast. It names the offline device when
  every adapter on that machine is offline, or names the affected adapter when
  its machine is still online; use **Open panel** to manage adapters in **Devices**.
  The toast dismisses normally and stays quiet for the same problem in that
  session. The **Panel** icon also carries a warning dot for the current Space.
  Threads on your other harnesses keep working. An adapter you start only when
  needed can turn off **Warn when offline** and then reads **Expected offline**
  without raising those warnings.
- **The adapter is online but the harness is unreachable** — the adapter link to
  the hub is healthy, but the harness itself is not answering. **Harness Adapters**
  replaces the traffic columns with **Error**, **Logs** explains
  which harness and host failed, and the panel keeps a **Retry** action. Start
  the harness (for example the OpenCode server) on the adapter machine, then
  retry; if the local OpenCode background service is down, the adapter starts it
  on its own, and starts a private local fallback when no background service can
  be started. Clara pauses that harness's event stream while it is unreachable, so
  there is no reconnect loop; the stream and the notification clear on their own
  when the harness answers again. The web client shows **Harness unreachable**
  with **Fix** for the open Space.
- **The adapter is outdated** — the panel shows **Outdated**, lists the adapter
  in **Logs**, and shows the count on the **Logs** rail badge. The web banner says
  **Adapter outdated** with **Fix** only while the open Space has a linked
  location on that harness. Follow the row's
  `clara adapters <kind> upgrade` command, or use **Update** when a newer release
  is published.
- **Requests time out while the adapter is online** — check whether the row
  shows **Error** instead of traffic counters. That means the adapter is
  connected to the hub and the harness is down; start the harness on the adapter
  machine and use **Retry**. If the row shows traffic counters, run
  `clara adapters status claude` (or `opencode`). The **hub** and
  **link** lines show whether the adapter has an authenticated connection with the
  hub and how long ago it last heard from it; **health** shows the adapter's last
  harness check. If the process is running but the link is offline or stale,
  restart it with `clara adapters stop claude` and
  `clara adapters start claude`.
- **Harness access is off** — the page header and paired status say **Off**; the
  adapter credential is kept while access is off.
- **The adapter was moved** — pair it again; the stable identity keeps the same
  threads if the session directory moved with it.

For relay and container adapter installs, see
[Remote access](self-hosting/relay.md) and
[Configuration](self-hosting/configuration.md). Clara does not ship a Claude
Code container image; install the adapter inside the container that runs Claude
Code and give it the Claude config directory and directory mounts.

## How installs run

Adapter installs are run by the hub server from the hub panel or Clara Desktop.
The hub resolves the adapter from a verified registry source and runs only
validated installs: on the **Hub machine**, in Docker containers on the hub
machine, or over SSH from the hub machine using the hub machine's own SSH config
and agent. The browser or desktop never sends a shell command, manifest, or SSH
key, and Clara Desktop is not required for Hub machine, Docker, or SSH installs.
Install jobs stream their output, can be cancelled, and stop if they stall
or the hub shuts down; an install waits for the adapter to connect before
reporting success. For another machine or a manual container, use **BYO
Network** and run the copied command on that machine. Local development registry
sources over HTTP on loopback or a private/local network work with panel installs
too; installer scripts allow HTTP for those dev stores and use HTTPS for
official.
