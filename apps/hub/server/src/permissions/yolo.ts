import type { ClaraEvent, ClaraPermissionRequest } from '@clara/api-contract'
import { ApiRequestError, type ApiDependencies } from '../api/context.ts'
import {
  forwardDtoTo,
  parseClaraPermissionRequests,
  parseClaraThread,
  parseClaraThreadActive,
} from '../api/dto.ts'
import { forwardResultTo, locationQuery } from '../api/harness.ts'
import type { HarnessEvent } from '../harness/events.ts'

const REQUEST_TIMEOUT_MS = 10_000

export type YoloServiceOptions = {
  deps: ApiDependencies
  enabled: () => boolean
  /** Give clients a held request that could not be approved. */
  release: (frame: HarnessEvent) => void
  log: (message: string, detail?: unknown) => void
}

type PendingApproval = {
  /** The harness reported an answer, so a failed reply no longer matters. */
  settled: boolean
  /** The event clients have not seen yet. */
  held?: ClaraEvent
}

/**
 * Answers every permission request while YOLO is on. It replies "once", so no
 * harness remembers the answer and turning YOLO off brings the prompts back.
 *
 * A request is held back from every client while its reply is in flight. Only a
 * request that could not be approved reaches them, as the usual card and alert.
 */
export class YoloService {
  private readonly options: YoloServiceOptions
  private readonly deps: ApiDependencies
  private readonly pending = new Map<string, PendingApproval>()

  constructor(options: YoloServiceOptions) {
    this.options = options
    this.deps = options.deps
  }

  /** Inspect one harness event before clients do. True means it is held back. */
  intercept({ harnessID, event }: HarnessEvent): boolean {
    if (event.type === 'permission.replied') {
      const pending = this.pending.get(approvalKey(harnessID, event.data.requestID))
      if (pending) pending.settled = true
      return false
    }
    if (event.type !== 'permission.asked' || !this.active()) return false
    void this.approve(harnessID, event.data, event)
    return true
  }

  /** Approve requests that were already waiting, or that a lost stream missed. */
  async sweep(harnessID?: string): Promise<void> {
    if (!this.active()) return
    const targets = this.deps.harness
      .list()
      .filter((connection) => connection.online)
      .map((connection) => connection.harnessId)
      .filter((id) => harnessID === undefined || id === harnessID)
    await Promise.all(targets.map((id) => this.sweepHarness(id)))
  }

  private active(): boolean {
    return this.options.enabled() && this.deps.canAccess()
  }

  private async sweepHarness(harnessID: string): Promise<void> {
    // A harness can scope its list to one directory, so ask for the default
    // and for the directory of every running thread.
    const directories = await this.activeDirectories(harnessID)
    const lists = await Promise.all(
      [undefined, ...directories].map((directory) => this.list(harnessID, directory))
    )
    const requests = new Map(lists.flat().map((request) => [request.id, request]))
    if (!this.active()) return
    await Promise.all([...requests.values()].map((request) => this.approve(harnessID, request)))
  }

  private async activeDirectories(harnessID: string): Promise<Set<string>> {
    const directories = new Set<string>()
    try {
      const active = await forwardDtoTo(
        this.deps,
        harnessID,
        { method: 'GET', path: '/threads/active' },
        AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        parseClaraThreadActive,
        true
      )
      const threads = await Promise.allSettled(
        Object.keys(active).map((threadID) =>
          forwardDtoTo(
            this.deps,
            harnessID,
            { method: 'GET', path: `/threads/${encodeURIComponent(threadID)}` },
            AbortSignal.timeout(REQUEST_TIMEOUT_MS),
            parseClaraThread
          )
        )
      )
      for (const thread of threads) {
        if (thread.status === 'fulfilled') directories.add(thread.value.location.directory)
      }
    } catch (cause) {
      this.options.log(`YOLO could not read running threads (${harnessID})`, cause)
    }
    return directories
  }

  private async list(harnessID: string, directory?: string): Promise<ClaraPermissionRequest[]> {
    try {
      const result = await forwardDtoTo(
        this.deps,
        harnessID,
        { method: 'GET', path: '/permissions', search: locationQuery(directory) },
        AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        parseClaraPermissionRequests
      )
      return result.data
    } catch (cause) {
      this.options.log(`YOLO could not read waiting permissions (${harnessID})`, cause)
      return []
    }
  }

  private async approve(
    harnessID: string,
    request: ClaraPermissionRequest,
    held?: ClaraEvent
  ): Promise<void> {
    const key = approvalKey(harnessID, request.id)
    const existing = this.pending.get(key)
    if (existing) {
      existing.held ??= held
      return
    }
    const pending: PendingApproval = { settled: false, held }
    this.pending.set(key, pending)
    try {
      await forwardResultTo<void>(
        this.deps,
        harnessID,
        {
          method: 'POST',
          path: `/threads/${encodeURIComponent(request.threadID)}/permissions/${encodeURIComponent(request.id)}/reply`,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ decision: 'once' }),
        },
        AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      )
      this.options.log(`YOLO approved ${request.action} (${harnessID})`)
    } catch (cause) {
      // Someone else answered it, or the harness withdrew it.
      if (pending.settled || (cause instanceof ApiRequestError && cause.status === 404)) return
      this.options.log(`YOLO could not approve ${request.action} (${harnessID})`, cause)
      if (pending.held) this.options.release({ harnessID, event: pending.held })
    } finally {
      this.pending.delete(key)
    }
  }
}

function approvalKey(harnessID: string, requestID: string): string {
  return `${harnessID}\0${requestID}`
}
