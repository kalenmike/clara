import { isDesktop } from '@/lib/runtime'

export type DesktopThemeFile = {
  fileName: string
  content: string
}

type Invoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>

function desktopInvoke(): Invoke | undefined {
  if (!isDesktop || typeof window === 'undefined') return undefined
  const tauri = (window as unknown as { __TAURI__?: { core?: { invoke?: Invoke } } }).__TAURI__
  return tauri?.core?.invoke
}

/** List the validated-JSON candidates in this device's Clara themes folder. */
export async function listDesktopThemeFiles(): Promise<DesktopThemeFile[]> {
  const invoke = desktopInvoke()
  if (!invoke) return []
  const files = await invoke<unknown>('theme_file_list')
  if (!Array.isArray(files)) return []
  const result: DesktopThemeFile[] = []
  for (const entry of files) {
    if (!isRecord(entry)) continue
    if (typeof entry.fileName !== 'string' || typeof entry.content !== 'string') continue
    result.push({ fileName: entry.fileName, content: entry.content })
  }
  return result
}

/** Write one theme document into this device's config folder. */
export async function writeDesktopThemeFile(fileName: string, content: string): Promise<string> {
  const invoke = desktopInvoke()
  if (!invoke) throw new Error('Desktop theme storage is unavailable.')
  const saved = await invoke<unknown>('theme_file_write', { fileName, content })
  if (typeof saved !== 'string' || saved.length === 0) {
    throw new Error('Clara could not save the theme file.')
  }
  return saved
}

/** Remove one theme file from this device's config folder. */
export async function deleteDesktopThemeFile(fileName: string): Promise<void> {
  const invoke = desktopInvoke()
  if (!invoke) throw new Error('Desktop theme storage is unavailable.')
  await invoke<void>('theme_file_delete', { fileName })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
