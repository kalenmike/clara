/**
 * A tiny pure text editor for the composer.
 *
 * The cursor is a UTF-16 code-unit index into `text`, clamped to
 * `0..text.length`. History is newest first: `historyIndex` is `-1` while the
 * user is editing their draft, `0` for the newest prompt, and larger values for
 * older prompts. While the user browses history, `draft` keeps the text they
 * had typed so moving back past the newest entry restores it.
 */
export type EditorState = {
  text: string
  cursor: number
  historyIndex: number
  /** The in-progress text saved when history browsing starts. */
  draft?: string
}

export type EditorAction =
  | { type: 'insert'; text: string }
  | { type: 'set-text'; text: string }
  | { type: 'backspace' }
  | { type: 'delete' }
  | { type: 'left' }
  | { type: 'right' }
  | { type: 'home' }
  | { type: 'end' }
  | { type: 'newline' }
  | { type: 'history-prev'; history: readonly string[] }
  | { type: 'history-next'; history: readonly string[] }

export function createEditor(text = ''): EditorState {
  return { text, cursor: text.length, historyIndex: -1 }
}

export function reduceEditor(state: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case 'insert':
      return insertText(state, action.text)
    case 'set-text':
      return setText(state, action.text)
    case 'backspace':
      return backspace(state)
    case 'delete':
      return deleteForward(state)
    case 'left':
      return moveCursor(state, state.cursor - 1)
    case 'right':
      return moveCursor(state, state.cursor + 1)
    case 'home':
      return moveCursor(state, lineStart(state.text, state.cursor))
    case 'end':
      return moveCursor(state, lineEnd(state.text, state.cursor))
    case 'newline':
      return insertText(state, '\n')
    case 'history-prev':
      return historyPrevious(state, action.history)
    case 'history-next':
      return historyNext(state, action.history)
  }
}

/** Leave history browsing without changing the text or cursor. */
export function resetHistoryIndex(state: EditorState): EditorState {
  return { text: state.text, cursor: state.cursor, historyIndex: -1 }
}

function insertText(state: EditorState, insert: string): EditorState {
  if (insert.length === 0) return state
  const cursor = clampCursor(state.cursor, state.text.length)
  const text = state.text.slice(0, cursor) + insert + state.text.slice(cursor)
  return edited({ ...state, text }, cursor + insert.length)
}

function setText(state: EditorState, text: string): EditorState {
  return edited({ ...state, text }, text.length)
}

function backspace(state: EditorState): EditorState {
  const cursor = clampCursor(state.cursor, state.text.length)
  if (cursor === 0) return state
  const text = state.text.slice(0, cursor - 1) + state.text.slice(cursor)
  return edited({ ...state, text }, cursor - 1)
}

function deleteForward(state: EditorState): EditorState {
  const cursor = clampCursor(state.cursor, state.text.length)
  if (cursor >= state.text.length) return state
  const text = state.text.slice(0, cursor) + state.text.slice(cursor + 1)
  return edited({ ...state, text }, cursor)
}

function moveCursor(state: EditorState, cursor: number): EditorState {
  const next = clampCursor(cursor, state.text.length)
  if (next === state.cursor) return state
  return { ...state, cursor: next }
}

/** Any text mutation leaves history browsing and drops the saved draft. */
function edited(state: EditorState, cursor: number): EditorState {
  return {
    text: state.text,
    cursor: clampCursor(cursor, state.text.length),
    historyIndex: -1,
  }
}

function historyPrevious(state: EditorState, history: readonly string[]): EditorState {
  if (history.length === 0) return state
  if (state.historyIndex < 0) {
    return recall(history[0]!, 0, state.text)
  }
  const index = Math.min(history.length - 1, state.historyIndex + 1)
  if (index === state.historyIndex) return state
  return recall(history[index]!, index, state.draft ?? '')
}

function historyNext(state: EditorState, history: readonly string[]): EditorState {
  if (state.historyIndex < 0) return state
  const index = state.historyIndex - 1
  if (index < 0) return recall(state.draft ?? '', -1, undefined)
  const text = history[index]
  if (text === undefined) return state
  return recall(text, index, state.draft ?? '')
}

function recall(text: string, historyIndex: number, draft: string | undefined): EditorState {
  return {
    text,
    cursor: text.length,
    historyIndex,
    ...(draft === undefined ? {} : { draft }),
  }
}

function lineStart(text: string, cursor: number): number {
  const index = text.lastIndexOf('\n', cursor - 1)
  return index + 1
}

function lineEnd(text: string, cursor: number): number {
  const index = text.indexOf('\n', cursor)
  return index === -1 ? text.length : index
}

function clampCursor(cursor: number, length: number): number {
  if (!Number.isFinite(cursor)) return 0
  return Math.max(0, Math.min(length, Math.trunc(cursor)))
}
