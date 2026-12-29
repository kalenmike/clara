import { toast } from '@clara/ui/components/sonner'
import {
  getActiveDictationController,
  subscribeDictationPhase,
  type DictationController,
  type DictationPhase,
} from '@/features/voice/dictation-controller'
import { desktopWakeBackend } from './desktop-provider'
import {
  WakeError,
  toWakeError,
  validateWakeCapabilities,
  type WakeBackend,
  type WakeCapabilities,
  type WakeEvent,
} from './provider'
import { resolveWakeSelection } from './wake-selection'
import { readWakeSettings, saveWakeSettings, type WakeSettings } from './wake-settings'

type WakePhase = 'off' | 'starting' | 'listening' | 'paused' | 'monitoring' | 'error'
type WakeRetryKind = 'check' | 'enable' | 'restart'

export type WakeSnapshot = {
  phase: WakePhase
  checking: boolean
  capabilities?: WakeCapabilities
  checkedBackend?: string
  error?: WakeError
  retryKind?: WakeRetryKind
}

export type WakeEnvironment = {
  desktop: boolean
  voiceReady: boolean
  connected: boolean
}

export type WakeControllerDeps = {
  backend: WakeBackend
  readSettings: () => WakeSettings
  saveSettings: (patch: Partial<WakeSettings>) => void
  subscribeDictationPhase: (
    listener: (phase: DictationPhase, previous: DictationPhase) => void
  ) => () => void
  getActiveDictation: () => DictationController | null
  notifyError: (error: WakeError) => void
}

export type WakeController = {
  subscribe: (listener: () => void) => () => void
  getSnapshot: () => WakeSnapshot
  attach: () => () => void
  dispose: () => void
  sync: (environment: WakeEnvironment) => void
  refresh: () => Promise<void>
  enable: () => Promise<void>
  disable: () => void
  retry: () => Promise<void>
  changeBackend: (backend: string) => Promise<void>
  changeModel: (model: string) => Promise<void>
  changeThreshold: (threshold: number) => Promise<void>
}

type ActiveWake = { backend: string; model: string; threshold: number }
type WakeDictation = {
  controller: DictationController
  session: number
  terminal: boolean
}
type StartMode = {
  persistEnabledOnSuccess: boolean
  keepEnabledOnFailure: boolean
  retryKind: WakeRetryKind
  notifyOnFailure: boolean
}

function rawKey(settings: WakeSettings): string {
  return JSON.stringify([settings.backend, settings.model, settings.threshold])
}

function matchesActive(settings: WakeSettings, active: ActiveWake): boolean {
  if (settings.backend !== active.backend) return false
  if (settings.model && settings.model !== active.model) return false
  if (settings.threshold !== null && settings.threshold !== active.threshold) return false
  return true
}

function sameThreshold(a: number, b: number): boolean {
  return Math.abs(a - b) < 1e-9
}

