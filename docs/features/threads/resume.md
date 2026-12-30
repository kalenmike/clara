---
title: Resuming interrupted threads
description: How the hub restarts threads that an outage or a closing app cut off.
sidebar_position: 6
---

# Resuming interrupted threads

## Summary

With **Resume interrupted threads** on, the hub continues threads whose run was
cut off because an adapter or its machine went away, or because Clara Desktop
ended them while closing. It saves the person from finding and prompting each one.

## User flow

1. Turn on **Settings → Preferences → Resume interrupted threads**. It is off by
   default and applies to the whole hub.
2. A thread is working when its adapter stops, crashes, updates, or loses power.
3. The adapter connects again. The hub waits ten seconds, then checks what is
   still running.
4. Each thread that was cut off gets one message asking it to continue and to
   check the last step before repeating it. The transcript shows **Resumed after
   an interruption**.
5. Threads ended from the desktop close prompt wait until Clara Desktop opens
   again.

## Core business rules

1. **Only cut off work resumes.** A run still working is left alone, and so is
   one that finished or failed while the hub was not listening.
2. **Stop is final.** Pressing Stop, or rolling a thread back to a message,
   prevents a resume, even while the adapter is offline.
3. **Archived threads never resume.** The hub checks when the adapter returns, so
   archiving during the outage counts. Reopening the thread later does not start
   it. Sub-agents and hub automation threads are also skipped; whatever started
   them owns their recovery.
4. **Work older than 24 hours stays stopped**, measured from when the hub last saw
   the run working. One run resumes at most three times without settling, so a run
   that brings its adapter down cannot loop.
5. **The hub does this alone.** No client has to be open, except for threads that
   a closing desktop app ended.

## Edge cases

- **Hub restart** — adapters keep working through it, so nothing resumes unless a
  run was also lost.
- **Setting off when the adapter returns** — the cut off runs are forgotten.
  Turning the setting on later does not start them.
- **Pending approval or question** — it is lost with the run. The resumed thread
  asks again if it still needs an answer.
- **The resume message fails** — the hub logs it and does not send it again until
  the next reconnect, because harnesses cannot detect a repeated prompt.
- **Harness restarts its own work** — the ten second wait lets the hub see it as
  running and leave it alone.
- **Older adapter for Antigravity** — it does not report how a reply ended, so a
  run that finished while the hub was away can get one unneeded message.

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
  `thread.execution.started` or when `/threads/active` lists an unknown run, and
  goes when the run settles
- `ThreadResumeService` in `apps/hub/server/src/threads/resume.ts` reconciles once
  per adapter connection (`HarnessManager.liveEpoch`) and retries a failed check
  every minute. An adapter closes its connection before ending its runs, so no
  event reports the loss
- `wasCutOff` in `run-outcome.ts` reads the newest messages. An interruption found
  there came from a shutdown, because a person's Stop goes through the hub
- Desktop close sends `reason: 'client-closed'` with
  `POST /v1/threads/:threadID/interrupt`; the hub does not forward it. The app
  sends `POST /v1/thread-resume/client-opened` once after it starts
- The message is a synthetic prompt with `metadata.clara.kind: 'run-resume'`
- Related: [lifecycle](lifecycle.md), [settings](../settings.md),
  [harness adapters](../harness-adapters.md)

</details>
