---
title: Orchestration
description: Run optional pipelines, install the adapter, and preview packages.
sidebar_position: 6
---

# Orchestration

Orchestration is optional. It runs package-based pipelines in a local service and
connects them to your harness through an adapter. If you only want Clara's chat
client, skip this page.

The service is the **Clara Engine**; **Orchestration** is the feature. The
client's **Orchestrator mode** setting keeps its historical label for now.

## What it adds

- A loopback engine service that owns run state, leases, budgets, and
  alerts.
- A `Clara` agent in the harness that starts and checks runs. In OpenCode, the
  included adapter installs her as a primary agent.
- Worker sessions for pipeline steps.
- Clara Lab, a workbench in Clara Desktop for previewing packages and driving a
  run by hand. Its service runs next to the engine.
- MCP tools for callers that do not use the adapter.

The hub enables the feature; each client chooses whether to use the engine
surface. Keep the choice on one device, or share it through the isolated
**Orchestrator mode** setting under **Settings → Sync**.

## Start the service

From the hub panel, turn on **Plugins → Orchestration**. Or run:

```bash
clara services engine start
```

The optional engine service is off on a fresh install; `clara services engine
start` enables and starts it. The panel's Orchestration switch is its own setting
and does not change which services start at boot.

When Clara runs as a supervised stack, the panel asks that supervisor to start or
stop the engine, and the supervisor still follows engine health and maintains the
hub device runner beside it. When no supervisor is running (for example, a hub
started on its own), the hub can start a local engine directly instead. A
standalone hub with no supervisor and no local engine to start says so in the
panel and points you to `clara services engine start` or starting the Clara
stack. Container or externally managed engines stay where they were started.

It listens on `127.0.0.1:8789`. Check it with:

```bash
clara services engine status --json
```

## Install the adapter

```bash
clara adapters install opencode
```

The command links the OpenCode plugin and installs the `Clara` agent on the
machine that runs OpenCode. That adapter also joins the machine's shared device
runner: one process serving every workspace the hub and the adapters on that
machine need. The engine and its run state stay on the hub host. A panel install
does this automatically and does not need an environment variable.

After the adapter authenticates, the hub tells it where the engine can be
reached. The adapter tests the direct addresses from its own machine and, when
none answer, uses a sealed route through the hub. That route is the same
WebSocket the adapter already uses, so neither Docker nor SSH needs an engine
port, a second relay room, or an engine token on the harness machine. The
resolved endpoint is written to `engine.json` and updated when the adapter
reconnects.

`CLARA_ENGINE_URL`, `CLARA_ENGINE_TOKEN`, and the
`CLARA_ORCHESTRATION_*` names are for CI and development overrides. A normal
panel install should not need them.

Add `--mcp` to register the MCP bridge with the harness. The OpenCode adapter
is included with this release; another harness needs its own adapter. The
adapter serves the workspace it was installed for; to add another workspace on
that machine, or to take one away:

```bash
clara-adapter-opencode runner start --workspace /srv/project
clara-adapter-opencode runner stop --workspace /srv/project
```

On the hub host, the engine's companion is the same device runner the adapters
share. `clara runners start` enables the hub's consumer and serves the engine
workspace, or adds an explicit workspace with `--workspace`; `clara runners stop`
releases that consumer without disturbing an adapter that still needs the
runner. Starting or stopping the engine from the hub panel starts or releases
the hub runner automatically when the stack supervisor or the detached manager
is running; the panel does not spawn a runner itself. `start` uses the running
supervisor, or a detached manager when none is up, and `--foreground` keeps the
manager in the terminal. Adapters follow the same engine-health gate: they
release their consumer while the engine is unavailable or has no workspace for
them and register again when it returns. When the last consumer disappears, the
runner finishes in-flight work within a bounded wait and exits after a short
grace period, so an adapter crash does not leave an orphaned runner.

To see which runners the engine can dispatch scripts to, run
`clara runners status` on the hub host or
`clara-adapter-<kind> runner status` on the harness machine; adapter `verify`
also fails when the workspace you verify has no live runner. In the
hub panel, the **⋯** button on any device's **Runner** card shows the same
consumers, workspaces, engine registrations, and log, with **Stop workspace** for
each path.

