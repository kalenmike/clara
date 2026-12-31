# Clara Harness Protocol

The Clara Harness Protocol is version 2 and lives under `/harness/v1` on the
adapter's own end-to-end encrypted WebSocket connection. The URL prefix is the
transport family and does not change with the protocol version; adapters report
the version they speak in `/info`. The hub sends typed requests; the adapter runs
them against its harness and streams the response back. The relay forwards these
frames as ciphertext and never parses them. Pairing, install, and user-visible
behavior are in [harness-adapters.md](../features/harness-adapters.md); the
connection crypto is in [E2EE](e2ee.md). The browser-side client transport is in
[client-protocol.md](client-protocol.md).

## Transport and handshake

- The adapter opens one outbound WebSocket to the hub's local listener or to the
  relay. Both use the v4 handshake; an adapter differs from a browser only in the
  adapter flag, the adapter id, and the credential that seals the connection.
- A relay socket carries the adapter grant in its subprotocols. A local socket
  is bare. The relay verifies the grant before the upgrade, so an expired or
  unknown grant answers `401` and retrying cannot succeed.
- The adapter hello carries `sid`, `nonce`, `role`, `eph`, its adapter id, and an
  adapter flag. The hub access gate resolves the adapter credential, rejects a
  conflicting relay role or grant hint, and binds the connection to the transport
  connection. The hub answers with a v4 hello whose MAC covers the transcript
  and is keyed by the adapter credential. The adapter verifies the MAC before
  adopting any derived key.
- An enrollment connection uses the one-time token as its static key. Its first
  payload is `adapter.enroll`; the hub stores the adapter and answers
  `adapter.enrolled`, then retires the enrollment connection.
- After authentication the hub sends a sealed `ready` carrying hub info and a
  refreshed adapter grant. The adapter replies `ready.ack` and persists the
  grant for its next start.
- When an authenticated adapter connection registers, the hub reads `/info` in the
  background and replaces the stored adapter version, protocol version, harness
  version, and capabilities. A restart or upgrade therefore needs no new
  pairing.
- Heartbeats are `ping`/`pong` every 20 seconds. A connection with no hub frame for
  45 seconds is treated as dead. The handshake has a 10-second budget.
- A reconnect backs off from one second to thirty with jitter. The counter resets
  only after an authenticated frame, so a relay that accepts and immediately
  closes cannot cause a one-second flap loop.
- Sealed frames are broadcast to every socket in the room. Each end drops frames
  whose `sid` is not its own before replay checking or decryption.

## Version compatibility

- The current contract is version **2**. Version 1 remains accepted through a
  one-release compatibility shim in the hub so an existing adapter keeps working
  while the hub and web client are updated first.
- The constants live in `@clara/harness-protocol`:
  `HARNESS_PROTOCOL_VERSION = 2` and
  `MIN_SUPPORTED_HARNESS_PROTOCOL_VERSION = 1`. An adapter reports its version
  as `protocol` in `/harness/v1/info` (and again in `adapter.enroll`).
- The hub records the reported protocol with the adapter. The panel harness DTO
  carries `protocolVersion`, `requiredProtocolVersion`, and `outdated`; the
  browser `/v1/harnesses` list carries the same fields, with `protocolVersion`,
  `requiredProtocolVersion`, and `outdated` optional so a newer web client can
  still talk to an older hub. Absence means "not known to be outdated".
- An older or unknown protocol is shown as **Outdated** in the panel with
  `protocol <reported or unknown> · needs <required>`. The panel also lists each
  outdated adapter in **Logs** and counts it on the Logs rail badge. The web
  client shows a compact **Adapter outdated** prompt only when the open Space has
  a linked project location on that harness, and **Fix** opens the panel's
  Logs view, which links to **Devices**. The panel's **Update**
  action upgrades a connected adapter when its recorded registry source
  publishes a newer release; otherwise the operator runs
  `clara adapters <kind> upgrade` on that harness machine (the compatibility
  form `clara adapters upgrade <kind>` remains accepted).
- Offline reachability is separate from protocol compatibility. Each harness
  carries `notifyWhenOffline` (default true); turning it off marks the row
  **Expected offline** and suppresses web and panel reachability warnings without
  suppressing protocol warnings.
- Upgrade order is hub and CLI first, then every adapter on every machine and
  container; `clara upgrade` upgrades core before interfaces and adapters. A
  web-only update against adapters that still report protocol 1 is
  not a supported mix; the banner stays until those adapters are upgraded.
- The shim is temporary. In the release after next, raise
  `MIN_SUPPORTED_HARNESS_PROTOCOL_VERSION` to 2 and remove the version-1 payload
  normalization. An adapter that still reports 1 or unknown is then refused with
  `409 adapter_outdated` and the upgrade command, instead of being served.

