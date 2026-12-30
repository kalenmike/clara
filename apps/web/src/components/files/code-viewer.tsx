import { useEffect, useRef } from 'react'
import { useTheme } from 'next-themes'
import { Compartment, EditorState, type EditorSelection } from '@codemirror/state'
import {
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
} from '@codemirror/view'
import { defaultKeymap } from '@codemirror/commands'
import { LanguageDescription, syntaxHighlighting } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import { codeHighlighter } from '@/components/code/code-highlight'
import type { FileFindQuery } from '@/features/files/use-file-find'
import { applyFileFind, fileFindField } from '@/components/files/code-find'
import { clearFileLines, fileLines } from '@/components/files/code-lines'
import type { LineRange } from '@/features/files/file-lines'
import { cn } from '@clara/ui/lib/utils'

/**
 * Read-only source view. It is loaded only when a file is opened, and the
 * language package loads on demand, so the chat cold start does not pay for it.
 */
export default function CodeViewer({
  filename,
  value,
  wrap,
  find,
  lines,
  onLinesChange,
  className,
}: {
  filename: string
  value: string
  wrap: boolean
  find?: FileFindQuery | null
  /** The selected lines as last reported; pass an empty list to clear them. */
  lines: LineRange[]
  onLinesChange: (lines: LineRange[]) => void
  className?: string
}) {
  const host = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const onLinesChangeRef = useRef(onLinesChange)
  /** Survives a rebuild for wrap or theme, but not for new content. */
  const selectedRef = useRef<{ value: string; selection: EditorSelection } | null>(null)
  const { resolvedTheme } = useTheme()
  const dark = resolvedTheme === 'dark'

  useEffect(() => {
    onLinesChangeRef.current = onLinesChange
  }, [onLinesChange])

  useEffect(() => {
    if (!host.current) return
    const selected = selectedRef.current?.value === value ? selectedRef.current : null
    if (selectedRef.current && !selected) {
      selectedRef.current = null
      onLinesChangeRef.current([])
    }
    const description = LanguageDescription.matchFilename(languages, filename)
    const language = new Compartment()
    const theme = EditorView.theme(
      {
        '&': {
          height: '100%',
          fontSize: '0.75rem',
          color: 'var(--foreground)',
          backgroundColor: 'transparent',
        },
        '.cm-scroller': {
          fontFamily: 'var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace)',
          lineHeight: '1.6',
        },
        '.cm-content': { padding: '0.625rem 0 4rem' },
        '.cm-gutters': {
          backgroundColor: 'transparent',
          border: 'none',
          color: 'var(--muted-foreground)',
        },
        '.cm-lineNumbers .cm-gutterElement': { padding: '0 0.5rem 0 0.75rem' },
        '.cm-activeLine': {
          backgroundColor: dark ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.03)',
        },
        '.cm-line.cm-selectedLine': {
          backgroundColor: dark ? 'rgba(96,165,250,0.22)' : 'rgba(59,130,246,0.16)',
        },
        '.cm-lineNumbers': { cursor: 'pointer', userSelect: 'none' },
        '.cm-activeLineGutter': {
          backgroundColor: 'transparent',
          color: 'var(--foreground)',
        },
        '&.cm-focused': { outline: 'none' },
        '.cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection': {
          backgroundColor: dark ? 'rgba(96,165,250,0.14)' : 'rgba(59,130,246,0.12)',
        },
        '.cm-cursorLayer': { display: 'none' },
      },
      { dark }
    )

    const state = EditorState.create({
      doc: value,
      selection: selected?.selection,
      extensions: [
        fileLines({
          restore: selected !== null,
          onChange: (next) => onLinesChangeRef.current(next),
        }),
        EditorView.updateListener.of((update) => {
          if (!update.selectionSet) return
          selectedRef.current = { value, selection: update.state.selection }
        }),
        highlightActiveLineGutter(),
        highlightSpecialChars(),
        drawSelection(),
        dropCursor(),
        highlightActiveLine(),
        keymap.of(defaultKeymap),
        EditorState.readOnly.of(true),
        EditorView.editable.of(false),
        EditorView.contentAttributes.of({
          'aria-label': `Contents of ${filename}`,
          tabindex: '0',
        }),
        language.of([]),
        wrap ? EditorView.lineWrapping : [],
        theme,
        syntaxHighlighting(codeHighlighter),
        fileFindField,
      ],
    })

    const view = new EditorView({ state, parent: host.current })
    viewRef.current = view
    let cancelled = false
    if (description) {
      void description
        .load()
        .then((support) => {
          if (!cancelled) view.dispatch({ effects: language.reconfigure(support) })
        })
        .catch(() => undefined)
    }

    return () => {
      cancelled = true
      viewRef.current = null
      view.destroy()
    }
  }, [dark, filename, value, wrap])

  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    applyFileFind(view, find ?? null)
  }, [dark, filename, find, value, wrap])

  useEffect(() => {
    const view = viewRef.current
    if (!view || lines.length > 0) return
    clearFileLines(view)
    selectedRef.current = null
  }, [lines])

  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      onWheel={(event) => {
        // The editor scrolls itself; the margins beside its column scroll it too.
        if (event.target === event.currentTarget) {
          viewRef.current?.scrollDOM.scrollBy({ top: event.deltaY })
        }
      }}
    >
      <div ref={host} className={cn('min-h-0 flex-1 overflow-hidden', className)} />
    </div>
  )
}
