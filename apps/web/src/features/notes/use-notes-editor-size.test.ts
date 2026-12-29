import { describe, expect, it } from 'vitest'
import { fitNotesEditorHeight } from '@/features/notes/use-notes-editor-size'

function editorWithContentHeight(contentHeight: number, scrollTop = 0) {
  const style = { height: 'auto' } as CSSStyleDeclaration
  return {
    style,
    scrollTop,
    get scrollHeight() {
      expect(style.height).toBe('auto')
      return contentHeight
    },
  }
}

describe('fitNotesEditorHeight', () => {
  it('sizes the editor from a fresh auto measurement', () => {
    const editor = editorWithContentHeight(260)

    expect(fitNotesEditorHeight(editor)).toBe(260)
    expect(editor.style.height).toBe('260px')
  })

  it('keeps the editor scrolled to the same line while measuring', () => {
    const editor = editorWithContentHeight(420, 96)

    fitNotesEditorHeight(editor)
    expect(editor.scrollTop).toBe(96)
  })
})