## Frames

| Frame              | Direction     | Payload                                                                                |
| ------------------ | ------------- | -------------------------------------------------------------------------------------- |
| `adapter.request`  | hub → adapter | `id`, `method`, `path`, `search?`, `headers?`, `body?`                                 |
| `adapter.abort`    | hub → adapter | `id` of the request whose caller cancelled                                             |
| `adapter.response` | adapter → hub | `id`, `status`, `statusText`, `headers`                                                |
| `adapter.chunk`    | adapter → hub | `id`, base64url body chunk                                                             |
| `adapter.end`      | adapter → hub | `id`; the response body is complete                                                    |
| `adapter.error`    | adapter → hub | `id`, `message`, `code` (defaults to `adapter_error`)                                  |
| `adapter.enroll`   | adapter → hub | `harnessId`, `kind`, `label`, `credentialId`, `key`, versions, `capabilities`, `host?` |
| `adapter.enrolled` | hub → adapter | `connectionId`, `harnessId`, `label`, `reconnected`, `relayGrant?`                     |
| `engine.request`   | adapter → hub | `id`, `method`, `path`, `search?`, `headers?`, `body?`                                 |
| `engine.abort`     | adapter → hub | `id` of the engine request whose caller cancelled                                      |
| `engine.response`  | hub → adapter | `id`, `status`, `statusText`, `headers`                                                |
| `engine.chunk`     | hub → adapter | `id`, base64url body chunk                                                             |
| `engine.end`       | hub → adapter | `id`                                                                                   |
| `engine.error`     | hub → adapter | `id`, `message`, `code`                                                                |

The engine frames reuse the adapter's sealed connection. The hub attaches its own
engine bearer token, forwards only `/v1/` paths, and streams the response back.
`AgentInfo.engine` carries the direct candidates, proxy support, hub-side
health, and (direct mode only) the engine token. Browsers never receive it.
The adapter probes the direct candidates from its own machine, writes a direct
URL or a loopback gateway to the shared `engine.json`, and re-resolves on every
hub reconnect. The pairing payload stays small because it carries no engine
endpoint or credential.

`host` is the adapter's own display identity: the OS or container hostname,
`platform`, `arch`, an optional `container.runtime`, and an optional random
`deviceID` shared by every adapter of one user on the machine. It is not a
hardware fingerprint and never leaves the sealed connection. The adapter repeats it on
`ready.ack`, so an upgraded adapter refreshes the stored host without a new
pairing; the hub keeps the last report for offline harnesses.

`ping`, `pong`, `ready`, `ready.ack`, and `agent.status` are shared with browser
connections. One `id` per call; chunks and the terminal frame repeat it. The adapter
aborts its harness request when `adapter.abort` names a live id, and the hub
errors the caller's stream when an adapter disconnects.

## Routes

- `/harness/v1/locations` may add `repository` (`remote`, optional `subpath`): the
  `origin` or only remote without credentials, and the folder's path inside the
  repository. It does not depend on the checked-out branch. An adapter that omits
  it still works; its folders match by Device and path.
- `/harness/v1/info` returns `protocol` (the Clara Harness Protocol version the
  adapter speaks), `adapter` (`name`, `version`, and optional `installedAt`),
  `harness` (`kind` and optional `version`), and `capabilities`. `/health` is the
  live harness probe and `/host` is the adapter machine's CPU, memory, and disk
  sample.
- Adapter liveness and harness reachability are separate. A connected adapter can
  report an unreachable harness. The hub probes `/harness/v1/health` when the
  adapter registers and every 15 seconds while it stays online, and overlays
  `harnessReachable`, `harnessError`, and `harnessCheckedAt` on the connection.
  A 404, an invalid health payload, a non-2xx adapter response, or a failed
  request leaves reachability unknown; the hub never treats it as reachable and
  never falls back to `/info`. The harness event stream is opened only while the
  harness is online and not known to be unreachable, and it is restarted when a
  probe recovers. Reachability transitions are logged once per change; stream
  reconnect attempts while a harness is down stay quiet.
- `/maintenance/update` is adapter maintenance, not harness traffic. `GET`
  returns the last update state; `POST` with `{ version? }` asks the adapter to
  pull its recorded registry source, stage a strictly newer release, verify the
  digest, and restart. It returns `202` before the supervisor stops the old
  process. The adapter refuses containers, local checkout builds, and installs
  with no recorded registry source.
