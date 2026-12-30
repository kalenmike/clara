/**
 * The send menu holds the actions that are not the primary Send. They are
 * choices about what the prompt does: a ready plan can start work, a first
 * message can be saved as a draft, and a busy run can queue a follow-up.
 * Thread management (archive, delete, reopen) lives in the thread actions bar.
 */
export type ComposerAction = 'start-plan' | 'save-draft' | 'queue'

export function composerActions(input: {
  ready: boolean
  hasThread: boolean
  busy: boolean
  hasText: boolean
  canSaveDraft: boolean
  planReady: boolean
  formWaiting: boolean
}): ComposerAction[] {
  if (!input.ready || !input.hasThread) return []
  const actions: ComposerAction[] = []

  if (input.planReady && !input.formWaiting) actions.push('start-plan')

  if (input.busy) {
    if (input.hasText) actions.push('queue')
    return actions
  }

  if (input.canSaveDraft && input.hasText) actions.unshift('save-draft')

  return actions
}
