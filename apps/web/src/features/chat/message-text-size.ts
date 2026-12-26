export const MESSAGE_TEXT_SIZES = [
  'extra-small',
  'small',
  'default',
  'large',
  'extra-large',
] as const

export type MessageTextSize = (typeof MESSAGE_TEXT_SIZES)[number]

const DEFAULT_MESSAGE_TEXT_SIZE: MessageTextSize = 'default'

export const MESSAGE_TEXT_SIZE_LABELS: Record<MessageTextSize, string> = {
  'extra-small': 'Extra small',
  small: 'Small',
  default: 'Default',
  large: 'Large',
  'extra-large': 'Extra large',
}

const MESSAGE_TEXT_SIZE_KEY = 'clara.messageTextSize'

let cached: MessageTextSize | null = null
const listeners = new Set<() => void>()

function isMessageTextSize(value: unknown): value is MessageTextSize {
  return typeof value === 'string' && (MESSAGE_TEXT_SIZES as readonly string[]).includes(value)
}

export function messageTextSizeIndex(size: MessageTextSize): number {
  return MESSAGE_TEXT_SIZES.indexOf(size)
}

/** Map a slider position to one of the five sizes, clamping both ends. */
export function messageTextSizeAt(index: number): MessageTextSize {
  const position = Math.max(0, Math.min(MESSAGE_TEXT_SIZES.length - 1, Math.round(index)))
  return MESSAGE_TEXT_SIZES[position] ?? DEFAULT_MESSAGE_TEXT_SIZE
}

export function readMessageTextSize(): MessageTextSize {
  if (cached !== null) return cached
  if (typeof window === 'undefined') return DEFAULT_MESSAGE_TEXT_SIZE

  try {
    const value = window.localStorage.getItem(MESSAGE_TEXT_SIZE_KEY)
    cached = isMessageTextSize(value) ? value : DEFAULT_MESSAGE_TEXT_SIZE
  } catch {
    cached = DEFAULT_MESSAGE_TEXT_SIZE
  }

  return cached
}

export function saveMessageTextSize(size: MessageTextSize): void {
  cached = size

  try {
    window.localStorage.setItem(MESSAGE_TEXT_SIZE_KEY, size)
  } catch {
    // Storage can be unavailable in private browsing; keep the in-memory choice.
  }

  for (const listener of listeners) listener()
}

export function subscribeMessageTextSize(listener: () => void): () => void {
  listeners.add(listener)

  const onStorage = (event: StorageEvent) => {
    if (event.key !== MESSAGE_TEXT_SIZE_KEY) return
    cached = null
    listener()
  }
  window.addEventListener('storage', onStorage)

  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}
