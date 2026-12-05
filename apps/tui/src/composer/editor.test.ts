import { describe, expect, it } from 'vitest'
import { createEditor, reduceEditor, resetHistoryIndex } from './editor.ts'
import type { EditorState } from './editor.ts'

const history = ['newest prompt', 'older prompt'] as const

describe('createEditor', () => {
  it('starts with the cursor at the end and no history browsing', () => {
    expect(createEditor()).toEqual({ text: '', cursor: 0, historyIndex: -1 })
    expect(createEditor('hello')).toEqual({ text: 'hello', cursor: 5, historyIndex: -1 })
  })
})

describe('insert', () => {
  it('inserts at the cursor and advances it', () => {
    const moved = reduceEditor(createEditor('ac'), { type: 'left' })
    const state = reduceEditor(moved, { type: 'insert', text: 'b' })
    expect(state.text).toBe('abc')
    expect(state.cursor).toBe(2)
  })

  it('inserts multiple code units', () => {
    const state = reduceEditor(createEditor('ac'), { type: 'insert', text: 'bd' })
    expect(state).toEqual({ text: 'acbd', cursor: 4, historyIndex: -1 })
  })

  it('does not mutate the previous state', () => {
    const before = createEditor('abc')
    const after = reduceEditor(before, { type: 'insert', text: 'd' })
    expect(before.text).toBe('abc')
    expect(after.text).toBe('abcd')
  })
})

describe('backspace and delete', () => {
  it('backspaces before the cursor', () => {
    const state = reduceEditor(createEditor('abc'), { type: 'backspace' })
    expect(state).toEqual({ text: 'ab', cursor: 2, historyIndex: -1 })
  })

  it('backspace at the start is a no-op', () => {
    const state = reduceEditor({ text: 'abc', cursor: 0, historyIndex: -1 }, { type: 'backspace' })
    expect(state).toEqual({ text: 'abc', cursor: 0, historyIndex: -1 })
  })

  it('deletes at the cursor', () => {
    const state = reduceEditor({ text: 'abc', cursor: 1, historyIndex: -1 }, { type: 'delete' })
    expect(state).toEqual({ text: 'ac', cursor: 1, historyIndex: -1 })
  })

  it('delete at the end is a no-op', () => {
    const state = reduceEditor(createEditor('abc'), { type: 'delete' })
    expect(state).toEqual({ text: 'abc', cursor: 3, historyIndex: -1 })
  })
})

describe('cursor movement', () => {
  it('clamps left and right at the edges', () => {
    expect(reduceEditor(createEditor('ab'), { type: 'right' })).toEqual({
      text: 'ab',
      cursor: 2,
      historyIndex: -1,
    })
    const start = reduceEditor({ text: 'ab', cursor: 0, historyIndex: -1 }, { type: 'left' })
    expect(start.cursor).toBe(0)
  })

  it('moves home and end within the current line', () => {
    const state: EditorState = { text: 'ab\ncd', cursor: 4, historyIndex: -1 }
    expect(reduceEditor(state, { type: 'home' }).cursor).toBe(3)
    expect(reduceEditor(state, { type: 'end' }).cursor).toBe(5)
  })

  it('keeps home and end on the first line', () => {
    const state: EditorState = { text: 'ab\ncd', cursor: 1, historyIndex: -1 }
    expect(reduceEditor(state, { type: 'home' }).cursor).toBe(0)
    expect(reduceEditor(state, { type: 'end' }).cursor).toBe(2)
  })

  it('home at the start of a line stays put', () => {
    const state: EditorState = { text: 'ab\ncd', cursor: 3, historyIndex: -1 }
    expect(reduceEditor(state, { type: 'home' }).cursor).toBe(3)
  })
})

describe('newline', () => {
  it('inserts a line break at the cursor', () => {
    const state = reduceEditor({ text: 'ac', cursor: 1, historyIndex: -1 }, { type: 'newline' })
    expect(state.text).toBe('a\nc')
    expect(state.cursor).toBe(2)
  })
})

describe('history', () => {
  it('walks newest to oldest and clamps at the oldest entry', () => {
    const first = reduceEditor(createEditor('draft'), { type: 'history-prev', history })
    expect(first.text).toBe('newest prompt')
    expect(first.historyIndex).toBe(0)
    expect(first.draft).toBe('draft')

    const second = reduceEditor(first, { type: 'history-prev', history })
    expect(second.text).toBe('older prompt')
    expect(second.historyIndex).toBe(1)

    const clamped = reduceEditor(second, { type: 'history-prev', history })
    expect(clamped).toBe(second)
  })

  it('restores the draft when moving back past the newest entry', () => {
    const first = reduceEditor(createEditor('draft'), { type: 'history-prev', history })
    const draft = reduceEditor(first, { type: 'history-next', history })
    expect(draft.text).toBe('draft')
    expect(draft.cursor).toBe(5)
    expect(draft.historyIndex).toBe(-1)
    expect(draft.draft).toBeUndefined()
  })

  it('does nothing with an empty history or when not browsing', () => {
    const state = createEditor('draft')
    expect(reduceEditor(state, { type: 'history-prev', history: [] })).toBe(state)
    expect(reduceEditor(state, { type: 'history-next', history })).toBe(state)
  })

  it('leaves history when the text is edited', () => {
    const recalled = reduceEditor(createEditor('draft'), { type: 'history-prev', history })
    const edited = reduceEditor(recalled, { type: 'insert', text: '!' })
    expect(edited.historyIndex).toBe(-1)
    expect(edited.draft).toBeUndefined()
  })

  it('keeps history while the cursor moves', () => {
    const recalled = reduceEditor(createEditor('draft'), { type: 'history-prev', history })
    const moved = reduceEditor(recalled, { type: 'left' })
    expect(moved.historyIndex).toBe(0)
    expect(moved.draft).toBe('draft')
  })
})

describe('resetHistoryIndex', () => {
  it('clears browsing without touching the text', () => {
    const recalled = reduceEditor(createEditor('draft'), { type: 'history-prev', history })
    const reset = resetHistoryIndex(recalled)
    expect(reset).toEqual({ text: 'newest prompt', cursor: 13, historyIndex: -1 })
  })
})
