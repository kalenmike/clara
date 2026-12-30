/**
 * Interface size preference.
 *
 * The chosen step sets `data-ui-size` on the document element; the shared
 * theme turns that attribute into a root font-size percentage, so every rem
 * length in the shared kit and surfaces scales together. Radius, borders,
 * rings, and shadows stay in px.
 */

export const UI_SIZES = ['extra-small', 'small', 'default', 'large', 'extra-large'] as const

export type UiSize = (typeof UI_SIZES)[number]

export const DEFAULT_UI_SIZE: UiSize = 'default'

export const UI_SIZE_KEY = 'clara.uiSize'

export const UI_SIZE_LABELS: Record<UiSize, string> = {
  'extra-small': 'Extra small',
  small: 'Small',
  default: 'Default',
  large: 'Large',
  'extra-large': 'Extra large',
}

export const UI_SIZE_PERCENTAGES: Record<UiSize, string> = {
  'extra-small': '87.5%',
  small: '93.75%',
  default: '100%',
  large: '112.5%',
  'extra-large': '125%',
}

let cached: UiSize | null = null
const listeners = new Set<() => void>()

export function isUiSize(value: unknown): value is UiSize {
  return typeof value === 'string' && (UI_SIZES as readonly string[]).includes(value)
}

export function uiSizeIndex(size: UiSize): number {
  return UI_SIZES.indexOf(size)
}

/** Map a slider position to one of the five sizes, clamping both ends. */
export function uiSizeAt(index: number): UiSize {
  const position = Math.max(0, Math.min(UI_SIZES.length - 1, Math.round(index)))
  return UI_SIZES[position] ?? DEFAULT_UI_SIZE
}

export function readUiSize(): UiSize {
  if (cached !== null) return cached
  if (typeof window === 'undefined') return DEFAULT_UI_SIZE

  try {
    const value = window.localStorage.getItem(UI_SIZE_KEY)
    cached = isUiSize(value) ? value : DEFAULT_UI_SIZE
  } catch {
    cached = DEFAULT_UI_SIZE
  }

  return cached
}

/** Apply the chosen step to the document root. Safe outside the browser. */
export function applyUiSize(size: UiSize): void {
  if (typeof document === 'undefined') return
  document.documentElement.dataset.uiSize = size
}

/** Apply the stored choice; call once before the app renders. */
export function initUiSize(): void {
  applyUiSize(readUiSize())
}

export function saveUiSize(size: UiSize): void {
  cached = size
  applyUiSize(size)

  try {
    window.localStorage.setItem(UI_SIZE_KEY, size)
  } catch {
    // Storage can be unavailable in private browsing; keep the in-memory choice.
  }

  for (const listener of listeners) listener()
}

export function subscribeUiSize(listener: () => void): () => void {
  listeners.add(listener)

  const onStorage = (event: StorageEvent) => {
    if (event.key !== UI_SIZE_KEY) return
    cached = null
    applyUiSize(readUiSize())
    listener()
  }

  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage)

  return () => {
    listeners.delete(listener)
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage)
  }
}
