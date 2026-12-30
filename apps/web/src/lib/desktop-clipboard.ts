type Invoke = <T>(command: string) => Promise<T>

function desktopInvoke(): Invoke | undefined {
  const tauri = (window as unknown as { __TAURI__?: { core?: { invoke?: Invoke } } }).__TAURI__
  return tauri?.core?.invoke
}

/**
 * Ask the desktop shell for an image on the native clipboard. Some Linux
 * webviews deliver an empty paste payload for in-memory images; returning a
 * File lets the composer use its ordinary attachment path.
 */
export async function desktopClipboardImage(): Promise<File | null> {
  const invoke = desktopInvoke()
  if (!invoke) return null
  try {
    return fileFromDataUrl(await invoke<unknown>('clipboard_image'))
  } catch {
    return null
  }
}

function fileFromDataUrl(value: unknown): File | null {
  if (typeof value !== 'string') return null
  const match = /^data:(image\/[a-z0-9.+-]+);base64,([a-z0-9+/=]+)$/i.exec(value)
  if (!match) return null
  let binary: string
  try {
    binary = atob(match[2] ?? '')
  } catch {
    return null
  }
  if (binary.length === 0) return null
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
  return new File([bytes], '', { type: match[1] })
}
