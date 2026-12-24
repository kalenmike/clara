import type {
  ChatSnapshot,
  ClaraThreadMessage,
  ClaraThreadMessageAssistant,
  ClaraThreadMessageCompaction,
  ClaraThreadMessageShell,
  ClaraThreadMessageSkill,
  ClaraThreadMessageSynthetic,
  ClaraThreadMessageUser,
} from '@clara/sdk'
import { describe, expect, it } from 'vitest'
import type { TranscriptLine } from '../types.ts'
import { formatTranscript } from './format.ts'

function user(id: string, text: string, created = 1): ClaraThreadMessageUser {
  return { id, type: 'user', text, time: { created } }
}

function assistant(
  content: ClaraThreadMessageAssistant['content'],
  overrides: Partial<ClaraThreadMessageAssistant> = {}
): ClaraThreadMessageAssistant {
  return {
    id: 'assistant',
    type: 'assistant',
    agent: 'build',
    model: { id: 'openai/gpt-5', providerID: 'openai' },
    content,
    time: { created: 2 },
    ...overrides,
  }
}

function snapshot(
  messages: ClaraThreadMessage[] = [],
  sent: ClaraThreadMessageUser[] = []
): ChatSnapshot {
  return {
    messages,
    sent,
    status: { type: 'idle' },
    cost: 0,
    revision: 0,
    historyRevision: 0,
    hasOlder: false,
  }
}

function format(
  messages: ClaraThreadMessage[],
  verbosity: 'focus' | 'activity' | 'debug',
  sent: ClaraThreadMessageUser[] = []
): TranscriptLine[] {
  return withoutGaps(formatTranscript(snapshot(messages, sent), { verbosity }))
}

/** Drop the structural gap and the filled padding rows around user blocks. */
function withoutGaps(lines: TranscriptLine[]): TranscriptLine[] {
  return lines.filter((line) => !(line.text === '' && (line.tone === 'dim' || line.block)))
}

function texts(lines: TranscriptLine[]): string[] {
  return lines.map((line) => line.text)
}

const USER_BLOCK_PAD: TranscriptLine = { text: '', tone: 'user', block: true }

describe('formatTranscript user messages', () => {
  it('turns each user line into a full-width block', () => {
    expect(format([user('u1', 'first\nsecond')], 'focus')).toEqual([
      { text: 'first', tone: 'user', block: true },
      { text: 'second', tone: 'user', block: true },
    ])
  })

  it('shows pending sent messages like user messages', () => {
    expect(format([], 'focus', [user('s1', 'still sending')])).toEqual([
      { text: 'still sending', tone: 'user', block: true },
    ])
  })

  it('merges messages and sent prompts in created order', () => {
    const lines = format(
      [
        user('u1', 'first', 1),
        assistant([{ type: 'text', text: 'third' }], { time: { created: 3 } }),
      ],
      'focus',
      [user('s1', 'second', 2)]
    )
    expect(texts(lines)).toEqual(['first', 'second', 'third'])
  })

  it('pads user blocks and separates entries with one blank row', () => {
    const lines = formatTranscript(
      snapshot([
        user('u1', 'first', 1),
        assistant([{ type: 'text', text: 'second' }], { time: { created: 2 } }),
      ]),
      { verbosity: 'focus' }
    )
    expect(lines).toEqual([
      { text: '', tone: 'dim' },
      USER_BLOCK_PAD,
      { text: 'first', tone: 'user', block: true },
      USER_BLOCK_PAD,
      { text: '', tone: 'dim' },
      { text: 'second', tone: 'assistant' },
      { text: '', tone: 'dim' },
    ])
  })
})