export function createWakeController(deps: WakeControllerDeps): WakeController {
  let snapshot: WakeSnapshot = { phase: 'off', checking: false }
  const subscribers = new Set<() => void>()
  let environment: WakeEnvironment = { desktop: false, voiceReady: false, connected: false }
  let disposed = false
  let operation = 0
  let checkSerial = 0
  let starting: { token: number; key: string } | null = null
  let active: ActiveWake | null = null
  let activeSession = 0
  let nextSession = 0
  let attemptedKey: string | null = null
  let dictationActive = false
  let dictationSession = 0
  let wakeDictation: WakeDictation | null = null
  let pendingMonitor: { session: number; promise: Promise<void> } | null = null
  let dictationUnsubscribe: (() => void) | undefined
  let listenerUnlisten: (() => void) | undefined
  let listenerPending: { generation: number; promise: Promise<void> } | undefined
  let listenerGeneration = 0

  const emit = () => {
    for (const listener of subscribers) listener()
  }

  const update = (patch: Partial<WakeSnapshot>) => {
    snapshot = { ...snapshot, ...patch }
    emit()
  }

  const releaseListener = () => {
    listenerGeneration += 1
    const unlisten = listenerUnlisten
    listenerUnlisten = undefined
    if (!unlisten) return
    try {
      void Promise.resolve(unlisten()).catch(() => {})
    } catch {
      // The listener is already gone.
    }
  }

  const ensureListener = async (): Promise<void> => {
    if (listenerUnlisten) return
    if (listenerPending?.generation === listenerGeneration) return listenerPending.promise
    const generation = listenerGeneration
    const handler = (event: WakeEvent) => {
      if (disposed || generation !== listenerGeneration) return
      handleEvent(event)
    }
    const pending = deps.backend.listen(handler).then(
      (unlisten) => {
        if (listenerPending?.promise === pending) listenerPending = undefined
        if (disposed || generation !== listenerGeneration) {
          try {
            void Promise.resolve(unlisten()).catch(() => {})
          } catch {
            // Already released.
          }
          return
        }
        listenerUnlisten = unlisten
      },
      (cause: unknown) => {
        if (listenerPending?.promise === pending) listenerPending = undefined
        throw toWakeError(cause)
      }
    )
    listenerPending = { generation, promise: pending }
    await pending
  }

  const stopActiveWake = () => {
    const current = active
    active = null
    activeSession = 0
    dictationSession = 0
    pendingMonitor = null
    releaseListener()
    if (current) {
      void deps.backend.stop(current.backend).catch(() => {})
    }
  }

  const handleListenerFailure = (error: WakeError, session?: number) => {
    if (disposed) return
    if (session !== undefined && session !== activeSession) return
    if (!active && !starting) return
    if (snapshot.phase === 'error' && snapshot.error?.message === error.message) return
    const current = active
    const pendingDictation = wakeDictation
    operation += 1
    starting = null
    active = null
    activeSession = 0
    dictationSession = 0
    wakeDictation = null
    pendingMonitor = null
    releaseListener()
    if (current) void deps.backend.stop(current.backend).catch(() => {})
    const settings = deps.readSettings()
    attemptedKey = rawKey(settings)
    const keepEnabled = settings.enabled
    update({
      phase: keepEnabled ? 'error' : 'off',
      checking: false,
      error,
      retryKind: keepEnabled ? 'restart' : 'enable',
    })
    if (pendingDictation) {
      pendingDictation.terminal = true
      const controller = pendingDictation.controller
      const phase = controller.getPhase()
      if (phase === 'starting' || phase === 'listening') {
        try {
          controller.stop()
        } catch {
          // A dictation cleanup failure must not hide the wake error.
        }
      }
    }
    if (keepEnabled) deps.notifyError(error)
  }

  const trackBackend = (call: () => Promise<void>, backend: string, session: number): void => {
    const fail = (cause: unknown) => {
      handleListenerFailure(toWakeError(cause, backend), session)
    }
    try {
      void Promise.resolve(call()).catch(fail)
    } catch (cause) {
      fail(cause)
    }
  }

  const saveResolved = (
    target: WakeSettings,
    model: string,
    threshold: number,
    enable: boolean
  ) => {
    const current = deps.readSettings()
    const patch: Partial<WakeSettings> = {}
    if (enable && !current.enabled) patch.enabled = true
    if (current.backend !== target.backend) patch.backend = target.backend
    if (current.model !== model) patch.model = model
    if (current.threshold === null || !sameThreshold(current.threshold, threshold)) {
      patch.threshold = threshold
    }
    if (Object.keys(patch).length > 0) deps.saveSettings(patch)
  }

  async function performStart(target: WakeSettings, mode: StartMode): Promise<boolean> {
    if (disposed) return false
    const token = ++operation
    const requestedKey = rawKey(target)
    starting = { token, key: requestedKey }
    update({ phase: 'starting', checking: true, error: undefined, retryKind: undefined })
    try {
      if (!environment.desktop || !deps.backend.supported()) throw new WakeError('unsupported')
      if (!environment.connected) {
        throw new WakeError('unavailable', 'Connect to your hub before using wake word.')
      }
      if (!environment.voiceReady) {
        throw new WakeError(
          'service',
          'Voice input is not ready. Enable voice input above and try again.'
        )
      }
      await ensureListener()
      if (token !== operation || disposed) return false
      const capabilities = await deps.backend.check(target.backend)
      if (token !== operation || disposed) return false
      checkSerial += 1
      update({ capabilities, checkedBackend: target.backend })
      const invalid = validateWakeCapabilities(capabilities, {
        voiceReady: environment.voiceReady,
      })
      if (invalid) throw invalid
      const selection = resolveWakeSelection(target, capabilities)
      if (!selection.model) {
        throw new WakeError('service', 'The selected wake word model is not available.')
      }
      await deps.backend.start(target.backend, selection.model, selection.threshold)
      if (token !== operation || disposed) {
        if (starting?.token === token) starting = null
        if (!active && !starting) void deps.backend.stop(target.backend).catch(() => {})
        return false
      }
      active = {
        backend: target.backend,
        model: selection.model,
        threshold: selection.threshold,
      }
      activeSession = ++nextSession
      const session = activeSession
      starting = null
      attemptedKey = null
      saveResolved(target, selection.model, selection.threshold, mode.persistEnabledOnSuccess)
      if (dictationActive) {
        dictationSession = session
        update({
          phase: 'paused',
          checking: false,
          capabilities,
          checkedBackend: target.backend,
          error: undefined,
          retryKind: undefined,
        })
        trackBackend(() => deps.backend.pause(target.backend), target.backend, session)
      } else {
        update({
          phase: 'listening',
          checking: false,
          capabilities,
          checkedBackend: target.backend,
          error: undefined,
          retryKind: undefined,
        })
      }
      return true
    } catch (cause) {
      if (starting?.token === token) starting = null
      if (token !== operation || disposed) return false
      const error = toWakeError(cause, target.backend)
      releaseListener()
      attemptedKey = requestedKey
      const keepEnabled = mode.keepEnabledOnFailure && deps.readSettings().enabled
      update({
        phase: keepEnabled ? 'error' : 'off',
        checking: false,
        error,
        retryKind: mode.retryKind,
      })
      if (keepEnabled && mode.notifyOnFailure) deps.notifyError(error)
      return false
    }
  }

  function handleWakeEvent() {
    if (snapshot.phase !== 'listening' || dictationActive || !active || wakeDictation) return
    const controller = deps.getActiveDictation()
    if (!controller || !controller.isAvailable() || controller.getPhase() !== 'idle') return
    wakeDictation = { controller, session: activeSession, terminal: false }
    // Mark wake-origin before toggling so the phase listener sends monitor.
    controller.input({ type: 'toggle' }, { origin: 'wake' })
    if (controller.getPhase() === 'idle') {
      wakeDictation = null
    } else if (!active || wakeDictation?.session !== activeSession) {
      // A synchronous monitor failure cleared the session while starting;
      // stop the newly started recording once the session exists.
      try {
        controller.stop()
      } catch {
        // Wake failure already cleared the session.
      }
    }
  }

  function handleWakeSilence(reason: 'silence' | 'no-speech' | 'max') {
    if (snapshot.phase !== 'monitoring' || !active || !wakeDictation) return
    if (wakeDictation.session !== activeSession || wakeDictation.terminal) return
    const controller = wakeDictation.controller
    if (controller.getPhase() === 'idle') return
    wakeDictation.terminal = true
    try {
      // Only real silence after speech may trigger an automatic send later.
      controller.stop(reason === 'silence' ? 'silence' : 'manual')
    } catch (cause) {
      handleListenerFailure(toWakeError(cause, active.backend), activeSession)
    }
  }

  function handleEvent(event: WakeEvent) {
    if (disposed) return
    if (event.type === 'error') {
      handleListenerFailure(toWakeError({ code: event.code, message: event.message }))
      return
    }
    if (!active) return
    switch (event.type) {
      case 'listening':
        if (!dictationActive && snapshot.phase !== 'listening') {
          update({ phase: 'listening' })
        }
        return
      case 'paused':
        if (snapshot.phase !== 'paused') update({ phase: 'paused' })
        return
      case 'resumed':
        if (!dictationActive && snapshot.phase !== 'listening') {
          update({ phase: 'listening' })
        }
        return
      case 'monitoring':
        if (dictationActive && snapshot.phase !== 'paused' && snapshot.phase !== 'monitoring') {
          update({ phase: 'monitoring' })
        }
        return
      case 'speech':
        return
      case 'silence':
        handleWakeSilence(event.reason)
        return
      case 'wake':
        handleWakeEvent()
        return
    }
  }

  function onDictationPhase(phase: DictationPhase, previous: DictationPhase) {
    if (disposed) return
    const activeNow = phase !== 'idle'
    const activeBefore = previous !== 'idle'
    if (activeNow && !activeBefore) {
      dictationActive = true
      dictationSession = active ? activeSession : 0
      if (!active) return
      const backend = active.backend
      const session = activeSession
      const wakeOrigin = wakeDictation !== null && wakeDictation.session === session
      if (wakeOrigin) {
        if (snapshot.phase !== 'monitoring') update({ phase: 'monitoring' })
        let call: Promise<void>
        try {
          call = Promise.resolve(deps.backend.monitor(backend))
        } catch (cause) {
          handleListenerFailure(toWakeError(cause, backend), session)
          return
        }
        const pending = { session, promise: call }
        pendingMonitor = pending
        void call.then(
          () => {
            if (pendingMonitor === pending) pendingMonitor = null
          },
          (cause: unknown) => {
            if (pendingMonitor === pending) pendingMonitor = null
            handleListenerFailure(toWakeError(cause, backend), session)
          }
        )
      } else {
        if (snapshot.phase !== 'paused') update({ phase: 'paused' })
        trackBackend(() => deps.backend.pause(backend), backend, session)
      }
      return
    }
    if (phase === 'finishing' && previous !== 'finishing') {
      if (wakeDictation && wakeDictation.session === activeSession) {
        wakeDictation.terminal = true
      }
      return
    }
    if (!activeNow && activeBefore) {
      dictationActive = false
      wakeDictation = null
      const session = dictationSession
      dictationSession = 0
      if (active && activeSession === session) {
        const backend = active.backend
        const monitoring = pendingMonitor?.session === session ? pendingMonitor : null
        if (pendingMonitor === monitoring) pendingMonitor = null
        if (snapshot.phase !== 'listening') update({ phase: 'listening' })
        trackBackend(
          async () => {
            if (monitoring) {
              try {
                await monitoring.promise
              } catch {
                return
              }
            }
            if (!active || activeSession !== session) return
            await deps.backend.resume(backend)
          },
          backend,
          session
        )
      }
      reconcile()
    }
  }

  function reconcile() {
    if (disposed) return
    const settings = deps.readSettings()
    const supported = environment.desktop && deps.backend.supported()
    const desired = supported && environment.connected && environment.voiceReady && settings.enabled
    if (!desired) {
      let stopped = false
      if (starting || active) {
        operation += 1
        starting = null
        stopActiveWake()
        stopped = true
      }
      if (supported && !environment.voiceReady && settings.enabled) {
        deps.saveSettings({ enabled: false })
        attemptedKey = null
        update({ phase: 'off', checking: false, error: undefined, retryKind: undefined })
        return
      }
      attemptedKey = null
      if (
        stopped ||
        snapshot.phase === 'listening' ||
        snapshot.phase === 'paused' ||
        snapshot.phase === 'monitoring'
      ) {
        update({ phase: 'off', checking: false })
      }
      return
    }
    if (active && matchesActive(settings, active)) return
    if (starting) {
      if (rawKey(settings) === starting.key) return
      operation += 1
      starting = null
      if (active) stopActiveWake()
    }
    if (active) {
      operation += 1
      stopActiveWake()
      if (wakeDictation) {
        const pending = wakeDictation
        wakeDictation = null
        pending.terminal = true
        const phase = pending.controller.getPhase()
        if (phase === 'starting' || phase === 'listening') {
          try {
            pending.controller.stop()
          } catch {
            // Keep stopping wake even if dictation is already gone.
          }
        }
      }
      update({ phase: 'off', checking: false })
    }
    if (dictationActive) return
    if (attemptedKey !== null && attemptedKey === rawKey(settings)) return
    void performStart(settings, {
      persistEnabledOnSuccess: false,
      keepEnabledOnFailure: true,
      retryKind: 'restart',
      notifyOnFailure: true,
    })
  }

  async function refresh(): Promise<void> {
    if (disposed || !deps.backend.supported()) return
    if (starting || active) return
    const target = deps.readSettings()
    const serial = ++checkSerial
    update({ checking: true })
    try {
      const capabilities = await deps.backend.check(target.backend)
      if (disposed || serial !== checkSerial) return
      const error = validateWakeCapabilities(capabilities, { checkVoiceInput: false })
      update({
        checking: false,
        capabilities,
        checkedBackend: target.backend,
        error,
        retryKind: error ? (target.enabled ? 'restart' : 'check') : undefined,
      })
    } catch (cause) {
      if (disposed || serial !== checkSerial) return
      const error = toWakeError(cause, target.backend)
      update({
        checking: false,
        error,
        retryKind: target.enabled ? 'restart' : 'check',
      })
    }
  }

  async function enable(): Promise<void> {
    if (disposed) return
    const settings = deps.readSettings()
    if (!environment.desktop || !deps.backend.supported()) {
      update({
        phase: 'off',
        checking: false,
        error: new WakeError('unsupported'),
        retryKind: 'enable',
      })
      return
    }
    if (!environment.voiceReady) {
      update({
        phase: 'off',
        checking: false,
        error: new WakeError(
          'service',
          'Voice input is not ready. Enable voice input above and try again.'
        ),
        retryKind: 'enable',
      })
      return
    }
    attemptedKey = null
    await performStart(settings, {
      persistEnabledOnSuccess: true,
      keepEnabledOnFailure: false,
      retryKind: 'enable',
      notifyOnFailure: false,
    })
  }

  function disable(): void {
    operation += 1
    checkSerial += 1
    starting = null
    stopActiveWake()
    attemptedKey = null
    update({ phase: 'off', checking: false, error: undefined, retryKind: undefined })
    deps.saveSettings({ enabled: false })
  }

  async function retry(): Promise<void> {
    if (disposed) return
    attemptedKey = null
    const settings = deps.readSettings()
    if (settings.enabled) {
      if (active && matchesActive(settings, active)) return
      await performStart(settings, {
        persistEnabledOnSuccess: false,
        keepEnabledOnFailure: true,
        retryKind: 'restart',
        notifyOnFailure: true,
      })
      return
    }
    if (snapshot.retryKind === 'enable') {
      await enable()
      return
    }
    await refresh()
  }

  async function changeConfig(patch: Partial<WakeSettings>, resetBackend: boolean): Promise<void> {
    if (disposed) return
    operation += 1
    checkSerial += 1
    starting = null
    stopActiveWake()
    if (wakeDictation) {
      const pending = wakeDictation
      wakeDictation = null
      pending.terminal = true
      const phase = pending.controller.getPhase()
      if (phase === 'starting' || phase === 'listening') {
        try {
          pending.controller.stop()
        } catch {
          // Keep changing settings even if dictation is already gone.
        }
      }
    }
    update({ phase: 'off', checking: false, error: undefined, retryKind: undefined })
    const previous = deps.readSettings()
    if (resetBackend) {
      deps.saveSettings({ ...patch, model: '', threshold: null })
      update({ capabilities: undefined, checkedBackend: undefined })
    } else {
      deps.saveSettings(patch)
    }
    if (previous.enabled) {
      attemptedKey = null
      if (dictationActive) return
      await performStart(deps.readSettings(), {
        persistEnabledOnSuccess: false,
        keepEnabledOnFailure: true,
        retryKind: 'restart',
        notifyOnFailure: true,
      })
      return
    }
    if (resetBackend) await refresh()
  }

  function attach(): () => void {
    disposed = false
    if (!dictationUnsubscribe) {
      dictationUnsubscribe = deps.subscribeDictationPhase(onDictationPhase)
    }
    return () => dispose()
  }

  function dispose(): void {
    disposed = true
    operation += 1
    checkSerial += 1
    starting = null
    const pending = wakeDictation
    wakeDictation = null
    stopActiveWake()
    dictationUnsubscribe?.()
    dictationUnsubscribe = undefined
    dictationActive = false
    dictationSession = 0
    activeSession = 0
    attemptedKey = null
    if (pending) {
      pending.terminal = true
      const phase = pending.controller.getPhase()
      if (phase === 'starting' || phase === 'listening') {
        try {
          pending.controller.stop()
        } catch {
          // Dispose must still release wake listening if dictation is gone.
        }
      }
    }
    update({ phase: 'off', checking: false })
  }

  return {
    subscribe: (listener) => {
      subscribers.add(listener)
      return () => {
        subscribers.delete(listener)
      }
    },
    getSnapshot: () => snapshot,
    attach,
    dispose,
    sync: (next) => {
      environment = { ...next }
      reconcile()
    },
    refresh,
    enable,
    disable,
    retry,
    changeBackend: async (backend) => {
      const id = backend.trim()
      if (!id || id === deps.readSettings().backend) return
      await changeConfig({ backend: id }, true)
    },
    changeModel: async (model) => {
      const id = model.trim()
      if (!id || id === deps.readSettings().model) return
      await changeConfig({ model: id }, false)
    },
    changeThreshold: async (threshold) => {
      if (!Number.isFinite(threshold)) return
      if (sameThreshold(threshold, deps.readSettings().threshold ?? Number.NaN)) return
      await changeConfig({ threshold }, false)
    },
  }
}

export const wakeController = createWakeController({
  backend: desktopWakeBackend(),
  readSettings: readWakeSettings,
  saveSettings: saveWakeSettings,
  subscribeDictationPhase,
  getActiveDictation: getActiveDictationController,
  notifyError: (error) => {
    toast.error('Wake word stopped', { description: error.message })
  },
})
