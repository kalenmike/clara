# Always allow

## Summary

**Always allow** answers a permission request and asks the harness to remember
the answer. Clara shows what will be remembered, and leaves the choice out when
the harness cannot remember it.

## User flow

1. A permission card appears above the thread.
2. When the harness reports it, the card says what **Always allow** covers.
3. Choose **Always allow**. The tool runs, and a request inside that scope does
   not ask again.
4. A request outside the scope, such as a slightly different command, asks again.
5. When the answer cannot be remembered, the card says so and offers only
   **Allow once** and **Reject**.

## Core business rules

1. The harness owns the scope, and Clara never widens it:

   | Harness     | What is remembered                                  | How long                                               |
   | ----------- | --------------------------------------------------- | ------------------------------------------------------ |
   | Claude Code | The rules it suggests, often only the exact command | Local project settings, or the thread for mode changes |
   | OpenCode    | The pattern it suggests, such as `touch *`          | Saved by OpenCode; survives a restart                  |
   | Codex       | The same command                                    | The Codex session; an adapter restart asks again       |
   | Pi          | The identical confirmation title and message        | The thread, until the adapter restarts                 |
   | Antigravity | The identical tool and input                        | The thread, until the adapter restarts                 |

2. A Claude Code request with no rule, or one Claude Code marks as not
   rememberable, sets `alwaysAvailable: false`. Entering a worktree outside
   `.claude/worktrees/` and approving a plan are two of them.
3. Approving a Claude Code plan moves the thread to Act, the configured write
   mode, whichever mode it had before Plan.

## Edge cases

- **Older adapter** — it does not report a scope, so the choice stays available
  with no description.
- **Older client** — it can still send an always reply to a request that cannot
  be remembered; the adapter treats it as **Allow once**.
- **Accept Edits suggested** — in Claude Code's Default mode, the scope can
  include switching the thread to Accept Edits.
- **Request withdrawn by Claude Code** — the card is removed and reported as
  rejected.
- **Run ends with a request open** — the card is removed in the same way.

## Out of scope

- Editing or removing remembered answers from Clara
- Approving requests that a harness says need a person each time

## Technical appendix

<details>
<summary>Data and references</summary>

- `save` and `alwaysAvailable` on `ClaraPermissionRequest`; a missing
  `alwaysAvailable` means the harness can remember the reply
- Claude Code: `suggestions` and `suppressAlwaysAllowRule` from `canUseTool`,
  mapped in `apps/adapters/claude/src/runtime.ts`
- Clients: `apps/web/src/components/chat/permission-panel.tsx` and
  `apps/tui/src/state/permission.ts`
- Related: [approvals](approvals.md), [chat](index.md)

</details>
