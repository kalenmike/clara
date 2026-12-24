import type { ClaraMessageOrigin } from '@clara/api-contract'
import type { OpenCodeAccess } from './opencode.ts'

const MAX_CACHED_SESSIONS = 1_000

type Metadata = Record<string, unknown>
type InputRecord = { type: string; metadata?: Metadata }

/**
 * Mark a prompt that came through Clara as the person's own. OpenCode stores
 * the metadata with the message and never sends it to the model.
 */
export function withUserStamp<T extends { metadata?: Metadata }>(body: T): T {
  if (body.metadata?.synthetic === true) return body
  return {
    ...body,
    metadata: { ...body.metadata, clara: { ...claraOf(body.metadata), origin: 'user' } },
  }
}

/** Answers whether a session was delegated by another agent, not forked. */
export class SubagentSessions {
  private readonly known = new Map<string, boolean>()
  private readonly opencode: OpenCodeAccess

  constructor(opencode: OpenCodeAccess) {
    this.opencode = opencode
  }

  async has(sessionID: string, signal: AbortSignal): Promise<boolean> {
    const known = this.known.get(sessionID)
    if (known !== undefined) return known
    try {
      const session = await this.opencode.client.session.get({ sessionID }, { signal })
      // Parentage never changes, so one lookup per session is enough.
      const subagent = Boolean(session.parentID) && !session.fork
      if (this.known.size >= MAX_CACHED_SESSIONS) this.known.clear()
      this.known.set(sessionID, subagent)
      return subagent
    } catch {
      // Attribution is a label; a failed lookup must not fail the read.
      return false
    }
  }
}

/** OpenCode stores a parent agent's prompt as a plain user message. */
export function subagentOrigin(record: InputRecord): { origin?: ClaraMessageOrigin } {
  if (record.type !== 'user' || record.metadata?.synthetic === true) return {}
  if (claraOf(record.metadata)?.origin === 'user') return {}
  return { origin: { kind: 'agent' } }
}

function claraOf(metadata: Metadata | undefined): Metadata | undefined {
  const clara = metadata?.clara
  return clara && typeof clara === 'object' && !Array.isArray(clara)
    ? (clara as Metadata)
    : undefined
}
