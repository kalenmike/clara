import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import {
  readTranscript,
  transcriptUsage,
  type TranscriptEntry,
  type TranscriptUsage,
} from './transcript.ts'

const THREAD_ID = /^subagent:([A-Za-z0-9_-]+):([A-Za-z0-9_-]+)$/
const TRANSCRIPT_FILE = /^agent-([A-Za-z0-9_-]+)\.jsonl$/

/** What Clara knows about one subagent, from its transcript or its live run. */
export type SubagentInfo = {
  agentID: string
  /** The subagent that launched this one; absent when the main agent did. */
  parentAgentID?: string
  agent?: string
  title?: string
  createdAt: number
  updatedAt: number
  usage?: TranscriptUsage
}

/** A subagent run this adapter process has seen. */
export type SubagentRun = SubagentInfo & {
  sessionId: string
  toolUseID?: string
  backgrounded: boolean
  outcome?: 'succeeded' | 'failed' | 'interrupted'
}

/**
 * Claude Code keys a subagent by its session and agent ID and gives it no
 * session of its own, so its Clara thread ID carries both. The narrow pattern
 * also keeps either part from naming a path outside the session directory.
 */
export function subagentThreadID(sessionId: string, agentID: string): string {
  return `subagent:${sessionId}:${agentID}`
}

export function parseSubagentThreadID(
  threadId: string
): { sessionId: string; agentID: string } | undefined {
  const match = THREAD_ID.exec(threadId)
  return match?.[1] && match[2] ? { sessionId: match[1], agentID: match[2] } : undefined
}

/**
 * Reads the subagent transcripts Claude Code keeps beside a session, at
 * `<session>/subagents/agent-<id>.jsonl` with a `.meta.json` file each.
 */
export class SubagentTranscripts {
  private readonly cache = new Map<string, { key: string; info: SubagentInfo }>()

  list(sessionTranscript: string): SubagentInfo[] {
    const directory = directoryFor(sessionTranscript)
    let names: string[]
    try {
      names = readdirSync(directory)
    } catch {
      return []
    }
    return names.flatMap((name) => {
      const agentID = TRANSCRIPT_FILE.exec(name)?.[1]
      const info = agentID ? this.info(directory, agentID) : undefined
      return info ? [info] : []
    })
  }

  read(sessionTranscript: string, agentID: string): TranscriptEntry[] {
    const path = join(directoryFor(sessionTranscript), `agent-${agentID}.jsonl`)
    // Every entry is marked as a sidechain of the session; here it is the thread.
    return readTranscript(path).map((entry) => ({ ...entry, isSidechain: false }))
  }

  private info(directory: string, agentID: string): SubagentInfo | undefined {
    const path = join(directory, `agent-${agentID}.jsonl`)
    // Claude Code's internal forks, such as compaction, have no agent type.
    const meta = readMeta(join(directory, `agent-${agentID}.meta.json`))
    if (!meta?.agentType) return undefined
    try {
      const { mtimeMs, size } = statSync(path)
      const key = `${mtimeMs}:${size}`
      const cached = this.cache.get(path)
      if (cached?.key === key) return cached.info
      const entries = readTranscript(path)
      const started = Date.parse(entries.find((entry) => entry.timestamp)?.timestamp ?? '')
      const info: SubagentInfo = {
        agentID,
        agent: meta.agentType,
        ...(meta.description ? { title: meta.description } : {}),
        ...(meta.parentAgentId ? { parentAgentID: meta.parentAgentId } : {}),
        createdAt: Number.isFinite(started) ? started : mtimeMs,
        updatedAt: mtimeMs,
        usage: transcriptUsage(entries),
      }
      this.cache.set(path, { key, info })
      return info
    } catch {
      return undefined
    }
  }
}

function directoryFor(sessionTranscript: string): string {
  return join(sessionTranscript.replace(/\.jsonl$/, ''), 'subagents')
}

function readMeta(
  path: string
): { agentType?: string; description?: string; parentAgentId?: string } | undefined {
  try {
    const value = JSON.parse(readFileSync(path, 'utf8')) as unknown
    if (!value || typeof value !== 'object') return undefined
    const record = value as Record<string, unknown>
    const text = (key: string) => (typeof record[key] === 'string' ? record[key] : undefined)
    return {
      agentType: text('agentType'),
      description: text('description'),
      parentAgentId: text('parentAgentId'),
    }
  } catch {
    return undefined
  }
}