- `/runner` is adapter maintenance for the device runner. `GET` returns
  `{ running, enabled, auto, pid?, startedAt?, workspaces, consumers, owner?, log }`
  for the machine's one runner child as this adapter sees it. `POST /runner/start`
  turns automatic discovery back on and publishes the adapter's consumer;
  `POST /runner/stop` clears the adapter's control (`auto: false`, no explicit
  workspaces), releases its consumer, and stops the child only when no other
  consumer on the machine still wants it. An adapter without the route answers
  `404`, which the hub reports as `unsupported`.
- `/runner/details` is the full device report, read on demand: `{ machine, engine,
device, runners }`, where `engine` is `{ url, reachable, error, route? }` and
  `runners` holds only this machine's registrations. It is built from local files
  and the adapter's last 10-second engine probe, so a read adds no engine traffic,
  and it never carries the engine token. `/runner/logs?tail=` returns
  `{ path, lines, truncated }` (1–500 lines, default 200, 256 KB window).
  `POST /runner/workspaces/stop` with `{ workspace }` (an absolute path) keeps that
  path stopped for every consumer on the device and returns fresh details. It has
  its own path because an older adapter would ignore a body on `/runner/stop` and
  stop everything; there it answers `404` instead.
- `/projects` is the harness project list and update; `POST /projects/:id/archive`,
  `.../unarchive`, and `DELETE /projects/:id` are capability-gated. These are
  harness project records, identified by `harnessProjectID`, not Clara Projects.
- `/threads` covers list, create, update, delete, fork, move, view,
  prompt, synthetic, command, interrupt, retract, compact, agent, model,
  context, messages, forms, inbox, and permissions replies. `POST
/threads/:id/retract` stops the run behind a prompt, waits for it to settle,
  and stages a rollback; `DELETE .../retract` clears it and `POST
.../retract/commit` keeps it without sending a replacement. `/threads/active`
  keeps its `{ [threadID]: { type: 'running' } }` shape and now includes running
  delegated subthreads and forked child threads alongside primary threads, so
  existing consumers such as Running, closing checks, and resume see them.
- Messages name their sender. Harnesses store agent, automation, and
  harness-written input with the user role, so an adapter sets
  `origin: { kind, label? }` on any `user` or `synthetic` message the person did
  not write: `agent` or `automation` for input the model should act on (kept as
  `user`), and `harness` for notices (mapped to `synthetic`). No origin on a
  `user` message means the person sent it. Decide from recorded provenance, never
  from the text. Finished background work is a harness `synthetic` message with
  `metadata.backgroundTask` (`status`, `taskID`, `toolUseID`, `outputFile`,
  `command`, `note`, `result`, all optional) and readable `text`. Adapters keep
  the `description` and `metadata` of synthetic input across history reads.
- A `user` message that ran a command has `metadata.command` (`name` without its
  slash, optional `arguments`) and `text` as the person typed it, such as
  `/review for web`. Set it on the inbox item too, so the prompt does not change
  when history loads. A skill the command loaded is a `skill` message whose
  `text` is its instructions. Adapters never pass a harness's own command markup
  to clients.
- `POST /threads/:id/synthetic` runs the model, or steers the active run with
  `delivery: 'steer'`. `resume: false` admits the text without starting a run.
- `GET /threads/background` (capability `background`) lists running
  background work as `{ data: [{ threadID, work }] }`, where `work` is a
  `ClaraBackgroundWork`: a tool call that keeps executing after it returned
  control to the model, such as a backgrounded shell command, monitor,
  background subagent, or long-running tool. It outlives its turn, so the
  Thread's turn can be idle while it runs. The event stream reports it with
  `thread.background.started`, `.updated` (throttled progress), and `.ended`;
  the route lets the hub reconcile missed events. Adapters without the
  `background` flag are never asked.
  `POST /threads/:threadID/background/:workID/stop` (capability `backgroundStop`)
  asks the harness to stop one background task and returns `{ stopped: boolean }`;
  Claude Code stops it through its task stop path and ends it in the tracker on
  success, while a missing task, missing session, or failed stop returns
  `{ stopped: false }`. Background work reported without `backgroundStop` is
  non-stoppable and remains running; the hub marks it `stoppable: false` in
  closing work. The hub exposes the remaining work as a separate waiting state
  on `/v1/threads/waiting`, so clients can keep the Thread visibly waiting
  without adding it to the running-turn map used for interrupts and composer
  state.
