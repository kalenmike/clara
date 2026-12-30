import { describe, expect, it } from 'vitest'
import {
  isPersonMessage,
  messageOrigin,
  messageOriginName,
  readBackgroundTask,
  readCommand,
} from '../src/message-origin.ts'

describe('messageOrigin', () => {
  it('attributes an untagged user message to the person', () => {
    expect(messageOrigin({ type: 'user' })).toEqual({ kind: 'user' })
    expect(isPersonMessage({ type: 'user' })).toBe(true)
  })

  it('reads the older automation marker', () => {
    expect(messageOrigin({ type: 'user', metadata: { synthetic: true } })).toEqual({
      kind: 'automation',
    })
    expect(messageOrigin({ type: 'user', metadata: { synthetic: 'true' } })).toEqual({
      kind: 'user',
    })
  })

  it('prefers an explicit origin', () => {
    const origin = { kind: 'agent' as const, label: 'reviewer' }
    expect(messageOrigin({ type: 'user', origin })).toEqual(origin)
    expect(isPersonMessage({ type: 'user', origin })).toBe(false)
  })

  it('leaves untagged notices and replies without an origin', () => {
    expect(messageOrigin({ type: 'synthetic' })).toBeUndefined()
    expect(messageOrigin({ type: 'assistant' })).toBeUndefined()
    expect(isPersonMessage({ type: 'synthetic', origin: { kind: 'user' } })).toBe(false)
  })

  it('names the harness when one is known', () => {
    expect(messageOriginName({ kind: 'harness' }, 'Claude Code')).toBe('Claude Code')
    expect(messageOriginName({ kind: 'harness' })).toBe('Harness')
  })
})

describe('readCommand', () => {
  it('reads the name and drops malformed arguments', () => {
    const read = (command: unknown, type = 'user') => readCommand({ type, metadata: { command } })
    expect(read({ name: 'review', arguments: 'for web' })).toEqual({
      name: 'review',
      arguments: 'for web',
    })
    expect(read({ name: 'review', arguments: 4 })).toEqual({ name: 'review' })
    expect(read({ arguments: 'for web' })).toBeUndefined()
    expect(read('review')).toBeUndefined()
    expect(read({ name: 'review' }, 'synthetic')).toBeUndefined()
  })
})

describe('readBackgroundTask', () => {
  it('keeps known fields and drops malformed ones', () => {
    expect(
      readBackgroundTask({
        type: 'synthetic',
        metadata: { backgroundTask: { status: 'odd', taskID: 't1', command: 4, note: '' } },
      })
    ).toEqual({ taskID: 't1' })
  })

  it('ignores user messages and other synthetics', () => {
    expect(readBackgroundTask({ type: 'synthetic' })).toBeUndefined()
    expect(
      readBackgroundTask({ type: 'user', metadata: { backgroundTask: { status: 'failed' } } })
    ).toBeUndefined()
  })
})
