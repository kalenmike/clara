import type { ClaraClosingStopRequest, ClaraClosingWork } from '@clara/api-contract'
import type { CloseBehavior } from './close-warning-settings'

export type CloseWarningClient = {
  thread: {
    closing: () => Promise<ClaraClosingWork>
    stopClosing: (input: ClaraClosingStopRequest) => Promise<ClaraClosingWork>
  }
}

/** Counts of work that is still running on the adapters. */
export type CloseWarningCounts = {
  threads: number
  /** Background work the hub and adapter can stop. */
  stoppableBackground: number
  /** Background work that keeps running no matter what Clara asks. */
  unstoppableBackground: number
}

type CloseWarningPrompt = {
  requestId: number
  /** Counts from the prompt's first check, kept for the dialog title. */
  initial: CloseWarningCounts
  /** Counts after the latest stop attempt, or null before any attempt. */
  remaining: CloseWarningCounts | null
  dontAskAgain: boolean
  /** The saved preference ends work without asking. */
  automatic: boolean
  ending: boolean
}

export type CloseWarningState = CloseWarningPrompt | null

export type StopClosingWorkResult =
  { ok: true; remaining: CloseWarningCounts } | { ok: false; remaining: CloseWarningCounts }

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
  closeAdvisory: () => void
  dispose: () => void
  getState: () => CloseWarningState
}

const emptyCloseWarningCounts = (): CloseWarningCounts => ({
  threads: 0,
  stoppableBackground: 0,
  unstoppableBackground: 0,
})

export function countCloseWarningWork(work: ClaraClosingWork): CloseWarningCounts {
  const counts = emptyCloseWarningCounts()
  counts.threads = work.threads.length
  for (const entry of work.background) {
    if (entry.stoppable) counts.stoppableBackground += 1
    else counts.unstoppableBackground += 1
  }
  return counts
}

export function closeWarningBackgroundTotal(counts: CloseWarningCounts): number {
  return counts.stoppableBackground + counts.unstoppableBackground
}

function hasStoppableCloseWarningWork(counts: CloseWarningCounts): boolean {
  return counts.threads > 0 || counts.stoppableBackground > 0
}

function isEmptyCloseWarningWork(counts: CloseWarningCounts): boolean {
  return !hasStoppableCloseWarningWork(counts) && counts.unstoppableBackground === 0
}

/** Only background work that Clara cannot stop remains. */
export function isAdvisoryCloseWarningWork(counts: CloseWarningCounts): boolean {
  return (
    counts.threads === 0 && counts.stoppableBackground === 0 && counts.unstoppableBackground > 0
  )
}

/**
 * Re-fetch the work running now, stop all threads and stoppable background work,
 * and report what the hub says is still running. A failed fetch or stop leaves
 * the fallback counts in place so the user can try again.
 */
export async function stopClosingWork(
  client: CloseWarningClient,
  fallback: CloseWarningCounts
): Promise<StopClosingWorkResult> {
  let fresh: ClaraClosingWork
  try {
    fresh = await client.thread.closing()
  } catch {
    return { ok: false, remaining: fallback }
  }

  const request: ClaraClosingStopRequest = {
    threads: fresh.threads.map((entry) => entry.threadID),
    background: fresh.background
      .filter((entry) => entry.stoppable)
      .map((entry) => ({ threadID: entry.threadID, workID: entry.workID })),
  }
  if (request.threads?.length === 0 && request.background?.length === 0) {
    return { ok: true, remaining: countCloseWarningWork(fresh) }
  }

  let after: ClaraClosingWork
  try {
    after = await client.thread.stopClosing(request)
  } catch {
    return { ok: false, remaining: fallback }
  }
  return { ok: true, remaining: countCloseWarningWork(after) }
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

  const finishCurrent = (requestId: number) => {
    activeRequestId = null
    emit(null)
    fire(() => deps.finish(requestId))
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
    finishCurrent(current.requestId)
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

      let work: ClaraClosingWork
      try {
        work = await client.thread.closing()
      } catch {
        if (!disposed && activeRequestId === requestId) finishWithoutPrompt(requestId)
        return
      }
      if (disposed || activeRequestId !== requestId) return

      const initial = countCloseWarningWork(work)
      if (isEmptyCloseWarningWork(initial)) {
        finishWithoutPrompt(requestId)
        return
      }

      emit({
        requestId,
        initial,
        remaining: null,
        dontAskAgain: false,
        automatic: behavior === 'end',
        ending: false,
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
      const { requestId, dontAskAgain } = current
      const fallback = current.remaining ?? current.initial
      emit({ ...current, ending: true })

      const client = deps.getClient()
      const result: StopClosingWorkResult = client
        ? await stopClosingWork(client, fallback)
        : { ok: false, remaining: fallback }

      if (disposed || activeRequestId !== requestId) return
      if (result.ok && isEmptyCloseWarningWork(result.remaining)) {
        if (dontAskAgain) savePreference('end')
        finishCurrent(requestId)
        return
      }
      emit({ ...current, remaining: result.remaining, ending: false })
    },

    closeAnyway() {
      closeCurrent()
    },

    closeAdvisory() {
      const current = state
      if (disposed || !current || current.ending) return
      if (!current.remaining || !isAdvisoryCloseWarningWork(current.remaining)) return
      if (current.dontAskAgain) savePreference('end')
      finishCurrent(current.requestId)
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