- Files, VCS, and git are read inside the adapter. `/files/list` and
  `/files/read` take a flat `directory` and a directory-relative `path`, return
  relative entries, and cap one directory at 500 entries and one read at
  512 KiB. `/threads/:threadID/artifacts` (capability `files.artifacts`) lists
  explicit assistant links to project documents or media and named files that
  changed outside the project.
  `/threads/:threadID/artifacts/:artifactID?raw=` reads one that is on that list.
  The runtime implements both; an adapter supplies the whole transcript, the
  thread's directories, and an optional filter for the harness's own state files.
  `/directories` backs the Add project folder picker:
  `GET /harness/v1/directories?path=<absolute optional>` defaults to the adapter
  user's home and returns canonical absolute paths for directories only, sorted
  case-insensitively and capped at 500 with `truncated`; hidden directories stay
  included and browsing is allowed anywhere the adapter user can read.
  `POST /harness/v1/directories` with `{ parent, path }` requires an existing
  absolute `parent` and a relative `path` such as `work/app`, rejects empty,
  `.`, `..`, NUL, and absolute segments, creates missing intermediate
  directories recursively while allowing existing ones, returns `{ name, path }`
  canonical, and answers `already_exists` when the final target exists. Neither
  call runs a shell command. `/vcs/base` returns the branch base's `name` and
  `ref`; `ref` is always a merge-base commit hash, and adapters normalize
  symbolic refs before returning. The base is the **local** branch the work
  started from, so commits merged locally but not pushed are not ahead. Adapters
  read it from the branch's creation reflog entry, then the branch that checkout
  or the primary checkout had out at the time (`source: reflog`), then the local
  default branch (`source: default`). `/vcs/summary` returns the provider, branch or
  detached short commit, the same normalized `base`, dirty state and
  changed-file count, commits ahead of and behind the base (nullable
  nonnegative counts), linked worktree name, and primary remote fetch and push
  URLs, or `null` when the directory has no version control. `/vcs/diff` is a
  `GET` that accepts `mode`, `base`, and a nonnegative `context` including `0`
  (the adapter runtime clamps context to `0..20`). `/git/log` takes a validated
  base commit hash and returns up to ten commits in `<base>..HEAD`. `/usage`
  returns `{ data }` with the plan's `providerID`, `plan` name, and `windows`
  (`id`, `label`, `usedPercent` 0-100, optional `resetsAt` in epoch milliseconds
  and `limited`), or `data: null` when the account has no readable plan. Claude
  Code reads it from the Agent SDK's experimental usage call, cached for 60
  seconds; OpenCode reads its experimental `/api/experimental/usage/limits`
  route and treats a missing route as `null`. `/events` is
  a Server-Sent Events stream of Clara events translated from the harness.

  The OpenCode adapter reads those facts with one fixed shell command. Only when
  no local base exists does it use OpenCode's own: it resolves the symbolic ref (for example
  `refs/remotes/origin/main`) to the merge-base commit hash with a validated
  fixed `git merge-base HEAD <ref>` shell command, returns an incoming commit
  hash without a shell call, and falls back to the default branch from
  `/api/vcs` via `git merge-base HEAD <defaultBranch>` when OpenCode's base is
  absent or unresolvable (OpenCode can return `503` "Choose a review base").

## Thread worktrees

A thread can work in a linked Git worktree separate from its current
`location.directory`, and its adapter reports the optional
`worktree: { directory }` on the thread. Git views and Files prefer that
worktree while it exists, regardless of the thread's current location, and
fall back to the thread directory when it is removed. OpenCode and Codex can
return to main while the worktree is still open; Claude Code, Pi, and
Antigravity stay in the directory they started in.

The link is a file, not adapter state:

- The script that creates a worktree writes the thread ID to `clara-thread` in
  the worktree's private Git directory (`git rev-parse --absolute-git-dir`).
  `rig session start` and `attach` do this, and another repository's script
  can do the same.
- Claude Code, Pi, and Antigravity set `CLARA_THREAD_ID` in the harness
  process, so every command the agent runs inherits it. OpenCode serves every
  thread from one process but exposes its session ID as
  `OPENCODE_SESSION_ID`; rig uses it when `CLARA_THREAD_ID` is unset.
- The Claude Code adapter writes the same file when Claude uses `EnterWorktree`
  and removes it on `ExitWorktree`. Codex writes the file when it observes a
  command inside a real linked worktree, and keeps that link when later
  commands run from main.
- After tool activity and at turn boundaries, the adapter looks for its thread
  ID among the repository's worktrees. The newest link wins. A change publishes
  `thread.worktree.changed`, with `worktree: null` when none remains.

`git worktree remove` deletes the file, so closing a worktree needs no cleanup.

## Capability mapping

The hub stores the capabilities an adapter sends at enrollment and reads them
again from `/info`. It branches on flags, never on harness kind:

