import { isDesktop } from '@/lib/runtime'
import {
  WakeError,
  toWakeError,
  type WakeBackend,
  type WakeCapabilities,
  type WakeEvent,
  type WakeModel,
  type WakeThreshold,
} from './provider'

type Invoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>
type Unlisten = () => void | Promise<void>
type Listen = (
  event: string,
  handler: (event: { payload: unknown }) => void
) => Promise<Unlisten> | Unlisten

type TauriGlobal = {
  core?: { invoke?: Invoke }
  event?: { listen?: Listen }
}

function tauri(): TauriGlobal | undefined {
  if (!isDesktop || typeof window === 'undefined') return undefined
  return (window as unknown as { __TAURI__?: TauriGlobal }).__TAURI__
}

function invokeBridge(): Invoke | undefined {
  return tauri()?.core?.invoke
}

async function call<T>(
  command: string,
  args: Record<string, unknown>,
  backend: string
): Promise<T> {
  const invoke = invokeBridge()
  if (!invoke) throw new WakeError('unsupported')
  try {
    return await invoke<T>(command, args)
  } catch (cause) {
    throw toWakeError(cause, backend)
  }
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function normalizedThreshold(raw: unknown): WakeThreshold {
  const single = finiteNumber(raw)
  if (single !== undefined && single >= 0 && single <= 1) {
    return { min: 0, max: 1, default: single }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new WakeError('unknown', 'The wake service returned an invalid threshold.')
  }
  const record = raw as Record<string, unknown>
  const min = finiteNumber(record.min)
  const max = finiteNumber(record.max)
  const fallback = finiteNumber(record.default)
  if (
    min === undefined ||
    max === undefined ||
    fallback === undefined ||
    min > max ||
    fallback < min ||
    fallback > max
  ) {
    throw new WakeError('unknown', 'The wake service returned an invalid threshold.')
  }
  return { min, max, default: fallback }
}

function normalizedModels(raw: unknown): WakeModel[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const models: WakeModel[] = []
  for (const item of raw) {
    let id = ''
    let name = ''
    if (typeof item === 'string') {
      id = item.trim()
    } else if (item && typeof item === 'object') {
      const record = item as Record<string, unknown>
      id = typeof record.id === 'string' ? record.id.trim() : ''
      name = typeof record.name === 'string' ? record.name.trim() : ''
    }
    if (!id || seen.has(id)) continue
    seen.add(id)
    models.push({ id, name: name || id })
  }
  return models
}

export function parseWakeCapabilities(raw: unknown, fallbackBackend = 'blab'): WakeCapabilities {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new WakeError('unknown', 'The wake service returned an invalid response.')
  }
  const record = raw as Record<string, unknown>
  const backend =
    typeof record.backend === 'string' && record.backend.trim()
      ? record.backend.trim()
      : fallbackBackend
  const defaultModel =
    typeof record.default === 'string' && record.default.trim() ? record.default.trim() : null
  const reason =
    typeof record.reason === 'string' && record.reason.trim() ? record.reason.trim() : undefined
  return {
    backend,
    reachable: record.reachable === true,
    available: record.available === true,
    requiredModel: record.requiredModel === true,
    voiceInputReady: record.voiceInputReady === true,
    models: normalizedModels(record.models),
    default: defaultModel,
    threshold: normalizedThreshold(record.threshold),
    ...(reason ? { reason } : {}),
  }
}

export function parseWakeEvent(raw: unknown): WakeEvent | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const record = raw as Record<string, unknown>
  switch (record.type) {
    case 'listening':
      return { type: 'listening' }
    case 'paused':
      return { type: 'paused' }
    case 'resumed':
      return { type: 'resumed' }
    case 'monitoring': {
      const model = typeof record.model === 'string' ? record.model.trim() : ''
      const silenceMs = finiteNumber(record.silenceMs)
      if (!model || silenceMs === undefined || silenceMs < 0) return undefined
      return { type: 'monitoring', model, silenceMs }
    }
    case 'speech':
      return { type: 'speech' }
    case 'silence': {
      const reason = record.reason
      if (reason !== 'silence' && reason !== 'no-speech' && reason !== 'max') return undefined
      const rawDuration = record.durationMs
      let durationMs: number | undefined
      if (rawDuration !== undefined && rawDuration !== null) {
        durationMs = finiteNumber(rawDuration)
        if (durationMs === undefined || durationMs < 0) return undefined
      }
      return { type: 'silence', reason, ...(durationMs !== undefined ? { durationMs } : {}) }
    }
    case 'wake': {
      const model = typeof record.model === 'string' ? record.model.trim() : ''
      if (!model) return undefined
      return {
        type: 'wake',
        model,
        score: finiteNumber(record.score) ?? 0,
        timestamp: finiteNumber(record.timestamp) ?? 0,
      }
    }
    case 'error': {
      const code =
        typeof record.code === 'string' && record.code.trim() ? record.code.trim() : 'unknown'
      const message =
        typeof record.message === 'string' && record.message.trim()
          ? record.message.trim()
          : 'Blab reported an error.'
      return { type: 'error', code, message }
    }
    default:
      return undefined
  }
}

export function desktopWakeBackend(): WakeBackend {
  return {
    supported: () => invokeBridge() !== undefined,
    check: async (backend) => {
      const raw = await call<unknown>('wake_check', { backend }, backend)
      return parseWakeCapabilities(raw, backend)
    },
    start: (backend, model, threshold) =>
      call<void>(
        'wake_start',
        {
          backend,
          model,
          ...(threshold !== undefined ? { threshold } : {}),
        },
        backend
      ),
    monitor: (backend, silenceMs) =>
      call<void>(
        'wake_monitor',
        {
          backend,
          ...(silenceMs !== undefined ? { silenceMs } : {}),
        },
        backend
      ),
    pause: (backend) => call<void>('wake_pause', { backend }, backend),
    resume: (backend) => call<void>('wake_resume', { backend }, backend),
    stop: (backend) => call<void>('wake_stop', { backend }, backend),
    listen: (handler) => {
      const listen = tauri()?.event?.listen
      if (!listen) return Promise.reject(new WakeError('unsupported'))
      try {
        const pending = listen('wake-event', (event) => {
          const payload =
            event && typeof event === 'object' && 'payload' in event ? event.payload : event
          const parsed = parseWakeEvent(payload)
          if (parsed) handler(parsed)
        })
        return Promise.resolve(pending).then((unlisten) => () => {
          try {
            void Promise.resolve(unlisten()).catch(() => {})
          } catch {
            // The listener is already gone.
          }
        })
      } catch (cause) {
        return Promise.reject(toWakeError(cause))
      }
    },
  }
}
