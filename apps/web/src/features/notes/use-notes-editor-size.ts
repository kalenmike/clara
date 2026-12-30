import { useCallback, useLayoutEffect, type RefObject } from 'react'

type MeasurableEditor = Pick<HTMLTextAreaElement, 'scrollHeight' | 'scrollTop' | 'style'>

/**
 * Sizes the editor to its content. The textarea's rows attribute supplies the
 * one-line floor while height is auto, so an empty note stays a single line and
 * longer notes grow until flexbox caps the section.
 */
export function fitNotesEditorHeight(editor: MeasurableEditor): number {
  const scrollTop = editor.scrollTop
  editor.style.height = 'auto'
  const height = editor.scrollHeight
  editor.style.height = `${height}px`
  editor.scrollTop = scrollTop
  return height
}

function restoreScroll(element: HTMLElement, left: number, top: number) {
  element.scrollTo({ left, top })
}

/**
 * Grows the Notes editor with its content and caps the section at the visible
 * height of the sidebar pane. Flexbox shrinks the editor inside that cap and
 * lets it scroll once the text no longer fits.
 */
export function useNotesEditorSize({
  enabled,
  value,
  editorRef,
  sectionRef,
  viewportRef,
}: {
  enabled: boolean
  value: string
  editorRef: RefObject<HTMLTextAreaElement | null>
  sectionRef: RefObject<HTMLElement | null>
  /** The scrolling Cases pane. Omitted when Notes renders on its own. */
  viewportRef?: RefObject<HTMLElement | null>
}) {
  const fit = useCallback(() => {
    const editor = editorRef.current
    if (!editor) return
    const viewport = viewportRef?.current
    const viewportLeft = viewport?.scrollLeft ?? 0
    const viewportTop = viewport?.scrollTop ?? 0
    fitNotesEditorHeight(editor)
    if (viewport) restoreScroll(viewport, viewportLeft, viewportTop)
  }, [editorRef, viewportRef])

  useLayoutEffect(() => {
    if (!enabled) return
    const editor = editorRef.current
    const section = sectionRef.current
    if (!editor) return
    const viewport = viewportRef?.current

    const sync = () => {
      if (viewport && section) section.style.maxHeight = `${viewport.clientHeight}px`
      fit()
    }

    sync()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', sync)
      return () => window.removeEventListener('resize', sync)
    }
    const observer = new ResizeObserver(sync)
    if (viewport) observer.observe(viewport)
    return () => observer.disconnect()
  }, [enabled, editorRef, fit, sectionRef, viewportRef])

  useLayoutEffect(() => {
    if (enabled) fit()
  }, [enabled, fit, value])
}
