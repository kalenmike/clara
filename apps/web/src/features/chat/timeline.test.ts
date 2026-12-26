import { describe, expect, it } from 'vitest'
import type {
  ClaraThreadMessageAssistant,
  ClaraThreadMessageAssistantTool,
  ClaraThreadMessage,
  ClaraThreadMessageLocationSwitched,
  ClaraThreadMessageSynthetic,
  ClaraThreadMessageUser,
} from '@clara/api-contract'
import { buildTimeline } from './timeline'
import type { Verbosity } from './verbosity'

function user(text: string, created = 1): ClaraThreadMessageUser {
  return { id: `user-${created}`, type: 'user', time: { created }, text }
}

function locationSwitched(
  directory: string,
  created = 4,
  subpath?: string
): ClaraThreadMessageLocationSwitched {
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
  metadata: ClaraThreadMessageSynthetic['metadata'],
  created = 2,
  text = 'model text'
): ClaraThreadMessageSynthetic {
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
  content: ClaraThreadMessageAssistant['content'],
  created = 3
): ClaraThreadMessageAssistant {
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
  message: ClaraThreadMessageAssistant,
  input: number,
  output: number,
  cost = 0
): ClaraThreadMessageAssistant {
  return {
    ...message,
    tokens: { input, output, reasoning: 0, cache: { read: 0, write: 0 } },
    cost,
  }
}

