import { describe, expect, it } from 'vitest'
import type {
  ClaraThreadMessage,
  ClaraThreadMessageAssistant,
  ClaraThreadMessageAssistantTool,
} from '@clara/api-contract'
import { summarizeThreadActivity } from './thread-activity'

function user(created: number, synthetic = false): ClaraThreadMessage {
  return {
    id: `user-${created}`,
    type: 'user',
    time: { created },
    text: synthetic ? 'automation' : 'prompt',
    ...(synthetic ? { metadata: { synthetic: true } } : {}),
  }
}

function assistant(
  created: number,
  completed: number | undefined,
  content: ClaraThreadMessageAssistant['content'] = []
): ClaraThreadMessageAssistant {
  return {
    id: `assistant-${created}`,
    type: 'assistant',
    time: { created, ...(completed === undefined ? {} : { completed }) },
    agent: 'build',
    model: { id: 'model', providerID: 'provider' },
    content,
  }
}

function tool(
  id: string,
  status: ClaraThreadMessageAssistantTool['state']['status']
): ClaraThreadMessageAssistantTool {
  return {
    type: 'tool',
    id,
    name: 'read',
    time: { created: 1 },
    state:
      status === 'completed'
        ? { status, input: {}, content: [{ type: 'text', text: 'ok' }] }
        : status === 'error'
          ? { status, input: {}, error: { type: 'error', message: 'failed' } }
          : status === 'running'
            ? { status, input: {}, metadata: {} }
            : { status, input: '{}' },
  }
}

function backgroundTask(created: number): ClaraThreadMessage {
  return {
    id: `task-${created}`,
    type: 'synthetic',
    time: { created },
    text: 'Background command finished',
    metadata: { backgroundTask: { status: 'completed' } },
  }
}

describe('summarizeThreadActivity', () => {
  it('does not count the wait for a background task as active time', () => {
    const messages = [
      user(1_000),
      assistant(2_000, 5_000),
      backgroundTask(600_000),
      assistant(601_000, 602_000),
    ]
    expect(summarizeThreadActivity(messages)).toMatchObject({ turns: 1, activeMs: 4_000 })
    expect(summarizeThreadActivity(messages, { running: true, now: 603_000 })).toMatchObject({
      activeMs: 4_000,
    })
  })

  it('groups assistant work into user-prompt rounds and averages across turns', () => {
    const activity = summarizeThreadActivity([
      user(1_000),
      assistant(2_000, 5_000, [tool('call-1', 'completed'), tool('call-2', 'error')]),
      assistant(6_000, 9_000),
      user(20_000),
      assistant(21_000, 25_000, [tool('call-3', 'completed')]),
    ])

    expect(activity).toEqual({
      turns: 2,
      toolCalls: 3,
      toolContext: 3,
      activeMs: 13_000,
      averageMs: 6_500,
      threadDurationMs: 24_000,
    })
  })

  it('does not let synthetic prompts start a turn', () => {
    const activity = summarizeThreadActivity([
      user(1_000),
      assistant(1_000, 3_000),
      user(4_000, true),
      assistant(4_000, 8_000),
      user(10_000),
      assistant(11_000, 12_000),
    ])

    expect(activity.turns).toBe(2)
    expect(activity.activeMs).toBe(4_000)
    expect(activity.threadDurationMs).toBe(11_000)
  })

  it('counts attempted tools separately from tools that returned context', () => {
    const activity = summarizeThreadActivity([
      user(1_000),
      assistant(1_000, 2_000, [
        tool('call-1', 'completed'),
        tool('call-2', 'running'),
        tool('call-3', 'streaming'),
      ]),
    ])

    expect(activity.toolCalls).toBe(3)
    expect(activity.toolContext).toBe(1)
  })

  it('measures the running final round to now while keeping earlier rounds closed', () => {
    const activity = summarizeThreadActivity(
      [
        user(1_000),
        assistant(1_000, 4_000),
        user(10_000),
        assistant(10_000, 12_000),
        assistant(13_000, undefined),
      ],
      { running: true, now: 18_000 }
    )

    expect(activity.turns).toBe(2)
    expect(activity.activeMs).toBe(11_000)
    expect(activity.averageMs).toBe(5_500)
    expect(activity.threadDurationMs).toBe(17_000)
  })

  it('uses the latest assistant time when an idle round has no completion', () => {
    const activity = summarizeThreadActivity([user(1_000), assistant(3_000, undefined)])

    expect(activity.activeMs).toBe(2_000)
    expect(activity.threadDurationMs).toBe(2_000)
  })

  it('returns zeroed activity for an empty thread', () => {
    expect(summarizeThreadActivity([])).toEqual({
      turns: 0,
      toolCalls: 0,
      toolContext: 0,
      activeMs: 0,
      averageMs: undefined,
      threadDurationMs: undefined,
    })
  })
})
