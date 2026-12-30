import { describe, expect, it } from 'vitest'
import { ClaraApiError } from '@clara/sdk'
import {
  chatReturnPath,
  isMasterControlShortcut,
  looksLikeThreadReference,
  matchesCommand,
  parseThreadReference,
  threadLookupError,
  ThreadWithoutSpaceError,
  type MasterControlKeyEvent,
} from './master-control'

const ID = '3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b'

function keyEvent(input: Partial<MasterControlKeyEvent> = {}): MasterControlKeyEvent {
  return {
    key: 'p',
    ctrlKey: true,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    defaultPrevented: false,
    isComposing: false,
    ...input,
  }
}

describe('isMasterControlShortcut', () => {
  it('accepts Ctrl+P and Command+P', () => {
    expect(isMasterControlShortcut(keyEvent())).toBe(true)
    expect(isMasterControlShortcut(keyEvent({ key: 'P', ctrlKey: false, metaKey: true }))).toBe(
      true
    )
  })

  it.each([
    { ctrlKey: false },
    { shiftKey: true },
    { altKey: true },
    { key: 'o' },
    { defaultPrevented: true },
    { isComposing: true },
  ])('ignores %o', (input) => {
    expect(isMasterControlShortcut(keyEvent(input))).toBe(false)
  })
})

describe('thread references', () => {
  it.each([
    [`  ${ID}\n`, ID],
    [ID.toUpperCase(), ID],
    [`https://clara.example/s/space-1/t/${ID}?x=1#part`, ID],
    [`/s/space-1/t/${ID}/`, ID],
    ['/s/space-1/t/a%20b', 'a b'],
    [' Legacy_ID ', 'Legacy_ID'],
    ['   ', ''],
  ])('parses %j', (text, id) => {
    expect(parseThreadReference(text)).toBe(id)
  })

  it('recognizes only unmistakable references in a general search', () => {
    expect(looksLikeThreadReference(` ${ID} `)).toBe(true)
    expect(looksLikeThreadReference(`https://clara.example/s/a/t/b`)).toBe(true)
    expect(looksLikeThreadReference('settings')).toBe(false)
    expect(looksLikeThreadReference(ID.slice(0, 12))).toBe(false)
  })
})

describe('threadLookupError', () => {
  it('explains an unknown thread and keeps other messages', () => {
    expect(threadLookupError(new ClaraApiError(404, 'thread_unknown', 'raw'))).toContain(
      'No thread with that ID'
    )
    expect(threadLookupError(new ClaraApiError(503, 'harness_offline', 'Offline'))).toBe('Offline')
    expect(threadLookupError(new ThreadWithoutSpaceError())).toContain('not in a Space')
    expect(threadLookupError('boom')).toContain('Try again')
  })
})

describe('chatReturnPath', () => {
  it.each(['/', '/s/space-1', '/s/space-1/t/thread-1'])('is absent on %s', (pathname) => {
    expect(chatReturnPath({ pathname, state: { from: '/s/space-2' } })).toBeNull()
  })

  it('returns to the chat route the person came from', () => {
    const from = '/s/space-1/t/thread-1?tab=files#summary'
    expect(chatReturnPath({ pathname: '/settings/spaces', state: { from } })).toBe(from)
  })

  it.each([null, {}, { from: '/running' }, { from: 'https://example.com/s/a' }])(
    'falls back to the start view for state %j',
    (state) => {
      expect(chatReturnPath({ pathname: '/hub', state })).toBe('/')
    }
  )

  it('returns to the remembered chat route when history state is absent', () => {
    const fallback = '/s/space-1/t/thread-1'
    expect(chatReturnPath({ pathname: '/settings', state: null }, fallback)).toBe(fallback)
    expect(chatReturnPath({ pathname: '/settings', state: { from: '/running' } }, fallback)).toBe(
      fallback
    )
  })
})

describe('matchesCommand', () => {
  it('matches words across the label and keywords', () => {
    const command = { label: 'Find thread…', keywords: 'open id' }
    expect(matchesCommand(command, '')).toBe(true)
    expect(matchesCommand(command, 'THREAD id')).toBe(true)
    expect(matchesCommand(command, 'thread settings')).toBe(false)
  })
})
