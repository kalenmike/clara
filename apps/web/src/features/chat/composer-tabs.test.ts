import { describe, expect, it } from 'vitest'
import {
  appendDraftText,
  initialComposerText,
  canCloseComposerTab,
  ensureComposerTab,
  hasComposerInput,
  leaveComposerTab,
  parseComposerTabs,
  pruneComposerTabs,
  removeComposerTab,
  serializeComposerTabs,
  type ComposerTab,
} from './composer-tabs'

const A: ComposerTab = { threadID: 'thread-a', spaceID: 'project-1' }
const B: ComposerTab = { threadID: 'thread-b', spaceID: 'project-1' }
const C: ComposerTab = { threadID: 'thread-c', spaceID: 'project-2' }

describe('composer tabs', () => {
  it('appends a thread once and keeps the array identity when it exists', () => {
    expect(ensureComposerTab([], A)).toEqual([A])
    expect(ensureComposerTab([A], B)).toEqual([A, B])
    const tabs = [A, B]
    expect(ensureComposerTab(tabs, B)).toBe(tabs)
  })

  it('removes a tab without touching the others', () => {
    expect(removeComposerTab([A, B, C], B.threadID)).toEqual([A, C])
  })

  it('keeps the left thread only while it has input', () => {
    expect(leaveComposerTab({ tabs: [A], leaving: A, hasInput: true, next: B })).toEqual([A, B])
    expect(leaveComposerTab({ tabs: [A, B], leaving: A, hasInput: false, next: B })).toEqual([B])
  })

  it('never leaves the entered thread without a tab', () => {
    expect(leaveComposerTab({ tabs: [A], leaving: A, hasInput: false, next: C })).toEqual([C])
  })

  it('lets every tab but the thread on screen close', () => {
    expect(canCloseComposerTab(A, 'thread-a')).toBe(false)
    expect(canCloseComposerTab(B, 'thread-a')).toBe(true)
    expect(canCloseComposerTab(A, undefined)).toBe(true)
  })

  it('counts text or attachments as input', () => {
    expect(hasComposerInput(undefined)).toBe(false)
    expect(hasComposerInput({ text: '', files: [] })).toBe(false)
    expect(hasComposerInput({ text: '  ', files: [] })).toBe(false)
    expect(hasComposerInput({ text: 'hello', files: [] })).toBe(true)
    expect(
      hasComposerInput({ text: '', files: [{ uri: 'data:text/plain,hi', name: 'hi.txt' }] })
    ).toBe(true)
  })

  it('appends a selection after the existing draft text', () => {
    expect(appendDraftText('', '  selected  ')).toBe('selected')
    expect(appendDraftText('   ', 'selected')).toBe('selected')
    expect(appendDraftText('draft', 'selected')).toBe('draft\n\nselected')
    expect(appendDraftText('draft\n\n', 'selected')).toBe('draft\n\nselected')
    expect(appendDraftText('draft', '   ')).toBe('draft')
  })
})

describe('composer tab persistence', () => {
  it('restores only tabs with a stored draft plus the current thread', () => {
    expect(pruneComposerTabs([A, B, C], 'thread-c', (threadID) => threadID === 'thread-b')).toEqual(
      [B, C]
    )
  })

  it('drops duplicates', () => {
    expect(pruneComposerTabs([A, B, A], undefined, () => true)).toEqual([A, B])
  })

  it('parses stored tabs and ignores malformed entries', () => {
    const raw = JSON.stringify([A, { threadID: '' }, { spaceID: 'project-1' }, 'nope', B, A])
    expect(parseComposerTabs(raw)).toEqual([A, B])
    expect(parseComposerTabs('{')).toEqual([])
    expect(parseComposerTabs(null)).toEqual([])
  })

  it('round-trips tabs and drops unknown fields', () => {
    const tabs = [A, B]
    expect(parseComposerTabs(serializeComposerTabs(tabs))).toEqual(tabs)
  })
})

describe('initialComposerText', () => {
  it('keeps the draft when mounting with an appended handoff', () => {
    expect(initialComposerText('draft', { text: 'note', append: true })).toBe('draft\n\nnote')
    expect(initialComposerText('draft', { text: 'forwarded' })).toBe('forwarded')
    expect(initialComposerText('draft', {})).toBe('draft')
  })
})
