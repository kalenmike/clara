import { describe, expect, it } from 'vitest'
import { canAutoSendWakeDictation } from './wake-auto-send'

const completion = {
  text: 'hello there',
  origin: 'wake' as const,
  finish: 'silence' as const,
}

const draft = {
  text: 'hello there',
  fileCount: 0,
  editing: false,
  hasActiveForm: false,
}

describe('canAutoSendWakeDictation', () => {
  it('sends only a fresh draft from wake speech finished by silence', () => {
    expect(canAutoSendWakeDictation({ completion, autoSend: true, draft })).toBe(true)
    expect(
      canAutoSendWakeDictation({
        completion: { ...completion, origin: 'manual' },
        autoSend: true,
        draft,
      })
    ).toBe(false)
    expect(
      canAutoSendWakeDictation({
        completion: { ...completion, finish: 'manual' },
        autoSend: true,
        draft,
      })
    ).toBe(false)
    expect(canAutoSendWakeDictation({ completion, autoSend: false, draft })).toBe(false)
  })

  it('leaves existing, edited, attached, or form-bound drafts alone', () => {
    expect(
      canAutoSendWakeDictation({
        completion,
        autoSend: true,
        draft: { ...draft, text: 'Earlier words hello there' },
      })
    ).toBe(false)
    expect(
      canAutoSendWakeDictation({
        completion,
        autoSend: true,
        draft: { ...draft, fileCount: 1 },
      })
    ).toBe(false)
    expect(
      canAutoSendWakeDictation({
        completion,
        autoSend: true,
        draft: { ...draft, editing: true },
      })
    ).toBe(false)
    expect(
      canAutoSendWakeDictation({
        completion,
        autoSend: true,
        draft: { ...draft, hasActiveForm: true },
      })
    ).toBe(false)
  })

  it('never sends empty speech or a spoken slash command', () => {
    expect(
      canAutoSendWakeDictation({
        completion: { ...completion, text: '   ' },
        autoSend: true,
        draft: { ...draft, text: '' },
      })
    ).toBe(false)
    expect(
      canAutoSendWakeDictation({
        completion: { ...completion, text: '/clear' },
        autoSend: true,
        draft: { ...draft, text: '/clear' },
      })
    ).toBe(false)
  })
})
