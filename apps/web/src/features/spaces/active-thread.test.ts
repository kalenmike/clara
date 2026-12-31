import { beforeEach, describe, expect, it } from 'vitest'
import {
  activeThreadIDFor,
  forgetActiveThread,
  lastChatEntryPath,
  rememberActiveThread,
  rememberChatRoute,
  resetActiveThreads,
  spaceActivationPath,
  spaceEntryPath,
} from './active-thread'

beforeEach(() => {
  resetActiveThreads()
})

describe('active thread memory', () => {
  it('remembers and overwrites the thread for one Space', () => {
    rememberActiveThread('space-a', 'thread-1')
    expect(activeThreadIDFor('space-a')).toBe('thread-1')
    rememberActiveThread('space-a', 'thread-2')
    expect(activeThreadIDFor('space-a')).toBe('thread-2')
  })

  it('keeps each Space independent', () => {
    rememberActiveThread('space-a', 'thread-1')
    rememberActiveThread('space-b', 'thread-2')
    expect(activeThreadIDFor('space-a')).toBe('thread-1')
    expect(activeThreadIDFor('space-b')).toBe('thread-2')
    expect(activeThreadIDFor('space-c')).toBeNull()
  })

  it('ignores empty ids', () => {
    rememberActiveThread('', 'thread-1')
    rememberActiveThread('space-a', '')
    expect(activeThreadIDFor('space-a')).toBeNull()
  })

  it('clears only the matching thread when one is given', () => {
    rememberActiveThread('space-a', 'thread-1')
    forgetActiveThread('space-a', 'thread-2')
    expect(activeThreadIDFor('space-a')).toBe('thread-1')
    forgetActiveThread('space-a', 'thread-1')
    expect(activeThreadIDFor('space-a')).toBeNull()
  })

  it('clears a Space when no thread is given', () => {
    rememberActiveThread('space-a', 'thread-1')
    forgetActiveThread('space-a')
    expect(activeThreadIDFor('space-a')).toBeNull()
  })

  it('remembers the last chat route shown in the session', () => {
    expect(lastChatEntryPath()).toBe('/')
    rememberChatRoute('/s/space-a')
    expect(lastChatEntryPath()).toBe('/s/space-a')
    rememberChatRoute('/s/space-a/t/thread-1')
    expect(lastChatEntryPath()).toBe('/s/space-a/t/thread-1')
    expect(activeThreadIDFor('space-a')).toBe('thread-1')
    rememberChatRoute('/settings')
    expect(lastChatEntryPath()).toBe('/s/space-a/t/thread-1')
  })

  it('falls back to the Space view when the remembered thread is forgotten', () => {
    rememberChatRoute('/s/space-a/t/thread-1')
    forgetActiveThread('space-a', 'thread-1')
    expect(lastChatEntryPath()).toBe('/s/space-a')
  })

  it('keeps the remembered chat route when another thread is forgotten', () => {
    rememberChatRoute('/s/space-a/t/thread-2')
    forgetActiveThread('space-a', 'thread-1')
    expect(lastChatEntryPath()).toBe('/s/space-a/t/thread-2')
  })
})

describe('spaceEntryPath', () => {
  it('falls back to the Space start view without a remembered thread', () => {
    expect(spaceEntryPath('space-a')).toBe('/s/space-a')
  })

  it('returns the encoded thread route when a thread is remembered', () => {
    rememberActiveThread('s/a b', 'thread/1')
    expect(spaceEntryPath('s/a b')).toBe('/s/s%2Fa%20b/t/thread%2F1')
  })
})

describe('spaceActivationPath', () => {
  it('opens the placeholder when activating the current Space from a thread', () => {
    rememberActiveThread('space-a', 'thread-1')
    expect(spaceActivationPath('space-a', 'space-a')).toBe('/s/space-a')
    expect(activeThreadIDFor('space-a')).toBe('thread-1')
  })

  it('resumes the remembered thread when activating another Space', () => {
    rememberActiveThread('space-a', 'thread-1')
    expect(spaceActivationPath('space-a', 'space-b')).toBe('/s/space-a/t/thread-1')
  })

  it('resumes the remembered thread without a current Space', () => {
    rememberActiveThread('space-a', 'thread-1')
    expect(spaceActivationPath('space-a', undefined)).toBe('/s/space-a/t/thread-1')
  })

  it('encodes the placeholder route for the current Space', () => {
    expect(spaceActivationPath('s/a b', 's/a b')).toBe('/s/s%2Fa%20b')
  })
})
