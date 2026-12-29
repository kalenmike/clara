import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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

function render(threadID: string | undefined = 'thread-1') {
  return renderToStaticMarkup(<NotesPanel threadID={threadID} onAddToMessage={vi.fn()} />)
}

afterEach(() => vi.unstubAllGlobals())

describe('NotesPanel', () => {
  beforeEach(() => {
    state.notes = notes()
  })

  it('asks for a thread when none exists', () => {
    const html = renderToStaticMarkup(<NotesPanel threadID={undefined} onAddToMessage={vi.fn()} />)
    expect(html).toContain('No thread yet')
    expect(html).not.toContain('<textarea')
  })

  it('renders the plain-text editor with the saved status', () => {
    const html = render()
    expect(html).toContain('aria-label="Thread notes"')
    expect(html).toContain('rows="5"')
    expect(html).toContain('text-base')
    expect(html).toContain('md:text-xs')
    expect(html).not.toContain('min-h-40')
    expect(html).toContain('shrink')
    expect(html).toContain('overflow-y-auto')
    expect(html).toContain('my note')
    expect(html).toContain('Saved')
  })

  it('shows loading and load-error states with retry', () => {
    state.notes = notes({ query: { isPending: true, isError: false, refetch: vi.fn() } })
    expect(render()).toContain('Loading notes')

    state.notes = notes({ query: { isPending: false, isError: true, refetch: vi.fn() } })
    const html = render()
    expect(html).toContain('load notes')
    expect(html).toContain('Retry')
  })

  it('shows a save error with retry and keeps the local text', () => {
    state.notes = notes({ status: 'error', body: 'unsaved text', dirty: true })
    const html = render()
    expect(html).toContain('Not saved')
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
    const html = render()
    expect(html).toContain('This note changed on another device')
    expect(html).toContain('Use the other version')
    expect(html).toContain('Keep mine')
    expect(html).toMatch(/<textarea[^>]*>mine</)
    expect(html).toContain('from other device')
  })

  it('says when the other version is empty', () => {
    const latest: ClaraThreadNotes = { threadID: 'thread-1', body: '', revision: 2, updatedAt: 2 }
    state.notes = notes({ status: 'conflict', conflict: latest, body: 'mine', dirty: true })
    expect(render()).toContain('The other version is empty.')
  })

  it('offers copy and add to message only when there is text', () => {
    expect(render()).toContain('Copy note')
    expect(render()).toContain('Add note to message')

    state.notes = notes({ body: '' })
    const html = render()
    expect(html).not.toContain('Copy note')
    expect(html).not.toContain('Add note to message')
  })

  it('keeps the privacy hint outside the editor, only while the note is empty', () => {
    expect(render()).not.toContain('sent to the agent')
    expect(render()).not.toContain('aria-describedby')

    state.notes = notes({ body: '' })
    const html = render()
    expect(html).toContain('placeholder="Add a note…"')
    const hintID = /<textarea[^>]*aria-describedby="([^"]+)"/.exec(html)?.[1]
    expect(hintID).toBeTruthy()
    expect(html).toMatch(new RegExp(`<p id="${hintID}"[^>]*>Only for you[^<]*sent to the agent`))
  })

  it('folds to its header and still shows a save that needs attention', () => {
    vi.stubGlobal('window', {
      localStorage: { getItem: () => JSON.stringify({ notes: false }) },
    })
    state.notes = notes({ status: 'error', dirty: true })
    const html = render()

    expect(html).toContain('aria-expanded="false"')
    expect(html).not.toContain('<textarea')
    expect(html).not.toContain('Copy note')
    expect(html).toContain('Not saved')
  })
})
