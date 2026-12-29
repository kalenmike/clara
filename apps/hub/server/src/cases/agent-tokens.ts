import { createHash, randomBytes, randomUUID } from 'node:crypto'
import type { ClaraDatabase } from '../store/database.ts'

export type CaseAgentTokenRecord = {
  id: string
  harnessID: string
  threadID: string
  name: string
  createdAt: number
  revokedAt?: number
}

type TokenRow = {
  id: string
  token_hash: string
  harness_id: string
  thread_id: string
  name: string
  created_at: number
  revoked_at: number | null
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

function toRecord(row: TokenRow): CaseAgentTokenRecord {
  return {
    id: row.id,
    harnessID: row.harness_id,
    threadID: row.thread_id,
    name: row.name,
    createdAt: row.created_at,
    ...(row.revoked_at !== null ? { revokedAt: row.revoked_at } : {}),
  }
}

/** Hashed, revocable thread-scoped credentials for agent Case access. */
export class CaseAgentTokenStore {
  private readonly db: ClaraDatabase

  constructor(db: ClaraDatabase) {
    this.db = db
  }

  create(input: { harnessID: string; threadID: string; name: string }): {
    token: string
    record: CaseAgentTokenRecord
  } {
    const token = randomBytes(32).toString('base64url')
    const record: CaseAgentTokenRecord = {
      id: `agt_${randomUUID().replaceAll('-', '')}`,
      harnessID: input.harnessID,
      threadID: input.threadID,
      name: input.name,
      createdAt: Date.now(),
    }
    this.db
      .prepare(
        `INSERT INTO clara_case_agent_tokens
           (id, token_hash, harness_id, thread_id, name, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        record.id,
        hashToken(token),
        record.harnessID,
        record.threadID,
        record.name,
        record.createdAt
      )
    return { token, record }
  }

  resolve(token: string): CaseAgentTokenRecord | undefined {
    if (!token) return undefined
    const row = this.db
      .prepare('SELECT * FROM clara_case_agent_tokens WHERE token_hash = ?')
      .get(hashToken(token)) as TokenRow | undefined
    if (!row || row.revoked_at !== null) return undefined
    return toRecord(row)
  }

  revoke(id: string): boolean {
    const result = this.db
      .prepare(
        'UPDATE clara_case_agent_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL'
      )
      .run(Date.now(), id)
    return result.changes > 0
  }
}