| Flag                                                              | Gates                                                                     |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `projects.list`, `.update`                                        | Harness project records and Location linking                              |
| `projects.archive`, `.unarchive`                                  | Harness project archive; `unarchive` reads `archive`                      |
| `projects.delete`                                                 | Harness project deletion                                                  |
| `threads.*`                                                       | Each thread action, including `move`, `agent`, and `retract`              |
| `messages`, `forms`, `inbox`                                      | Message history, forms, and inbox items                                   |
| `permissions`                                                     | Approval cards and replies                                                |
| `catalog.agents\|models\|providers\|commands\|skills\|references` | Composer and picker catalogs                                              |
| `files.find\|list\|read`, `vcs`, `git`                            | Read-only host queries                                                    |
| `directories.list\|create`                                        | Host directory browsing and folder creation in Add project                |
| `events`                                                          | The event stream                                                          |
| `host.metrics`                                                    | `/host` samples in the panel                                              |
| `files.artifacts`                                                 | The Artifacts section on the Related tab                                  |
| `background`                                                      | `/threads/background` snapshots for Running                               |
| `backgroundStop`                                                  | `POST /threads/:threadID/background/:workID/stop`; stoppable closing work |
| `usage`                                                           | `/usage` subscription plan usage in the thread panel                      |
| `todos`                                                           | Request Plan; an agent always has a native to-do tool                     |
| `maintenance.update`                                              | Remote adapter update in the panel                                        |

`todos: false` means the tool is absent or varies; a thread then reports
`todoTool` once its session has started. An adapter without the flag predates it,
and Clara still offers Request Plan. An adapter whose harness does not send the
whole list in one call attaches it to the result as `metadata.clara.plan`, an
array of `{ content, status }`.

A missing flag is reported as `unsupported` for that route, not as a failure;
Clara still applies its own Space and Project state. A flag that changes is refreshed
from `/info` when the adapter reconnects; an upgraded adapter therefore picks up
new routes without a new pairing.

## Per-adapter differences

| Flag                      | OpenCode | Claude Code | Pi  | Antigravity |
| ------------------------- | -------- | ----------- | --- | ----------- |
| `projects.archive/delete` | yes      | no          | no  | no          |
| `threads.move`            | yes      | yes         | no  | no          |
| `threads.agent`           | yes      | yes         | no  | no          |
| `threads.retract`         | yes      | no          | no  | no          |
| `catalog.agents`          | yes      | yes         | no  | no          |
| `catalog.references`      | yes      | yes         | no  | no          |
| `directories.list/create` | yes      | yes         | yes | yes         |
| `host.metrics`            | yes      | yes         | yes | yes         |
| `files.artifacts`         | yes      | yes         | yes | yes         |
| `background`              | no       | yes         | no  | no          |
| `backgroundStop`          | no       | yes         | no  | no          |
| `usage`                   | yes      | yes         | no  | yes         |

## Sealed-frame limits

- Every frame is JSON: `{ t: "sealed", v: 5, sid, seq, iv, ct }`, sealed with
  AES-256-GCM. AAD binds `sid`, direction, and `seq`; `iv` and `ct` are
  base64url.
- The adapter splits a response body into chunks of at most 64 KiB before
  base64url and JSON overhead, keeping one frame under the relay's 128 KiB
  message cap. The hub reassembles chunks into a single response stream.
- The relay closes a socket with `4009` when one frame exceeds 128 KiB and with
  `4008` when the frame or byte budget refuses it. A persistent loop means a
  response is not being split.
- The hub also enforces a per-adapter-identity frame, byte, connection, and
  request budget on every transport. The relay's limits stay the tighter outer
  gate; the hub budget is the authority and survives a reconnect or a second
  transport.
- The adapter paces every sealed frame below both budgets: 600 frames/s and
  6 MiB/s with a 600-frame and 12 MiB burst locally, and 300 frames/s and
  3 MiB/s with a 300-frame and 6 MiB burst over a relay. `ping`, `pong`, and
  `ready.ack` use a control lane so a large response cannot starve the
  heartbeat. A `rate_limited` or `frame_too_large` error is throttling, not a
  lost socket: close with `4008`/`4009`, wait five seconds, halve the rate down
  to a floor, and recover after 45 seconds on one stable connection.
- A strict sequence guard rejects a replayed or out-of-order frame before
  decryption. A frame that fails to open closes the socket as a bad frame.
- The adapter's loopback engine gateway rejects a request body above 1 MB,
  matching the engine and keeping one sealed request frame under the 2 MiB wire
  cap.

## Close codes

