import { describe, expect, it } from 'vitest'
import { threadActionDialogCopy } from './thread-action-copy'

describe('threadActionDialogCopy', () => {
  it('describes snoozing one thread', () => {
    expect(threadActionDialogCopy('snooze', 1)).toEqual({
      title: 'Snooze this thread?',
      description:
        'This moves the thread to Snoozed until the snooze time ends, or you reply or reopen it.',
      confirmLabel: 'Snooze thread',
      pendingLabel: 'Snoozing…',
      destructive: false,
    })
  })

  it('describes archiving several threads', () => {
    const copy = threadActionDialogCopy('archive', 3)

    expect(copy.title).toBe('Archive 3 threads?')
    expect(copy.description).toContain('3 threads')
    expect(copy.confirmLabel).toBe('Archive 3 threads')
    expect(copy.destructive).toBe(false)
  })

  it('keeps delete destructive and singular-aware', () => {
    const single = threadActionDialogCopy('delete', 1)
    const many = threadActionDialogCopy('delete', 2)

    expect(single.title).toBe('Delete this thread?')
    expect(single.confirmLabel).toBe('Delete thread')
    expect(single.pendingLabel).toBe('Deleting…')
    expect(single.destructive).toBe(true)
    expect(many.title).toBe('Delete 2 threads?')
    expect(many.confirmLabel).toBe('Delete 2 threads')
  })
})
