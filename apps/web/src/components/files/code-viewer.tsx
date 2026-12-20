import { useEffect, useRef } from 'react'
import { useTheme } from 'next-themes'
import { Compartment, EditorState } from '@codemirror/state'
import {
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
} from '@codemirror/view'
import { defaultKeymap, indentWithTab } from '@codemirror/commands'
import { HighlightStyle, LanguageDescription, syntaxHighlighting } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import { tags as t } from '@lezer/highlight'
import type { FileFindQuery } from '@/features/files/use-file-find'
import { applyFileFind, fileFindField } from '@/components/files/code-find'
import { cn } from '@clara/ui/lib/utils'

const LIGHT_HIGHLIGHT = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.modifier], color: '#7c3aed' },
  { tag: [t.string, t.special(t.string)], color: '#047857' },
  { tag: [t.number, t.bool, t.null], color: '#b45309' },
  { tag: t.comment, color: '#64748b', fontStyle: 'italic' },
  { tag: [t.typeName, t.className, t.namespace], color: '#0e7490' },
  { tag: t.function(t.variableName), color: '#a16207' },
  { tag: [t.propertyName, t.attributeName], color: '#1d4ed8' },
  { tag: t.tagName, color: '#be123c' },
  { tag: t.heading, fontWeight: '600' },
  { tag: [t.link, t.url], color: '#1d4ed8', textDecoration: 'underline' },
  { tag: t.invalid, color: '#dc2626' },
])

const DARK_HIGHLIGHT = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.modifier], color: '#c4b5fd' },
  { tag: [t.string, t.special(t.string)], color: '#6ee7b7' },
  { tag: [t.number, t.bool, t.null], color: '#fbbf24' },
  { tag: t.comment, color: '#94a3b8', fontStyle: 'italic' },
  { tag: [t.typeName, t.className, t.namespace], color: '#67e8f9' },
  { tag: t.function(t.variableName), color: '#fde047' },
  { tag: [t.propertyName, t.attributeName], color: '#93c5fd' },
  { tag: t.tagName, color: '#fda4af' },
  { tag: t.heading, fontWeight: '600' },
  { tag: [t.link, t.url], color: '#93c5fd', textDecoration: 'underline' },
  { tag: t.invalid, color: '#fca5a5' },
])

/**
 * Read-only source view. It is loaded only when a file is opened, and the
 * language package loads on demand, so the chat cold start does not pay for it.
 */
export default function CodeViewer({
  filename,
  value,
  wrap,
  find,
  className,
}: {
  filename: string
  value: string
  wrap: boolean
  find?: FileFindQuery | null
  className?: string
}) {
  const host = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const { resolvedTheme } = useTheme()
  const dark = resolvedTheme === 'dark'

  useEffect(() => {
    if (!host.current) return
    const description = LanguageDescription.matchFilename(languages, filename)
    const language = new Compartment()
    const theme = EditorView.theme(
      {
        '&': {
          height: '100%',
          fontSize: '12px',
          color: 'var(--foreground)',
          backgroundColor: 'transparent',
        },
        '.cm-scroller': {
          fontFamily: 'var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace)',
          lineHeight: '1.6',
        },
        '.cm-content': { padding: '10px 0' },
        '.cm-gutters': {
          backgroundColor: 'transparent',
          border: 'none',
          color: 'var(--muted-foreground)',
        },
        '.cm-lineNumbers .cm-gutterElement': { padding: '0 8px 0 12px' },
        '.cm-activeLine': {
          backgroundColor: dark ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.03)',
        },
        '.cm-activeLineGutter': {
          backgroundColor: 'transparent',
          color: 'var(--foreground)',
        },
        '&.cm-focused': { outline: 'none' },
        '.cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection': {
          backgroundColor: dark ? 'rgba(96,165,250,0.25)' : 'rgba(59,130,246,0.18)',
        },
        '.cm-cursor': { display: 'none' },
      },
      { dark }
    )

    const state = EditorState.create({
      doc: value,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightSpecialChars(),
        drawSelection(),
        dropCursor(),
        highlightActiveLine(),
        keymap.of([...defaultKeymap, indentWithTab]),
        EditorState.readOnly.of(true),
        EditorView.editable.of(false),
        EditorView.contentAttributes.of({ 'aria-label': `Contents of ${filename}` }),
        language.of([]),
        wrap ? EditorView.lineWrapping : [],
        theme,
        syntaxHighlighting(dark ? DARK_HIGHLIGHT : LIGHT_HIGHLIGHT),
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

  return <div ref={host} className={cn('min-h-0 flex-1 overflow-hidden', className)} />
}
