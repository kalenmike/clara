import { describe, expect, it } from 'vitest'
import type {
  ClaraSessionMessageAssistant,
  ClaraSessionMessageAssistantTool,
  ClaraSessionMessage,
  ClaraSessionMessageLocationSwitched,
  ClaraSessionMessageSynthetic,
  ClaraSessionMessageUser,
} from '@clara/api-contract'
import { buildTimeline } from './timeline'
import type { Verbosity } from './verbosity'

function user(text: string, created = 1): ClaraSessionMessageUser {
  return { id: `user-${created}`, type: 'user', time: { created }, text }
}

function locationSwitched(
  directory: string,
  created = 4,
  subpath?: string
): ClaraSessionMessageLocationSwitched {
  return {
    id: `location-${created}`,
    type: 'location-switched',
    time: { created },
    location: { directory },
    ...(subpath ? { subpath } : {}),
  }
}

function synthetic(
  description: string | undefined,
  metadata: ClaraSessionMessageSynthetic['metadata'],
  created = 2,
  text = 'model text'
): ClaraSessionMessageSynthetic {
  return {
    id: `synthetic-${created}`,
    type: 'synthetic',
    time: { created },
    text,
    description,
    metadata,
  }
}

function assistant(
  content: ClaraSessionMessageAssistant['content'],
  created = 3
): ClaraSessionMessageAssistant {
  return {
    id: `assistant-${created}`,
    type: 'assistant',
    time: { created },
    agent: 'build',
    model: { id: 'model', providerID: 'provider' },
    content,
  }
}

function priced(
  message: ClaraSessionMessageAssistant,
  input: number,
  output: number,
  cost = 0
): ClaraSessionMessageAssistant {
  return {
    ...message,
    tokens: { input, output, reasoning: 0, cache: { read: 0, write: 0 } },
    cost,
  }
}

function toolPart(id: string): ClaraSessionMessageAssistantTool {
  return {
    type: 'tool',
    id,
    name: 'read',
    time: { created: 3, completed: 4 },
    state: {
      status: 'completed',
      input: {},
      content: [{ type: 'text', text: 'ok' }],
      metadata: {},
    },
  }
}

function questionTool(
  answers: string[][] | undefined,
  status: 'completed' | 'error' = 'completed'
): ClaraSessionMessageAssistantTool {
  const input = {
    questions: [
      { header: 'Runtime', question: 'Which runtime?' },
      { header: 'Features', question: 'Which features?' },
    ],
  }
  return {
    type: 'tool',
    id: 'question-1',
    name: 'question',
    time: { created: 3, completed: 4 },
    state:
      status === 'completed'
        ? {
            status,
            input,
            content: [{ type: 'text', text: 'ok' }],
            metadata: answers ? { answers } : {},
          }
        : {
            status,
            input,
            error: { type: 'aborted', message: 'dismissed' },
            metadata: {},
          },
  }
}

const FOCUS_ONLY = { focus: true, activity: false, debug: false }
const ACTIVITY_ON = { focus: true, activity: true, debug: false }
const DEBUG_ON = { focus: true, activity: false, debug: true }

function timeline(
  messages: ClaraSessionMessage[],
  verbosity: Verbosity = FOCUS_ONLY,
  streaming = false
) {
  return buildTimeline(messages, { verbosity, streaming })
}

