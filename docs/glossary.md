---
title: Glossary
description: The canonical Clara vocabulary for spaces, projects, locations, and sessions.
sidebar_position: 1
---

# Glossary

This is the canonical vocabulary for Clara. Add or change a term here before
using it in code, docs, UI copy, or a feature spec. When a page and this table
disagree, this table wins; fix the page.

## Core terms

| Term                 | Definition                                                                                                                                                           | Not this                                            | Notes                                                                                                                                                               |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Hub**              | The Clara installation on the machine that runs the hub service: one process, one database, one panel, and at most one relay room.                                   | server, backend, agent, harness host                | The machine may also run adapters and an engine; those are separate processes.                                                                                      |
| **Hub service**      | The Node process that implements the hub (`apps/hub/server`, `clara start hub`, the `clara-server` container).                                                       | hub (when you mean the process), relay              | Owns transport, the `/v1` API, adapter routing, relay connection, and Web Push.                                                                                     |
| **Hub panel**        | The authenticated dashboard rendered by `@clara/panel`: loopback on the hub service and bundled at `/hub` in the web and desktop clients.                            | web client, admin app                               | Used for owner setup, harness pairing, devices, and host controls.                                                                                                  |
| **Harness**          | The agent runtime Clara connects to, such as OpenCode, Claude Code, or Pi.                                                                                           | agent, provider, model                              | Clara reaches a harness only through a paired adapter.                                                                                                              |
| **Harness project**  | The harness's own project record, identified by `harnessProjectID` on that harness.                                                                                  | project (bare), Clara project                       | Always qualify it. A harness project list never creates a Clara Space or Project.                                                                                   |
| **Adapter**          | The process on the harness machine that speaks the Clara Harness Protocol, translates requests and events, owns harness authentication, and connects out to the hub. | harness, plugin, connector                          | One adapter serves one harness install. The hub routes each request to the owning adapter.                                                                          |
| **Registry source**  | A base URL serving a signed registry `v1` tree. The built-in sources are `official` (hosted) and `dev` (local).                                                      | registry (bare), repository, marketplace            | Source answers where packages come from; provider answers who publishes them. Official cannot be removed or disabled.                                               |
| **Provider**         | The publisher of registry packages. The only provider today is `clara` (display name **Clara**); the core command is provider-less.                                  | harness, model provider                             | Never use provider for a harness or a model vendor.                                                                                                                 |
| **Registry package** | One product in one registry section, addressed as `provider/section/product` and versioned by a manifest.                                                            | orchestration Package, npm package                  | The orchestration **Package** is pipeline data; a registry package is an installable artifact or theme.                                                             |
| **Theme package**    | A registry `themes` package that publishes one or more validated theme files.                                                                                        | palette, color scheme                               | Importing a registry theme stores it as a custom theme in Settings → Appearance.                                                                                    |
| **Space**            | The Clara container that groups projects; the top-level unit in the sidebar and project selector.                                                                    | workspace, folder, project                          | A Space may be empty. It owns its name, icon, avatar color, startup script, archive state, and default Project. Archive, restore, and remove are container actions. |
| **Project**          | One directory or repository, with one Location per harness that can run work in it.                                                                                  | workspace, harness project, container               | A Project owns its canonical directory, label, and Locations. Container metadata such as name, icon, avatar color, and startup script belongs to the Space.         |
| **Location**         | One harness binding under a Project: a `(harness, directory)` pair.                                                                                                  | workspace, project, checkout                        | A Project may have Locations on several harnesses. Session creation and location-scoped data use the Location's directory.                                          |
| **Directory**        | A filesystem path on a machine, exactly as the harness reports it.                                                                                                   | workspace, project, repo                            | A repo is not a directory; a directory is one path. The session list uses an exact directory filter.                                                                |
| **Session**          | One conversation thread with an agent, stored by the harness.                                                                                                        | Brief (in code and APIs), chat                      | `session` stays the type, route, API, and database name.                                                                                                            |
| **Brief**            | The user-facing noun for a Session, configurable in Settings → Session wording.                                                                                      | internal field or type name                         | Use `session` in code and APIs. Use **Brief** only for the default UI noun or when quoting the interface.                                                           |
| **Engine**           | The deterministic pipeline service (`@clara/engine`, `clara-engine`, the `clara-engine` container).                                                                  | agent, LLM, worker                                  | Owns run state, leases, transitions, budgets, and alerts. It never calls a model or spawns a process.                                                               |
| **Orchestration**    | The feature, package domain, and pipeline vocabulary around the engine.                                                                                              | the engine process                                  | `CLARA_ORCHESTRATION_*` is a compatibility name for one release.                                                                                                    |
| **Run**              | One compiled pipeline executed step by step.                                                                                                                         | session, job, work order                            | A run records its origin session. A terminal run is final and is delivered to that session.                                                                         |
| **Package**          | A directory of YAML and Markdown data (`index.yml`, pipelines, routers, agents, scripts, wrappers) that the engine compiles.                                         | npm package (unless it is one), plugin              | Packages are data. The engine ships standard packages and also loads a custom config.                                                                               |
| **Pipeline**         | A named sequence of Steps inside a Package.                                                                                                                          | run, workflow                                       | The engine resolves imports and pins a snapshot before the run starts.                                                                                              |
| **Step**             | One unit of work in a Pipeline: an agent, router, or script step.                                                                                                    | task, job                                           | A worker claims a Step through a lease. The engine advances state transactionally.                                                                                  |
| **Work order**       | The engine's dispatch record for a ready Step, carrying the lease work token, prompt, inputs, model, workspace, and enforcement.                                     | task, ticket                                        | Completion, failure, routing, and spawn require the token from the work order.                                                                                      |
| **Device runner**    | The per-machine script executor, identified by `hostname()`, shared by hub and adapter consumers and kept while either remains.                                      | adapter, engine, agent                              | One runner child serves every workspace that device's consumers register. `--workspace` sets the directory root it serves.                                          |
| **Clara Lab**        | The developer console for orchestration packages: it compiles a host workspace and hand-drives a run.                                                                | end-user surface, lab server (when you mean the UI) | The UI is desktop-only; the lab service runs next to the engine and is reached through the hub bridge.                                                              |

