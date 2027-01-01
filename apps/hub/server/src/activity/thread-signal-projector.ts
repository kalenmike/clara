import type { ClaraEvent, ClaraThreadMailboxSignals } from '@clara/api-contract'
import type { HarnessEvent, HarnessEventHub } from '../harness/events.ts'
import type { HarnessManager } from '../harness/manager.ts'
import { isHarnessThreadDeletionPending } from '../threads/pending-deletion.ts'

const EMPTY: ClaraThreadMailboxSignals = {
  last: 'none',
  awaitingInput: false,
  lastError: false,
  planReply: false,
}

/**
 * Maintains a tiny persisted mailbox summary from live harness events.
 *
 * Listing threads and rendering the sidebar read this summary instead of
 * asking every harness session for its newest messages. Token and tool events
 * are ignored; only turn boundaries and metadata-changing events touch SQLite.
 * A settled turn also stamps the idle time that unread marks compare against.
 */
export class ThreadSignalProjector {
  private readonly harness: Pick<HarnessManager, 'metadata'>
  private readonly events: Pick<HarnessEventHub, 'subscribe'>
  private readonly log?: (message: string, detail?: unknown) => void
  private unsubscribe?: () => void

  constructor(options: {
    harness: Pick<HarnessManager, 'metadata'>
    events: Pick<HarnessEventHub, 'subscribe'>
    log?: (message: string, detail?: unknown) => void
  }) {
    this.harness = options.harness
    this.events = options.events
    this.log = options.log
  }

  start(): void {
    if (this.unsubscribe) return
    this.unsubscribe = this.events.subscribe((frame) => this.handleEvent(frame))
  }

  stop(): void {
    this.unsubscribe?.()
    this.unsubscribe = undefined
  }

  handleEvent(frame: HarnessEvent): void {
    try {
      this.applyEvent(frame.harnessID, frame.event)
    } catch (cause) {
      this.log?.('thread signal event failed', cause)
    }
  }

  private applyEvent(harnessID: string, event: ClaraEvent): void {
    const target = this.target(event)
    if (!target) return
    if (isHarnessThreadDeletionPending(this.harness.metadata, harnessID, target)) return
    if (event.type === 'thread.created' || event.type === 'form.created') {
      this.ensureThread(harnessID, target)
    }

    const current = this.current(harnessID, target)
    switch (event.type) {
      case 'thread.created':
        this.write(harnessID, target, EMPTY)
        return
      case 'thread.execution.started':
      case 'thread.inbox.delivered':
        this.write(harnessID, target, {
          last: 'user',
          awaitingInput: false,
          lastError: false,
          planReply: false,
        })
        return
      case 'thread.execution.succeeded':
        this.write(harnessID, target, {
          last: 'assistant',
          awaitingInput: false,
          lastError: false,
          planReply: this.harness.metadata.mode(harnessID, target) === 'plan',
        })
        return
      case 'thread.execution.failed':
        this.write(harnessID, target, {
          last: 'assistant',
          awaitingInput: false,
          lastError: true,
          planReply: false,
        })
        return
      case 'thread.execution.interrupted':
        this.write(harnessID, target, {
          last: 'assistant',
          awaitingInput: false,
          lastError: false,
          planReply: false,
        })
        return
      case 'thread.step.failed':
        this.write(harnessID, target, {
          ...current,
          last: 'assistant',
          lastError: true,
          planReply: false,
        })
        return
      case 'thread.idle':
        this.write(harnessID, target, {
          ...current,
          last: 'assistant',
        })
        this.harness.metadata.setIdle(harnessID, target, Date.now())
        return
      case 'form.created':
        this.write(harnessID, target, {
          ...current,
          last: current.last === 'none' ? 'assistant' : current.last,
          awaitingInput: true,
        })
        return
      case 'form.replied':
      case 'form.cancelled':
        this.write(harnessID, target, {
          ...current,
          awaitingInput: false,
        })
        return
      default:
        return
    }
  }

  private ensureThread(harnessID: string, threadID: string): void {
    if (!this.harness.metadata.publicIdForThread(harnessID, threadID)) {
      this.harness.metadata.ensureThread(harnessID, threadID)
    }
  }

  private target(event: ClaraEvent): string | undefined {
    if (event.type === 'form.created') {
      return typeof event.data.form.threadID === 'string' ? event.data.form.threadID : undefined
    }
    if ('threadID' in event.data && typeof event.data.threadID === 'string') {
      return event.data.threadID
    }
    return undefined
  }

  private current(harnessID: string, threadID: string): ClaraThreadMailboxSignals {
    return this.harness.metadata.signals(harnessID, threadID) ?? EMPTY
  }

  private write(harnessID: string, threadID: string, signals: ClaraThreadMailboxSignals): void {
    this.harness.metadata.setSignals(harnessID, threadID, signals)
  }
}
