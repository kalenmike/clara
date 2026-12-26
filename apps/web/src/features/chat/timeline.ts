import type {
  ClaraThreadMessage,
  ClaraThreadMessageAssistant,
  ClaraThreadMessageAssistantTool,
} from '@clara/api-contract'
import { hasTokenUsage, resolveDisplayCost, type DisplayCost } from '@/features/cost/estimate'
import type { Verbosity } from '@/features/chat/verbosity'
import { isQuestionTool, questionEvent } from '@/features/chat/questions'
import { assistantHasContent, getVisibleMessages } from '@/features/chat/message-visibility'
import type { SystemEvent } from '@/features/chat/system-events'
import {
  backgroundTaskEvent,
  harnessNoticeEvent,
  locationEvent,
  readClaraEvent,
  readSystemReminder,
} from '@/features/chat/system-events'
import { summarizeSteps, type UsageSummary } from '@/features/chat/usage-summary'

/** One key for the live row, so its animation survives the first step arriving. */
const LIVE_ROW_KEY = 'hidden:live'

export type TimelineItem =
  | {
      type: 'message'
      key: string
      message: ClaraThreadMessage
      usageSummary?: UsageSummary
      displayCost?: DisplayCost
    }
  | { type: 'event'; key: string; event: SystemEvent }
  | { type: 'hidden-activity'; key: string; usageSummary: UsageSummary }

export type TimelineOptions = {
  verbosity: Verbosity
  streaming: boolean
  /** Prompts the agent has not received yet, which do not end its live turn. */
  pendingMessageIDs?: ReadonlySet<string>
  /** An approval or question is open, so the agent waits on the person. */
  awaitingInput?: boolean
  /** Estimate a zero reported cost from model prices. Omit to leave it unestimated. */
  estimateCost?: (step: ClaraThreadMessageAssistant) => number | undefined
  /** Names notices the harness wrote, such as Claude Code. */
  harnessName?: string
}

/**
 * Turn visible thread messages into transcript rows. Clara's synthetic inputs
 * become system events, question-tool results become answer events, and the
 * raw question tool card is removed so the answer is not shown twice.
 *
 * Hidden assistant steps do not disappear entirely. Their usage rolls into the
 * next visible assistant reply so a tool-heavy turn still accounts for what it
 * spent. While Activity is off, the typing dots end the feed whenever the agent
 * is working without writing a reply. They carry the usage of any trailing
 * hidden steps, which the next reply's footer then takes over.
 */
