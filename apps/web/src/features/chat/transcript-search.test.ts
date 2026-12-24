import { describe, expect, it } from 'vitest'
import type {
  ClaraThreadMessage,
  ClaraThreadMessageAssistant,
  ClaraThreadMessageAssistantTool,
  ClaraThreadMessageShell,
  ClaraThreadMessageUser,
} from '@clara/api-contract'
import { buildTimeline, type TimelineItem } from './timeline'
import {
  buildMatchRangeMap,
  buildTranscriptSegments,
  findTranscriptMatches,
  rangeLookupFor,
  transcriptMatchID,
  transcriptSegmentIDs,
  type TranscriptSegment,
} from './transcript-search'
import { summarizeSteps } from './usage-summary'
import type { Verbosity } from './verbosity'

const OFF: Verbosity = { activity: false, debug: false }
const ACTIVITY_ON: Verbosity = { activity: true, debug: false }
const DEBUG_ON: Verbosity = { activity: false, debug: true }

function user(
  id: string,
  text: string,
  extra: Partial<ClaraThreadMessageUser> = {}
): ClaraThreadMessageUser {
  return { id, type: 'user', time: { created: 1 }, text, ...extra }
}

function assistant(
  id: string,
  content: ClaraThreadMessageAssistant['content'],
  extra: Partial<ClaraThreadMessageAssistant> = {}
): ClaraThreadMessageAssistant {
  return {
    id,
    type: 'assistant',
    time: { created: 1 },
    agent: 'build',
    model: { id: 'model', providerID: 'provider' },
    content,
    ...extra,
  }
}

function tool(
  id: string,
  name: string,
  state: ClaraThreadMessageAssistantTool['state']
): ClaraThreadMessageAssistantTool {
  return { type: 'tool', id, name, state, time: { created: 1, ran: 1, completed: 2 } }
}

function messageItem(message: ClaraThreadMessage): TimelineItem {
  return { type: 'message', key: `message:${message.id}`, message }
}

function completedTool(id = 'tool-1', name = 'inspect'): ClaraThreadMessageAssistantTool {
  return tool(id, name, {
    status: 'completed',
    input: { path: '/repo/readme.md' },
    content: [
      { type: 'text', text: 'file body' },
      { type: 'file', uri: 'file:///repo/notes.md', mime: 'text/markdown', name: 'notes.md' },
      { type: 'file', uri: 'file:///repo/raw.bin', mime: 'application/octet-stream' },
    ],
    metadata: {},
  })
}

const shell: ClaraThreadMessageShell = {
  id: 'sh1',
  type: 'shell',
  time: { created: 1, completed: 2 },
  shellID: 'shell-1',
  command: 'ls -la',
  status: 'exited',
  exit: 0,
  output: {
    output: 'total 0\nfile.txt',
    cursor: 14,
    size: 14,
    truncated: false,
  },
}

