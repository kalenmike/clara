---
title: Run execution
---

# Run execution

## Summary

A run is one compiled pipeline executed step by step. The engine pins the
snapshot and advances state; an adapter runs agent/router steps and a runner runs scripts.

## User flow

1. `clara_start` compiles the config, pins the snapshot, and creates the run.
2. The adapter claims the first order and records the caller as run origin.
3. A managed worker gets one prompt and finishes through a control tool.
4. A runner claims script steps and reports output and result.
5. A terminal run is delivered to the origin thread as a synthetic prompt.

## Core business rules

1. **State is event-driven.** A completion, failure, route, or spawn advances
   the run in one transaction; the watchdog repairs leases, silent workers,
   restart gaps, and deadlines the same way.
2. **Leases own work.** Renewal, completion, failure, routing, and spawn need
   the work token, so an abandoned attempt cannot keep a retried step alive.
3. **Budgets are hard caps** in every enforcement mode; control tools stay
   available after a denial.
4. **A terminal run is final.** Late calls fail with `run_terminal`.

## Step types

| Type       | Executor        | Input                      | Output                |
| ---------- | --------------- | -------------------------- | --------------------- |
| `agent`    | harness adapter | rendered prompt, inputs    | text or JSON result   |
| `router`   | harness adapter | router prompt, request     | one route key         |
| `script`   | runner          | command, inputs            | stdout, exit, or JSON |
| `pipeline` | engine          | referenced/inline children | child results         |
| `group`    | engine          | inline children            | child results         |

Field definitions live in [packages.md](packages.md).

## Runners

The engine never spawns a process. A runner claims a script step, renews the lease, streams `step.output`, and reports the result. Script execution is scoped to a device, where a device is `hostname()`; a container is its own device. One runner child serves every workspace that device's consumers want, so a host never runs two.

Consumers register their workspace requests in `<data>/clara/runner-managed/consumers/<id>.json` as `{ id, kind: 'hub'|'adapter', name?, pid, machine, workspaces, labels, capabilities, updatedAt }`. The hub and every adapter daemon are consumers. An adapter publishes `adapter:<kind>:<pid>` from its live harness workspaces while automatic discovery is on, plus explicit `runner start --workspace` entries, minus device-disabled paths. It publishes only while the engine is reachable and at least one workspace remains desired, releasing its consumer when the engine is unavailable or the desired set is empty and registering again on a later reconcile once the engine is reachable; an explicit `runner stop` stays off until `runner start`. The hub publishes its own `hub` consumer for the engine workspace and the entries in `hub.json`. Consumers heartbeat; an entry older than 60s or with a dead pid is reaped.

A device manager merges every live consumer under an atomic `machine.lock`, writes the desired set to `workspaces.json`, and spawns one detached child recorded in `runner.pid`. Any consumer's manager can own the lock, so the supervisor, the detached manager, and adapter daemons take turns without duplicating the child; the next owner adopts a live child by pid. Releasing the last consumer stops the child; while another consumer remains, a stop leaves it running. A device-managed child also watches the consumer registry itself: after no live consumer remains for a 12s grace period it stops claiming new work, drains in-flight scripts for up to 15s, removes its `runner.pid` record when it still points at the child, and exits, so a crashed adapter daemon cannot leave an orphaned runner. A child with zero requested workspaces stays alive while a consumer remains and picks up later workspaces instead of exiting into retry backoff; non-owner managers log another owner's state once per observed owner and child change. An owner crash lets the next manager take over and adopt the child, and a child crash backs off from 5s to 5m before a retry.

On the hub host, the CLI supervisor publishes the `hub` consumer while the engine is healthy and the hub control is enabled. A detached `clara __runner-manager` covers a hub that has no supervisor. `hub.json` is `{ enabled, workspaces }`; `clara runners stop` makes the hub consumer sticky-disabled until `clara runners start`, and `clara runners stop --workspace` instead adds a device-disabled path. `clara runners start` uses the live supervisor or starts the detached manager. With a live supervisor, a desired hub runner does not fail a global start or restart while the engine is intentionally off or unhealthy: the command enables the hub runner control and clears any transient hold, the supervisor waits for engine health and publishes the `hub` consumer automatically when the engine becomes reachable, and runner intent and hub control remain desired. Explicit `clara runners start` still requires a reachable engine. A failed restart names the failing lifecycle resource (for example `runner hub: The engine is not reachable.`) before the generic restart-failed guidance. The engine itself never spawns a process: with a live local supervisor, the panel's orchestration control asks the supervisor through the shared service-control mailbox (the same mechanism as Lab service controls) to start or stop the engine child; without a supervisor it keeps the direct local-checkout start or stop fallback, and a standalone hub with no available local engine reports an actionable unavailable message instead of a build instruction. The panel switch persists only its own database setting and never rewrites `composition.json`; the supervisor or manager still follows engine health and `hub.json` to ensure or release the hub consumer, and a panel-started engine uses the same `runnerWorkspace` as the hub runner.

The first start after an upgrade stops the old CLI runner pid at `<data>/clara/runner.pid` and any per-workspace `runner-*.pid` children. The old machine `state.json` seeds adapter controls and the device-disabled list, then is ignored.