function toolPart(id: string): ClaraThreadMessageAssistantTool {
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
): ClaraThreadMessageAssistantTool {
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

const BASE = { activity: false, debug: false }
const ACTIVITY_ON = { activity: true, debug: false }
const DEBUG_ON = { activity: false, debug: true }

function timeline(messages: ClaraThreadMessage[], verbosity: Verbosity = BASE, streaming = false) {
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

  it('always shows a finished background task', () => {
    const message = synthetic(
      'Background command "Check" failed with exit code 1',
      { backgroundTask: { status: 'failed', command: 'pnpm check' } },
      2,
      'Background command "Check" failed with exit code 1\nStatus: failed'
    )
    expect(timeline([{ ...message, origin: { kind: 'harness' } }])).toMatchObject([
      {
        type: 'event',
        event: {
          kind: 'background-task',
          message: 'Background command "Check" failed with exit code 1',
          task: { status: 'failed', command: 'pnpm check' },
        },
      },
    ])
  })

  it('shows other harness notices with Activity only', () => {
    const message = {
      ...synthetic(undefined, undefined, 2, 'Deploy finished'),
      origin: { kind: 'harness' as const, label: 'slack' },
    }
    expect(timeline([message], DEBUG_ON)).toEqual([])
    expect(timeline([message], { activity: true, debug: false })).toMatchObject([
      { type: 'event', event: { kind: 'harness-notice', title: 'Harness · slack' } },
    ])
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
    const running: ClaraThreadMessageAssistantTool = {
      ...questionTool(undefined),
      state: {
        status: 'running',
        input: { questions: [{ question: 'Which runtime?' }] },
        metadata: {},
      },
    }
    const items = timeline([assistant([running])], BASE, true)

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
      cacheRead: 0,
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

  it('drops idle trailing hidden work from the feed', () => {
    const hidden = priced(
      assistant([{ type: 'reasoning', text: 'working' }, toolPart('tool-1')], 3),
      100,
      10,
      0.01
    )

    const items = timeline([user('Go'), hidden])

    expect(items.map((item) => item.type)).toEqual(['message'])
  })

  it('keeps the typing dots while hidden work is streaming', () => {
    const hidden = assistant([{ type: 'reasoning', text: 'working' }], 3)
    const items = timeline([user('Go'), hidden], BASE, true)

    expect(items[1]).toMatchObject({ type: 'hidden-activity', key: 'hidden:live' })
  })

  it('counts only the steps after the last reply in the live usage', () => {
    const reply = priced(assistant([{ type: 'text', text: 'On it' }], 3), 100, 10, 0.01)
    const first = priced(assistant([toolPart('tool-1')], 4), 200, 20, 0.02)
    const second = priced(assistant([toolPart('tool-2')], 5), 300, 30, 0.03)

    const live = timeline([user('Go'), reply, first, second], BASE, true).at(-1)

    expect(live).toMatchObject({
      type: 'hidden-activity',
      usageSummary: { input: 500, output: 50, tools: 2, turns: 2, costEstimated: false },
    })
  })

  it('estimates the live cost when the reported cost is zero', () => {
    const hidden = priced(assistant([toolPart('tool-1')], 3), 100, 10, 0)
    const live = buildTimeline([user('Go'), hidden], {
      verbosity: BASE,
      streaming: true,
      estimateCost: () => 0.5,
    }).at(-1)

    expect(live).toMatchObject({ usageSummary: { cost: 0.5, costEstimated: true } })
  })

  it('hides the live cost when a zero cost cannot be estimated', () => {
    const hidden = priced(assistant([toolPart('tool-1')], 3), 100, 10, 0)
    const live = buildTimeline([user('Go'), hidden], {
      verbosity: BASE,
      streaming: true,
      estimateCost: () => undefined,
    }).at(-1)

    expect(live).toMatchObject({ usageSummary: { cost: undefined, costEstimated: false } })
  })

  it('keeps the typing dots below a prompt the agent has not received', () => {
    const hidden = priced(assistant([toolPart('tool-1')], 3), 100, 10)
    const pending = user('One more thing', 9)
    const items = buildTimeline([user('Go'), hidden, pending], {
      verbosity: BASE,
      streaming: true,
      pendingMessageIDs: new Set([pending.id]),
    })

    expect(items.map((item) => item.type)).toEqual(['message', 'message', 'hidden-activity'])
  })

  describe('live row without hidden steps', () => {
    const text = { type: 'text' as const, text: 'Let me look.' }
    const running: ClaraThreadMessageAssistantTool = {
      ...toolPart('tool-1'),
      time: { created: 3 },
      state: { status: 'running', input: {}, metadata: {} },
    }
    const ended = (message: ClaraThreadMessageAssistant): ClaraThreadMessageAssistant => ({
      ...message,
      time: { ...message.time, completed: message.time.created + 1 },
    })
    const live = (messages: ClaraThreadMessage[], pending: string[] = [], verbosity = BASE) =>
      buildTimeline(messages, {
        verbosity,
        streaming: true,
        pendingMessageIDs: new Set(pending),
      }).filter((item) => item.type === 'hidden-activity')

    it('shows the dots before the first step and keeps their key after it', () => {
      const prompt = user('Go')
      const waiting = live([prompt])

      expect(waiting).toMatchObject([{ usageSummary: { hasTokens: false, cost: 0, tools: 0 } }])
      expect(live([prompt], [prompt.id])).toEqual(waiting)
      expect(live([prompt, assistant([])])[0]?.key).toBe(waiting[0]?.key)
    })

    it('shows the dots when a new prompt follows a finished reply', () => {
      const next = user('Again', 9)
      const messages = [user('Go'), ended(assistant([text])), next]

      expect(live(messages, [next.id])).toHaveLength(1)
      expect(live(messages)).toHaveLength(1)
    })

    it('shows the dots when a background task result starts a run', () => {
      const result = synthetic('Done', { backgroundTask: { status: 'completed' } }, 9)

      expect(live([user('Go'), ended(assistant([text])), result])).toHaveLength(1)
    })

    it('shows the dots while a reply runs a tool and until the next step', () => {
      expect(live([user('Go'), assistant([text, running])])).toHaveLength(1)
      expect(live([user('Go'), ended(assistant([text, toolPart('tool-1')]))])).toHaveLength(1)
    })

    it('hides the dots while text streams and after the final reply', () => {
      const queued = user('One more thing', 9)

      expect(live([user('Go'), assistant([text])])).toEqual([])
      expect(live([user('Go'), assistant([text]), queued], [queued.id])).toEqual([])
      expect(live([user('Go'), ended(assistant([text]))])).toEqual([])
    })

    it('hides the dots while a question waits for an answer', () => {
      const open: ClaraThreadMessageAssistantTool = {
        ...questionTool(undefined),
        state: { status: 'running', input: {}, metadata: {} },
      }

      expect(live([user('Go'), assistant([text, open])])).toEqual([])
      expect(live([user('Go'), assistant([text, questionTool([['Bun'], []])])])).toHaveLength(1)
    })

    it('hides the dots while an approval or question is open', () => {
      for (const content of [[text, running], [running]]) {
        const items = buildTimeline([user('Go'), assistant(content)], {
          verbosity: BASE,
          streaming: true,
          awaitingInput: true,
        })
        expect(items.some((item) => item.type === 'hidden-activity')).toBe(false)
      }
    })

    it('stays hidden when idle or while Activity shows the steps', () => {
      expect(timeline([user('Go')]).map((item) => item.type)).toEqual(['message'])
      expect(live([user('Go')], [], { ...BASE, activity: true })).toEqual([])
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

    const items = timeline([user('Go'), before, event, after], BASE, true)

    expect(items.map((item) => item.type)).toEqual(['message', 'event', 'hidden-activity'])
  })

  it('keeps one thinking row across a location switch', () => {
    const before = priced(assistant([{ type: 'reasoning', text: 'first' }], 3), 100, 10)
    const after = priced(assistant([{ type: 'reasoning', text: 'second' }], 5), 200, 20)

    const items = timeline(
      [user('Go'), before, locationSwitched('/home/me/worktrees/feature'), after],
      DEBUG_ON,
      true
    )

    expect(items.map((item) => item.type)).toEqual(['message', 'event', 'hidden-activity'])
  })

  it('drops trailing hidden work before the next prompt', () => {
    const hidden = priced(assistant([{ type: 'reasoning', text: 'working' }], 3), 100, 10)

    const items = timeline([user('Go'), hidden, user('Again', 9)])

    expect(items.map((item) => item.type)).toEqual(['message', 'message'])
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

  it('estimates a visible message when its reported cost is zero', () => {
    const reply = priced(assistant([{ type: 'text', text: 'Done' }], 9), 100, 10, 0)

    const items = buildTimeline([user('Go'), reply], {
      verbosity: BASE,
      streaming: false,
      estimateCost: () => 0.02,
    })

    expect(items[1]).toMatchObject({
      type: 'message',
      displayCost: { status: 'estimated', value: 0.02 },
    })
  })

  it('keeps the reported message cost over an estimate', () => {
    const reply = priced(assistant([{ type: 'text', text: 'Done' }], 9), 100, 10, 0.01)

    const items = buildTimeline([user('Go'), reply], {
      verbosity: BASE,
      streaming: false,
      estimateCost: () => 0.02,
    })

    expect(items[1]).toMatchObject({
      type: 'message',
      displayCost: { status: 'actual', value: 0.01 },
    })
  })

  it('marks a zero message cost unavailable when it cannot be estimated', () => {
    const reply = priced(assistant([{ type: 'text', text: 'Done' }], 9), 100, 10, 0)

    const items = buildTimeline([user('Go'), reply], {
      verbosity: BASE,
      streaming: false,
      estimateCost: () => undefined,
    })

    expect(items[1]).toMatchObject({
      type: 'message',
      displayCost: { status: 'unavailable' },
    })
  })

  it('does not summarize when Activity is on', () => {
    const hidden = assistant([{ type: 'reasoning', text: 'planning' }], 3)
    const reply = assistant([{ type: 'text', text: 'Done' }], 4)

    const items = timeline([user('Go'), hidden, reply], ACTIVITY_ON)

    expect(items.map((item) => item.type)).toEqual(['message', 'message', 'message'])
    expect(items.every((item) => item.type !== 'message' || !item.usageSummary)).toBe(true)
  })

  it('renders agent changes at Debug only', () => {
    const message: ClaraThreadMessage = {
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

  it('keeps the old footer for a plain reply', () => {
    const reply = priced(assistant([{ type: 'text', text: 'Done' }], 3), 50, 5, 0.02)
    const items = timeline([user('Go'), reply])

    expect(items[1]).toMatchObject({ type: 'message', usageSummary: undefined })
  })
})
