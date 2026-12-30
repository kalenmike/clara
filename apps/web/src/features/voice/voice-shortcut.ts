import { isTextEntryTarget } from '@/lib/keyboard'

export const VOICE_SHORTCUT_YIELD_SELECTOR = [
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[data-slot="dialog-content"]',
  '[data-slot="alert-dialog-content"]',
  '[data-slot="sheet-content"]',
  '[data-slot="dropdown-menu-content"]',
  '[data-slot="context-menu-content"]',
  '[data-slot="select-content"]',
  '[data-slot="popover-content"]',
  '[data-slot="hover-card-content"]',
].join(', ')

export type VoiceShortcutKeyEvent = Pick<
  KeyboardEvent,
  'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'defaultPrevented' | 'isComposing'
>

/** Ctrl+Shift+Space, or Command+Shift+Space on a Mac. */
export function isVoiceShortcut(event: VoiceShortcutKeyEvent): boolean {
  if (event.defaultPrevented || event.isComposing || event.altKey) return false
  if (!event.shiftKey || (!event.ctrlKey && !event.metaKey)) return false
  return event.code === 'Space'
}

/**
 * The thread's composer accepts the shortcut from its own field and from
 * ordinary thread content, but not from another editor, the terminal, or a
 * field where the browser owns the key.
 */
export function canUseVoiceShortcut(
  target: EventTarget | null,
  editable: HTMLElement | null
): boolean {
  if (editable && (target === editable || editable.contains(target as Node | null))) return true
  return !isTextEntryTarget(target)
}

export function voiceShortcutLabel(): string {
  const apple = typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.platform)
  return apple ? '⌘⇧Space' : 'Ctrl+Shift+Space'
}
