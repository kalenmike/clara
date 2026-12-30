# YOLO

## Summary

**YOLO** is one hub-wide switch that approves every permission request from
every harness without asking, for people who want agents to run unattended.

## User flow

1. Open **Settings → Preferences** and turn on **YOLO**, then confirm.
2. Requests that are already waiting are approved.
3. A **YOLO** badge stays in the chat header while it is on, and the terminal
   client shows **YOLO** beside the connection.
4. Tools run without a permission card, sound, or notification.
5. `clara yolo on|off|status` and `/yolo` in the terminal client change the same
   switch.
6. Turn it off and the next request asks again.

## Core business rules

1. The hub answers, so it works with no client open and covers every harness
   that reports permission requests. It is off by default and survives restarts.
2. Each request is answered **once**, never **always**. No harness remembers it,
   and answers you already saved with **Always allow** are untouched.
3. Everything the harness sends as a permission is approved, including Claude
   Code's plan approval, which moves the thread from Plan to Act.
4. YOLO answers requests; it does not remove rules. A harness deny rule, an
   orchestration policy, or a sandbox still blocks a tool without a request.
5. The hub holds a request back from every client and from push while its reply
   is in flight.

## Edge cases

- **Approval fails** — the usual card and alert appear, so the person can answer.
- **Harness reconnects** — the hub reads its waiting requests and approves them.
- **Request answered or withdrawn first** — nothing is shown or retried.
- **Hub stopped or harness access disabled** — nothing is approved until it is
  back; then waiting requests are approved.
- **Changed on another device** — an open web client follows within 15 seconds;
  the terminal client follows on its next refresh.
- **Older hub** — the switch is disabled with a note, and no badge appears.
- **Snoozed thread** — an automatic approval does not clear the snooze.

## Out of scope

- Answering questions and forms, which need a real choice
- Starting work from a finished Plan reply, which is a message, not a request
- YOLO for one thread, Project, or harness

## Technical appendix

<details>
<summary>Data and references</summary>

- `GET/PATCH /v1/yolo` with `{ enabled }`; stored as `yolo.enabled` in the hub
  settings table, and a missing value is off
- `apps/hub/server/src/permissions/yolo.ts` replies and sweeps;
  `HarnessEventHub` in `src/harness/events.ts` calls it through `intercept` and
  `onOpen`
- Web: `src/components/settings/yolo-card.tsx` and
  `src/components/chat/yolo-badge.tsx`; CLI: `apps/cli/src/commands/yolo.ts`
- Related: [approvals](approvals.md), [always allow](always-allow.md),
  [settings](../settings.md), [terminal client](../tui.md)

</details>
