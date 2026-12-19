---
title: Orchestration
---

# Orchestration

## Summary

Orchestration is Clara's package-based pipeline feature. A pipeline is YAML and
Markdown data that ships with the engine as its default, or comes from a custom
config file; it runs step by step without taking over the harness's agent loop.

The **engine** is the service (`@clara/engine`, `clara-engine`, the
`clara-engine` container). It owns run state, leases, transitions, budgets, and
alerts, and it is deterministic: never an LLM, never an agent. **Orchestration**
names the feature, the package domain, and the pipeline vocabulary, never a
process. `CLARA_ORCHESTRATION_*` is a compatibility name for one release.

## User flow

1. Start the service from the hub panel's **Orchestration** switch (which asks
   a live local supervisor), with `clara services engine start`, or via MCP.
2. Install the adapter from the hub panel or with
   `clara adapters install opencode --pair <code>`; it resolves the engine
   endpoint after authentication ([endpoints.md](endpoints.md)) and publishes a
   consumer to the one device script runner, which serves every workspace it
   should run. `--mcp` and `--no-service` select the other pieces.
3. Preview a package in Clara Lab: choose host files, read the workspace the
   engine reports, compile the target, inspect rendered prompts and policy, then
   drive the run by hand. See [lab.md](lab.md).
4. Select the **Clara** agent. She is the human interface: new work calls
   `clara_start`, a status question reads the engine, and small talk is quiet.
5. The engine compiles the pipeline, pins the snapshot, creates the run, and
   returns work orders; conductor mode dispatches the first to a worker.
6. Workers report with `clara_complete`, `clara_fail`, `clara_route`, or
   `clara_spawn`, carrying the lease work token.
7. The engine advances immediately and opens alerts for failures, budgets, and
   stalls.
8. The adapter claims a terminal run or alert and queues it into the origin
   thread; a finished root run wakes its origin exactly once.
9. An MCP caller without the adapter executes returned orders itself.

## Endpoint discovery

The hub publishes an adapter-only endpoint descriptor after authentication; the
adapter probes direct URLs and otherwise uses the sealed hub proxy. See
[endpoints.md](endpoints.md).

## Core business rules

1. **Packages are data.** The engine ships its standard packages as files and
   has no built-in software pipeline. A package is a directory with `index.yml`
   plus auto-discovered pipelines, routers, agents, scripts, and wrappers.
2. **The engine owns state and workspace, not execution.** It never calls a
   model, creates a thread, or spawns a process. Scripts run on one device runner per machine (`hostname()`), shared by hub and adapter consumers and kept while any remains;
   the hub consumer follows engine health and `hub.json`. A completion, failure, route,
   or spawn advances the pipeline in one transaction. `CLARA_ENGINE_WORKSPACE`
   sets where workers and scripts run, a wrapper may scope a selected route to a
   resolved worktree, and every run starts at the active config's `entry`;
   model-facing `clara_start` takes only the request.
3. **Leases own work.** Renewal, completion, failure, routing, and spawn require
   the token from the work order, so a second worker cannot keep or close the
   same step.
4. **Strict enforcement needs a live adapter.** `enforcement: strict` fails
   closed with `enforcement_unavailable` unless a registered adapter holds the
   required capabilities. MCP alone cannot enforce native tool policy.
5. **One conversation, one local instance.** The root run records its origin thread,
   workspace, and machine; script claims from another known machine are refused.
   Worker threads stay hidden automation. The panel's Orchestration switch persists
   only `orchestration.enabled` in the hub database and never rewrites
   `composition.json`: a live local supervisor is asked through the shared
   service-control mailbox to start or stop the local engine; without one the hub
   falls back to direct local-checkout start or stop, and a standalone hub with
   neither reports an actionable unavailable message naming `clara services engine start`
   or the Clara stack. Container and external engines stay under their own management.

## Read next

