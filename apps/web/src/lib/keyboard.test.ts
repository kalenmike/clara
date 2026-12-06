import { describe, expect, it } from 'vitest'
import { isTextEntryTarget, spaceShortcutIndex } from './keyboard'

function target(input: { tagName?: string; isContentEditable?: boolean }): EventTarget {
  return input as unknown as EventTarget
}

describe('isTextEntryTarget', () => {
  it('detects fields that accept text entry', () => {
    expect(isTextEntryTarget(target({ tagName: 'TEXTAREA' }))).toBe(true)
    expect(isTextEntryTarget(target({ tagName: 'INPUT' }))).toBe(true)
    expect(isTextEntryTarget(target({ tagName: 'SELECT' }))).toBe(true)
  })

  it('detects contenteditable hosts', () => {
    expect(isTextEntryTarget(target({ tagName: 'DIV', isContentEditable: true }))).toBe(true)
  })

  it('ignores the rest of the page', () => {
    expect(isTextEntryTarget(target({ tagName: 'DIV' }))).toBe(false)
    expect(isTextEntryTarget(target({ tagName: 'BODY' }))).toBe(false)
    expect(isTextEntryTarget(null)).toBe(false)
  })
})

function shortcut(
  code: string,
  modifiers: Partial<Pick<KeyboardEvent, 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey'>> = {}
): Pick<KeyboardEvent, 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'code'> {
  return {
    altKey: true,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    code,
    ...modifiers,
  }
}

describe('spaceShortcutIndex', () => {
  it('maps Alt+1 through Alt+5 to zero-based sidebar slots', () => {
    expect(spaceShortcutIndex(shortcut('Digit1'))).toBe(0)
    expect(spaceShortcutIndex(shortcut('Digit2'))).toBe(1)
    expect(spaceShortcutIndex(shortcut('Digit3'))).toBe(2)
    expect(spaceShortcutIndex(shortcut('Digit4'))).toBe(3)
    expect(spaceShortcutIndex(shortcut('Digit5'))).toBe(4)
  })

  it('uses the physical digit so Option+1 works where the key is a symbol', () => {
    // macOS reports Option+1 as key "¡"; the code still identifies the digit.
    const macOption = { ...shortcut('Digit1'), key: '¡' }
    expect(spaceShortcutIndex(macOption)).toBe(0)
  })

  it('requires Alt without another modifier', () => {
    expect(spaceShortcutIndex(shortcut('Digit1', { altKey: false }))).toBeNull()
    expect(spaceShortcutIndex(shortcut('Digit1', { ctrlKey: true }))).toBeNull()
    expect(spaceShortcutIndex(shortcut('Digit1', { metaKey: true }))).toBeNull()
    expect(spaceShortcutIndex(shortcut('Digit1', { shiftKey: true }))).toBeNull()
  })

  it('ignores digits outside the five sidebar slots', () => {
    expect(spaceShortcutIndex(shortcut('Digit0'))).toBeNull()
    expect(spaceShortcutIndex(shortcut('Digit6'))).toBeNull()
    expect(spaceShortcutIndex(shortcut('Numpad1'))).toBeNull()
    expect(spaceShortcutIndex(shortcut('KeyA'))).toBeNull()
  })
})
