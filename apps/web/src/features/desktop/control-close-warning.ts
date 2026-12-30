import type { CloseBehavior } from './close-warning-settings'

export type CloseWarningClient = {
  thread: {
    active: () => Promise<Record<string, unknown>>
    interrupt: (input: { threadID: string; reason?: 'client-closed' }) => Promise<unknown>
  }
}

type CloseWarningPrompt = {
  requestId: number
  activeCount: number
  dontAskAgain: boolean
  /** The saved preference ends threads without asking. */
  automatic: boolean
  ending: boolean
  /** Set after an end attempt leaves threads running. */
  remaining: number | null
}

export type CloseWarningState = CloseWarningPrompt | null

export type EndActiveThreadsResult = { ok: true; remaining: 0 } | { ok: false; remaining: number }

export type CloseWarningDeps = {
  readPreference: () => CloseBehavior
  /** Remember the closing action the user chose with "Don't ask again". */
  savePreference: (behavior: Exclude<CloseBehavior, 'ask'>) => void
  getClient: () => CloseWarningClient | null
  onChange: (state: CloseWarningState) => void
  acknowledge: (requestId: number) => unknown
  cancel: (requestId: number) => unknown
  finish: (requestId: number) => unknown
}

export type CloseWarningController = {
  handleCloseRequest: (requestId: number) => Promise<void>
  setDontAskAgain: (checked: boolean) => void
  cancel: () => void
  closeKeepingRunning: () => void
  endThreads: () => Promise<void>
  closeAnyway: () => void
  dispose: () => void
  getState: () => CloseWarningState
}

/**
 * Interrupt every thread active at the start of this attempt, then refetch.
 * Rejected interrupts and threads still reported active remain; finished
 * threads, successful interrupts, and threads that disappeared are resolved.
 */
export async function endActiveThreads(
  client: CloseWarningClient,
  fallbackRemaining: number
): Promise<EndActiveThreadsResult> {
  let activeBefore: Record<string, unknown>
  try {
    activeBefore = await client.thread.active()
  } catch {
    return { ok: false, remaining: Math.max(1, fallbackRemaining) }
  }

  const targets = Object.keys(activeBefore)
  if (targets.length === 0) return { ok: true, remaining: 0 }

  const results = await Promise.allSettled(
    targets.map((threadID) => client.thread.interrupt({ threadID, reason: 'client-closed' }))
  )
  const rejected = new Set<string>()
  results.forEach((result, index) => {
    if (result.status === 'rejected') rejected.add(targets[index]!)
  })

  let activeAfter: Record<string, unknown>
  try {
    activeAfter = await client.thread.active()
  } catch {
    return { ok: false, remaining: Math.max(targets.length, fallbackRemaining) }
  }

  const remaining = new Set<string>(rejected)
  for (const threadID of Object.keys(activeAfter)) remaining.add(threadID)
  if (remaining.size === 0) return { ok: true, remaining: 0 }
  return { ok: false, remaining: remaining.size }
}

export function createCloseWarningController(deps: CloseWarningDeps): CloseWarningController {
  let state: CloseWarningState = null
  let activeRequestId: number | null = null
  let disposed = false

  const fire = (callback: () => unknown) => {
    try {
      void Promise.resolve(callback()).catch(() => {})
    } catch {
      // Close bridge failures must never break rendering or the close flow.
    }
  }

  const emit = (next: CloseWarningState) => {
    if (disposed) return
    state = next
    try {
      deps.onChange(next)
    } catch {
      // A rendering listener must not wedge the close flow.
    }
  }

  const savePreference = (behavior: Exclude<CloseBehavior, 'ask'>) => {
    try {
      deps.savePreference(behavior)
    } catch {
      // A failed preference save must not stop the close request from finishing.
    }
  }

  const finishWithoutPrompt = (requestId: number) => {
    activeRequestId = null
    fire(() => deps.finish(requestId))
    if (state !== null) emit(null)
  }

  const closeCurrent = () => {
    const current = state
    if (disposed || !current || current.ending) return
    if (current.dontAskAgain) savePreference('leave')
    activeRequestId = null
    emit(null)
    fire(() => deps.finish(current.requestId))
  }

  const controller: CloseWarningController = {
    async handleCloseRequest(requestId) {
      if (disposed || activeRequestId !== null) return
      if (!Number.isFinite(requestId)) return
      activeRequestId = requestId
      fire(() => deps.acknowledge(requestId))

      const behavior = deps.readPreference()
      if (behavior === 'leave') {
        finishWithoutPrompt(requestId)
        return
      }
      const client = deps.getClient()
      if (!client) {
        finishWithoutPrompt(requestId)
        return
      }

      let active: Record<string, unknown>
      try {
        active = await client.thread.active()
      } catch {
        if (!disposed && activeRequestId === requestId) finishWithoutPrompt(requestId)
        return
      }
      if (disposed || activeRequestId !== requestId) return

      const activeCount = Object.keys(active).length
      if (activeCount === 0) {
        finishWithoutPrompt(requestId)
        return
      }

      emit({
        requestId,
        activeCount,
        dontAskAgain: false,
        automatic: behavior === 'end',
        ending: false,
        remaining: null,
      })
      if (behavior === 'end') await controller.endThreads()
    },

    setDontAskAgain(checked) {
      const current = state
      if (disposed || !current || current.ending) return
      emit({ ...current, dontAskAgain: checked })
    },

    cancel() {
      const current = state
      if (disposed || !current || current.ending) return
      activeRequestId = null
      emit(null)
      fire(() => deps.cancel(current.requestId))
    },

    closeKeepingRunning() {
      closeCurrent()
    },

    async endThreads() {
      const current = state
      if (disposed || !current || current.ending) return
      const { requestId, dontAskAgain, activeCount } = current
      emit({ ...current, ending: true })

      const client = deps.getClient()
      const result = client
        ? await endActiveThreads(client, activeCount)
        : ({ ok: false, remaining: Math.max(1, activeCount) } as const)

      if (disposed || activeRequestId !== requestId) return
      if (result.ok) {
        if (dontAskAgain) savePreference('end')
        activeRequestId = null
        emit(null)
        fire(() => deps.finish(requestId))
        return
      }
      emit({
        ...current,
        activeCount: result.remaining,
        ending: false,
        remaining: result.remaining,
      })
    },

    closeAnyway() {
      closeCurrent()
    },

    dispose() {
      disposed = true
      state = null
      activeRequestId = null
    },

    getState() {
      return state
    },
  }

  return controller
}
