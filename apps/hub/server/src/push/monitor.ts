import type { ClaraEvent, ClaraThread } from '@clara/api-contract'
import type { AttentionKind } from '@clara/shared-types'
import { isSubagentThread } from '@clara/shared-types'
import { HarnessEventHub } from '../harness/events.ts'
import { isAutomationThread } from '../threads/automation.ts'
import type { HarnessManager } from '../harness/manager.ts'
import { isArchivedThread, isSnoozedThread, loadThreadAttention } from './attention.ts'
import { getThread } from './harness.ts'
import { buildPushPayload } from './payload.ts'
import type { PushService } from './service.ts'
import { isHarnessThreadDeletionPending } from '../threads/pending-deletion.ts'

const EVALUATE_DELAY_MS = 750
const ALERT_COOLDOWN_MS = 5_000

export type PushMonitorOptions = {
  harness: HarnessManager
  push: PushService
  /** Share the hub-wide harness event stream; a private hub is created otherwise. */
  events?: HarnessEventHub
  /** True while a desktop client is visible and recently used. */
  isDeskActive?: () => boolean
  /** True when worker alerts should skip devices that use orchestrator mode. */
  suppressForOrchestratorClients?: (thread: ClaraThread) => boolean
  log?: (message: string, detail?: unknown) => void
}

/**
 * Watches every online harness while no Clara client is guaranteed to be
 * connected. The browser does its own notification work when it is open; this
 * monitor exists for the closed-app and suspended-tab cases.
 */
export class PushMonitor {
  private readonly harness: HarnessManager
  private readonly push: PushService
  private readonly events: HarnessEventHub
  private readonly ownsEvents: boolean
  private readonly isDeskActive?: () => boolean
  private readonly suppressForOrchestratorClients?: (thread: ClaraThread) => boolean
  private readonly log?: (message: string, detail?: unknown) => void
  private readonly timers = new Map<string, NodeJS.Timeout>()
  private readonly interrupted = new Set<string>()
  private readonly lastAlert = new Map<string, { kind: AttentionKind; at: number }>()
  private eventUnsubscribe?: () => void
  private stopped = true

  constructor(options: PushMonitorOptions) {
    this.harness = options.harness
    this.push = options.push
    this.events =
      options.events ??
      new HarnessEventHub({
        harness: options.harness,
        log: options.log,
      })
    this.ownsEvents = options.events === undefined
    this.isDeskActive = options.isDeskActive
    this.suppressForOrchestratorClients = options.suppressForOrchestratorClients
    this.log = options.log
  }

  start(): void {
    this.stopped = false
    // A shared hub belongs to the runtime controller, which starts it even
    // when push is off. Only a private hub is started and stopped here.
    if (this.ownsEvents) this.events.start()
    if (!this.eventUnsubscribe) {
      this.eventUnsubscribe = this.events.subscribe(({ harnessID, event }) =>
        this.handleEvent(harnessID, event)
      )
    }
  }

  close(): void {
    this.stopped = true
    this.eventUnsubscribe?.()
    this.eventUnsubscribe = undefined
    if (this.ownsEvents) this.events.stop()
    for (const timer of this.timers.values()) clearTimeout(timer)
    this.timers.clear()
    this.interrupted.clear()
    this.lastAlert.clear()
  }

  /** Reconcile the shared streams when a harness pairs, reconnects, or leaves. */
  sync(): void {
    if (this.stopped) return
    const current = new Set(
      this.harness
        .list()
        .filter((connection) => connection.online)
        .map((connection) => connection.harnessId)
    )
    for (const [key, timer] of this.timers) {
      if (current.has(harnessOf(key))) continue
      clearTimeout(timer)
      this.timers.delete(key)
    }
    for (const key of this.interrupted) {
      if (!current.has(harnessOf(key))) this.interrupted.delete(key)
    }
    for (const key of this.lastAlert.keys()) {
      if (!current.has(harnessOf(key))) this.lastAlert.delete(key)
    }
    this.events.sync()
  }

  private handleEvent(harnessID: string, event: ClaraEvent): void {
    if (
      event.type !== 'thread.deleted' &&
      'threadID' in event.data &&
      typeof event.data.threadID === 'string' &&
      isHarnessThreadDeletionPending(this.harness.metadata, harnessID, event.data.threadID)
    ) {
      return
    }
    switch (event.type) {
      case 'thread.deleted': {
        const key = alertKey(harnessID, event.data.threadID)
        const timer = this.timers.get(key)
        if (timer) clearTimeout(timer)
        this.timers.delete(key)
        this.interrupted.delete(key)
        this.lastAlert.delete(key)
        return
      }
      case 'permission.asked':
        void this.notify(
          harnessID,
          'question',
          event.data.threadID,
          event.data.message ?? event.data.action
        )
        return

      case 'form.created':
        void this.notify(harnessID, 'question', event.data.form.threadID, event.data.form.title)
        return

      case 'thread.execution.failed':
        void this.notify(harnessID, 'error', event.data.threadID, event.data.error.message)
        return

      case 'thread.execution.interrupted':
        this.interrupted.add(alertKey(harnessID, event.data.threadID))
        return

      case 'thread.execution.started': {
        const key = alertKey(harnessID, event.data.threadID)
        this.interrupted.delete(key)
        const pending = this.timers.get(key)
        if (pending) clearTimeout(pending)
        this.timers.delete(key)
        return
      }

      case 'thread.execution.succeeded':
      case 'thread.idle':
        this.scheduleEvaluation(harnessID, event.data.threadID)
        return
    }
  }

