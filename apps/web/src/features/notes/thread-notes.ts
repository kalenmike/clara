import type { ClaraThreadNotes } from '@clara/api-contract'
import { ClaraApiError } from '@clara/sdk'

/** The local text and the hub revision it is based on. */
export type ThreadNotesEditor = {
  body: string
  persistedBody: string
  revision: number
}

export const EMPTY_THREAD_NOTES_EDITOR: ThreadNotesEditor = {
  body: '',
  persistedBody: '',
  revision: 0,
}

export function threadNotesDirty(editor: ThreadNotesEditor): boolean {
  return editor.body !== editor.persistedBody
}

export function editorFromNote(note: ClaraThreadNotes): ThreadNotesEditor {
  return { body: note.body, persistedBody: note.body, revision: note.revision }
}

/**
 * Adopt a fetched note only while the editor has no unsaved text. A dirty
 * editor keeps its local body and base revision so the next save conflicts
 * instead of silently overwriting the other device.
 */
export function applyThreadNotes(
  editor: ThreadNotesEditor,
  note: ClaraThreadNotes
): ThreadNotesEditor {
  if (threadNotesDirty(editor)) return editor
  if (editor.revision === note.revision && editor.body === note.body) return editor
  return editorFromNote(note)
}

/** Read the latest hub note from a 409 conflict response, when it is valid. */
export function noteFromConflictError(cause: unknown): ClaraThreadNotes | undefined {
  if (
    !(cause instanceof ClaraApiError) ||
    cause.status !== 409 ||
    cause.code !== 'thread_notes_conflict'
  ) {
    return undefined
  }
  return threadNoteFromDetails(cause.details)
}

function threadNoteFromDetails(value: unknown): ClaraThreadNotes | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const { threadID, body, revision, updatedAt } = record
  if (typeof threadID !== 'string' || typeof body !== 'string') return undefined
  if (typeof revision !== 'number' || !Number.isInteger(revision) || revision < 0) return undefined
  if (updatedAt !== null && typeof updatedAt !== 'number') return undefined
  return { threadID, body, revision, updatedAt }
}

/** Accept another device's note and drop the local edits. */
export function reloadThreadNotes(
  _editor: ThreadNotesEditor,
  note: ClaraThreadNotes
): ThreadNotesEditor {
  return editorFromNote(note)
}

/**
 * Keep local text but rebase it on the latest hub revision so the next save
 * replaces the other device's note.
 */
export function keepThreadNotes(
  editor: ThreadNotesEditor,
  note: ClaraThreadNotes
): ThreadNotesEditor {
  return { body: editor.body, persistedBody: note.body, revision: note.revision }
}
