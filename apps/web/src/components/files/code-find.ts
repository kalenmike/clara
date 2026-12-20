import { StateEffect, StateField, type Range } from '@codemirror/state'
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view'

import type { FileFindQuery } from '@/features/files/use-file-find'

export const setFileFind = StateEffect.define<FileFindQuery | null>()

const MATCH_MARK = Decoration.mark({
  attributes: { 'data-find-match': 'true' },
})
const CURRENT_MATCH_MARK = Decoration.mark({
  attributes: { 'data-find-match': 'true', 'data-find-current': 'true' },
})

function buildDecorations(docLength: number, find: FileFindQuery | null): DecorationSet {
  if (!find || find.matches.length === 0) return Decoration.none
  const ranges: Range<Decoration>[] = []
  find.matches.forEach((match, index) => {
    const from = Math.min(Math.max(match.start, 0), docLength)
    const to = Math.min(Math.max(match.end, from), docLength)
    if (to <= from) return
    const mark = index === find.currentIndex ? CURRENT_MATCH_MARK : MATCH_MARK
    ranges.push(mark.range(from, to))
  })
  return Decoration.set(ranges, true)
}

/** File find highlights, drawn with the same data attributes as transcript marks. */
export const fileFindField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(decorations, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(setFileFind)) {
        return buildDecorations(transaction.newDoc.length, effect.value)
      }
    }
    return decorations.map(transaction.changes)
  },
  provide: (field) => EditorView.decorations.from(field),
})

/** Update the highlighted matches and center the active match in the view. */
export function applyFileFind(view: EditorView, find: FileFindQuery | null): void {
  const effects: StateEffect<unknown>[] = [setFileFind.of(find)]
  const active = find && find.currentIndex >= 0 ? find.matches[find.currentIndex] : undefined
  if (active) {
    effects.push(
      EditorView.scrollIntoView(Math.min(active.start, view.state.doc.length), { y: 'center' })
    )
  }
  view.dispatch({ effects })
}