  private scheduleEvaluation(harnessID: string, threadID: string): void {
    const key = alertKey(harnessID, threadID)
    const existing = this.timers.get(key)
    if (existing) clearTimeout(existing)

    const timer = setTimeout(() => {
      this.timers.delete(key)
      void this.evaluate(harnessID, threadID)
    }, EVALUATE_DELAY_MS)
    timer.unref()
    this.timers.set(key, timer)
  }

  private async evaluate(harnessID: string, threadID: string): Promise<void> {
    if (this.stopped || this.push.count === 0) return
    if (isHarnessThreadDeletionPending(this.harness.metadata, harnessID, threadID)) return
    if (this.interrupted.delete(alertKey(harnessID, threadID))) return

    const client = this.events.client(harnessID)
    if (!client) return

    try {
      const attention = await loadThreadAttention(client, threadID)
      if (!attention || this.stopped) return
      await this.notify(harnessID, attention.kind, threadID, undefined, attention.thread)
    } catch (cause) {
      this.log?.('push attention check failed', cause)
    }
  }

  private async notify(
    harnessID: string,
    kind: AttentionKind,
    threadID: string,
    detail?: string,
    knownThread?: ClaraThread
  ): Promise<void> {
    if (this.stopped || this.push.count === 0) return
    if (isHarnessThreadDeletionPending(this.harness.metadata, harnessID, threadID)) return
    if (!this.claimAlert(harnessID, threadID, kind)) return

    const client = this.events.client(harnessID)
    if (!client) return

    try {
      const loaded = knownThread ?? (await getThread(client, threadID))
      const thread = loaded ? this.overlayThread(harnessID, loaded) : null
      if (!thread || isArchivedThread(thread) || isSnoozedThread(thread)) return
      if (isSubagentThread(thread)) return
      if (isAutomationThread(thread)) return

      const publicThread = this.harness.publicThread(harnessID, thread)
      const url = this.resolveThreadUrl(harnessID, publicThread)
      await this.push.notify(
        buildPushPayload({
          kind,
          threadID: publicThread.id,
          threadTitle: thread.title,
          detail,
          url,
        }),
        {
          skipMobile: this.isDeskActive?.() === true,
          skipOrchestratorClients: this.suppressForOrchestratorClients?.(thread) === true,
        }
      )
    } catch (cause) {
      this.log?.('push notification failed', cause)
    }
  }

  private claimAlert(harnessID: string, threadID: string, kind: AttentionKind): boolean {
    const now = Date.now()
    const key = alertKey(harnessID, threadID)
    const previous = this.lastAlert.get(key)
    if (previous && previous.kind === kind && now - previous.at < ALERT_COOLDOWN_MS) {
      return false
    }
    this.lastAlert.set(key, { kind, at: now })

    if (this.lastAlert.size > 500) {
      for (const [id, alert] of this.lastAlert) {
        if (now - alert.at > 60_000) this.lastAlert.delete(id)
      }
    }
    return true
  }

  private resolveThreadUrl(harnessID: string, thread: ClaraThread): string {
    const route = (spaceID: string) =>
      `/s/${encodeURIComponent(spaceID)}/t/${encodeURIComponent(thread.id)}`
    const spaces = this.harness.spaces

    if (thread.spaceID) return route(thread.spaceID)
    if (thread.harnessProjectID && thread.harnessProjectID !== 'global') {
      const space = spaces.spaceForHarnessProject(harnessID, thread.harnessProjectID)
      if (space) return route(space.id)
    }

    const directory = thread.location.directory
    const location = spaces
      .locationsForDirectory(directory)
      .find((item) => item.harnessID === harnessID)
    const project = location ? spaces.projectState(location.projectID) : undefined
    return project ? route(project.spaceID) : '/'
  }

  private overlayThread(harnessID: string, thread: ClaraThread): ClaraThread {
    return this.harness.overlayThread(harnessID, thread)
  }
}

function alertKey(harnessID: string, threadID: string): string {
  return `${harnessID}:${threadID}`
}

function harnessOf(key: string): string {
  const separator = key.indexOf(':')
  return separator < 0 ? key : key.slice(0, separator)
}
