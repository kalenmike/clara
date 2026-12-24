import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraThreadNotes } from '@clara/api-contract'
import type { ThreadNotesSaveStatus } from '@/features/notes/use-thread-notes'

const state = vi.hoisted(() => ({
  notes: undefined as unknown,
}))

vi.mock('@/features/notes/use-thread-notes', () => ({
  useThreadNotes: () => state.notes,
}))

import { NotesPanel } from '@/components/layout/notes-panel'

type NotesState = {
  body: string
  revision: number
  dirty: boolean
  status: ThreadNotesSaveStatus
  conflict?: ClaraThreadNotes
  query: {
    data?: ClaraThreadNotes
    isPending: boolean
    isError: boolean
    refetch: () => Promise<unknown>
  }
  change: (body: string) => void
  flush: () => void
  retry: () => void
  reloadLatest: () => void
  keepMine: () => void
}

function notes(overrides: Partial<NotesState> = {}): NotesState {
  return {
    body: 'my note',
    revision: 1,
    dirty: false,
    status: 'saved',
    query: {
      data: { threadID: 'thread-1', body: 'my note', revision: 1, updatedAt: 1 },
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    },
    change: vi.fn(),
    flush: vi.fn(),
    retry: vi.fn(),
    reloadLatest: vi.fn(),
    keepMine: vi.fn(),
    ...overrides,
  }
}

describe('NotesPanel', () => {
  beforeEach(() => {
    state.notes = notes()
  })

  it('asks for a thread when none exists', () => {
    const html = renderToStaticMarkup(<NotesPanel threadID={undefined} />)
    expect(html).toContain('No thread yet')
    expect(html).not.toContain('<textarea')
  })

  it('renders the plain-text editor with the saved status', () => {
    const html = renderToStaticMarkup(<NotesPanel threadID="thread-1" />)
    expect(html).toContain('aria-label="Thread notes"')
    expect(html).toContain('text-base')
    expect(html).toContain('md:text-xs')
    expect(html).toContain('my note')
    expect(html).toContain('Saved')
  })

  it('shows loading and load-error states with retry', () => {
    state.notes = notes({ query: { isPending: true, isError: false, refetch: vi.fn() } })
    expect(renderToStaticMarkup(<NotesPanel threadID="thread-1" />)).toContain('Loading notes')

    state.notes = notes({ query: { isPending: false, isError: true, refetch: vi.fn() } })
    const html = renderToStaticMarkup(<NotesPanel threadID="thread-1" />)
    expect(html).toContain('load notes')
    expect(html).toContain('Retry')
  })

  it('shows a save error with retry and keeps the local text', () => {
    state.notes = notes({ status: 'error', body: 'unsaved text', dirty: true })
    const html = renderToStaticMarkup(<NotesPanel threadID="thread-1" />)
    expect(html).toContain('save</span>')
    expect(html).toContain('unsaved text')
    expect(html).toContain('Retry')
  })

  it('shows the conflict choices without replacing local text', () => {
    const latest: ClaraThreadNotes = {
      threadID: 'thread-1',
      body: 'from other device',
      revision: 2,
      updatedAt: 2,
    }
    state.notes = notes({ status: 'conflict', conflict: latest, body: 'mine', dirty: true })
    const html = renderToStaticMarkup(<NotesPanel threadID="thread-1" />)
    expect(html).toContain('This note changed on another device.')
    expect(html).toContain('Reload latest')
    expect(html).toContain('Keep mine')
    expect(html).toContain('mine')
    expect(html).not.toContain('from other device')
  })
})