| Code   | Source              | Meaning and action                                           |
| ------ | ------------------- | ------------------------------------------------------------ |
| `1000` | either side         | Normal close: shutdown, bad frame, or a hub error code       |
| `1001` | hub                 | Hub restarting; the adapter reconnects with backoff          |
| `1013` | relay               | Relay offline; retry when it returns                         |
| `4002` | relay               | Another socket took over this grant; the replaced one closes |
| `4008` | relay or hub        | Frame or byte budget refused; back off, then pace the sender |
| `4009` | relay or hub        | One sealed frame exceeded the cap; split the frame           |
| `401`  | relay (pre-upgrade) | Grant expired or unknown; stop retrying and pair again       |

An error frame from the hub closes the adapter socket with `1000` and the hub's
code in the reason. A volume refusal (`rate_limited` or `frame_too_large`)
closes with `4008`/`4009` instead so the adapter backs off and paces. The
adapter keeps the last close for `adapter status`.

## Per-harness mapping

### OpenCode

The harness project id is OpenCode's own project record id. OpenCode derives it
from the directory and VCS state (a directory hash without VCS, or a Git remote
or root commit with Git) and re-keys the project, moving its sessions, when that
identity changes. Clara therefore treats the id as volatile and reconciles a
Location by its canonical directory. The harness session id is the OpenCode
session, and an assistant step is one OpenCode assistant message. The model is
`{ providerID, id }`; approvals are OpenCode permission requests and clarifying
questions are form requests. Archive, unarchive, and delete map to bulk harness session
actions. Catalogs, commands, skills, agents, and references come from OpenCode. A thread
mode maps Plan to the `plan` agent and Act to `build`, while any other primary
agent is a custom mode; the adapter reports the selected agent as the effective
mode. Files, VCS, and git queries run inside the adapter.

### Claude Code

| Clara concept        | Claude Code mapping                                                                       |
| -------------------- | ----------------------------------------------------------------------------------------- |
| Harness project id   | Canonical session directory                                                               |
| Harness session id   | Claude Code session UUID                                                                  |
| Assistant step       | Claude API message; transcript blocks sharing a message id are one step                   |
| Model                | `{ providerID: <resolved provider>, id: <model> }`                                        |
| Harness session list | Claude transcripts merged with the adapter's sidecar catalog                              |
| Messages             | Transcript entries grouped by API message id; tool results fold in                        |
| Streaming            | Agent SDK stream events translated to one Clara step per API response                     |
| Approvals            | `canUseTool` → Clara permission cards; suggested rules → `save`; plan approval → Act      |
| Clarifying questions | `AskUserQuestion` → Clara forms                                                           |
| Commands             | Claude slash commands, including plugin commands; terminal-only ones hide                 |
| Skills               | User, project-level, and plugin `SKILL.md` files; built-ins also appear as commands       |
| Agents               | Subagent definitions listed read-only; Claude's Task tool invokes them                    |
| Subagent runs        | `local_agent` tasks and `subagents/agent-*.jsonl` → read-only child threads               |
| Background work      | `task_*` and `background_tasks_changed` frames → `thread.background.*` events             |
| Thread mode          | `permissionMode`: Plan is `plan`; Act is the configured write baseline; others are custom |
| Usage                | Turn result cost and model usage, cumulative in the sidecar catalog                       |
| Files, VCS, git      | Read-only filesystem and git queries inside the adapter                                   |
| Archive/delete       | Unsupported on the harness; Clara applies its own state                                   |

Claude streams one assistant message per completed content block, each with its
own wrapper UUID, while frames for one model response share the Anthropic API
message id. The adapter uses that id as the Clara step id, so a thinking block,
text block, and tool call from one response stay together. A delivered prompt is
echoed immediately with the transcript entry UUID, so history replaces the echo
by id.

The adapter keeps one streaming-input Claude Code process per thread across
prompts: a turn `result` finishes the Clara execution but leaves the process and
session open, and the next prompt enters the same input stream. The process is
closed when its thread is deleted or after `idleTimeoutMinutes` (default 15, set
with `--idle-timeout`) idle; an agent or directory change, or an unexpected
exit, closes it and the next prompt reopens it with the native session resumed.
When a per-prompt `maxTurns` or `maxBudgetUsd` cap is configured, the adapter
also reopens after each prompt so the SDK's query-scoped counters reset.

Background work dies with that process, so the idle timer and the per-prompt
reopen wait while any runs. Claude Code reports a task through `task_started`,
`task_updated`, `task_progress`, and `task_notification`, and lists every live
background task in `background_tasks_changed`, which the adapter treats as the
authoritative set. Foreground tasks stay silent (their tool call is already
in flight) until `is_backgrounded` turns true; task types that cannot run in
the foreground are background from the start; ambient tasks are never
reported. A Bash or Monitor task is `command` work with the command line from
its tool call, a subagent is `agent` work named by its subagent type, and
everything else is `tool` work. Closing the process ends every reported task as
`stopped`. `POST /threads/:threadID/background/:workID/stop` calls Claude Code's
`stopTask` and returns `{ stopped }`; a stopped task ends immediately in the
tracker as `stopped`, and a missing task, missing session, or failed stop returns
`false`. Stopping a background subagent through this route leaves the parent's
turn alone.

