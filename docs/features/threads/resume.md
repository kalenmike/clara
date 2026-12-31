---
title: Resuming interrupted threads
description: How the hub restarts threads that an outage or a closing app cut off.
sidebar_position: 6
---

# Resuming interrupted threads

## Summary

With **Resume interrupted threads** on, the hub continues threads whose run was
cut off because an adapter or its machine went away, or because Clara Desktop
stopped them while closing. It also resumes the top-level parent of delegated
subthread work that a closing client stopped, asking it to restart any stopped
sub-agents it still needs. It saves the person from finding and prompting each one.

## User flow

1. Turn on **Settings → Preferences → Resume interrupted threads**. It is off by
   default and applies to the whole hub.
2. A thread is working when its adapter stops, crashes, updates, or loses power,
   or Clara Desktop stops it while closing.
3. The adapter connects again. The hub waits ten seconds, then checks what is
   still running.
4. Each thread that was cut off gets one message asking it to continue, to check
   the last step before repeating it, and to restart any stopped delegated
   sub-agent work it still needs. The transcript shows **Resumed after an
   interruption**.
5. Threads stopped from the desktop close prompt wait until Clara Desktop opens
   again. Stopping a subthread in the close prompt marks its top-level parent for
   resume even if the parent was idle; subthreads never resume on their own, and
   background jobs stay stopped.

## Core business rules

1. **Only cut off work resumes.** A run still working is left alone, and so is
   one that finished or failed while the hub was not listening.
2. **Stop is final.** Pressing Stop, or rolling a thread back to a message,
   prevents a resume, even while the adapter is offline.
3. **Archived threads never resume.** The hub checks when the adapter returns, so
   archiving during the outage counts. Reopening the thread later does not start
   it. Delegated subthreads and hub automation threads are skipped when resuming
   on their own; whatever started them owns their recovery. When a closing client
   stops a subthread, the hub records the top-level parent (the subthread's root)
   as closed for resume even when that parent was idle, so the parent can resume
   and restart the delegated work. Subthreads are never resumed independently,
   background jobs stay stopped and never trigger a resume, and forks count as
   top-level threads that may resume.
4. **Work older than 24 hours stays stopped**, measured from when the hub last saw
   the run working. One run resumes at most three times without settling, so a run
   that brings its adapter down cannot loop.
5. **The hub does this alone.** No client has to be open, except for threads that
   a closing desktop app ended; the next client open releases those threads.

## Edge cases

- **Hub restart** — adapters keep working through it, so nothing resumes unless a
  run was also lost.
- **Setting off when the adapter returns** — the cut off runs are forgotten.
  Turning the setting on later does not start them. Stopped subthread work and its
  closed top-level root also stay stopped, and stopped background jobs never
  resume.
- **Pending approval or question** — it is lost with the run. The resumed thread
  asks again if it still needs an answer.
- **The resume message fails** — the hub logs it and does not send it again until
  the next reconnect, because harnesses cannot detect a repeated prompt.
- **Harness restarts its own work** — the ten second wait lets the hub see it as
  running and leave it alone.
- **Older adapter for Antigravity** — it does not report how a reply ended, so a
  run that finished while the hub was away can get one unneeded message.
- **Stopped subthread with an idle parent** — stopping a subthread through the
  close prompt records its top-level parent as closed even when the parent is not
  running, so the parent resumes once and asks to restart stopped delegated
  sub-agent work. An archived or automation root is not recorded.
- **Stopped background job** — a background job that closing stopped is not a
  resumed thread and never triggers a resume message, even when it was owned by a
  thread whose subthread also stopped.
- **Forked thread** — a fork keeps a parent ID but is top-level and may resume on
  its own; a delegated subthread never does.

## Out of scope

- Resuming a run that failed with an error, such as a usage limit
- Choosing threads one by one, or changing the 24 hour and three try limits
- Restoring queued messages an adapter held in memory

## Known gaps

- When a machine stops the harness just before its adapter, the adapter can save
  the shutdown as a failure. That thread does not resume.

## Technical appendix

<details>
<summary>Data and references</summary>

- Setting: `threads.resumeInterrupted`, through `GET/PATCH /v1/thread-resume`
  with `{ enabled }`; card `src/components/settings/thread-resume-card.tsx`
- `thread_runs` holds one row per unsettled run, with state `open`, `closed`
  (ended by a closing client), or `pending` (may resume). A row starts on
  `thread.execution.started` or when `/threads/active` (which now includes
  running subthreads) lists an unknown run, and goes when the run settles
- `ThreadResumeService` in `apps/hub/server/src/threads/resume.ts` reconciles once
  per adapter connection (`HarnessManager.liveEpoch`) and retries a failed check
  every minute. An adapter closes its connection before ending its runs, so no
  event reports the loss. `closing` records a stopped primary thread, and
  `closingRoot` records a stopped subthread's top-level root as closed even when
  the root was idle, skipping archived and automation roots. `canResume` skips
  delegated subthreads (`isSubagentThread`), read-only threads, and automation,
  while forks stay top-level
- `wasCutOff` in `run-outcome.ts` reads the newest messages. An interruption found
  there came from a shutdown, because a person's Stop goes through the hub
- Desktop close checks `GET /v1/threads/closing` for primary threads, running
  subthreads, and harness background work and stops them with
  `POST /v1/threads/closing/stop`; primary stops record `closing`, subthread stops
  record `closingRoot`, and background stops are not recorded for resume. The app
  sends `POST /v1/thread-resume/client-opened` once after it starts to release
  threads closed by a client
- The message is a synthetic prompt with `metadata.clara.kind: 'run-resume'`; its
  text asks the thread to continue, check the last step, and restart any stopped
  delegated sub-agent work it still needs
- Related: [lifecycle](lifecycle.md), [settings](../settings.md),
  [harness adapters](../harness-adapters.md)

</details>
