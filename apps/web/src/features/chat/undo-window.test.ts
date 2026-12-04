import { describe, expect, it } from 'vitest'
import {
  isWithinUndoWindow,
  UNDO_WINDOW_MS,
  undoWindowRemaining,
} from '@/features/chat/undo-window'

describe('undo window', () => {
  const created = 1_000

  it('keeps a just-sent prompt inside its window', () => {
    expect(isWithinUndoWindow(created, created + 1)).toBe(true)
    expect(isWithinUndoWindow(created, created + UNDO_WINDOW_MS - 1)).toBe(true)
  })

  it('closes the window at 30 seconds', () => {
    expect(isWithinUndoWindow(created, created + UNDO_WINDOW_MS)).toBe(false)
    expect(isWithinUndoWindow(created, created + UNDO_WINDOW_MS + 1)).toBe(false)
  })

  it('never returns a negative remainder', () => {
    expect(undoWindowRemaining(created, created + UNDO_WINDOW_MS + 5_000)).toBe(0)
  })
})
