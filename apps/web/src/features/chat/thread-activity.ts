import type { ClaraThreadMessage, ClaraThreadMessageAssistant } from '@clara/api-contract'
import { isPersonMessage, readBackgroundTask } from '@clara/shared-types'

export type ThreadActivity = {
  turns: number
  toolCalls: number
  toolContext: number
  /** Sum of the completed and running user-prompt rounds. */
  activeMs: number
  averageMs: number | undefined
  /** Wall-clock span from the first turn start to the last turn end. */
  threadDurationMs: number | undefined
}

type Round = {
  start: number
  assistants: ClaraThreadMessageAssistant[]
}

type ActivityOptions = {
  now?: number
  running?: boolean
}

/**
 * Summarize the thread as user-prompt rounds. A round starts at a real user
 * message and ends at the last assistant completion before the next prompt.
 * The final running round ends at `now` so the panel can count live work.
 */
export function summarizeThreadActivity(
  messages: readonly ClaraThreadMessage[],
  options: ActivityOptions = {}
): ThreadActivity {
  const rounds: Round[] = []
  let current: Round | undefined
  let toolCalls = 0
  let toolContext = 0

  for (const message of messages) {
    if (message.type === 'user') {
      if (!isPersonMessage(message)) {
        // Prompts from agents and automations still end the preceding round, but are not turns.
        current = undefined
        continue
      }
      current = { start: message.time.created, assistants: [] }
      rounds.push(current)
      continue
    }
    if (readBackgroundTask(message)) {
      // The agent was idle until this arrived, so its reply is not part of the
      // round before it.
      current = undefined
      continue
    }
    if (message.type !== 'assistant') continue

    for (const part of message.content) {
      if (part.type !== 'tool') continue
      toolCalls += 1
      if (part.state.status === 'completed' || part.state.status === 'error') toolContext += 1
    }
    current?.assistants.push(message)
  }

  let activeMs = 0
  let firstStart: number | undefined
  let lastEnd: number | undefined

  for (const round of rounds) {
    const isRunningRound = Boolean(options.running) && round === current
    const end = roundEnd(round, isRunningRound ? options.now : undefined)
    const duration = end === undefined ? 0 : Math.max(0, end - round.start)
    activeMs += duration
    if (firstStart === undefined) firstStart = round.start
    if (end !== undefined && (lastEnd === undefined || end > lastEnd)) lastEnd = end
  }

  return {
    turns: rounds.length,
    toolCalls,
    toolContext,
    activeMs,
    averageMs: rounds.length > 0 ? activeMs / rounds.length : undefined,
    threadDurationMs:
      firstStart !== undefined && lastEnd !== undefined
        ? Math.max(0, lastEnd - firstStart)
        : undefined,
  }
}

function roundEnd(round: Round, liveNow: number | undefined): number | undefined {
  let completed: number | undefined
  let latestCreated: number | undefined
  for (const assistant of round.assistants) {
    if (assistant.time.completed !== undefined) {
      completed = Math.max(completed ?? 0, assistant.time.completed)
    }
    latestCreated = Math.max(latestCreated ?? 0, assistant.time.created)
  }
  // While the last round runs, another step may be in flight after the newest
  // completed message, so the clock is the upper bound.
  if (liveNow !== undefined) {
    return Math.max(liveNow, completed ?? 0, latestCreated ?? 0, round.start)
  }
  return completed ?? latestCreated
}