Claims are capability-filtered: agent work stays with its harness, while any runner with `script` can claim script work for the workspace it registered. Each workspace keeps its own registration, claim loop, and concurrency budget. The claim matches that path as a string, and a runner claim from a different known machine is refused. With no capable runner the step stays ready and one `no_runner` alert opens after `CLARA_RUNNER_WAIT_MS`. Status reports engine registrations live or stale against a 120s window, grouped by runner process, while local device state prefers `runner.pid` over that window; adapter `verify` looks for a live runner in the verified directory.

## Leases and heartbeats

A claim returns a work token and a lease. The adapter renews it every ten
seconds; the model never heartbeats itself, so a long turn is not a stall.

The watchdog runs every ten seconds. A step whose heartbeat is older than
`CLARA_ENGINE_STALLED_MS` (five minutes) or whose lease expired is requeued
while attempts remain, or failed with a `stalled` alert. A managed worker that
loses its lease is stopped; a fallback binding of the parent thread detaches.

A step can run in another harness location, such as a wrapper's worktree: that location's plugin instance reattaches from the managed session metadata at the recorded attempt with `POST /v1/runs/:id/steps/:path/attach`, which returns the work order and its work token, while a finished step (`step_not_running`), a missing lease (`lease_invalid`), and a stale attempt (`step_attempt_mismatch`) are rejected; the context, tool, and permission hooks recover before enforcing, and the dispatching instance never binds or heartbeats a session in another location.

## Invariants and attempts

A container is `failed` when any child failed, `done` only when every child
succeeded, and `running` otherwise; children are inspected even after a live
sibling. A router row stays `done` once it records its route.

When a run ends failed or cancelled, every step settles in one transaction: the
failing step keeps `failed`, interrupted work becomes `cancelled`, unstarted work
becomes `skipped`, and no `pending`, `ready`, `running`, or `waiting_children`
step survives.

`steps` is the live projection; each claim appends an immutable `step_attempts`
row with outcome, usage, timings, model, result, and error, so a retry never
overwrites the previous attempt. History: `GET /v1/runs/:id/attempts`.

## Dispatch

Route entries carry the `criteria` that tell the classifier when to pick them.
The engine renders the list, substitutes `[ROUTES]`, appends it under
`## Routes` when absent, and pins the prompt; a router returns one enum key.

The engine does not call a model, but every dispatched step carries the adapter,
model, and provider that own it so the harness can pin the worker session. The
adapter is inherited too: a leaf's effective adapter filters claims even when the
run started from another harness. Standard packages inherit workspace defaults;
precedence is defined in [routing.md](routing.md) and
[packages.md](packages.md). The OpenCode adapter creates its managed worker with
the order's `{ providerID, id }` and a primary agent, then verifies agent, model,
and workspace before prompting; the worker agent defaults to `build`. The worker
reports the model it actually used with usage, and the engine records it on the
step attempt.

The engine workspace owns config and run state; the origin adapter workspace owns workers
and scripts. `clara_start` records it, work orders carry it, wrapper scopes override it,
and an adapter falls back to its own workspace when the engine path is not mounted locally.

A managed dispatch failure is a step failure with `retry: false` and an alert, never a heartbeat-only worker or an order handed back to the interface agent.

## Inputs, artifacts, and the worker prompt

A step declares the earlier results it uses; nothing else is pushed. A declared
input is rendered in full to an agent under `# Inputs`, while a script gets a
JSON file in `CLARA_INPUT_<LABEL>` indexed at `CLARA_INPUTS`. Artifacts are
workspace paths, not contents. A step waits for its inputs and fails with
`input_unavailable` if one can never produce a result.

The adapter composes one prompt: the pinned step prompt, declared input results,
artifact paths, the previous attempt's error and partial result, the root request
under `# Reference: original request` unless `request: false`, and one finish
instruction. A router's request is its primary input under `# Request`; the
prompt repeats no run id, path, token, model, enforcement, attempt, or budget.

A worker finishes through a control tool. An idle managed thread gets one
corrective turn, then its final text is recorded as an inferred completion;
routers never infer. A router sees `clara_route` and `clara_fail`; an agent
also sees `clara_complete`, `clara_fail`, and `clara_spawn`.

## Edge cases

- A strict run starts with no capable adapter: refused with `enforcement_unavailable`, never downgraded.
- A router picks an unknown route: the step is rejected and the run fails.
- A worker answers in text: an agent gets one corrective turn, then completes
  as inferred; a router fails with `missing control call`.
- A worker disappears: the lease expires and the watchdog retries or fails it.
- A worker calls after its run failed: the call is rejected with `run_terminal`.
- A wrapper scope fails on an invalid workspace; failures leave the worktree, and `clara_spawn` is refused. See [wrappers.md](wrappers.md).

## Out of scope

- The engine calling a model, creating a thread, or spawning a process; MCP-only strict enforcement without an adapter or sandbox.

## Known gaps

- Token limits depend on reported usage; the other limits are exact.

## Technical appendix

<details>
<summary>Endpoints, tools, and data</summary>
- Work: `POST /v1/runs/:id/next`, `POST /v1/work/next`, and `clara_next`.
- Delivery: `POST /v1/runs/:id/delivery/claim` and `…/release`.
</details>