A subagent has no Claude Code session of its own, so the adapter names its child
thread `subagent:<session id>:<agent id>` and marks it `readOnly`. History comes
from `<session>/subagents/agent-<id>.jsonl`; the `.meta.json` beside it supplies
the type, title, and parent agent, and a transcript without a type is an
internal fork that stays hidden. Live output arrives on the parent's stream
tagged with `parent_tool_use_id` and `agent_id` (`forwardSubagentText` adds the
text), and is emitted on the child only, one completed block at a time. The
`task_*` frames drive the child's execution events; a foreground child also ends
with the run that launched it, and every child ends with the process.
Interrupting a child calls `stopTask` and leaves the parent's turn alone. A
background subagent asks for approval in its own thread; a foreground one asks
in the parent, whose run it holds up. Prompt, command, fork, move, model, mode,
agent, compact, rename, and delete return `409 subagent_read_only`.

User entries in Claude Code's transcript are classified by `origin.kind`,
`origin.subkind`, `isCompactSummary`, and `promptSource`; Clara's own prompts
carry no origin. Pi extension messages are harness notices labelled with their
`customType`. In an OpenCode subagent session (a parent and no fork), user
messages are the parent agent's unless they carry the
`metadata.clara.origin: "user"` stamp the adapter adds to every prompt it sends.
Prompts and slash commands typed there outside that path read as the agent's.

When background work finishes while the thread is idle, Claude Code replies on
its own. Output that arrives with no live turn opens one: the adapter emits
`thread.execution.started` and streams the reply like a prompted turn, and the
turn `result` finishes it.

Providers are resolved from Claude Code: a first-party account maps to
`anthropic`, Bedrock, Vertex, Foundry, Mantle, and a Claude gateway map to their
own ids, and an unknown backend is kebab-cased from `apiProvider`. A custom
`ANTHROPIC_BASE_URL` maps to `custom-endpoint` unless the installer sets
`--provider-id` and `--provider-name`.

Claude Code reports each model's `contextWindow` and `maxOutputTokens` in the
turn result's model usage. The adapter records valid positive values for the
model and its canonical ID, refreshes the catalog cache, and uses them for later
model listings; models not yet observed keep the 200k context and 64k output
fallbacks. When that endpoint is Ollama, the adapter reads `/api/tags` and lists the
installed models with their tool, vision, audio, and context capabilities,
omitting Claude's built-in aliases while keeping custom `modelPicker` labels. If
the probe does not answer, the adapter silently falls back to the list Claude
Code reports. One process uses one API backend, so the catalog belongs to that
backend.

### Pi

| Clara concept        | Pi mapping                                                                    |
| -------------------- | ----------------------------------------------------------------------------- |
| Harness project id   | Canonical working directory from the session header                           |
| Harness session id   | Pi session id; the file is the JSONL file Pi itself uses                      |
| Assistant step       | One Pi assistant message; the id is derived from its timestamp                |
| Model                | Pi `provider` and model id, optionally with a thinking-level variant          |
| Harness session list | Stat-indexed scan of the Pi session store                                     |
| Messages             | Active branch entries; tool results fold into the requesting tool             |
| Streaming            | RPC session events translated to Clara step, text, reasoning, and tool events |
| Approvals            | Extension `confirm` dialog → Clara permission card                            |
| Questions            | Extension `select`, `input`, and `editor` dialogs → Clara forms               |
| Usage                | Pi message usage and `usage` entries, summed across the harness session       |
| Commands/skills      | `get_commands`, split by `source`                                             |
| Thread mode          | No Plan or selectable agent; every thread is Act                              |
| Archive/delete       | Unsupported on the harness; Clara applies its own archive state               |

Harness sessions are the JSONL files under `~/.pi/agent/sessions/--<cwd>--/` (or a
configured `sessionDir`); a harness session created in Clara opens with `pi --resume`.
Titles come from Pi's `session_info` name. The adapter keeps one idle-evicted
`pi` process per active harness session and restarts it before the next prompt when the
file changed underneath, so work done in the Pi TUI is followed rather than
branched. Models and providers come from `get_available_models`.

### Antigravity