describe('buildTranscriptSegments', () => {
  it('projects user markdown into top-level block segments and excludes badges', () => {
    const message = user('u1', 'First **bold**\n\nSecond paragraph', {
      files: [
        {
          data: 'abc',
          mime: 'text/plain',
          source: { type: 'inline' },
          name: 'ignored-file.txt',
        },
      ],
      agents: [{ name: 'ignored-agent' }],
    })

    const segments = buildTranscriptSegments([messageItem(message)], { verbosity: OFF })

    expect(segments).toEqual([
      {
        id: 'u1:text:b0',
        rowKey: 'message:u1',
        rowIndex: 0,
        messageID: 'u1',
        kind: 'markdown-block',
        text: 'First bold',
        reveal: { messageID: 'u1', kind: 'message' },
      },
      {
        id: 'u1:text:b1',
        rowKey: 'message:u1',
        rowIndex: 0,
        messageID: 'u1',
        kind: 'markdown-block',
        text: 'Second paragraph',
        reveal: { messageID: 'u1', kind: 'message' },
      },
    ])
    expect(findTranscriptMatches(segments, 'ignored-file')).toEqual([])
    expect(findTranscriptMatches(segments, 'ignored-agent')).toEqual([])
  })

  it('includes assistant text always, but reasoning and tools only with Activity', () => {
    const message = assistant('a1', [
      { type: 'reasoning', text: 'Thinking **private**' },
      { type: 'text', text: 'Visible answer' },
      completedTool('tool-1'),
      { type: 'text', text: '   ' },
    ])

    const base = buildTranscriptSegments([messageItem(message)], { verbosity: OFF })
    expect(base.map((segment) => segment.id)).toEqual(['a1:text:1:b0'])
    expect(base[0]).toMatchObject({
      text: 'Visible answer',
      kind: 'markdown-block',
      reveal: { messageID: 'a1', kind: 'message', contentIndex: 1 },
    })

    const activity = buildTranscriptSegments([messageItem(message)], {
      verbosity: ACTIVITY_ON,
    })
    expect(activity.map((segment) => segment.id)).toEqual([
      'a1:reasoning:0:b0',
      'a1:text:1:b0',
      'a1:tool:tool-1:input',
      'a1:tool:tool-1:content:0',
      'a1:tool:tool-1:content:1',
      'a1:tool:tool-1:content:2',
    ])
    expect(activity[0]).toMatchObject({
      text: 'Thinking private',
      reveal: { messageID: 'a1', kind: 'reasoning', contentIndex: 0 },
    })
  })

  it('uses tool body content only, with tool and content indexes in segment ids', () => {
    const message = assistant('a2', [
      { type: 'text', text: 'Intro' },
      completedTool('tool-1', 'inspect'),
    ])
    const segments = buildTranscriptSegments([messageItem(message)], {
      verbosity: ACTIVITY_ON,
    })
    const toolSegments = segments.filter((segment) => segment.kind === 'tool')

    expect(toolSegments.map((segment) => segment.id)).toEqual([
      'a2:tool:tool-1:input',
      'a2:tool:tool-1:content:0',
      'a2:tool:tool-1:content:1',
      'a2:tool:tool-1:content:2',
    ])
    expect(toolSegments.map((segment) => segment.text)).toEqual([
      '{\n  "path": "/repo/readme.md"\n}',
      'file body',
      'notes.md',
      'file:///repo/raw.bin',
    ])
    for (const segment of toolSegments) {
      expect(segment.reveal).toEqual({
        messageID: 'a2',
        kind: 'tool',
        contentIndex: 1,
        toolID: 'tool-1',
      })
    }
    expect(findTranscriptMatches(segments, 'inspect')).toEqual([])
  })

  it('handles streaming, error, and empty-input tool states', () => {
    const streaming = tool('stream', 'shell', {
      status: 'streaming',
      input: '{"command":"ls',
    })
    const errored = tool('broken', 'read', {
      status: 'error',
      input: { path: 'secret.txt' },
      error: { type: 'not_found', message: 'permission denied' },
      metadata: {},
    })
    const empty = tool('empty', 'read', {
      status: 'completed',
      input: {},
      content: [{ type: 'text', text: 'only result' }],
      metadata: {},
    })

    const segments = buildTranscriptSegments(
      [messageItem(assistant('a3', [streaming, errored, empty]))],
      { verbosity: ACTIVITY_ON }
    )

    expect(segments.map((segment) => segment.id)).toEqual([
      'a3:tool:stream:input',
      'a3:tool:broken:detail:0',
      'a3:tool:broken:error',
      'a3:tool:empty:content:0',
    ])
    expect(segments.map((segment) => segment.text)).toEqual([
      '{"command":"ls',
      'secret.txt',
      'permission denied',
      'only result',
    ])
  })

  it('excludes question tool cards', () => {
    const question = tool('q1', 'question', {
      status: 'completed',
      input: { questions: [{ question: 'Which runtime?' }] },
      content: [{ type: 'text', text: 'Bun' }],
      metadata: { answers: [['Bun']] },
    })
    const segments = buildTranscriptSegments(
      [messageItem(assistant('a4', [{ type: 'text', text: 'Before' }, question]))],
      { verbosity: ACTIVITY_ON }
    )

    expect(segments.map((segment) => segment.id)).toEqual(['a4:text:0:b0'])
  })

  it('includes assistant error text and hint but not error title chrome', () => {
    const message = assistant('a5', [{ type: 'text', text: 'After error' }], {
      error: { type: 'provider.auth', message: 'Authentication failed.', status: 401 },
    })
    const segments = buildTranscriptSegments([messageItem(message)], { verbosity: OFF })

    expect(segments.map((segment) => segment.id)).toEqual([
      'a5:error',
      'a5:error-hint',
      'a5:text:0:b0',
    ])
    expect(segments.map((segment) => segment.text)).toEqual([
      'Authentication failed.',
      'Check this provider’s credentials, or switch to another model.',
      'After error',
    ])
    expect(segments[0]).toMatchObject({
      kind: 'plain',
      reveal: { messageID: 'a5', kind: 'message' },
    })
    expect(findTranscriptMatches(segments, 'provider.auth')).toEqual([])
    expect(findTranscriptMatches(segments, 'HTTP 401')).toEqual([])
  })

  it('omits the hint for error types without guidance', () => {
    const message = assistant('a6', [], {
      error: { type: 'provider.unknown', message: 'Something broke.' },
    })
    const segments = buildTranscriptSegments([messageItem(message)], { verbosity: OFF })

    expect(segments.map((segment) => segment.id)).toEqual(['a6:error'])
  })

  it('includes shell command and output only with Activity', () => {
    expect(buildTranscriptSegments([messageItem(shell)], { verbosity: OFF })).toEqual([])

    const segments = buildTranscriptSegments([messageItem(shell)], {
      verbosity: ACTIVITY_ON,
    })
    expect(segments.map((segment) => segment.id)).toEqual(['sh1:command', 'sh1:output'])
    expect(segments.map((segment) => segment.text)).toEqual(['ls -la', 'total 0\nfile.txt'])
    expect(segments.every((segment) => segment.kind === 'plain')).toBe(true)
    expect(segments.every((segment) => segment.reveal?.kind === 'message')).toBe(true)
  })

  it('skips events, hidden activity, and non-conversation message labels', () => {
    const event: TimelineItem = {
      type: 'event',
      key: 'event:e1',
      event: {
        id: 'e1',
        kind: 'question-answer',
        title: 'Questions',
        message: 'Answered 1 question.',
        preview: 'Answered 1 question.',
        time: 3,
      },
    }
    const synthetic: ClaraThreadMessage = {
      id: 'syn1',
      type: 'synthetic',
      time: { created: 2 },
      text: 'Announcement text',
      description: 'chrome',
    }
    const items: TimelineItem[] = [
      event,
      { type: 'hidden-activity', key: 'hidden:a1', usageSummary: summarizeSteps([]) },
      messageItem(synthetic),
      messageItem(user('u2', 'Hello')),
    ]

    const segments = buildTranscriptSegments(items, { verbosity: DEBUG_ON })

    expect(segments).toHaveLength(1)
    expect(segments[0]).toMatchObject({
      id: 'u2:text:b0',
      rowKey: 'message:u2',
      rowIndex: 3,
      text: 'Hello',
    })
  })

  it('aligns with buildTimeline row keys and current verbosity', () => {
    const messages: ClaraThreadMessage[] = [
      user('u1', 'Question'),
      assistant('a1', [
        { type: 'reasoning', text: 'hidden thought' },
        { type: 'text', text: 'Reply' },
      ]),
    ]
    const items = buildTimeline(messages, { verbosity: OFF, streaming: false })
    const segments = buildTranscriptSegments(items, { verbosity: OFF })

    expect(segments.map((segment) => segment.id)).toEqual(['u1:text:b0', 'a1:text:1:b0'])
    expect(segments.map((segment) => segment.rowKey)).toEqual(['message:u1', 'message:a1'])
    expect(findTranscriptMatches(segments, 'hidden thought')).toEqual([])
  })
})