export function buildTimeline(
  messages: ClaraThreadMessage[],
  options: TimelineOptions
): TimelineItem[] {
  const visible = getVisibleMessages(messages, options.verbosity)
  const visibleIDs = new Set(visible.map((message) => message.id))
  const lastAssistantID = [...messages]
    .reverse()
    .find((message) => message.type === 'assistant')?.id
  const items: TimelineItem[] = []
  let hidden: ClaraThreadMessageAssistant[] = []

  const takeHidden = () => {
    const steps = hidden
    hidden = []
    return steps
  }

  const displayCostFor = (message: ClaraThreadMessageAssistant): DisplayCost => {
    const reported = message.cost
    const usage = hasTokenUsage(message.tokens)
    const estimate =
      options.estimateCost && usage && !((reported ?? 0) > 0)
        ? options.estimateCost(message)
        : undefined
    return resolveDisplayCost({
      reported,
      estimate,
      estimateMissing: Boolean(options.estimateCost),
      hasUsage: usage,
    })
  }

  const pushThinking = (usageSummary: UsageSummary) => {
    // The dots stand in for hidden activity. With Activity enabled the real
    // steps render instead, so there is no live thinking row.
    if (options.verbosity.activity) return
    items.push({ type: 'hidden-activity', key: LIVE_ROW_KEY, usageSummary })
  }

  const flushHidden = (streaming = false) => {
    const steps = takeHidden()
    if (steps.length === 0 || !streaming) return
    pushThinking(summarizeSteps(steps, { estimateCost: options.estimateCost }))
  }

  const summaryFor = (message: ClaraThreadMessageAssistant): UsageSummary | undefined => {
    if (options.verbosity.activity) return undefined
    const hasInternals = message.content.some(
      (part) => part.type === 'tool' || (part.type === 'reasoning' && part.text.trim().length > 0)
    )
    const steps = takeHidden()
    if (steps.length === 0 && !hasInternals) return undefined
    return summarizeSteps([...steps, message], { estimateCost: options.estimateCost })
  }

  messages.forEach((message) => {
    if (message.type === 'assistant' && !visibleIDs.has(message.id)) {
      hidden.push(message)
      return
    }

    if (!visibleIDs.has(message.id)) return

    if (message.type !== 'assistant') {
      // A prompt starts a new turn, so the previous turn's trailing hidden work
      // stops here. System events happen inside a turn, and splitting their
      // surrounding hidden steps would leave two Thinking rows in one turn.
      // A prompt still waiting for delivery has not ended the live turn.
      if (message.type === 'user' && !options.pendingMessageIDs?.has(message.id)) flushHidden()
      if (message.type === 'synthetic') {
        const event =
          readClaraEvent(message) ??
          backgroundTaskEvent(message) ??
          harnessNoticeEvent(message, options.harnessName) ??
          readSystemReminder(message)
        if (event) {
          items.push({ type: 'event', key: `event:${event.id}`, event })
          return
        }
        if (options.verbosity.debug) {
          items.push({ type: 'message', key: `message:${message.id}`, message })
        }
        return
      }
      if (message.type === 'location-switched') {
        items.push({ type: 'event', key: `event:${message.id}`, event: locationEvent(message) })
        return
      }
      items.push({ type: 'message', key: `message:${message.id}`, message })
      return
    }

    const questionTools = message.content.filter(isQuestionTool)
    if (questionTools.length === 0) {
      const usageSummary = summaryFor(message)
      items.push({
        type: 'message',
        key: `message:${message.id}`,
        message,
        usageSummary,
        displayCost: displayCostFor(message),
      })
      return
    }

    const withoutQuestions: ClaraThreadMessageAssistant = {
      ...message,
      content: message.content.filter((part) => !isQuestionTool(part)),
    }
    const keepAssistant =
      assistantHasContent(withoutQuestions, options.verbosity) ||
      (options.streaming && message.id === lastAssistantID)

    const usageSummary = summaryFor(withoutQuestions)
    if (keepAssistant) {
      items.push({
        type: 'message',
        key: `message:${message.id}`,
        message: withoutQuestions,
        usageSummary,
        displayCost: displayCostFor(message),
      })
    } else if (usageSummary && options.streaming && message.id === lastAssistantID) {
      pushThinking(usageSummary)
    }

    for (const tool of questionTools) {
      const event = questionEvent(tool)
      if (event) items.push({ type: 'event', key: `event:${event.id}`, event })
    }
  })

  const working = options.streaming && !options.awaitingInput
  flushHidden(working)
  if (
    working &&
    !items.some((item) => item.type === 'hidden-activity') &&
    awaitingOutput(messages, options.pendingMessageIDs)
  ) {
    // A visible reply already reports its own usage, so these dots stand alone.
    pushThinking(summarizeSteps([]))
  }
  return items
}

/**
 * Whether a running agent has nothing on screen that shows it working: it has
 * input it has not answered, or its newest step moved on from text to a tool.
 */
function awaitingOutput(
  messages: ClaraThreadMessage[],
  pendingMessageIDs?: ReadonlySet<string>
): boolean {
  let pendingInput = false
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]!
    if (message.type === 'user' || message.type === 'synthetic') {
      if (!pendingMessageIDs?.has(message.id)) return true
      pendingInput = true
      continue
    }
    if (message.type !== 'assistant') continue

    const last = message.content.at(-1)
    if (last?.type === 'tool') {
      // An open question waits on the person, not the agent.
      return !isQuestionTool(last) || !isToolOpen(last)
    }
    // Text still streaming is its own sign of life, even above a queued prompt.
    return pendingInput && message.time.completed !== undefined
  }
  return pendingInput
}

function isToolOpen(tool: ClaraThreadMessageAssistantTool): boolean {
  return tool.state.status === 'streaming' || tool.state.status === 'running'
}
