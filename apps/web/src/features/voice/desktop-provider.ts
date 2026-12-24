import { isDesktop } from '@/lib/runtime'
import {
  VoiceError,
  type VoiceErrorCode,
  type VoiceMicrophones,
  type VoiceProvider,
  type VoiceProviderInfo,
  type VoiceSession,
  type VoiceStartOptions,
} from './provider'

type Invoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>

function bridge(): Invoke | undefined {
  if (!isDesktop || typeof window === 'undefined') return undefined
  return (window as unknown as { __TAURI__?: { core?: { invoke?: Invoke } } }).__TAURI__?.core
    ?.invoke
}

const CODES: Record<string, VoiceErrorCode> = {
  'not-installed': 'unsupported',
  'not-running': 'service',
  'not-ready': 'service',
  busy: 'service',
}

/** The shell rejects with a code and a message that names the app. */
function desktopError(cause: unknown): VoiceError {
  if (cause instanceof VoiceError) return cause
  if (cause && typeof cause === 'object') {
    const { code, message } = cause as Record<string, unknown>
    if (typeof message === 'string' && message) {
      return new VoiceError(CODES[String(code)] ?? 'unknown', message)
    }
  }
  return new VoiceError('unknown')
}

async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const invoke = bridge()
  if (!invoke) throw new VoiceError('unsupported')
  try {
    return await invoke<T>(command, args)
  } catch (cause) {
    throw desktopError(cause)
  }
}

/** The dictation apps this build of the shell supports on this system. */
export async function desktopVoiceApps(): Promise<VoiceProviderInfo[]> {
  return call<VoiceProviderInfo[]>('dictation_apps')
}

function start(app: string, options: VoiceStartOptions): VoiceSession {
  let ended = false
  let stopping = false

  const finish = (text: string, error?: VoiceError) => {
    if (ended) return
    ended = true
    options.onDone({ text, ...(error ? { error } : {}) })
  }

  // Later commands wait for this one, so a quick release cannot overtake it
  // and leave the app recording.
  const started = call<void>('dictation_start', { app }).then(
    () => {
      if (!ended && !stopping) options.onListening()
      return true
    },
    (cause: unknown) => {
      finish('', desktopError(cause))
      return false
    }
  )

  return {
    stop: () => {
      if (ended || stopping) return
      stopping = true
      void started.then(async (recording) => {
        if (!recording || ended) return
        try {
          finish(await call<string>('dictation_stop', { app }))
        } catch (cause) {
          finish('', desktopError(cause))
        }
      })
    },
    cancel: () => {
      if (!ended) {
        ended = true
        void started
          .then((recording) => (recording ? call<void>('dictation_cancel') : undefined))
          .catch(() => {})
      }
      // The app hands over its words only after a stop.
      return ''
    },
  }
}

const providers = new Map<string, VoiceProvider>()

/** Drive an installed dictation app through the desktop shell. */
export function desktopProvider(app: string): VoiceProvider {
  const existing = providers.get(app)
  if (existing) return existing
  const provider: VoiceProvider = {
    id: app,
    supported: () => bridge() !== undefined,
    check: async () => {
      await call<void>('dictation_check', { app })
      return { microphoneChoice: true }
    },
    microphones: async (): Promise<VoiceMicrophones> => {
      const { selected, names } = await call<{ selected: string | null; names: string[] }>(
        'dictation_microphones',
        { app }
      )
      return {
        items: names.map((name) => ({ id: name, label: name })),
        selected: selected ? { id: selected, label: selected } : null,
      }
    },
    selectMicrophone: (microphone) =>
      call<void>('dictation_set_microphone', { app, name: microphone?.id ?? null }),
    start: (options) => start(app, options),
  }
  providers.set(app, provider)
  return provider
}
