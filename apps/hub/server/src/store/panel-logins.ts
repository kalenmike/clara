import type { ClaraDatabase } from './database.ts'

/**
 * A panel sign-in. Only the token hash is stored; a database copy therefore
 * cannot be replayed as a login. `loginVersion` ties the row to the user's
 * credential generation, so a password change or host reset invalidates it
 * without touching the table.
 */
export type PanelLoginRecord = {
  tokenHash: string
  userId: string
  loginVersion: number
  remember: boolean
  createdAt: number
  lastSeen: number
  idleExpiresAt: number
  absoluteExpiresAt: number
}

/** The persistence boundary `PanelAuth` needs; SQLite in production, memory in tests. */
export type PanelLoginStore = {
  create(record: PanelLoginRecord): void
  find(tokenHash: string): PanelLoginRecord | undefined
  touch(tokenHash: string, lastSeen: number, idleExpiresAt: number): void
  delete(tokenHash: string): void
  deleteForUser(userId: string): void
  /** Drop expired rows, then the oldest beyond `max`. */
  prune(now: number, max: number): void
}

type LoginRow = {
  token_hash: string
  user_id: string
  login_version: number
  remember: number
  created_at: number
  last_seen: number
  idle_expires_at: number
  absolute_expires_at: number
}

export class SqlitePanelLoginStore implements PanelLoginStore {
  private readonly db: ClaraDatabase

  constructor(db: ClaraDatabase) {
    this.db = db
  }

  create(record: PanelLoginRecord): void {
    this.db
      .prepare(
        `INSERT INTO panel_logins
           (token_hash, user_id, login_version, remember, created_at, last_seen,
            idle_expires_at, absolute_expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        record.tokenHash,
        record.userId,
        record.loginVersion,
        record.remember ? 1 : 0,
        record.createdAt,
        record.lastSeen,
        record.idleExpiresAt,
        record.absoluteExpiresAt
      )
  }

  find(tokenHash: string): PanelLoginRecord | undefined {
    const row = this.db
      .prepare('SELECT * FROM panel_logins WHERE token_hash = ?')
      .get(tokenHash) as LoginRow | undefined
    return row ? toRecord(row) : undefined
  }

  touch(tokenHash: string, lastSeen: number, idleExpiresAt: number): void {
    this.db
      .prepare('UPDATE panel_logins SET last_seen = ?, idle_expires_at = ? WHERE token_hash = ?')
      .run(lastSeen, idleExpiresAt, tokenHash)
  }

  delete(tokenHash: string): void {
    this.db.prepare('DELETE FROM panel_logins WHERE token_hash = ?').run(tokenHash)
  }

  deleteForUser(userId: string): void {
    this.db.prepare('DELETE FROM panel_logins WHERE user_id = ?').run(userId)
  }

  prune(now: number, max: number): void {
    const write = this.db.transaction(() => {
      this.db
        .prepare('DELETE FROM panel_logins WHERE idle_expires_at <= ? OR absolute_expires_at <= ?')
        .run(now, now)
      this.db
        .prepare(
          `DELETE FROM panel_logins
            WHERE token_hash NOT IN (
              SELECT token_hash FROM panel_logins ORDER BY last_seen DESC LIMIT ?
            )`
        )
        .run(max)
    })
    write()
  }
}

/** The default for tests and host-only paths; logins live until the process ends. */
export class MemoryPanelLoginStore implements PanelLoginStore {
  private readonly logins = new Map<string, PanelLoginRecord>()

  create(record: PanelLoginRecord): void {
    this.logins.set(record.tokenHash, { ...record })
  }

  find(tokenHash: string): PanelLoginRecord | undefined {
    const record = this.logins.get(tokenHash)
    return record ? { ...record } : undefined
  }

  touch(tokenHash: string, lastSeen: number, idleExpiresAt: number): void {
    const record = this.logins.get(tokenHash)
    if (!record) return
    record.lastSeen = lastSeen
    record.idleExpiresAt = idleExpiresAt
  }

  delete(tokenHash: string): void {
    this.logins.delete(tokenHash)
  }

  deleteForUser(userId: string): void {
    for (const [hash, record] of this.logins) {
      if (record.userId === userId) this.logins.delete(hash)
    }
  }

  prune(now: number, max: number): void {
    for (const [hash, record] of this.logins) {
      if (now >= record.idleExpiresAt || now >= record.absoluteExpiresAt) {
        this.logins.delete(hash)
      }
    }
    while (this.logins.size > max) {
      const oldest = [...this.logins.values()].sort(
        (left, right) => left.lastSeen - right.lastSeen
      )[0]
      if (!oldest) break
      this.logins.delete(oldest.tokenHash)
    }
  }
}

function toRecord(row: LoginRow): PanelLoginRecord {
  return {
    tokenHash: row.token_hash,
    userId: row.user_id,
    loginVersion: row.login_version,
    remember: row.remember === 1,
    createdAt: row.created_at,
    lastSeen: row.last_seen,
    idleExpiresAt: row.idle_expires_at,
    absoluteExpiresAt: row.absolute_expires_at,
  }
}
