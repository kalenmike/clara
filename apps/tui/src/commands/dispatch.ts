import type { SendPlan } from '../types.ts'
import { isReservedCommand, parseLocalCommand } from './local.ts'

export type PlanSendOptions = {
  /** Commands the paired harness advertises, without the leading slash. */
  harnessCommands: readonly string[]
  /** The harness kind used by `/kind:name`, e.g. `opencode`. */
  harnessKind?: string
}

/**
 * Decide what one composer submission means. Returns `null` for blank input
 * because an empty submission is not a send.
 */
export function planSend(text: string, options: PlanSendOptions): SendPlan | null {
  const trimmed = text.trim()
  if (trimmed.length === 0) return null

  if (trimmed.startsWith('/')) {
    const local = parseLocalCommand(trimmed)
    if (local) return { kind: 'local', command: local }

    const head = firstWord(trimmed)
    const rest = trimmed.slice(head.length).trim()
    const body = head.slice(1)
    const colon = body.indexOf(':')

    if (colon > 0) {
      const kind = body.slice(0, colon)
      const name = body.slice(colon + 1)
      if (name.length > 0 && matchesKind(kind, options.harnessKind)) {
        if (isReservedCommand(name)) return reservedLocal(name, rest)
        return { kind: 'command', name, text: rest }
      }
    }

    if (body.length > 0 && options.harnessCommands.includes(body)) {
      return { kind: 'command', name: body, text: rest }
    }
  }

  return { kind: 'prompt', text: trimmed }
}

function firstWord(text: string): string {
  const match = /^\S+/.exec(text)
  return match ? match[0] : text
}

function matchesKind(kind: string, harnessKind: string | undefined): boolean {
  return harnessKind !== undefined && kind.toLowerCase() === harnessKind.toLowerCase()
}

function reservedLocal(name: string, args: string): SendPlan {
  const command = parseLocalCommand(`/${name}${args.length > 0 ? ` ${args}` : ''}`)
  return command ? { kind: 'local', command } : { kind: 'prompt', text: `/${name}` }
}