| Clara concept        | Antigravity mapping                                                                     |
| -------------------- | --------------------------------------------------------------------------------------- |
| Harness project id   | Canonical session directory                                                             |
| Harness session id   | Antigravity conversation id                                                             |
| Assistant step       | Everything after one user message; the id is derived from that message's id             |
| Model                | `antigravity` provider; the `model` option is the id and `thought_level` the variant    |
| Harness session list | `session/list`, plus threads created in Clara that have no prompt yet                   |
| Messages             | `session/load` replay; live updates run through the same code                           |
| Streaming            | `session/update` message, thought, and tool chunks                                      |
| Approvals            | `session/request_permission`; the adapter remembers **Always** for an identical request |
| Questions            | `elicitation/create` forms; an `_other` field becomes a custom answer                   |
| Commands/skills      | `available_commands_update`; a command with a matching `SKILL.md` is a skill            |
| Thread mode          | Plan is `plan`; Act is `auto`, or `accept-edits` without it; the others are custom      |
| Compaction           | `/compact` sent as a prompt                                                             |
| Usage                | Prompt result usage, summed by the adapter; plan limits come from `agy usage --json`    |
| Fork                 | `session/fork` at the last step of the reply before the boundary                        |
| Delete               | `agy conversations clean --yes <id>`                                                    |
| Archive/move/rename  | Unsupported on the harness; Clara keeps its own archive state and title                 |

The adapter speaks Agent Client Protocol 1 to `agy acp`. Each open thread has its
own idle-evicted process, which gives the thread its own `CLARA_THREAD_ID`. One
shared process lists and reads conversations. These behaviors of `agy` 1.6 shape
the adapter:

- **A session keeps the directory of the process that created or forked it** as
  an extra workspace, permanently, and Auto approves edits in every workspace.
  Create and fork only from a process started in the thread's directory. The
  shared process runs in an empty directory.
- Loading a session resets its model, level, and mode. The adapter stores the
  selection, applies it before each turn, and fails the prompt when `agy` does
  not confirm it.
- Replay has no times and no user message ids. The adapter stores both in
  `threads.json` with a hash of each prompt, never its text, and matches them in
  order. Messages written outside Clara get positional ids.
- Loading a session that is running cancels its prompt, so a running thread is
  read from memory.
- Steering is a second `session/prompt`. The first returns at once, so a turn
  ends when no prompt is outstanding. Background work holds the prompt open;
  output after it opens a turn that ends after five quiet seconds.
- A process keeps listing a conversation another process deleted, so the shared
  one restarts after a delete.
- `agy conversations clean` without an id deletes in bulk. The adapter only runs
  it with a full conversation id.
- Any `agy` command can replace the installed binary. Every child runs with
  `AGY_CLI_DISABLE_AUTO_UPDATE=1`.

### Codex

The adapter starts the installed `codex app-server` as a private child and
uses newline-delimited JSON-RPC over stdio. Codex CLI 0.180.0 is the minimum
supported version. The adapter uses the CLI's existing account and config.
Each native thread ID is the adapter's thread ID. Its working directory
identifies the harness project. Empty Threads remain in App Server memory
until the first prompt creates native history.

`thread/list` supplies the native list cursor. `thread/read` supplies history,
`thread/resume` loads a native Thread for prompting, and `thread/fork` copies
the full Thread or the completed turns before a selected message. Native
turn and item events feed Clara's execution and transcript streams. Each
Codex turn starts a separate assistant message in Clara. A user prompt
steered into an active turn opens a new reply segment inside that turn.
Live events and history use the same segment IDs. Clara maps
Plan and Act to native App Server collaboration modes `plan` and `default`.
The adapter saves the selection per thread and sends it with the selected
model and reasoning effort on each new turn. If a follow-up requests a
different mode from the active turn, the adapter queues it for a new turn. The
adapter records Clara-supplied prompt provenance alongside its private state
and matches it to native history by client message ID. Prompt queues and
pending approvals live in the adapter process. Approval responses are sent
to the associated App Server request ID. Unhandled server requests receive
a JSON-RPC error. Native sandbox and approval policy come from Codex config.

App Server token-usage events supply cumulative tokens and the active context
window. The adapter keeps the latest usage in its private data directory so
it can still report it after restart. When the thread is idle, the adapter
reads monetary usage through `account/usage/read` and distinguishes billed
amounts, estimates, and accounts without thread billing. For Git, an explicit
Clara worktree link takes precedence. Otherwise the adapter uses a linked
worktree from the same repository when Codex runs a command there.

[Codex App Server protocol](https://learn.chatgpt.com/docs/app-server)

## Related

- [Harness adapters](../features/harness-adapters.md)
- [E2EE](e2ee.md)
- [Client protocol](client-protocol.md)
- [Architecture overview](overview.md)