A run remembers the machine that started it. Its script steps only run on that
machine: a runner on another machine does not pick them up, even when the same
workspace path is mounted on both.

After installation, select the **Clara** agent in OpenCode. She is the
human-facing entry point: a concrete request starts a run, a status question
reads the service, and a greeting does not create work.

## Choose adapters and models

A pipeline step does not pick its own model. It inherits the most specific
setting that applies:

1. The step's own configuration.
2. A step default saved in the engine.
3. The pipeline default.
4. The agent or router document.
5. The package default.
6. A Space or Project default.
7. The workspace default.
8. The harness default.

Read the current defaults and the scopes saved on this engine:

```bash
clara services engine routing show
```

Set the workspace default. This applies to every step that does not set a more
specific value:

```bash
clara services engine routing set --scope workspace \
  --adapter opencode \
  --provider ollama \
  --model huihui_ai/gemma-4-abliterated:e4b
```

Override one compiled step by path. The path is the one shown in Clara Lab's
Review graph and in a pinned run:

```bash
clara services engine routing set \
  --step orchestration/route-software-development/2-work/1-body/route-feature/4-build_feature \
  --provider ollama --model qwen3-coder
```

Clear a scope so the next layer applies again:

```bash
clara services engine routing clear --scope workspace
```

These commands talk to the running hub control plane, which manages the engine
token and forwards the request; start the hub first.

`--json` prints the same data for scripts. The **Engine routing** section inside
**Plugins → Orchestration** manages the workspace default with adapter,
provider, and model pickers; it appears only while orchestration is on. The CLI
handles per-step defaults.

The engine records the model the harness reports as actually used on each step
attempt, so a run shows both what you asked for and what ran. If a step has no
resolved model, the harness default still applies, which is why setting at least
a workspace default is the deterministic choice.

## Preview a package

Clara Lab has two parts: a service that runs next to the engine, and the UI in
Clara Desktop. The Lab service is an optional service that is off on a fresh
install; enable and start it on the engine host with:

```bash
clara services lab start
```

Once enabled, top-level `clara start` starts the Lab service with the rest of
your desired resources. In Clara Desktop the **Lab** link appears only while
your hub reports the engine service reachable. If the Lab is stopped, the page
explains that it must be started and offers **Start Lab** when your hub
supervises the local Lab service; if it is running with an engine or token
error, it shows the error and offers **Restart Lab**. Otherwise it shows the
matching `clara services lab start` or `clara services lab restart` command to
run on the host that manages the Lab.

By default the service listens on `127.0.0.1:8791` and owns the workspace, the
engine token, and the engine's standard packages. The desktop app opens the UI and
reaches the service through your hub, so the hub and engine can be on other
machines.

It compiles a package with the same loader and compiler as the service, shows
the compiled step graph, rendered prompts, policy, budget, and source files, and
can drive a run manually. Runs narrows the graph to the route and recovery
branches the run actually reached, and keeps a collapsible detail panel pinned
at the bottom. It also reports the workspace the service uses. Its status bar
labels the UI as `Clara Lab` and shows the version at the far right.

### Remote desktop setup

When the hub and the lab service are on different machines:

1. On the engine host, start the lab service with a bind address and a shared
   token, and allow a remote hub:

   ```bash
   CLARA_LAB_HOST=0.0.0.0 \
   CLARA_LAB_TOKEN=<shared-token> \
   CLARA_LAB_ALLOW_REMOTE=1 \
   clara services lab start
   ```

2. On the hub, point the bridge at that service with the same token, then
   restart the hub:

   ```bash
   CLARA_LAB_URL=http://<engine-host>:8791 \
   CLARA_LAB_TOKEN=<shared-token>
   ```

3. Open Clara Desktop, connect to the hub, and choose **Lab** in the icon links
   at the bottom of the sidebar. It opens full-window, and the header's close
   button returns to the chat route you came from or the remembered thread.

The lab service is not a public service. Keep it on a private network or behind
a firewall, and open only the port the hub uses. The hub holds no engine token;
it adds only the shared lab token. To turn the bridge off, set
`CLARA_LAB_URL=off` on the hub.

