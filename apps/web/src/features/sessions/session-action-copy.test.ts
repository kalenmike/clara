import { describe, expect, it } from 'vitest'
import { sessionActionDialogCopy } from './session-action-copy'

const wording = { lowerSingular: 'brief', lowerPlural: 'briefs' }

describe('sessionActionDialogCopy', () => {
  it('describes snoozing one session', () => {
    expect(sessionActionDialogCopy('snooze', 1, wording)).toEqual({
      title: 'Snooze this brief?',
      description: 'This moves the brief to Snoozed until you reply or reopen it.',
      confirmLabel: 'Snooze brief',
      pendingLabel: 'Snoozing…',
      destructive: false,
    })
  })

  it('describes archiving several sessions with a custom noun', () => {
    const copy = sessionActionDialogCopy('archive', 3, {
      lowerSingular: 'task',
      lowerPlural: 'tasks',
    })

    expect(copy.title).toBe('Archive 3 tasks?')
    expect(copy.description).toContain('3 tasks')
    expect(copy.confirmLabel).toBe('Archive 3 tasks')
    expect(copy.destructive).toBe(false)
  })

  it('keeps delete destructive and singular-aware', () => {
    const single = sessionActionDialogCopy('delete', 1, wording)
    const many = sessionActionDialogCopy('delete', 2, wording)

    expect(single.title).toBe('Delete this brief?')
    expect(single.confirmLabel).toBe('Delete brief')
    expect(single.pendingLabel).toBe('Deleting…')
    expect(single.destructive).toBe(true)
    expect(many.title).toBe('Delete 2 briefs?')
    expect(many.confirmLabel).toBe('Delete 2 briefs')
  })
})
