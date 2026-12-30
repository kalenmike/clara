/**
 * True for elements where the browser owns editing keys such as cut, copy, and
 * paste. Global shortcuts stay out of these so text editing keeps working.
 */
export function isTextEntryTarget(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null
  if (!element) return false
  if (element.isContentEditable) return true
  const tag = element.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
}

type SpaceShortcutEvent = Pick<
  KeyboardEvent,
  'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'code'
>

/**
 * Map Alt+1 through Alt+5 to a zero-based sidebar slot. The physical digit code
 * keeps Option+1 working where the platform reports the character as `¡`.
 */
export function spaceShortcutIndex(event: SpaceShortcutEvent): number | null {
  if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return null
  const match = /^Digit([1-5])$/.exec(event.code)
  return match ? Number(match[1]) - 1 : null
}

/** Display label for a Ctrl/Command shortcut on this platform, such as `⌘F`. */
export function primaryShortcutLabel(key: string): string {
  const apple = typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.platform)
  return apple ? `⌘${key}` : `Ctrl+${key}`
}

/** Display label for a Ctrl/Command plus Shift shortcut, such as `⌘⇧X`. */
export function primaryShiftShortcutLabel(key: string): string {
  const apple = typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.platform)
  return apple ? `⌘⇧${key}` : `Ctrl+Shift+${key}`
}
