---
title: Scheduled jobs
kind: reference
---

# Scheduled jobs

The hub keeps durable scheduled work in SQLite. A job names a registered
handler kind and carries typed JSON data, never executable code. The queue is
the source of truth; in-memory timers only wake the worker. Usage limit
reminders are the first consumer of this foundation.

## Stored job

| Field         | Meaning                                                  |
| ------------- | -------------------------------------------------------- |
| `kind`        | Registered handler name, for example `usage.limit-reset` |
| `payload`     | JSON data validated by the handler's schema              |
| `dedupeKey`   | Unique with `kind`; one logical job exists per key       |
| `dueAt`       | Epoch milliseconds when the job is next due              |
| `status`      | `pending`, `leased`, `completed`, or `failed`            |
| `attempts`    | Claims so far, including abandoned leases                |
| `failures`    | Failed attempts counted toward the retry budget          |
| `maxFailures` | Retry budget before terminal failure, default 5          |
| `leaseUntil`  | Lease expiry for a `leased` job                          |
| `lastError`   | Last failure message, cleared by defer and success       |

## Enqueue and dedupe

- Enqueue creates a `pending` row or finds the row with the same kind and
  dedupe key. A `pending` row is rescheduled with the new payload and due time
  without spending failures. A `completed` or `failed` row is reopened as a
  fresh `pending` row with attempts and failures reset. A `leased` row is left
  alone.
- Cancelling deletes a `pending` job only. A leased handler must notice its own
  cancellation when it runs; usage limit reminders read their reminder status.
- There is no public jobs API. Callers are hub-internal services.

## Handlers and scheduler

- `register(kind, schema, handler)` binds one typed handler per kind. A handler
  receives the parsed payload and `{ jobID, attempt, now }` and returns
  `{ type: 'done' }`, `{ type: 'defer', at }`, or
  `{ type: 'retry', error? }`. A thrown error retries. A missing handler or
  invalid payload fails the job.
- The scheduler claims due `pending` jobs and `leased` jobs whose lease expired,
  in one transaction, ordered by due time and creation time. It leases each
  claimed job for 60 seconds, increments `attempts`, and runs batches of up to
  eight concurrently.
- `done` marks the job `completed`. `defer` returns it to `pending` at no
  earlier than the requested time, clears failures and the last error, and does
  not spend the failure budget. `retry` returns it to `pending` with a 5-second
  base delay doubling per failure, capped at 5 minutes, and fails the job once
  its failure count reaches `maxFailures`.
- Jobs are **at least once**. A crash, restart, or expired lease can replay a
  job, so handlers must be idempotent.
- The scheduler arms one timer for the earliest pending due time or lease
  expiry, capped at 60 seconds, and keeps no authoritative timing in memory.
  Callers call `wake()` after enqueueing or cancelling a job; the usage reminder
  service does both. A wake requested while a batch drains re-arms immediately.
  Timers are unref'd.

## Startup recovery

Startup runs the usage reminder reconciliation, then starts the scheduler.
Reconciliation re-arms every pending reminder, repairing a missing or terminal
job row, and expires a reminder whose adapter is no longer paired. Pending jobs
survive a restart; expired leases are reclaimed like any other due job.

## Usage reminder job

- Kind `usage.limit-reset`, payload `{ reminderID }`, and dedupe key equal to
  the reminder ID. The job is initially due at the reminder's reset time.
- At reset the handler reads plan usage through the adapter. It defers while
  the adapter is offline or the limit is still reached, expires the reminder if
  the adapter is unpaired or the plan/window disappears, and closes it after a
  24-hour grace when neither a push subscription nor a connected device client
  exists, checking every five minutes.
- Once the window is no longer limited, a delivery target exists, and the
  reminder is still pending, the handler sends one thread-independent
  `limit-reset` push (holding mobile while a desktop is active) and broadcasts a
  sealed live notification to connected device sessions, then marks the reminder
  sent. The stable notification tag is `clara:usage-reminder:<reminderID>`.
  Clients with an active push subscription skip the live copy; desktop delivery
  respects the desktop notification switch.

## Not implemented

Cron expressions, recurring schedules, user-defined automations, and a public
jobs API are not implemented. Cron would create these same jobs later; there
is no separate automation engine in the hub. See [notifications](notifications.md)
for the user-facing reminder behavior and [the hub API](../architecture/api.md#usage-reminders)
for its routes.
