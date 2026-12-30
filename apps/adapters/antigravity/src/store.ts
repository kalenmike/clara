import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { createLogger } from '@clara/logging'
import type { ClaraJsonValue, ClaraModelRef, ClaraTokenUsage } from '@clara/api-contract'
import { isRecord } from './acp/types.ts'

const MAX_PROMPTS = 500

export type StoredPrompt = {
  id: string
  kind: 'user' | 'synthetic' | 'compaction'
  /** A hash, so this file never holds a copy of the conversation. */
  hash: string
  created: number
  description?: string
  metadata?: Record<string, ClaraJsonValue>
}

export type StoredReply = {
  created: number
  completed?: number
  tokens?: ClaraTokenUsage
  model?: ClaraModelRef
  finish?: 'stop' | 'length' | 'tool-calls' | 'content-filter'
  error?: string
}

/**
 * What Antigravity does not return for a conversation: its creation time, a
 * chosen title, message identities and times, and the selected model and mode,
 * which `session/load` resets.
 */
export type ThreadRecord = {
  cwd: string
  created: number
  updated: number
  title?: string
  parentID?: string
  /** Created here and never prompted, so Antigravity does not list it yet. */
  empty?: boolean
  model?: string
  effort?: string
  mode?: string
  tokens?: ClaraTokenUsage
  prompts: StoredPrompt[]
  replies: Record<string, StoredReply>
}

type Data = {
  threads: Record<string, ThreadRecord>
  /** One empty session per directory, reused to read its models and commands. */
  catalogs: Record<string, string>
}

export class ThreadStore {
  private readonly path: string
  private readonly data: Data
  private readonly logger = createLogger('adapter')

  constructor(path: string) {
    this.path = path
    this.data = read(path)
  }

  get(threadID: string): ThreadRecord | undefined {
    return Object.hasOwn(this.data.threads, threadID) ? this.data.threads[threadID] : undefined
  }

  entries(): [string, ThreadRecord][] {
    return Object.entries(this.data.threads)
  }

  /** Create or change a record. `seed` supplies the fields a new record needs. */
  update(
    threadID: string,
    seed: { cwd: string; updated?: number },
    change: (record: ThreadRecord) => void
  ): ThreadRecord {
    const now = Date.now()
    const record = this.get(threadID) ?? {
      cwd: seed.cwd,
      created: seed.updated ?? now,
      updated: seed.updated ?? now,
      prompts: [],
      replies: {},
    }
    change(record)
    if (record.prompts.length > MAX_PROMPTS) {
      for (const dropped of record.prompts.splice(0, record.prompts.length - MAX_PROMPTS)) {
        delete record.replies[dropped.id]
      }
    }
    this.data.threads[threadID] = record
    this.save()
    return record
  }

  remove(threadID: string): void {
    delete this.data.threads[threadID]
    this.save()
  }

  catalogSession(cwd: string): string | undefined {
    return Object.hasOwn(this.data.catalogs, cwd) ? this.data.catalogs[cwd] : undefined
  }

  setCatalogSession(cwd: string, sessionID: string): void {
    this.data.catalogs[cwd] = sessionID
    this.save()
  }

  isCatalogSession(sessionID: string): boolean {
    return Object.values(this.data.catalogs).includes(sessionID)
  }

  private save(): void {
    const temp = `${this.path}.${randomUUID()}.tmp`
    try {
      mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 })
      writeFileSync(temp, `${JSON.stringify(this.data)}\n`, { mode: 0o600 })
      renameSync(temp, this.path)
    } catch (cause) {
      rmSync(temp, { force: true })
      // Memory still holds the change; a full disk must not fail a prompt.
      this.logger.error('could not save thread state', String(cause))
    }
  }
}

export function hashPrompt(text: string): string {
  return createHash('sha256').update(text.trim()).digest('base64url').slice(0, 22)
}

function read(path: string): Data {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))
    if (!isRecord(parsed)) return { threads: {}, catalogs: {} }
    const threads: Data['threads'] = {}
    for (const [id, value] of Object.entries(isRecord(parsed.threads) ? parsed.threads : {})) {
      if (!isRecord(value) || typeof value.cwd !== 'string') continue
      if (typeof value.created !== 'number' || typeof value.updated !== 'number') continue
      if (!Array.isArray(value.prompts) || !isRecord(value.replies)) continue
      threads[id] = value as ThreadRecord
    }
    const catalogs: Data['catalogs'] = {}
    for (const [cwd, id] of Object.entries(isRecord(parsed.catalogs) ? parsed.catalogs : {})) {
      if (typeof id === 'string') catalogs[cwd] = id
    }
    return { threads, catalogs }
  } catch {
    return { threads: {}, catalogs: {} }
  }
}