describe('buildTimeline', () => {
  it('renders Clara synthetic input as a system event', () => {
    const items = timeline([synthetic('Requested a plan', { clara: { kind: 'plan-request' } })])

    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      type: 'event',
      event: {
        kind: 'plan-request',
        title: 'Plan',
        message: 'Requested a plan',
        time: 2,
      },
    })
  })

  it('renders a saved-draft start as a system event', () => {
    const items = timeline([
      synthetic('User confirmed. Starting saved draft.', { clara: { kind: 'draft-start' } }),
    ])

    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      type: 'event',
      event: {
        kind: 'draft-start',
        title: 'Confirmation',
        message: 'User confirmed. Starting saved draft.',
        actor: 'user',
        preview: 'Confirmed. Start saved draft.',
        time: 2,
      },
    })
  })

  it('renders a location switch as a system event with the new path', () => {
    const items = timeline(
      [user('Go'), locationSwitched('/home/me/worktrees/feature', 4, '../worktrees/feature')],
      DEBUG_ON
    )

    expect(items[1]).toMatchObject({
      type: 'event',
      event: {
        kind: 'location-switched',
        title: 'Navigation',
        message: 'Location changed to ../worktrees/feature',
        time: 4,
      },
    })
  })

  it('keeps a system reminder behind the internal toggle', () => {
    const message = synthetic(
      undefined,
      undefined,
      2,
      '<system-reminder>\nYou are in Plan mode.\n</system-reminder>'
    )
    const expected = [
      {
        type: 'event',
        key: 'event:synthetic-2',
        event: {
          id: 'synthetic-2',
          kind: 'system-reminder',
          title: 'Announcement',
          message: 'You are in Plan mode.',
          time: 2,
        },
      },
    ]

    expect(timeline([message])).toEqual([])
    expect(timeline([message], DEBUG_ON)).toEqual(expected)
  })

  it('keeps untagged synthetic messages behind the internal toggle', () => {
    const messages = [synthetic('Background job finished', undefined)]

    expect(timeline(messages)).toEqual([])
    expect(timeline(messages, DEBUG_ON)).toEqual([
      { type: 'message', key: 'message:synthetic-2', message: messages[0] },
    ])
  })

  it('turns a question-only assistant turn into an answer event', () => {
    const items = timeline([assistant([questionTool([['Bun'], ['TypeScript']])])])

    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      type: 'event',
      event: {
        kind: 'question-answer',
        title: 'Questions',
        message: 'Answered 2 questions.',
        actor: 'user',
        preview: 'Answered 2 questions.',
        time: 4,
      },
    })
    expect(items[0]?.type === 'event' ? items[0].event.detail : '').toContain(
      'Q: Which runtime?\nA: Bun'
    )
  })

  it('keeps assistant text and appends the answer event', () => {
    const items = timeline([
      assistant([{ type: 'text', text: 'I need two details.' }, questionTool([['Bun'], []])]),
    ])

    expect(items).toHaveLength(2)
    expect(items[0]).toMatchObject({ type: 'message' })
    if (items[0]?.type === 'message' && items[0].message.type === 'assistant') {
      expect(items[0].message.content).toHaveLength(1)
      expect(items[0].message.content[0]).toMatchObject({ type: 'text' })
    }
    expect(items[1]).toMatchObject({
      type: 'event',
      event: {
        title: 'Questions',
        message: 'Answered 1 question.',
        preview: 'Answered 1 question.',
      },
    })
    expect(items[1]?.type === 'event' ? items[1].event.detail : '').toContain(
      'Q: Which features?\nA: Unanswered'
    )
  })

  it('labels a cancelled question as dismissed', () => {
    const items = timeline([assistant([questionTool(undefined, 'error')])])

    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      type: 'event',
      event: {
        kind: 'question-dismissed',
        title: 'Questions',
        message: 'Question dismissed.',
        preview: 'Question dismissed.',
      },
    })
  })

  it('does not emit an answer event while the question is running', () => {
    const running: ClaraSessionMessageAssistantTool = {
      ...questionTool(undefined),
      state: {
        status: 'running',
        input: { questions: [{ question: 'Which runtime?' }] },
        metadata: {},
      },
    }
    const items = timeline([assistant([running])], FOCUS_ONLY, true)

    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ type: 'message' })
  })

  it('leaves ordinary conversation untouched', () => {
    const messages = [user('Hello'), assistant([{ type: 'text', text: 'Hi' }])]
    const items = timeline(messages)

    expect(items.map((item) => item.type)).toEqual(['message', 'message'])
    expect(items.map((item) => (item.type === 'message' ? item.message.id : ''))).toEqual([
      'user-1',
      'assistant-3',
    ])
  })

  it('rolls hidden steps into the next visible reply', () => {
    const hidden = priced(
      assistant([{ type: 'reasoning', text: 'planning' }, toolPart('tool-1')], 3),
      100,
      10,
      0.01
    )
    const reply = priced(assistant([{ type: 'text', text: 'Done' }], 4), 50, 5, 0.02)

    const items = timeline([user('Go'), hidden, reply])
    const message = items[1]

    expect(message?.type).toBe('message')
    if (message?.type !== 'message') return
    expect(message.message.id).toBe('assistant-4')
    expect(message.usageSummary).toEqual({
      chars: 8,
      input: 150,
      output: 15,
      cost: 0.03,
      costEstimated: false,
      tools: 1,
      turns: 2,
      hasTokens: true,
    })
  })

  it('gives each visible reply only the hidden work since the previous reply', () => {
    const firstHidden = priced(assistant([{ type: 'reasoning', text: 'first' }], 2), 10, 1)
    const firstReply = priced(assistant([{ type: 'text', text: 'First' }], 3), 20, 2)
    const secondHidden = priced(assistant([{ type: 'reasoning', text: 'second' }], 4), 30, 3)
    const secondReply = priced(assistant([{ type: 'text', text: 'Second' }], 5), 40, 4)

    const items = timeline([user('Go'), firstHidden, firstReply, secondHidden, secondReply])
    const messages = items.flatMap((item) =>
      item.type === 'message' && item.message.type === 'assistant' ? [item] : []
    )

    expect(messages.map((item) => item.message.id)).toEqual(['assistant-3', 'assistant-5'])
    expect(messages[0]?.usageSummary).toMatchObject({ turns: 2, input: 30, output: 3 })
    expect(messages[1]?.usageSummary).toMatchObject({ turns: 2, input: 70, output: 7 })
  })

  it('keeps a trailing thinking row for hidden work with no reply', () => {
    const hidden = priced(
      assistant([{ type: 'reasoning', text: 'working' }, toolPart('tool-1')], 3),
      100,
      10,
      0.01
    )

    const items = timeline([user('Go'), hidden])

    expect(items[1]).toMatchObject({
      type: 'hidden-activity',
      streaming: false,
      summary: {
        chars: 7,
        tools: 1,
        turns: 1,
        input: 100,
        output: 10,
        cost: 0.01,
        costEstimated: false,
      },
    })
  })

  it('marks a trailing thinking row as live while the run is streaming', () => {
    const hidden = assistant([{ type: 'reasoning', text: 'working' }], 3)
    const items = timeline([user('Go'), hidden], FOCUS_ONLY, true)

    expect(items[1]).toMatchObject({
      type: 'hidden-activity',
      streaming: true,
      summary: { turns: 1 },
    })
  })

  it('keeps one thinking row when a system event splits hidden work', () => {
    const before = priced(
      assistant([{ type: 'reasoning', text: 'first' }, toolPart('tool-1')], 3),
      100,
      10,
      0.01
    )
    const event = synthetic('User confirmed. Starting work.', { clara: { kind: 'build-start' } }, 4)
    const after = priced(assistant([{ type: 'reasoning', text: 'second' }], 5), 200, 20, 0.02)

    const items = timeline([user('Go'), before, event, after])

    expect(items.map((item) => item.type)).toEqual(['message', 'event', 'hidden-activity'])
    expect(items[2]).toMatchObject({
      type: 'hidden-activity',
      streaming: false,
      summary: {
        chars: 11,
        tools: 1,
        turns: 2,
        input: 300,
        output: 30,
        cost: 0.03,
      },
    })
  })

  it('keeps one thinking row across a location switch', () => {
    const before = priced(assistant([{ type: 'reasoning', text: 'first' }], 3), 100, 10)
    const after = priced(assistant([{ type: 'reasoning', text: 'second' }], 5), 200, 20)

    const items = timeline(
      [user('Go'), before, locationSwitched('/home/me/worktrees/feature'), after],
      DEBUG_ON
    )

    expect(items.map((item) => item.type)).toEqual(['message', 'event', 'hidden-activity'])
    expect(items[2]).toMatchObject({
      type: 'hidden-activity',
      summary: { turns: 2, chars: 11, input: 300, output: 30 },
    })
  })

  it('closes trailing hidden work before the next prompt', () => {
    const hidden = priced(assistant([{ type: 'reasoning', text: 'working' }], 3), 100, 10)

    const items = timeline([user('Go'), hidden, user('Again', 9)])

    expect(items.map((item) => item.type)).toEqual(['message', 'hidden-activity', 'message'])
  })

  it('includes hidden internals from a visible reply', () => {
    const reply = priced(
      assistant(
        [
          { type: 'reasoning', text: 'checking' },
          toolPart('tool-1'),
          { type: 'text', text: 'Done' },
        ],
        3
      ),
      50,
      5,
      0.02
    )

    const items = timeline([user('Go'), reply])

    expect(items[1]).toMatchObject({
      type: 'message',
      usageSummary: {
        chars: 8,
        tools: 1,
        turns: 1,
        input: 50,
        output: 5,
        cost: 0.02,
        costEstimated: false,
      },
    })
  })

  it('uses an estimator for a visible message cost', () => {
    const reply = priced(assistant([{ type: 'text', text: 'Done' }], 9), 100, 10, 0.01)

    const items = buildTimeline([user('Go'), reply], {
      verbosity: FOCUS_ONLY,
      streaming: false,
      estimateCost: () => 0.02,
    })

    expect(items[1]).toMatchObject({
      type: 'message',
      displayCost: { value: 0.02, estimated: true },
    })
  })

  it('falls back to the reported message cost when the estimator has no price', () => {
    const reply = priced(assistant([{ type: 'text', text: 'Done' }], 9), 100, 10, 0.01)

    const items = buildTimeline([user('Go'), reply], {
      verbosity: FOCUS_ONLY,
      streaming: false,
      estimateCost: () => undefined,
    })

    expect(items[1]).toMatchObject({
      type: 'message',
      displayCost: { value: 0.01, estimated: false },
    })
  })

  it('does not summarize when Activity is on', () => {
    const hidden = assistant([{ type: 'reasoning', text: 'planning' }], 3)
    const reply = assistant([{ type: 'text', text: 'Done' }], 4)

    const items = timeline([user('Go'), hidden, reply], ACTIVITY_ON)

    expect(items.map((item) => item.type)).toEqual(['message', 'message', 'message'])
    expect(items.every((item) => item.type !== 'message' || !item.usageSummary)).toBe(true)
  })

  it('shows only activity content when Focus is off', () => {
    const reply = assistant(
      [{ type: 'text', text: 'Done' }, { type: 'reasoning', text: 'checking' }, toolPart('tool-1')],
      3
    )

    const items = timeline([user('Go'), reply], { focus: false, activity: true, debug: false })

    expect(items).toHaveLength(1)
    expect(items[0]?.type).toBe('message')
    expect(items[0]?.type === 'message' ? items[0].message.id : '').toBe('assistant-3')
  })

  it('hides question events when Focus is off', () => {
    const items = timeline([assistant([questionTool([['Bun']])])], {
      focus: false,
      activity: true,
      debug: false,
    })

    expect(items).toEqual([])
  })

  it('renders agent changes at Debug only', () => {
    const message: ClaraSessionMessage = {
      id: 'agent-1',
      type: 'agent-switched',
      time: { created: 2 },
      agent: 'plan',
      previous: 'build',
    }

    expect(timeline([message])).toEqual([])
    expect(timeline([message], DEBUG_ON)).toEqual([
      { type: 'message', key: 'message:agent-1', message },
    ])
  })

  it('suppresses the thinking summary when Focus is off', () => {
    const hidden = assistant([{ type: 'reasoning', text: 'planning' }], 3)
    const event = locationSwitched('/home/me/worktrees/feature', 4)

    const items = timeline([hidden, event], { focus: false, activity: false, debug: true })

    expect(items.map((item) => item.type)).toEqual(['event'])
  })

  it('keeps the old footer for a plain reply', () => {
    const reply = priced(assistant([{ type: 'text', text: 'Done' }], 3), 50, 5, 0.02)
    const items = timeline([user('Go'), reply])

    expect(items[1]).toMatchObject({ type: 'message', usageSummary: undefined })
  })
})
