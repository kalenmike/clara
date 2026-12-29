import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraThread } from '@clara/api-contract'
import { ThreadActionsBar } from '@/components/layout/thread-actions-bar'

const state = vi.hoisted(() => ({ archived: false, archiving: false, snoozed: false }))

vi.mock('@/features/threads/use-threads', () => ({
  useDeleteThread: () => ({ mutateAsync: vi.fn() }),
}))

vi.mock('@/features/threads/use-toggle-thread-archive', () => ({
  useToggleThreadArchive: () => ({
    archived: state.archived,
    archiving: state.archiving,
    pending: false,
    toggle: vi.fn(),
  }),
}))

vi.mock('@/features/threads/use-toggle-thread-snooze', () => ({
  useToggleThreadSnooze: () => ({ snoozed: state.snoozed, pending: false, toggle: vi.fn() }),
}))

vi.mock('@/components/threads/delete-thread-dialog', () => ({
  DeleteThreadDialog: () => null,
}))

function labels({
  forkPending = false,
  draft = false,
  working = false,
}: { forkPending?: boolean; draft?: boolean; working?: boolean } = {}) {
  const html = renderToStaticMarkup(
    <ThreadActionsBar
      thread={{ id: 'thread-1' } as ClaraThread}
      draft={draft}
      working={working}
      onFork={vi.fn()}
      forkPending={forkPending}
      onDeleted={vi.fn()}
    />
  )
  return [...html.matchAll(/<button([^>]*)>(.*?)<\/button>/g)].map(([, attributes, content]) => ({
    label: content?.replace(/<[^>]*>/g, ''),
    disabled: / disabled=""/.test(attributes ?? ''),
  }))
}

describe('ThreadActionsBar', () => {
  beforeEach(() => {
    state.archived = false
    state.archiving = false
    state.snoozed = false
  })

  it('offers Fork, Snooze, and Delete, with Archive last, on an open thread', () => {
    expect(labels().map(({ label }) => label)).toEqual([
      'Fork',
      'Snooze',
      'Delete thread',
      'Archive',
    ])
  })

  it('offers Unsnooze on a snoozed thread', () => {
    state.snoozed = true

    expect(labels().map(({ label }) => label)).toContain('Unsnooze')
  })

  it('replaces Snooze and Archive with Reopen on an archived thread', () => {
    state.archived = true

    expect(labels().map(({ label }) => label)).toEqual(['Fork', 'Delete thread', 'Reopen'])
  })

  it('hides Snooze while the thread is working', () => {
    expect(labels({ working: true }).map(({ label }) => label)).toEqual([
      'Fork',
      'Delete thread',
      'Archive',
    ])
  })

  it('offers only Delete on an empty draft', () => {
    expect(labels({ draft: true }).map(({ label }) => label)).toEqual(['Delete thread'])
  })

  it('holds Fork and Archive while their requests are pending', () => {
    state.archiving = true

    expect(
      labels({ forkPending: true })
        .filter(({ disabled }) => disabled)
        .map(({ label }) => label)
    ).toEqual(['Fork', 'Archive'])
  })
})
