/**
 * Decide whether a thread view report should be sent. Landing on a thread
 * counts as viewing as soon as the page is visible, even before the window has
 * reported focus; a later unread turn needs an actually focused window.
 */
export function evaluateThreadView(input: {
  token: string
  consumedToken: string | undefined
  unread: boolean
  visible: boolean
  focused: boolean
}): { report: boolean; consumedToken: string | undefined } {
  const landing = input.consumedToken !== input.token
  if (!input.unread) {
    // Landing on a read thread still consumes the landing, so a turn that
    // settles later in an unfocused window stays unread until focus.
    return {
      report: false,
      consumedToken: landing ? input.token : input.consumedToken,
    }
  }

  const report = input.visible && (landing || input.focused)
  return {
    report,
    consumedToken: report && landing ? input.token : input.consumedToken,
  }
}

/** The view payload carries the settled idle watermark only when one exists. */
export function threadViewRequest(idle: number | undefined): { idle?: number } {
  return idle !== undefined ? { idle } : {}
}
