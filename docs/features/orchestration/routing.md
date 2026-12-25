---
title: Routing
---

# Routing

## Summary

Routing chooses the harness adapter, provider, and model for every agent and
router step. One resolver handles all three values so they inherit together and
a run can explain where each value came from.

## User flow

1. Run a pipeline from the Clara agent, Lab, or MCP.
2. The engine resolves adapter, provider, and model from the most specific layer.
3. It pins those values in the run snapshot and sends them in the work order.
4. An adapter claims the step and pins its worker session to that selection.
5. The worker reports the model it actually used with its usage.
6. The run and attempt show the requested and actual model.
7. Read or change the defaults with `clara services engine routing show|set|clear`; the CLI calls the hub `/v1/routing` API while the hub is running.
8. The **Plugins → Orchestration** card manages workspace defaults with provider and model pickers over the same hub routing service.

## Core business rules

1. **One inheritance chain.** Adapter, model, and provider resolve most specific
   first: step YAML, step default, pipeline YAML, pipeline default, agent/router,
   package, Space, Project, workspace, root config, then harness default.
2. **One value may be inherited independently.** A step may set only provider or
   only model; the other still comes from a broader layer.
3. **Scope is stored, not global.** Defaults are rows keyed by workspace and scope
   (`workspace`, `step`, `pipeline`, `package`, `space`, or `project`). Clearing
   every value for a scope removes it and the next layer applies.
4. **The adapter is part of routing.** An effective adapter is copied to every
   agent and router leaf, so a claim filters on the leaf rather than a container
   that is never claimed. `requires.adapter` is also a selection; an explicit
   `adapter` on the same node wins when both are present.
5. **Wrapper recovery inherits the body.** A wrapper compiles its `before`,
   `after`, and `cleanup` steps and their recovery agents from the wrapped body's
   effective routing, not only the root fallback.
6. **Actual work is auditable.** The work order carries the requested adapter,
   provider, and model; the OpenCode adapter reports the model it actually used
   and the engine stores it on the step attempt.

## Edge cases

- A step with no resolved model still uses the harness default. Set a workspace
  or step default for deterministic behavior.
- A model without a provider (or the reverse) cannot pin an OpenCode worker; the
  adapter logs an incomplete reference and uses the harness default.
- Only the OpenCode adapter implements the orchestration binding. Claude Code, Pi,
  and Antigravity are harness adapters, so engine agent work is OpenCode-only today.
- Space and Project rows resolve only when the run origin records those ids.
  The OpenCode adapter does not send them yet.
- A step row follows the compiled path. Recompile after a pipeline changes shape.
- Two adapters on one workspace may both adopt the same runs; run one adapter per
  workspace.
- An engine that is offline or unauthenticated makes the panel card and the hub
  routing route report `routing_unavailable`; the CLI surfaces that hub error
  and requires the hub to be running.

## Out of scope

- The engine calling a model or choosing one at runtime.
- A visual routing editor; the panel manages workspace defaults and the CLI
  manages every scope.
- Per-step provider/model policy beyond the current fallback to the harness
  default.

## Known gaps

- Only the OpenCode adapter executes engine agent work.
- The panel manages workspace defaults; per-step editing is CLI-only for now.

## Technical appendix

<details>
<summary>Routes, scopes, and commands</summary>

```text
Hub API (camelCase DTOs; owns engine token/URL):
GET /v1/routing[?workspace=<path>]
PUT /v1/routing
  { workspace?, scopeType, scopeId?, adapter?, provider?, model? }
GET /v1/routing/catalog?adapterId=<kind>

Engine API behind the hub (snake_case):
GET /v1/routing[?workspace=<path>]
PUT /v1/routing
  { workspace?, scope_type, scope_id?, adapter?, provider?, model? }
```

| Scope       | Id                     |
| ----------- | ---------------------- |
| `workspace` | engine workspace       |
| `step`      | compiled step path     |
| `pipeline`  | compiled pipeline path |
| `package`   | package id             |
| `space`     | Space id, or `*`       |
| `project`   | Project id, or `*`     |

```bash
clara services engine routing show [--json]
clara services engine routing set --scope workspace --adapter opencode --provider ollama --model model
clara services engine routing set --step <compiled-step-path> --provider ollama --model model
clara services engine routing clear --scope workspace
```

The CLI sends these commands to the hub `/v1/routing` API; the hub talks to the
engine with its own token. The panel's Engine routing card inside
**Plugins → Orchestration** calls the same hub routing routes directly.

The effective values and their winning layer are in each compiled node's
`routingSource` and in the pinned run snapshot. See [packages.md](packages.md)
for the YAML fields and [execution.md](execution.md) for dispatch.

</details>