describe('formatTranscript assistant content', () => {
  it('renders text at focus and keeps markdown styling', () => {
    const lines = format(
      [
        assistant([
          { type: 'text', text: '# Plan' },
          { type: 'text', text: 'Run `pnpm test`.\n\n```\ncode\n```' },
        ]),
      ],
      'focus'
    )

    expect(lines[0]).toMatchObject({ text: 'Plan', tone: 'assistant', bold: true })
    expect(lines[1]).toMatchObject({ text: 'Run pnpm test.', tone: 'assistant' })
    expect(lines[2]).toMatchObject({ text: '', tone: 'assistant' })
    expect(lines[3]).toMatchObject({ text: 'code', tone: 'dim' })
  })

  it('hides reasoning at focus and prefixes it with thinking at activity', () => {
    const message = assistant([{ type: 'reasoning', text: 'checking the docs' }])
    expect(format([message], 'focus')).toEqual([])
    expect(format([message], 'activity')[0]).toMatchObject({
      text: 'thinking  checking the docs',
      tone: 'dim',
    })
  })

  it('collapses multi-line reasoning to one compact line', () => {
    const message = assistant([{ type: 'reasoning', text: 'first\n\nsecond' }])
    expect(format([message], 'activity')[0]?.text).toBe('thinking  first second')
  })

  it('shows tool status one-liners at activity', () => {
    const lines = format(
      [
        assistant([
          {
            type: 'tool',
            id: 'stream',
            name: 'read',
            state: { status: 'streaming', input: '{"path":' },
            time: { created: 2 },
          },
          {
            type: 'tool',
            id: 'run',
            name: 'read',
            state: { status: 'running', input: { path: 'src/main.tsx' }, metadata: {} },
            time: { created: 3 },
          },
          {
            type: 'tool',
            id: 'done',
            name: 'read',
            state: {
              status: 'completed',
              input: { path: 'src/app.tsx' },
              content: [{ type: 'text', text: 'ok' }],
            },
            time: { created: 4 },
          },
          {
            type: 'tool',
            id: 'bad',
            name: 'bash',
            state: {
              status: 'error',
              input: { command: 'false' },
              error: { type: 'unknown', message: 'exit 1' },
            },
            time: { created: 5 },
          },
        ]),
      ],
      'activity'
    )

    expect(texts(lines)).toEqual([
      'read  {"path": · streaming',
      'read  src/main.tsx · running',
      'read  src/app.tsx · completed',
      'bash  false · error: exit 1',
    ])
    expect(lines[3]?.tone).toBe('error')
  })

  it('keeps only failed tools at focus', () => {
    const lines = format(
      [
        assistant([
          {
            type: 'tool',
            id: 'run',
            name: 'read',
            state: { status: 'running', input: { path: 'src/main.tsx' }, metadata: {} },
            time: { created: 2 },
          },
          {
            type: 'tool',
            id: 'bad',
            name: 'bash',
            state: {
              status: 'error',
              input: { command: 'false' },
              error: { type: 'unknown', message: 'exit 1' },
            },
            time: { created: 3 },
          },
        ]),
      ],
      'focus'
    )

    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({ tone: 'error' })
    expect(lines[0]?.text).toContain('bash')
  })

  it('reports a failed assistant turn as an error line', () => {
    const message = assistant([], {
      error: { type: 'unknown', message: 'upstream failed' },
    })
    expect(format([message], 'focus')).toEqual([{ text: 'error  upstream failed', tone: 'error' }])
  })

  it('reports a finish=error turn without an error message', () => {
    const message = assistant([], { finish: 'error' })
    expect(format([message], 'focus')).toEqual([
      { text: 'error  the response failed', tone: 'error' },
    ])
  })
})