## The target Clara model

```text
Space
  └─ Project            one directory or repo
       ├─ Location       harness + directory (one per harness)
       └─ Location       harness + directory (another harness)
```

- **Space** is the container. It groups Projects, can exist before any Project is
  added, and owns the container metadata: name, icon, avatar color, startup
  script, archive state, and default Project.
- **Project** is one directory or repo. It owns its canonical directory, label,
  and Locations; a Project may have one **Location** per harness. The label is
  set when the Project or Location is added, and the API can update it without
  the web UI exposing an inline Project rename.
- **Location** is one harness binding under a Project: the harness plus the
  directory it runs in. The same Project can be reachable on more than one
  machine. The Space stores a startup script setting; Clara does not execute it,
  and the adapter protocol does not consume it yet.
- A **harness project** is the harness's own project record. It is not a Clara
  Project. Always write "harness project" and use `harnessProjectID`.
- A **directory** is a filesystem path. It is never a synonym for a Clara
  container, a Project, or a workspace.

## Reserved uses of workspace

"Workspace" still appears in Clara for non-domain concepts. Keep these uses and
do not generalize them to the Clara session object:

| Use                                | What it means                                                                                             |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------- |
| **pnpm workspaces**                | The package-manager grouping of repository packages. Not a Clara object.                                  |
| **Orchestration engine workspace** | The directory where the engine reads config and keeps run state (`CLARA_ENGINE_WORKSPACE`).               |
| **Orchestration run workspace**    | The directory where an origin adapter runs workers and scripts for a run. A wrapper may scope a worktree. |
| **Clara Lab host workspace**       | The repository directory selected in Lab for preview and compilation.                                     |
| **Device runner `--workspace`**    | The directory root a device runner registers and serves.                                                  |

If you mean a Clara Project or Location, write **Project** or **Location**, not
"workspace".

## Deprecated terms

The rename is complete. Old names remain only in the append-only database
migration history and in harness-native code such as OpenCode's own project
client. Do not use them in new prose, code, or UI copy.

| Deprecated term           | Replacement                          | Since      | Notes                                                                                                                                 |
| ------------------------- | ------------------------------------ | ---------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Clara Project (container) | **Space**                            | 2026-12-04 | The old top-level container became a Space. The database and API now use the Space name with no alias.                                |
| Clara Workspace           | **Project** (its link is a Location) | 2026-12-04 | An old workspace was a directory on one harness. That concept is now a Project plus a Location.                                       |
| `session.workspaceID`     | `session.projectID`                  | 2026-12-04 | The wire and database field were renamed in schema version 20; the old name survives only in migration code and harness-native types. |
| adapter `projectID`       | adapter `harnessProjectID`           | 2026-12-04 | The harness's own project id. It is never a Clara Project id.                                                                         |

## Naming rules

Do:

- Use **Space** for the container, **Project** for the directory or repo, and
  **Location** for the `(harness, directory)` binding.
- Write **harness project** in full for a harness record, and use
  `harnessProjectID` in code.
- Use **directory** for a filesystem path and **Location** when you mean the
  harness binding.
- Use `session` in code, routes, APIs, database fields, and tests. Use **Brief**
  only for the configurable user-facing noun.
- Use **hub service** for the process, **hub** for the installation, and **hub
  panel** for the dashboard.
- Use **registry source** for `official` or `dev`, and **provider** for `clara`.
  A source is not a provider.
- Use **registry package** for an installable registry product, and
  **orchestration Package** (capitalized) for pipeline data.
- Use **engine** for the service and **orchestration** for the feature.
- Qualify generic words such as project, run, and workspace with their domain on
  first use.

Do not:

- Use "workspace" for the Clara domain, including the container, a Project, or a
  Location. The reserved uses above are the only exceptions.
- Use bare "project" for a harness record.
- Use "directory" as a synonym for a Space or Project.
- Call the hub a server, backend, or agent.
- Call the engine an agent, LLM, or worker.
- Rename a wire field in prose without updating the owning API doc.

## How to add or change a term

1. Add or edit the row here first, including **Not this** and **Notes**.
2. Update the owning document:
   - Runtime and topology terms: [architecture/overview.md](architecture/overview.md).
   - Space, Project, Location, and session lifecycle:
     [features/sessions/spaces.md](features/sessions/spaces.md) and
     [features/sessions/index.md](features/sessions/index.md).
   - User-facing wording: the guide page `tools/docs/guide/concepts.md`.
   - Wire fields and DTOs: [architecture/api.md](architecture/api.md) and
     `packages/contracts/api-contract`.
   - Runs, packages, steps, and work orders:
     [features/orchestration/index.md](features/orchestration/index.md) and
     [features/orchestration/execution.md](features/orchestration/execution.md).
   - Registry sources, providers, and packages:
     [architecture/registry.md](architecture/registry.md) and
     [features/registry.md](features/registry.md).
3. When a term changes, move the old one to **Deprecated terms** with the date
   and the replacement.
4. If the term is user-visible, update the matching guide page in the same
   change.
5. Keep this page listed in [README.md](README.md) and in the internals sidebar.
