/** Controls that keep their own tap behavior inside a message body. */
const TAP_EXCLUSIONS =
  'a, button, input, textarea, select, option, summary, label, [contenteditable="true"], [role="button"], [role="link"], [role="checkbox"], [role="radio"], [role="switch"], [role="tab"], [role="menuitem"]'

/**
 * Whether a tap inside message content can open the actions menu. Links,
 * buttons, form controls, and an active text selection keep their own behavior.
 */
export function canOpenMessageActions(
  target: { closest(selector: string): unknown } | null,
  selection: { isCollapsed: boolean } | null
): boolean {
  if (!target) return false
  if (target.closest(TAP_EXCLUSIONS)) return false
  if (selection && !selection.isCollapsed) return false
  return true
}
