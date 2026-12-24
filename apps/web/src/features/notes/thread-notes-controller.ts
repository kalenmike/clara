import type { ClaraThreadNotes } from '@clara/api-contract'
import type { ClaraThreadNotesUpdateInput } from '@clara/api-client'
import {
  EMPTY_THREAD_NOTES_EDITOR,
  applyThreadNotes,
  editorFromNote,
  keepThreadNotes,
  noteFromConflictError,
  reloadThreadNotes,
  threadNotesDirty,
  type ThreadNotesEditor,
} from './thread-notes'

export const THREAD_NOTES_SAVE_DELAY_MS = 600

export type ThreadNotesSaveStatus = 'idle' | 'saving' | 'saved' | 'error' | 'conflict'

export type ThreadNotesSnapshot = {
  threadID: string | undefined
  body: string
  revision: number
  dirty: boolean
  status: ThreadNotesSaveStatus
  conflict: ClaraThreadNotes | undefined
}

export type ThreadNotesClient = {
  update: (input: ClaraThreadNotesUpdateInput) => Promise<ClaraThreadNotes>
}

export type ThreadNotesControllerOptions = {
  threadID: string | undefined
  getClient: () => ThreadNotesClient | undefined
  getCached: (threadID: string) => ClaraThreadNotes | undefined
  cacheNote: (threadID: string, note: ClaraThreadNotes) => void
  onChange: (snapshot: ThreadNotesSnapshot) => void
  saveDelayMs?: number
}

type PersistOptions = { silent?: boolean }

function snapshotFor(
  threadID: string | undefined,
  cached: ClaraThreadNotes | undefined
): ThreadNotesSnapshot {
  const editor = cached ? editorFromNote(cached) : EMPTY_THREAD_NOTES_EDITOR
  return {
    threadID,
    body: editor.body,
    revision: editor.revision,
    dirty: false,
    status: cached && cached.revision > 0 ? 'saved' : 'idle',
    conflict: undefined,
  }
}

export function initialThreadNotesSnapshot(
  threadID: string | undefined,
  cached: ClaraThreadNotes | undefined
): ThreadNotesSnapshot {
  return snapshotFor(threadID, cached)
}

/**
 * Owns the editor text, debounced autosave, and revision conflicts for one
 * thread note. Kept outside React so the save rules are plain and testable.
 */
export class ThreadNotesController {
  private threadID: string | undefined
  private editor: ThreadNotesEditor = EMPTY_THREAD_NOTES_EDITOR
  private status: ThreadNotesSaveStatus = 'idle'
  private conflict: ClaraThreadNotes | undefined
  private timer: ReturnType<typeof setTimeout> | undefined
  private saving = false
  private pending = false
  private readonly options: ThreadNotesControllerOptions

  constructor(options: ThreadNotesControllerOptions) {
    this.options = options
    this.threadID = options.threadID
    const cached = options.threadID ? options.getCached(options.threadID) : undefined
    if (cached) {
      this.editor = editorFromNote(cached)
      this.status = cached.revision > 0 ? 'saved' : 'idle'
    }
  }

  snapshot(): ThreadNotesSnapshot {
    return {
      threadID: this.threadID,
      body: this.editor.body,
      revision: this.editor.revision,
      dirty: threadNotesDirty(this.editor),
      status: this.status,
      conflict: this.conflict,
    }
  }

  setThread(threadID: string | undefined): void {
    if (this.threadID === threadID) return
    void this.persist({ silent: true })
    this.clearTimer()
    this.threadID = threadID
    const cached = threadID ? this.options.getCached(threadID) : undefined
    this.editor = cached ? editorFromNote(cached) : EMPTY_THREAD_NOTES_EDITOR
    this.conflict = undefined
    this.status = cached && cached.revision > 0 ? 'saved' : 'idle'
    this.emit()
  }

  receive(note: ClaraThreadNotes): void {
    if (note.threadID !== this.threadID) return
    const next = applyThreadNotes(this.editor, note)
    if (next === this.editor) return
    this.editor = next
    if (this.status === 'idle' && note.revision > 0) this.status = 'saved'
    this.emit()
  }

  change(body: string): void {
    const current = this.editor
    this.editor = { ...current, body }
    if (!this.threadID) {
      this.emit()
      return
    }
    if (this.conflict) {
      this.emit()
      return
    }
    if (body === current.persistedBody) {
      this.clearTimer()
      this.status = current.revision > 0 ? 'saved' : 'idle'
      this.emit()
      return
    }
    this.status = 'saving'
    this.emit()
    this.schedule(this.threadID)
  }

  flush(): Promise<void> {
    return this.persist()
  }

  retry(): Promise<void> {
    if (this.conflict) return Promise.resolve()
    return this.persist()
  }

  reloadLatest(): void {
    const note = this.conflict
    if (!note) return
    this.clearTimer()
    this.conflict = undefined
    this.editor = reloadThreadNotes(this.editor, note)
    this.status = note.revision > 0 ? 'saved' : 'idle'
    this.emit()
  }

  keepMine(): Promise<void> {
    const note = this.conflict
    if (!note) return Promise.resolve()
    this.clearTimer()
    this.conflict = undefined
    this.editor = keepThreadNotes(this.editor, note)
    this.status = note.revision > 0 ? 'saved' : 'idle'
    this.emit()
    return this.persist()
  }

  dispose(): Promise<void> {
    this.clearTimer()
    return this.persist({ silent: true })
  }

  private emit(): void {
    this.options.onChange(this.snapshot())
  }

  private clearTimer(): void {
    if (this.timer === undefined) return
    clearTimeout(this.timer)
    this.timer = undefined
  }

  private schedule(thread: string): void {
    this.clearTimer()
    this.timer = setTimeout(() => {
      this.timer = undefined
      if (this.threadID === thread) void this.persist()
    }, this.options.saveDelayMs ?? THREAD_NOTES_SAVE_DELAY_MS)
  }

  private async persist(options: PersistOptions = {}): Promise<void> {
    this.clearTimer()
    const thread = this.threadID
    const client = this.options.getClient()
    if (!thread || !client) return
    const current = this.editor
    if (!threadNotesDirty(current) || this.conflict) return
    if (this.saving) {
      this.pending = true
      return
    }
    this.saving = true
    this.pending = false
    if (!options.silent) {
      this.status = 'saving'
      this.emit()
    }
    const body = current.body
    const expectedRevision = current.revision
    try {
      const note = await client.update({ threadID: thread, body, expectedRevision })
      this.options.cacheNote(thread, note)
      if (options.silent || this.threadID !== thread) return
      const latest = this.editor
      this.editor = {
        body: latest.body,
        persistedBody: note.body,
        revision: note.revision,
      }
      if (latest.body !== note.body) {
        this.status = 'saving'
        this.emit()
        this.schedule(thread)
      } else {
        this.status = 'saved'
        this.emit()
      }
    } catch (cause) {
      if (options.silent || this.threadID !== thread) return
      const conflictNote = noteFromConflictError(cause)
      if (conflictNote) {
        this.options.cacheNote(thread, conflictNote)
        this.conflict = conflictNote
        this.status = 'conflict'
      } else {
        this.status = 'error'
      }
      this.emit()
    } finally {
      this.saving = false
      if (this.pending) {
        this.pending = false
        void this.persist()
      }
    }
  }
}
