import { canonicalDirectory } from '@clara/adapter-runtime'
import { existsSync, readFileSync, renameSync } from 'node:fs'
import { isAbsolute, join, relative, sep } from 'node:path'
import {
  linkThreadWorktree,
  readJsonFile,
  repositoryDirectories,
  threadWorktree,
  unlinkThreadWorktree,
  writeJsonFile,
} from '@clara/adapter-runtime'
import type { ClaraThreadContextUsage, ClaraTokenUsage } from '@clara/api-contract'
import type { AppServer } from './client.ts'
import type { CodexTokens } from './protocol.ts'
import { tokens } from './transcript.ts'

type ThreadTelemetry = {
  tokens?: ClaraTokenUsage
  contextUsage?: ClaraThreadContextUsage
  worktree?: string
  cost?: number
  estimatedCost?: number
}

export class Telemetry {
  private readonly directory?: string
  private readonly memory = new Map<string, ThreadTelemetry>()
  private readonly billing = new Map<string, { at: number; request: Promise<void> }>()

  constructor(directory?: string) {
    this.directory = directory
  }

  read(threadID: string): ThreadTelemetry {
    const path = this.file(threadID)
    return (
      this.memory.get(threadID) ?? (path ? readJsonFile<ThreadTelemetry>(path) : undefined) ?? {}
    )
  }

  usage(threadID: string, total: CodexTokens, last: CodexTokens, limit: number | null) {
    const current = this.read(threadID)
    this.billing.delete(threadID)
    const usage = tokens(total)
    const request = tokens(last)
    const used =
      last.totalTokens ??
      request.input + request.cache.read + request.cache.write + request.output + request.reasoning
    const contextUsage = { used, ...(limit && limit > 0 ? { limit } : {}) }
    this.write(threadID, { ...current, tokens: usage, contextUsage })
    return { tokens: usage, contextUsage }
  }

  refreshBilling(rpc: AppServer, threadID: string): Promise<void> {
    const cached = this.billing.get(threadID)
    if (cached && Date.now() - cached.at < 30_000) return cached.request
    const request = rpc
      .request<{
        threadUsage?: {
          nativeUsageUsdMicros?: number | null
          estimatedUsageUsdMicros?: number | null
        } | null
      }>('account/usage/read', { threadId: threadID }, 3_000)
      .then(({ threadUsage }) => {
        if (this.billing.get(threadID)?.request !== request || !threadUsage) return
        const cost = dollars(threadUsage.nativeUsageUsdMicros)
        const estimatedCost = dollars(threadUsage.estimatedUsageUsdMicros)
        if (cost !== undefined || estimatedCost !== undefined) {
          this.write(threadID, { ...this.read(threadID), cost, estimatedCost })
        }
      })
      .catch(() => {
        // Older servers and accounts without thread billing can still show usage.
      })
    this.billing.delete(threadID)
    this.billing.set(threadID, { at: Date.now(), request })
    if (this.billing.size > 128) {
      const oldest = this.billing.keys().next().value
      if (oldest !== undefined) this.billing.delete(oldest)
    }
    return request
  }

  worktree(threadID: string, cwd: string): string | undefined {
    const linked = threadWorktree(cwd, threadID)
    if (linked) return linked
    return this.legacyWorktree(threadID, cwd)
  }

  /** Persist the linked worktree a command runs in; main-checkout commands never clear a link. */
  observeDirectory(threadID: string, cwd: string, toolDirectory: string): void {
    const toolPath = canonicalDirectory(toolDirectory)
    const observed = repositoryDirectories(cwd)
      .map(canonicalDirectory)
      .sort((a, b) => b.length - a.length)
      .find((path) => contains(path, toolPath))
    if (!observed) return
    const previous = this.worktree(threadID, cwd)
    if (!linkThreadWorktree(observed, threadID)) return
    if (previous && canonicalDirectory(previous) !== observed) {
      unlinkThreadWorktree(previous, threadID)
    }
    const current = this.read(threadID)
    if (current.worktree !== undefined) {
      const rest = { ...current }
      delete rest.worktree
      this.write(threadID, rest)
    }
  }

  private legacyWorktree(threadID: string, cwd: string): string | undefined {
    const observed = this.read(threadID).worktree
    if (!observed || !existsSync(observed) || !isLinkedWorktree(observed)) return undefined
    const target = canonicalDirectory(observed)
    return repositoryDirectories(cwd).some((path) => canonicalDirectory(path) === target)
      ? observed
      : undefined
  }

  private write(threadID: string, value: ThreadTelemetry): void {
    const path = this.file(threadID)
    if (!path) {
      this.memory.set(threadID, value)
      return
    }
    try {
      writeJsonFile(`${path}.tmp`, value)
      renameSync(`${path}.tmp`, path)
      this.memory.delete(threadID)
    } catch {
      // Keep streaming usage and routing Git even if the telemetry cache is unwritable.
      this.memory.set(threadID, value)
    }
  }

  private file(threadID: string): string | undefined {
    if (this.directory && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(threadID)) {
      return join(this.directory, `${threadID}.json`)
    }
    return undefined
  }
}

function dollars(micros: number | null | undefined): number | undefined {
  return typeof micros === 'number' && Number.isSafeInteger(micros) && micros >= 0
    ? micros / 1_000_000
    : undefined
}

function contains(directory: string, path: string): boolean {
  const subpath = relative(directory, path)
  return (
    subpath === '' || (subpath !== '..' && !subpath.startsWith(`..${sep}`) && !isAbsolute(subpath))
  )
}

function isLinkedWorktree(path: string): boolean {
  try {
    return /^gitdir:\s*(.+)$/m.test(readFileSync(join(path, '.git'), 'utf8'))
  } catch {
    return false
  }
}
