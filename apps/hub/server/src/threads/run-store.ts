import type { SqliteStatement } from '@clara/sqlite'
import type { ClaraDatabase } from '../store/database.ts'

/**
 * `open`: the hub last saw this run working.
 * `closed`: Clara ended it because a client closed; it waits for a client.
 * `pending`: it is known to be cut off and may resume now.
 */
type ThreadRunState = 'open' | 'closed' | 'pending'

export type ThreadRun = {
  harnessID: string
  threadID: string
  state: ThreadRunState
  /** Changes on every write that starts or ends work, so a stale check can tell. */
  revision: number
  resumes: number
  lastSeenAt: number
}

type RunRow = {
  harness_id: string
  thread_id: string
  state: ThreadRunState
  revision: number
  resumes: number
  last_seen_at: number
}

/** Runs that have started and not settled, kept so a hub restart remembers them. */
export class ThreadRunStore {
  private readonly startOne: SqliteStatement
  private readonly closeOne: SqliteStatement
  private readonly settleOne: SqliteStatement
  private readonly getOne: SqliteStatement
  private readonly forHarness: SqliteStatement
  private readonly harnesses: SqliteStatement
  private readonly touchHarness: SqliteStatement
  private readonly releaseAll: SqliteStatement
  private readonly countResume: SqliteStatement

  constructor(db: ClaraDatabase) {
    // The resume count survives a restart of the same work, so a run that keeps
    // dying stops being resumed. Settling deletes the row and resets it.
    this.startOne = db.prepare(
      `INSERT INTO thread_runs (harness_id, thread_id, state, revision, resumes, last_seen_at)
       VALUES (?, ?, 'open', 1, 0, ?)
       ON CONFLICT (harness_id, thread_id) DO UPDATE SET
         state = 'open', revision = revision + 1, last_seen_at = excluded.last_seen_at`
    )
    this.closeOne = db.prepare(
      `INSERT INTO thread_runs (harness_id, thread_id, state, revision, resumes, last_seen_at)
       VALUES (?, ?, 'closed', 1, 0, ?)
       ON CONFLICT (harness_id, thread_id) DO UPDATE SET
         state = 'closed', revision = revision + 1, last_seen_at = excluded.last_seen_at`
    )
    this.settleOne = db.prepare('DELETE FROM thread_runs WHERE harness_id = ? AND thread_id = ?')
    this.getOne = db.prepare('SELECT * FROM thread_runs WHERE harness_id = ? AND thread_id = ?')
    this.forHarness = db.prepare(
      'SELECT * FROM thread_runs WHERE harness_id = ? ORDER BY last_seen_at, thread_id'
    )
    this.harnesses = db.prepare('SELECT DISTINCT harness_id FROM thread_runs WHERE state = ?')
    this.touchHarness = db.prepare(
      `UPDATE thread_runs SET last_seen_at = ? WHERE harness_id = ? AND state = 'open'`
    )
    this.releaseAll = db.prepare(
      `UPDATE thread_runs SET state = 'pending', revision = revision + 1 WHERE state = 'closed'`
    )
    this.countResume = db.prepare(
      `UPDATE thread_runs SET resumes = resumes + 1
       WHERE harness_id = ? AND thread_id = ? AND revision = ?`
    )
  }

  start(harnessID: string, threadID: string, now: number): void {
    this.startOne.run(harnessID, threadID, now)
  }

  close(harnessID: string, threadID: string, now: number): void {
    this.closeOne.run(harnessID, threadID, now)
  }

  settle(harnessID: string, threadID: string): void {
    this.settleOne.run(harnessID, threadID)
  }

  get(harnessID: string, threadID: string): ThreadRun | undefined {
    const row = this.getOne.get(harnessID, threadID) as RunRow | undefined
    return row && toRun(row)
  }

  list(harnessID: string): ThreadRun[] {
    return (this.forHarness.all(harnessID) as RunRow[]).map(toRun)
  }

  /** Record that a connected harness was still working on its open runs. */
  touch(harnessID: string, now: number): void {
    this.touchHarness.run(now, harnessID)
  }

  /** A client is back, so runs ended by a closing client may resume. */
  release(): string[] {
    const rows = this.harnesses.all('closed') as Array<{ harness_id: string }>
    this.releaseAll.run()
    return rows.map((row) => row.harness_id)
  }

  /** Spend one resume. False means the run changed since `revision` was read. */
  claimResume(run: ThreadRun): boolean {
    return this.countResume.run(run.harnessID, run.threadID, run.revision).changes === 1
  }
}

function toRun(row: RunRow): ThreadRun {
  return {
    harnessID: row.harness_id,
    threadID: row.thread_id,
    state: row.state,
    revision: row.revision,
    resumes: row.resumes,
    lastSeenAt: row.last_seen_at,
  }
}
