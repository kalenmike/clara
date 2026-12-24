import type { ClaraJsonValue, ClaraTokenUsage } from '@clara/api-contract'
import { readJsonFile, writeJsonFile } from '@clara/adapter-runtime'
import type { ClaudePermissionMode } from './config.ts'

/** Labels of a synthetic input Clara sent, which Claude Code does not keep. */
export type SyntheticRecord = {
  description?: string
  metadata?: Record<string, ClaraJsonValue>
}

export type StoredThread = {
  id: string
  directory: string
  canonical: string
  title?: string
  agent?: string
  permissionMode?: ClaudePermissionMode
  model?: { id: string; providerID: string; variant?: string }
  createdAt: number
  updatedAt: number
  cost: number
  tokens: ClaraTokenUsage
  /** True once a Claude turn has written a transcript for this thread. */
  started: boolean
  archived?: boolean
  outcome?: 'succeeded' | 'failed' | 'interrupted'
  forkedFrom?: string
  lastError?: string
  /** Clara's synthetic inputs by transcript entry UUID, oldest first. */
  synthetics?: Record<string, SyntheticRecord>
}

type CatalogState = {
  version: 1
  threads: Record<string, StoredThread>
}

const EMPTY_TOKENS: ClaraTokenUsage = {
  input: 0,
  output: 0,
  reasoning: 0,
  cache: { read: 0, write: 0 },
}

export function emptyTokens(): ClaraTokenUsage {
  return { ...EMPTY_TOKENS, cache: { ...EMPTY_TOKENS.cache } }
}

/**
 * Adapter-owned thread metadata. Claude keeps transcripts on disk but has no
 * record for a thread Clara creates before its first prompt, and no Clara
 * usage/title overlay. The catalog is a small 0600 JSON file in the adapter
 * data directory.
 */
export class ThreadStore {
  private state: CatalogState
  private readonly path: string

  constructor(path: string) {
    this.path = path
    const loaded = readJsonFile<CatalogState>(path)
    this.state = loaded?.version === 1 && loaded.threads ? loaded : { version: 1, threads: {} }
  }

  list(): StoredThread[] {
    return Object.values(this.state.threads)
  }

  get(id: string): StoredThread | undefined {
    return this.state.threads[id]
  }

  byDirectory(directory: string): StoredThread[] {
    return this.list().filter(
      (thread) => thread.canonical === directory || thread.directory === directory
    )
  }

  put(thread: StoredThread): StoredThread {
    this.state.threads[thread.id] = thread
    this.save()
    return thread
  }

  patch(id: string, patch: Partial<StoredThread>): StoredThread | undefined {
    const existing = this.state.threads[id]
    if (!existing) return undefined
    const next = { ...existing, ...patch, updatedAt: patch.updatedAt ?? Date.now() }
    this.state.threads[id] = next
    this.save()
    return next
  }

  delete(id: string): void {
    if (!this.state.threads[id]) return
    delete this.state.threads[id]
    this.save()
  }

  private save(): void {
    writeJsonFile(this.path, this.state)
  }
}
