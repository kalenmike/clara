import { describe, expect, it, vi } from 'vitest'
import type {
  ClaraThreadMessage,
  ClaraThreadMessageAssistant,
  ClaraThreadMessageUser,
} from '@clara/api-contract'
import { messageSpeechFor, speechTextForMessage } from './message-speech'

function assistant(text: string): ClaraThreadMessageAssistant {
  return {
    id: 'a1',
    type: 'assistant',
    time: { created: 1, completed: 2 },
    agent: 'build',
    model: { id: 'm', providerID: 'p' },
    content: [{ type: 'text', text }],
  }
}

function user(text: string): ClaraThreadMessageUser {
  return { id: 'u1', type: 'user', time: { created: 1 }, text }
}

describe('message speech visibility and toggle', () => {
  it('is offered only for speakable assistant messages', () => {
    const onToggle = vi.fn()
    expect(
      messageSpeechFor({ message: assistant('hello'), available: true, onToggle })
    ).toMatchObject({ speaking: false })
    expect(
      messageSpeechFor({ message: assistant('   '), available: true, onToggle })
    ).toBeUndefined()
    expect(
      messageSpeechFor({ message: assistant('hello'), available: false, onToggle })
    ).toBeUndefined()
    expect(messageSpeechFor({ message: user('hello'), available: true, onToggle })).toBeUndefined()

    const toolOnly: ClaraThreadMessage = {
      id: 'a2',
      type: 'assistant',
      time: { created: 1, completed: 2 },
      agent: 'build',
      model: { id: 'm', providerID: 'p' },
      content: [
        {
          id: 'tool-1',
          type: 'tool',
          name: 'read',
          state: { status: 'running', input: {}, metadata: {} },
          time: { created: 1 },
        },
      ],
    }
    expect(messageSpeechFor({ message: toolOnly, available: true, onToggle })).toBeUndefined()
    const system: ClaraThreadMessage = {
      id: 's1',
      type: 'system',
      time: { created: 1 },
      text: 'note',
    }
    expect(messageSpeechFor({ message: system, available: true, onToggle })).toBeUndefined()
  })

  it('toggles the message it belongs to and reports the speaking state', () => {
    const onToggle = vi.fn()
    const message = assistant('hello')
    const idle = messageSpeechFor({ message, available: true, onToggle })
    idle?.onToggle()
    expect(onToggle).toHaveBeenCalledWith(message)

    const speaking = messageSpeechFor({
      message,
      available: true,
      speakingMessageID: 'a1',
      onToggle,
    })
    expect(speaking?.speaking).toBe(true)
    const other = messageSpeechFor({
      message,
      available: true,
      speakingMessageID: 'other',
      onToggle,
    })
    expect(other?.speaking).toBe(false)
  })

  it('extracts rendered speech text from assistant replies', () => {
    expect(speechTextForMessage(assistant('**bold** `code`'))).toBe('bold code')
    expect(speechTextForMessage(assistant('```ts\nconst x = 1\n```'))).toBe('TypeScript code here.')
    expect(speechTextForMessage(user('**bold**'))).toBeNull()
  })
})
