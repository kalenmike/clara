import type { ClaraThreadNotes } from '@clara/api-contract'
import { ClaraApiError } from '@clara/sdk'
import { describe, expect, it } from 'vitest'
import {
  EMPTY_THREAD_NOTES_EDITOR,
  applyThreadNotes,
  editorFromNote,
  keepThreadNotes,
  noteFromConflictError,
  reloadThreadNotes,
  threadNotesDirty,
} from './thread-notes'

function note(body: string, revision: number, threadID = 'thread-1'): ClaraThreadNotes {
  return { threadID, body, revision, updatedAt: 100 }
}

describe('thread notes editor state', () => {
  it('applies a fetched note to a clean editor', () => {
    const loaded = applyThreadNotes(EMPTY_THREAD_NOTES_EDITOR, note('from hub', 2))
    expect(loaded).toEqual({ body: 'from hub', persistedBody: 'from hub', revision: 2 })
    expect(threadNotesDirty(loaded)).toBe(false)
  })

  it('keeps unsaved local text and its base revision when a fetch arrives', () => {
    const dirty = { ...editorFromNote(note('saved', 1)), body: 'local edit' }
    expect(threadNotesDirty(dirty)).toBe(true)
    expect(applyThreadNotes(dirty, note('other device', 2))).toBe(dirty)
  })

  it('reloads the latest note or rebases local edits on its revision', () => {
    const local = { ...editorFromNote(note('saved', 1)), body: 'local edit' }
    const latest = note('other device', 2)

    expect(reloadThreadNotes(local, latest)).toEqual({
      body: 'other device',
      persistedBody: 'other device',
      revision: 2,
    })
    expect(keepThreadNotes(local, latest)).toEqual({
      body: 'local edit',
      persistedBody: 'other device',
      revision: 2,
    })
  })
})

describe('noteFromConflictError', () => {
  it('reads a valid note from a 409 conflict response', () => {
    const latest = note('other device', 2)
    const cause = new ClaraApiError(409, 'thread_notes_conflict', 'changed', latest)
    expect(noteFromConflictError(cause)).toEqual(latest)
  })

  it('ignores other errors and malformed details', () => {
    expect(
      noteFromConflictError(
        new ClaraApiError(500, 'thread_notes_conflict', 'changed', note('a', 1))
      )
    ).toBeUndefined()
    expect(
      noteFromConflictError(new ClaraApiError(409, 'other_conflict', 'changed', note('a', 1)))
    ).toBeUndefined()
    expect(
      noteFromConflictError(new ClaraApiError(409, 'thread_notes_conflict', 'changed', {}))
    ).toBeUndefined()
    expect(noteFromConflictError(new Error('changed'))).toBeUndefined()
  })
})
