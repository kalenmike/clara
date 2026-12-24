import { EditorSelection, EditorState } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { fileLines, fileLinesField } from '@/components/files/code-lines'

const DOC = 'one\ntwo\nthree\nfour\nfive'

function create(restore = false, selection?: EditorSelection) {
  return EditorState.create({
    doc: DOC,
    selection,
    extensions: [fileLines({ restore, onChange: () => undefined })],
  })
}

function select(state: EditorState, ...ranges: [number, number][]) {
  return state.update({
    selection: EditorSelection.create(ranges.map(([from, to]) => EditorSelection.range(from, to))),
    userEvent: 'select.pointer',
  }).state
}

describe('fileLinesField', () => {
  it('selects nothing for the initial cursor or a programmatic selection', () => {
    const state = create()
    expect(state.field(fileLinesField)).toEqual([])
    expect(state.update({ selection: { anchor: 5 } }).state.field(fileLinesField)).toEqual([])
  })

  it('selects the line under a click', () => {
    expect(select(create(), [5, 5]).field(fileLinesField)).toEqual([{ start: 2, end: 2 }])
  })

  it('selects every line a drag touches, in either direction', () => {
    expect(select(create(), [1, 9]).field(fileLinesField)).toEqual([{ start: 1, end: 3 }])
    expect(select(create(), [9, 1]).field(fileLinesField)).toEqual([{ start: 1, end: 3 }])
  })

  it('keeps separate groups', () => {
    expect(select(create(), [0, 1], [9, 15]).field(fileLinesField)).toEqual([
      { start: 1, end: 1 },
      { start: 3, end: 4 },
    ])
  })

  it('restores lines from the initial selection', () => {
    const state = create(true, EditorSelection.single(4, 9))
    expect(state.field(fileLinesField)).toEqual([{ start: 2, end: 3 }])
  })
})