function segment(
  id: string,
  text: string,
  overrides: Partial<TranscriptSegment> = {}
): TranscriptSegment {
  return {
    id,
    rowKey: `row:${id}`,
    rowIndex: 0,
    kind: 'plain',
    text,
    ...overrides,
  }
}

describe('findTranscriptMatches', () => {
  it('matches case-insensitive literal queries and escapes regex syntax', () => {
    const text = 'C++ has a.b [x] foo FOO'
    const segments = [
      segment('s1', text, {
        rowKey: 'row:1',
        rowIndex: 2,
        messageID: 'm1',
        reveal: { messageID: 'm1', kind: 'message' },
      }),
      segment('s2', 'foo', { rowKey: 'row:2', rowIndex: 3 }),
    ]

    const cpp = findTranscriptMatches(segments, 'c++')
    expect(cpp).toHaveLength(1)
    expect(cpp[0]).toMatchObject({ segmentID: 's1', start: 0, end: 3 })

    const dotted = findTranscriptMatches(segments, 'A.B')
    expect(dotted).toHaveLength(1)
    expect(dotted[0]).toMatchObject({
      start: text.indexOf('a.b'),
      end: text.indexOf('a.b') + 3,
    })

    const brackets = findTranscriptMatches(segments, '[x]')
    expect(brackets).toHaveLength(1)
    expect(brackets[0]).toMatchObject({
      start: text.indexOf('[x]'),
      end: text.indexOf('[x]') + 3,
    })

    const foo = findTranscriptMatches(segments, 'foo')
    expect(foo.map((match) => [match.segmentID, match.start, match.end])).toEqual([
      ['s1', text.indexOf('foo'), text.indexOf('foo') + 3],
      ['s1', text.indexOf('FOO'), text.indexOf('FOO') + 3],
      ['s2', 0, 3],
    ])
  })

  it('returns stable ids and copies match metadata and reveal', () => {
    const reveal = { messageID: 'm1', kind: 'message' as const }
    const segments = [
      segment('s1', 'Needle and needle', {
        rowKey: 'message:m1',
        rowIndex: 4,
        messageID: 'm1',
        reveal,
      }),
    ]

    const matches = findTranscriptMatches(segments, 'needle')

    expect(matches[0]).toEqual({
      id: 's1:0-6',
      segmentID: 's1',
      rowKey: 'message:m1',
      rowIndex: 4,
      messageID: 'm1',
      start: 0,
      end: 6,
      reveal,
    })
    expect(matches[0]?.id).toBe(transcriptMatchID('s1', 0, 6))
    expect(matches[1]).toMatchObject({ id: 's1:11-17', start: 11, end: 17 })
    expect(findTranscriptMatches(segments, 'needle').map((match) => match.id)).toEqual(
      matches.map((match) => match.id)
    )
    expect(matches[0]?.reveal).not.toBe(reveal)
  })

  it('finds non-overlapping matches from left to right', () => {
    const matches = findTranscriptMatches([segment('s1', 'aaaa')], 'aa')

    expect(matches.map((match) => [match.start, match.end])).toEqual([
      [0, 2],
      [2, 4],
    ])
  })

  it('returns no matches for an empty query and does not mutate segments', () => {
    const segments = [
      segment('s1', 'Some **text**', { kind: 'markdown-block' }),
      segment('s2', 'other'),
    ]
    const before = structuredClone(segments)

    expect(findTranscriptMatches(segments, '')).toEqual([])
    const matches = findTranscriptMatches(segments, 'text')
    expect(matches).toHaveLength(1)
    expect(segments).toEqual(before)
  })

  it('maps markdown block matches in projected text order', () => {
    const message = user('u1', '**Alpha** beta and gamma')
    const segments = buildTranscriptSegments([messageItem(message)], { verbosity: OFF })
    const matches = findTranscriptMatches(segments, 'ALPHA BETA')

    expect(matches).toHaveLength(1)
    expect(matches[0]).toMatchObject({
      id: 'u1:text:b0:0-10',
      segmentID: 'u1:text:b0',
      start: 0,
      end: 10,
      reveal: { messageID: 'u1', kind: 'message' },
    })
  })
})