| Document                         | Read when…                                                      |
| -------------------------------- | --------------------------------------------------------------- |
| [packages.md](packages.md)       | You are writing or changing a package, pipeline, step, or model |
| [routing.md](routing.md)         | You are choosing adapters, providers, models, or inheritance    |
| [execution.md](execution.md)     | You are working on a run, lease, runner, or worker prompt       |
| [maintenance.md](maintenance.md) | You are rebuilding, recovering, or diagnosing a Clara setup     |
| [wrappers.md](wrappers.md)       | You are applying or writing a before/after guard                |
| [agents.md](agents.md)           | You are writing an agent or router document                     |
| [lab.md](lab.md)                 | You are previewing or hand-driving a package                    |

## Edge cases

- A custom config path is missing: startup fails instead of guessing; otherwise
  a workspace `orchestration/index.yml` applies, then the bundled default.
- The package tree changes mid-run: the pinned snapshot and hash still apply.
- A service or adapter restart recovers: persisted step state restores ready
  work, and the adapter adopts non-terminal runs for its workspace.
- The origin thread is archived, missing, or no longer runs the Clara agent:
  the result stays in the inbox and no prompt is queued.
- Several adapters are registered for one workspace: each adopts the same runs,
  so run one adapter per workspace.
- A worker exceeds a budget: budgets are hard caps in every enforcement mode,
  control tools stay available, and an over-budget completion is kept rather
  than discarded. See [execution.md](execution.md).
- A wrapper scope that cannot resolve its workspace fails; failed or cancelled
  scopes leave their worktree, and explicit targets bypass wrappers.

## Out of scope

- The engine calling a model, creating a thread, or spawning a process; MCP-only
  strict enforcement without an adapter or sandbox.
- A visual pipeline editor; YAML and Markdown are the authoring surface. Remote
  access stays loopback, and there is one token model. Moving orchestration fully
  into hub-server remains future work.

## Known gaps

- The OpenCode adapter is the first strict adapter; other harnesses use the
  generic MCP surface or implement the adapter protocol.
- A worker cannot pause mid-step; it finishes or fails. Delivery targets
  `CLARA_INTERFACE_AGENT`, so another agent leaves alerts in the inbox.

## Technical appendix

<details>
<summary>Commands, entry points, and packages</summary>
- Service: `apps/engine`, loopback REST, SSE, and `/mcp` on `127.0.0.1:8789`
  with a bearer token; data and token live under `CLARA_DATA_DIR` (default
  `~/.local/share/clara`).
- Packages: `packages/orchestration/engine` (loader, runtime, std packages),
  `packages/orchestration/policy` (step policy and budgets),
  `packages/orchestration/control` (service paths and health),
  `packages/orchestration/mcp` (shared tools and stdio bridge),
  `packages/adapters/runner` (script runner), and
  `packages/adapters/binding` (adapter delivery and usage).
- CLI: `clara services engine start|stop|restart|status|log`, `clara adapters install|upgrade|verify|remove <kind> [--mcp]`, `clara runners start|stop|restart|status|log` for the hub device consumer, `clara-adapter-<kind> runner start|stop|status` elsewhere, `clara services engine routing show|set|clear` for scoped adapter, provider, and model defaults, and `clara services lab start`.
- Workspace: `GET /v1/config` reports the workspace from `CLARA_ENGINE_WORKSPACE`
  (the supervisor pins it to the user's home), `configSource`, and `configPath`.
  `GET/PUT /v1/routing` reads and writes the scoped routing defaults.
- MCP tools: `clara_start`, `clara_next`, `clara_complete`, `clara_fail`,
  `clara_route`, `clara_spawn`, `clara_status`, `clara_attempts`, `clara_inbox`,
  `clara_ack`, `clara_cancel`, `clara_tick`, `clara_check`, `clara_usage`,
  `clara_heartbeat`, and `clara_catalog`.
- Entry point: the `clara` agent at `~/.config/opencode/agents/clara.md`. The
  MCP-only path keeps a manual `/pipeline` command.
- Delivery: `POST /v1/runs/:id/delivery/claim` and `…/release` reserve and
  return a terminal run and its alerts; claims persist across restarts.
- See [capabilities.md](../capabilities.md) for shipped scope and
  [../architecture/overview.md](../../architecture/overview.md) for where the
  engine sits.

</details>
