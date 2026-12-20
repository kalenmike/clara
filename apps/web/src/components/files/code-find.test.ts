import { EditorState } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { fileFindField, setFileFind } from '@/components/files/code-find'

type MarkSpec = { attributes?: Record<string, string> }

function marks(state: EditorState) {
  const result: { from: number; to: number; attributes: Record<string, string> | undefined }[] = []
  state.field(fileFindField).between(0, state.doc.length, (from, to, value) => {
    const spec = value.spec as MarkSpec
    result.push({ from, to, attributes: spec.attributes })
  })
  return result
}

function withFind(doc: string, find: Parameters<typeof setFileFind.of>[0]) {
  const state = EditorState.create({ doc, extensions: [fileFindField] })
  return state.update({ effects: setFileFind.of(find) }).state
}

describe('fileFindField', () => {
  it('marks every match and distinguishes the current one', () => {
    const state = withFind('needle and needle', {
      matches: [
        { start: 0, end: 6 },
        { start: 11, end: 17 },
      ],
      currentIndex: 1,
    })
    expect(marks(state)).toEqual([
      { from: 0, to: 6, attributes: { 'data-find-match': 'true' } },
      {
        from: 11,
        to: 17,
        attributes: { 'data-find-match': 'true', 'data-find-current': 'true' },
      },
    ])
  })

  it('clears highlights when find closes and leaves no marks for an empty query', () => {
    const highlighted = withFind('needle', {
      matches: [{ start: 0, end: 6 }],
      currentIndex: 0,
    })
    expect(marks(highlighted)).toHaveLength(1)

    const cleared = highlighted.update({ effects: setFileFind.of(null) }).state
    expect(marks(cleared)).toEqual([])

    const empty = withFind('needle', { matches: [], currentIndex: -1 })
    expect(marks(empty)).toEqual([])
  })

  it('clamps stale ranges to the document bounds', () => {
    const state = withFind('needle', {
      matches: [{ start: 2, end: 20 }],
      currentIndex: 0,
    })
    expect(marks(state)).toEqual([
      {
        from: 2,
        to: 6,
        attributes: { 'data-find-match': 'true', 'data-find-current': 'true' },
      },
    ])
  })
})
