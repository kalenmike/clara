import {
  assistantHasFailed,
  isFinishedPlanReply,
  type ThreadMailboxSignals,
} from '@clara/shared-types'
import type { ClaraThreadMessage } from '@clara/api-contract'
import type { ApiDependencies } from '../api/context.ts'
import type { HarnessMetadataStore } from '../harness/metadata.ts'

export type ThreadSignalRequest = {
  threadID: string
  /** Retained for wire compatibility; signals are stored with the thread metadata. */
  updated: number
}

export type ThreadSignalEntry = {
  threadID: string
  signals: ThreadMailboxSignals
}

/**
 * Answer sidebar mailbox signals from the hub's persisted summary. Thread
 * list requests never read harness messages or forms; live harness events and
 * the recent page loaded on open keep this summary current.
 */
export class ThreadSignalsService {
  private readonly deps: ApiDependencies

  constructor(deps: ApiDependencies) {
    this.deps = deps
  }

  async load(requests: readonly ThreadSignalRequest[]): Promise<ThreadSignalEntry[]> {
    return requests.flatMap((request) => {
      const signals = this.deps.harness.metadata.signalsForPublicId(request.threadID)
      return signals ? [{ threadID: request.threadID, signals }] : []
    })
  }
}

export function markNewThread(
  metadata: HarnessMetadataStore,
  harnessID: string,
  threadID: string
): void {
  metadata.setSignals(harnessID, threadID, {
    last: 'none',
    awaitingInput: false,
    lastError: false,
    planReply: false,
  })
}

export function markUserPrompt(
  metadata: HarnessMetadataStore,
  harnessID: string,
  threadID: string
): void {
  metadata.setSignals(harnessID, threadID, {
    last: 'user',
    awaitingInput: false,
    lastError: false,
    planReply: false,
  })
}

/**
 * Refresh a thread's mailbox summary from the recent page loaded on open. Only
 * the newest page should call this so older cursor pages cannot overwrite it.
 */
export function recordMessagePageSignals(
  metadata: HarnessMetadataStore,
  harnessID: string,
  threadID: string,
  messages: readonly ClaraThreadMessage[]
): void {
  let latestUser: ClaraThreadMessage | undefined
  let latestAssistant: ClaraThreadMessage | undefined
  for (const message of messages) {
    if (message.type === 'user') {
      if (!latestUser || message.time.created > latestUser.time.created) latestUser = message
      continue
    }
    if (message.type === 'assistant') {
      if (!latestAssistant || message.time.created > latestAssistant.time.created) {
        latestAssistant = message
      }
    }
  }
  if (!latestUser && !latestAssistant) return
  const assistantMessage = latestAssistant?.type === 'assistant' ? latestAssistant : undefined
  const assistantLast = Boolean(
    assistantMessage && (!latestUser || assistantMessage.time.created >= latestUser.time.created)
  )
  const current = metadata.signals(harnessID, threadID)
  const assistant = assistantLast ? assistantMessage : undefined
  metadata.setSignals(harnessID, threadID, {
    last: assistantLast ? 'assistant' : 'user',
    awaitingInput: current?.awaitingInput ?? false,
    lastError: Boolean(assistant && assistantHasFailed(assistant)),
    planReply: Boolean(assistant && isFinishedPlanReply(assistant)),
  })
}
