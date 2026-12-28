import { isDesktop } from '@/lib/runtime'

type SaveBytes = Uint8Array<ArrayBuffer>

/**
 * A destination chosen while the click still counts as a user gesture. The
 * file is not written until its bytes arrive.
 */
type Destination = {
  write: (bytes: SaveBytes) => Promise<void>
  cancel?: () => Promise<void>
}

type PickResult = Destination | 'cancelled' | 'unsupported'

type SaveDependencies = {
  saveBlob: (bytes: SaveBytes, name: string) => void
  pick?: (name: string) => Promise<PickResult> | undefined
}

export type ArtifactSaveResult =
  { status: 'saved' } | { status: 'cancelled' } | { status: 'ready'; save: () => void }

/**
 * Save an artifact on the device running Clara. Bytes already in hand are
 * saved immediately; otherwise the destination is chosen first so the save
 * does not depend on a gesture surviving a network transfer.
 */
export async function saveArtifact(
  input: {
    name: string
    held?: SaveBytes
    load: () => Promise<SaveBytes>
  },
  dependencies: SaveDependencies = browserDependencies()
): Promise<ArtifactSaveResult> {
  if (input.held) {
    dependencies.saveBlob(input.held, input.name)
    return { status: 'saved' }
  }

  const picking = dependencies.pick?.(input.name)
  if (picking) {
    const picked = await picking
    if (picked === 'cancelled') return { status: 'cancelled' }
    if (picked !== 'unsupported') {
      let bytes
      try {
        bytes = await input.load()
      } catch (cause) {
        if (picked.cancel) await picked.cancel().catch(() => {})
        throw cause
      }
      await picked.write(bytes)
      return { status: 'saved' }
    }
  }

  const bytes = await input.load()
  return {
    status: 'ready',
    save: () => dependencies.saveBlob(bytes, input.name),
  }
}

/** A neutral type, so a page an agent wrote can never open in Clara's origin. */
function saveBlob(bytes: SaveBytes, name: string): void {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.rel = 'noopener'
  link.style.display = 'none'
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

function browserDependencies(): SaveDependencies {
  return {
    saveBlob,
    pick(name) {
      const invoke = desktopInvoke()
      if (invoke) return pickDesktop(invoke, name)
      const picker = browserPicker()
      return picker ? pickBrowser(picker, name) : undefined
    },
  }
}

type TauriInvoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>

function desktopInvoke(): TauriInvoke | undefined {
  if (!isDesktop || typeof window === 'undefined') return undefined
  const tauri = (window as unknown as { __TAURI__?: { core?: { invoke?: TauriInvoke } } }).__TAURI__
  return tauri?.core?.invoke?.bind(tauri.core)
}

async function pickDesktop(invoke: TauriInvoke, name: string): Promise<PickResult> {
  let token
  try {
    token = await invoke<string | null>('artifact_save_pick', { name })
  } catch {
    return 'unsupported'
  }
  if (token === null) return 'cancelled'
  if (typeof token !== 'string') return 'unsupported'

  return {
    write: (bytes) => invoke<void>('artifact_save_write', { token, data: encodeBase64(bytes) }),
    cancel: async () => {
      await invoke<void>('artifact_save_cancel', { token })
    },
  }
}

type Writable = {
  write: (data: Blob) => Promise<void>
  close: () => Promise<void>
  abort?: () => Promise<void>
}

type FileHandle = {
  createWritable: () => Promise<Writable>
}

type FilePicker = (options: { suggestedName: string }) => Promise<FileHandle>

function browserPicker(): FilePicker | undefined {
  if (typeof window === 'undefined') return undefined
  const picker = (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker
  return typeof picker === 'function' ? (picker.bind(window) as FilePicker) : undefined
}

async function pickBrowser(picker: FilePicker, name: string): Promise<PickResult> {
  let handle
  try {
    handle = await picker({ suggestedName: name })
  } catch (cause) {
    return isAbort(cause) ? 'cancelled' : 'unsupported'
  }

  return {
    write: async (bytes) => {
      const writable = await handle.createWritable()
      try {
        await writable.write(new Blob([bytes], { type: 'application/octet-stream' }))
        await writable.close()
      } catch (cause) {
        try {
          await writable.abort?.()
        } catch {
          // The write error is the one worth reporting.
        }
        throw cause
      }
    },
  }
}

function isAbort(cause: unknown): boolean {
  return (
    typeof cause === 'object' &&
    cause !== null &&
    'name' in cause &&
    (cause as { name?: unknown }).name === 'AbortError'
  )
}

function encodeBase64(bytes: SaveBytes): string {
  let binary = ''
  const chunk = 0x8000
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk))
  }
  return btoa(binary)
}