## Pipelines

Pipelines are YAML and Markdown data. The engine ships with a default
config that routes to the standard packages, so you can start a run without
writing any configuration. To choose your own routing, add an
`orchestration/index.yml` to the workspace and commit it with the project. The
engine uses that file for runs in the workspace, so one service can route
different projects differently.

```yaml
# <workspace>/orchestration/index.yml
id: workspaces
name: Workspace routing
version: 1
defaults:
  provider: ollama
  model: 'mistral-nemo:12b'
imports:
  std:
    - path: software
router:
  id: classifier
  path: ./routers/classifier.md
  routes:
    - when: software-development
      criteria: a normal software feature, bug, or documentation request.
      run: std:software
```

The config imports the packages it routes to and declares its own entry. Pin
`defaults.provider` and `defaults.model` to keep every step on one model; use
`overrides` to change the model for an imported package without editing it.
Without a pinned model, workers fall back to the harness default, which may not
be what you expect. Restart the engine after editing an existing config file.

If you keep configuration outside the workspace, start the service with
`CLARA_ENGINE_CONFIG` pointing at an `index.yml`; that explicit file wins over
the workspace file. The bundled default applies when neither exists. The service
may start with the orchestration switch, or the MCP bridge may start it on first
use. The service owns the workspace and entry point; the model never passes
them.

Clara Lab compiles a package with the same loader as the service, so it previews
the workspace config, shows the resolved steps and prompts, and reports load
errors before starting a run. The [developer documentation](/internals/)
includes the complete package and step reference.

### Worktree sessions

The default software route runs in a **worktree session**. When the router picks
feature, bug, or documentation work, the engine creates a git worktree beside
your checkout, named after it, and runs that work there. Your primary checkout
stays untouched until the work is ready.

- The wrapper starts the worktree before the software router chooses a route, so
  every current and future software route is covered.
- Before merging, it reconciles the primary's latest commits into the session
  branch. If that conflicts, it hands the conflict to a separate resolve agent,
  which merges, fixes, tests, and commits inside the worktree. It retries the
  reconcile up to three times.
- After the merge it removes the worktree and deletes the session branch. A
  failed or cancelled run leaves both in place so you can inspect them.
- The work continues on `task/run-<id>`. Worktrees live in a `<repo>-worktrees`
  directory beside the checkout by default; set `CLARA_WORKTREES_DIR` for the
  engine and runner to use another root.
- An empty directory that is not a git repository is initialized on `main` and
  gets an empty baseline commit before the worktree is created. A directory with
  files must already be a git repository with a commit; otherwise the session
  stops and asks you to commit a baseline first. The home directory and `/` are
  never initialized.
- The primary checkout must be clean when a session starts and when it merges.

This is ordinary pipeline data, not a hidden feature. The bundled `session`
package defines the `worktree` wrapper, and the default config applies it with
one line on the software import:

```yaml
imports:
  std:
    - path: session
    - path: software
      wrap: std:session/worktree
```

Remove the `wrap` line to run software work directly in the workspace, or point
it at another package to give that package the same guard. Starting a specific
pipeline or package from Clara Lab runs it directly and does not create a
session; preview the top entry to see the wrapper. The package list marks an
imported package with its routed wrap.

### Remote and container workspaces

The engine reads its config from its own workspace path, while workers and
scripts run on the adapter's machine. When a container mount or an SSH host
maps the repository to a different path, the adapter records its path with the
run and uses it for workers. Clara Lab shows the engine workspace and the
worker workspace separately. A worker that cannot start is reported as a step
error and an alert, never as a running router.

## MCP

```bash
clara adapters install opencode --reuse-pairing --mcp
clara adapters status opencode
```

The MCP bridge is a stdio process that talks to the local service. It is useful
for callers that are not the Clara adapter.

## Diagnose a run

```bash
clara-engine analyze --json
clara-engine inspect --run <id> --json
```

An alert or a finished run is delivered back into the Clara thread that started
it. A client that uses the engine surface holds worker-session alerts;
other clients receive them normally.

## Related

- [Configuration](configuration.md)
- [Updates and backups](updates.md)
- [Chat and approvals](../chat.md)