describe('formatTranscript shell, skill, and compaction', () => {
  const shell: ClaraThreadMessageShell = {
    id: 'sh',
    type: 'shell',
    shellID: 'sh',
    command: 'pnpm test',
    status: 'exited',
    exit: 1,
    time: { created: 3 },
  }

  it('shows shell output only at activity and above', () => {
    expect(format([shell], 'focus')).toEqual([])
    expect(format([shell], 'activity')).toEqual([{ text: '$ pnpm test · exit 1', tone: 'error' }])
  })

  it('keeps a successful running shell dim', () => {
    const running: ClaraThreadMessageShell = {
      ...shell,
      status: 'running',
      exit: undefined,
    }
    expect(format([running], 'activity')).toEqual([{ text: '$ pnpm test · running', tone: 'dim' }])
  })

  it('shows skills at activity with a system tone', () => {
    const skill: ClaraThreadMessageSkill = {
      id: 'sk',
      type: 'skill',
      skill: 'docs',
      name: 'docs',
      text: 'read the docs',
      time: { created: 4 },
    }
    expect(format([skill], 'focus')).toEqual([])
    expect(format([skill], 'activity')).toEqual([
      { text: 'skill  docs  read the docs', tone: 'system' },
    ])
  })

  it('shows compaction only at debug', () => {
    const running: ClaraThreadMessageCompaction = {
      id: 'c1',
      type: 'compaction',
      status: 'running',
      reason: 'auto',
      summary: 'summary',
      time: { created: 5 },
    }
    expect(format([running], 'activity')).toEqual([])
    expect(format([running], 'debug')).toEqual([{ text: 'compaction running (auto)', tone: 'dim' }])
  })

  it('shows a failed compaction as an error at debug', () => {
    const failed: ClaraThreadMessageCompaction = {
      id: 'c2',
      type: 'compaction',
      status: 'failed',
      reason: 'manual',
      error: { type: 'unknown', message: 'context too small' },
      time: { created: 6 },
    }
    expect(format([failed], 'debug')).toEqual([
      { text: 'compaction failed (manual) · context too small', tone: 'error' },
    ])
  })
})

describe('formatTranscript plumbing and system rows', () => {
  const plumbing: ClaraThreadMessage[] = [
    { id: 'a', type: 'agent-switched', agent: 'plan', time: { created: 1 } },
    {
      id: 'm',
      type: 'model-switched',
      model: { id: 'gpt-5', providerID: 'openai' },
      time: { created: 2 },
    },
    {
      id: 'l',
      type: 'location-switched',
      location: { directory: '/repo' },
      time: { created: 3 },
    },
  ]

  it('hides navigation changes below debug', () => {
    expect(format(plumbing, 'focus')).toEqual([])
    expect(format(plumbing, 'activity')).toEqual([])
  })

  it('shows navigation changes as system rows at debug', () => {
    expect(format(plumbing, 'debug')).toEqual([
      { text: 'agent switched to plan', tone: 'system' },
      { text: 'model switched to openai/gpt-5', tone: 'system' },
      { text: 'location switched to /repo', tone: 'system' },
    ])
  })

  it('skips system and idle messages at every level', () => {
    const messages: ClaraThreadMessage[] = [
      { id: 's', type: 'system', text: 'system note', time: { created: 1 } },
      { id: 'i', type: 'idle', outcome: 'succeeded', time: { created: 2 } },
    ]
    expect(format(messages, 'debug')).toEqual([])
  })

  it('renders synthetic messages as system rows at focus', () => {
    const synthetic: ClaraThreadMessageSynthetic = {
      id: 'syn',
      type: 'synthetic',
      text: 'plan requested',
      time: { created: 1 },
    }
    expect(format([synthetic], 'focus')).toEqual([
      { text: 'system  plan requested', tone: 'system' },
    ])
  })

  it('names the sender of input the person did not write', () => {
    const prompt: ClaraThreadMessage = {
      id: 'a',
      type: 'user',
      text: 'Review this',
      origin: { kind: 'agent', label: 'reviewer' },
      time: { created: 1 },
    }
    expect(format([prompt], 'focus')).toEqual([
      { text: 'agent · reviewer', tone: 'system' },
      { text: 'Review this', tone: 'system' },
    ])
  })

  it('always shows background tasks and gates other harness notices', () => {
    const task: ClaraThreadMessageSynthetic = {
      id: 'task',
      type: 'synthetic',
      text: 'Command failed\nStatus: failed',
      description: 'Command failed',
      origin: { kind: 'harness' },
      metadata: { backgroundTask: { status: 'failed' } },
      time: { created: 1 },
    }
    const notice: ClaraThreadMessageSynthetic = {
      id: 'notice',
      type: 'synthetic',
      text: 'Resumed',
      origin: { kind: 'harness' },
      time: { created: 2 },
    }
    expect(format([task, notice], 'focus')).toEqual([
      { text: 'task  Command failed', tone: 'error' },
    ])
    expect(format([notice], 'activity')).toEqual([{ text: 'harness  Resumed', tone: 'system' }])
  })
})