describe('buildMatchRangeMap', () => {
  it('groups ranges by segment and marks the current match', () => {
    const segments = [segment('s1', 'foo foo'), segment('s2', 'foo'), segment('s3', 'nothing')]
    const matches = findTranscriptMatches(segments, 'foo')
    const current = matches[1]!.id
    const map = buildMatchRangeMap(matches, current)

    expect(map.get('s1')).toEqual([
      { id: 's1:0-3', start: 0, end: 3, current: false },
      { id: 's1:4-7', start: 4, end: 7, current: true },
    ])
    expect(map.get('s2')).toEqual([{ id: 's2:0-3', start: 0, end: 3, current: false }])
    expect(map.has('s3')).toBe(false)

    const lookup = rangeLookupFor(map)
    expect(lookup('s1')).toEqual(map.get('s1'))
    expect(lookup('missing')).toBeUndefined()
  })

  it('omits current when no current match id is provided', () => {
    const matches = findTranscriptMatches([segment('s1', 'foo')], 'foo')
    const map = buildMatchRangeMap(matches)

    expect(map.get('s1')).toEqual([{ id: 's1:0-3', start: 0, end: 3 }])
  })

  it('exposes stable segment id builders for renderer integration', () => {
    expect(transcriptSegmentIDs.userText('u1')).toBe('u1:text')
    expect(transcriptSegmentIDs.assistantText('a1', 2)).toBe('a1:text:2')
    expect(transcriptSegmentIDs.assistantReasoning('a1', 0)).toBe('a1:reasoning:0')
    expect(transcriptSegmentIDs.toolContent('a1', 't1', 3)).toBe('a1:tool:t1:content:3')
    expect(transcriptSegmentIDs.toolError('a1', 't1')).toBe('a1:tool:t1:error')
    expect(transcriptSegmentIDs.shellOutput('s1')).toBe('s1:output')
  })
})
