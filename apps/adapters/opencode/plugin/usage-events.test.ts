import { expect, it } from 'vitest'
import { tokensFromEvent } from './usage-events.ts'

it('reads final usage from a session step event', () => {
  expect(
    tokensFromEvent({
      type: 'session.step.ended',
      data: {
        sessionID: 'ses_1',
        assistantMessageID: 'msg_1',
        tokens: { input: 100, output: 20, reasoning: 5, cache: { read: 30, write: 2 } },
      },
    })
  ).toEqual({
    sessionID: 'ses_1',
    messageID: 'msg_1',
    usage: { input: 100, output: 20, reasoning: 5, cache: { read: 30, write: 2 } },
    final: true,
  })
})

it('reads streaming usage from a message event', () => {
  expect(
    tokensFromEvent({
      type: 'message.updated',
      properties: {
        sessionID: 'ses_1',
        info: {
          role: 'assistant',
          id: 'msg_1',
          tokens: { input: 50, output: 5 },
          time: { completed: 1 },
        },
      },
    })
  ).toEqual({
    sessionID: 'ses_1',
    messageID: 'msg_1',
    usage: { input: 50, output: 5 },
    final: true,
  })
})

it('ignores events without assistant usage', () => {
  expect(tokensFromEvent({ type: 'session.step.ended', data: {} })).toBe(undefined)
  expect(tokensFromEvent({ type: 'message.updated', properties: { info: { role: 'user' } } })).toBe(
    undefined
  )
  expect(tokensFromEvent({ type: 'session.status' })).toBe(undefined)
})
