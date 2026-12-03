import { describe, expect, it } from 'vitest'
import type { ClaraSessionMessage } from '@clara/api-contract'
import {
  laterMessageCount,
  promptFilesFromAttachments,
  promptFilesFromUserMessage,
  withoutRevertedMessages,
} from './session-revert'

function user(id: string, created: number) {
  return { id, type: 'user' as const, text: id, time: { created } }
}

function assistant(id: string, created: number) {
  return {
    id,
    type: 'assistant' as const,
    agent: 'build',
    model: { id: 'model', providerID: 'provider' },
    content: [],
    time: { created },
  }
}

const MESSAGES: ClaraSessionMessage[] = [user('m1', 1), assistant('m2', 2), user('m3', 3)]

describe('withoutRevertedMessages', () => {
  it('removes the boundary and everything after it', () => {
    expect(withoutRevertedMessages(MESSAGES, { messageID: 'm2' })).toEqual([MESSAGES[0]])
  })

  it('keeps the transcript when the boundary is not loaded', () => {
    expect(withoutRevertedMessages(MESSAGES, { messageID: 'missing' })).toEqual(MESSAGES)
  })

  it('keeps the transcript when nothing is reverted', () => {
    expect(withoutRevertedMessages(MESSAGES, undefined)).toEqual(MESSAGES)
  })
})

describe('laterMessageCount', () => {
  it('counts the messages a replacement removes', () => {
    expect(laterMessageCount(MESSAGES, 'm1')).toBe(2)
    expect(laterMessageCount(MESSAGES, 'm3')).toBe(0)
    expect(laterMessageCount(MESSAGES, 'missing')).toBe(0)
  })
})

describe('promptFilesFromUserMessage', () => {
  it('rebuilds inline data URLs and keeps file URIs', () => {
    const message = {
      ...user('m1', 1),
      text: 'With files',
      files: [
        {
          data: 'aGVsbG8=',
          mime: 'text/plain',
          source: { type: 'inline' as const },
          name: 'notes.txt',
        },
        {
          data: '',
          mime: 'text/plain',
          source: { type: 'uri' as const, uri: '/repo/README.md' },
          name: 'README.md',
        },
      ],
    }

    expect(promptFilesFromUserMessage(message)).toEqual([
      { uri: 'data:text/plain;base64,aGVsbG8=', name: 'notes.txt' },
      { uri: '/repo/README.md', name: 'README.md' },
    ])
  })

  it('handles a prompt without attachments', () => {
    expect(promptFilesFromAttachments(undefined)).toEqual([])
    expect(promptFilesFromUserMessage(user('m1', 1))).toEqual([])
  })
})
