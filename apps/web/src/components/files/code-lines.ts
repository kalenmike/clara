import {
  EditorSelection,
  EditorState,
  StateEffect,
  StateField,
  type Extension,
} from '@codemirror/state'
import { Decoration, EditorView, lineNumbers, type BlockInfo } from '@codemirror/view'

import { mergeLineRanges, sameLineRanges, type LineRange } from '@/features/files/file-lines'

const clearLines = StateEffect.define<null>()
const SELECTED_LINE = Decoration.line({ class: 'cm-selectedLine' })
const NO_LINES: LineRange[] = []
/** Taps reach the page as a click shortly after the touch ends. */
const TAP_CLICK_MS = 1000
const DRAG_TICK_MS = 50

function linesFromSelection(state: EditorState): LineRange[] {
  return mergeLineRanges(
    state.selection.ranges.map(({ from, to }) => ({
      start: state.doc.lineAt(from).number,
      end: state.doc.lineAt(to).number,
    }))
  )
}

/**
 * The whole lines touched by the person's selection. The editor always has a
 * cursor, so only a selection they make counts, never the initial one.
 */
export const fileLinesField = StateField.define<LineRange[]>({
  create: () => NO_LINES,
  update(lines, transaction) {
    if (transaction.effects.some((effect) => effect.is(clearLines))) return NO_LINES
    if (!transaction.selection || !transaction.isUserEvent('select')) return lines
    const next = linesFromSelection(transaction.state)
    return sameLineRanges(lines, next) ? lines : next
  },
  provide: (field) =>
    EditorView.decorations.compute([field], (state) =>
      Decoration.set(
        state
          .field(field)
          .flatMap(({ start, end }) =>
            Array.from({ length: end - start + 1 }, (_, index) =>
              SELECTED_LINE.range(state.doc.line(start + index).from)
            )
          )
      )
    ),
})

/** Drop the selected lines and the text selection behind them. */
export function clearFileLines(view: EditorView): void {
  if (view.state.field(fileLinesField).length === 0) return
  view.dispatch({
    selection: { anchor: view.state.selection.main.head },
    effects: clearLines.of(null),
  })
}

/** The selection a Shift press adds to; nothing when no lines are selected. */
function selectionToExtend(view: EditorView, event: MouseEvent): EditorSelection | null {
  if (!event.shiftKey || view.state.field(fileLinesField).length === 0) return null
  return view.state.selection
}

function dragLineNumbers(view: EditorView, block: BlockInfo, start: MouseEvent): boolean {
  if (start.button !== 0) return false
  const base = selectionToExtend(view, start)
  const anchor = view.state.doc.lineAt(block.from)
  const page = view.dom.ownerDocument
  let pointerY = start.clientY
  let current = -1

  const select = () => {
    const { doc } = view.state
    const head = doc.lineAt(view.lineBlockAtHeight(pointerY - view.documentTop).from)
    if (head.number === current) return
    current = head.number
    const range =
      head.number < anchor.number
        ? EditorSelection.range(anchor.to, head.from)
        : EditorSelection.range(anchor.from, head.to)
    view.dispatch({
      selection: base ? base.addRange(range) : EditorSelection.create([range]),
      effects: EditorView.scrollIntoView(head.from),
      userEvent: 'select.pointer',
    })
  }
  const stop = () => {
    clearInterval(timer)
    page.removeEventListener('mousemove', move)
    page.removeEventListener('mouseup', stop)
  }
  const move = (event: MouseEvent) => {
    if (event.buttons === 0) return stop()
    pointerY = event.clientY
    select()
  }
  // Keeps scrolling while the pointer rests past the edge.
  const timer = setInterval(() => (view.dom.isConnected ? select() : stop()), DRAG_TICK_MS)
  page.addEventListener('mousemove', move)
  page.addEventListener('mouseup', stop)

  view.contentDOM.focus({ preventScroll: true })
  select()
  start.preventDefault()
  return true
}

/**
 * Line selection for the read-only viewer. Pressing and dragging in the text or
 * on the line numbers selects lines; Shift adds a separate group. The selection
 * stays an ordinary text selection, so copying part of a line still works.
 *
 * `restore` marks the state's initial selection as one the person made.
 */
export function fileLines({
  restore,
  onChange,
}: {
  restore: boolean
  onChange: (lines: LineRange[]) => void
}): Extension {
  let touchedAt = 0
  return [
    restore ? fileLinesField.init(linesFromSelection) : fileLinesField,
    EditorState.allowMultipleSelections.of(true),
    EditorView.clickAddsSelectionRange.of(() => false),
    lineNumbers({
      domEventHandlers: {
        mousedown: (view, block, event) => dragLineNumbers(view, block, event as MouseEvent),
      },
    }),
    EditorView.mouseSelectionStyle.of((view, start) => {
      const wholeLine = start.detail >= 3
      // Plain clicks, drags, and double-clicks keep the editor's own handling.
      if (start.button !== 0 || (!start.shiftKey && !wholeLine)) return null
      const base = selectionToExtend(view, start)
      const anchor = view.posAtCoords({ x: start.clientX, y: start.clientY }, false)
      return {
        get(event) {
          const head = view.posAtCoords({ x: event.clientX, y: event.clientY }, false)
          let range = EditorSelection.range(anchor, head)
          if (wholeLine) {
            // The default also takes the newline, which would touch the next line.
            const { doc } = view.state
            range = EditorSelection.range(
              doc.lineAt(Math.min(anchor, head)).from,
              doc.lineAt(Math.max(anchor, head)).to
            )
          }
          return base ? base.addRange(range) : EditorSelection.create([range])
        },
        update: () => false,
      }
    }),
    EditorView.domEventHandlers({
      // Dragging from selected text starts a new selection instead of moving it.
      dragstart: (event) => {
        event.preventDefault()
        return true
      },
      touchend: () => {
        touchedAt = Date.now()
        return false
      },
      // The editor leaves touch to the browser, which selects nothing on a tap.
      click: (event, view) => {
        if (Date.now() - touchedAt > TAP_CLICK_MS) return false
        touchedAt = 0
        const pos = view.posAtCoords({ x: event.clientX, y: event.clientY }, false)
        view.dispatch({ selection: { anchor: pos }, userEvent: 'select.pointer' })
        return false
      },
    }),
    EditorView.updateListener.of((update) => {
      const lines = update.state.field(fileLinesField)
      if (lines !== update.startState.field(fileLinesField)) onChange(lines)
    }),
  ]
}
