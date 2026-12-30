import { describe, expect, it } from 'vitest'
import { canUseVoiceShortcut, isVoiceShortcut } from './voice-shortcut'

const chord = {
  code: 'Space',
  ctrlKey: true,
  metaKey: false,
  altKey: false,
  shiftKey: true,
  defaultPrevented: false,
  isComposing: false,
}

describe('voice shortcut', () => {
  it('matches Ctrl or Command with Shift and Space only', () => {
    expect(isVoiceShortcut(chord)).toBe(true)
    expect(isVoiceShortcut({ ...chord, ctrlKey: false, metaKey: true })).toBe(true)
    expect(isVoiceShortcut({ ...chord, shiftKey: false })).toBe(false)
    expect(isVoiceShortcut({ ...chord, altKey: true })).toBe(false)
    expect(isVoiceShortcut({ ...chord, code: 'KeyV' })).toBe(false)
    expect(isVoiceShortcut({ ...chord, isComposing: true })).toBe(false)
    expect(isVoiceShortcut({ ...chord, defaultPrevented: true })).toBe(false)
  })

  it('works from the composer and ordinary thread content, but not another field', () => {
    const composer = {
      tagName: 'TEXTAREA',
      contains: () => false,
    } as unknown as HTMLElement
    const search = { tagName: 'INPUT' } as unknown as EventTarget
    const transcript = { tagName: 'DIV' } as unknown as EventTarget
    expect(canUseVoiceShortcut(composer, composer)).toBe(true)
    expect(canUseVoiceShortcut(transcript, composer)).toBe(true)
    expect(canUseVoiceShortcut(search, composer)).toBe(false)
  })
})
