import { describe, expect, it } from 'vitest'
import type {
  ClaraThreadMessageAssistant,
  ClaraThreadMessageAssistantTool,
} from '@clara/api-contract'
import { assistantPreview, toolCallDetail, userPreview } from '@/features/chat/message-preview'
import type { Verbosity } from '@/features/chat/verbosity'

const ACTIVITY_ON: Verbosity = { activity: true, debug: false }
const BASE: Verbosity = { activity: false, debug: false }

function tool(
  name: string,
  input: Record<string, string>,
  id = `tool-${name}`
): ClaraThreadMessageAssistantTool {
  return {
    id,
    type: 'tool',
    name,
    state: {
      status: 'completed',
      input,
      content: [{ type: 'text', text: 'ok' }],
    },
    time: { created: 1 },
  }
}

describe('toolCallDetail', () => {
  it('strips the session directory from a path argument', () => {
    expect(
      toolCallDetail(
        tool('grep', {
          pattern: 'capabilities',
          path: '/home/jet/Projects/clara/docs/features/capabilities.md',
        }),
        '/home/jet/Projects/clara'
      )
    ).toBe('docs/features/capabilities.md')
  })

  it('names a search of the whole directory by its pattern', () => {
    const search = tool('Grep', { pattern: 'toolView', path: '/repo' })
    expect(toolCallDetail(search, '/repo')).toBe('toolView')
  })

  it('keeps the end of a long path', () => {
    const path = `/home/jet/Projects/clara/${'deep/'.repeat(20)}capabilities.md`
    const preview = toolCallDetail(tool('read', { filePath: path }), '/home/jet/Projects/clara')

    expect(preview.startsWith('…')).toBe(true)
    expect(preview.endsWith('capabilities.md')).toBe(true)
    expect(preview).not.toContain('/home/jet/Projects/clara')
  })

  it('keeps the start of a long command', () => {
    const command = `git status --short && ${'pnpm task session start '.repeat(8)}`
    const preview = toolCallDetail(tool('shell', { command }))

    expect(preview.startsWith('git status --short && ')).toBe(true)
    expect(preview.endsWith('…')).toBe(true)
  })

  it('is empty when the input has no string argument', () => {
    const part = tool('execute', {})
    expect(toolCallDetail(part)).toBe('')
  })
})

describe('assistantPreview', () => {
  it('sums the calls by verb when the reply made several', () => {
    const preview = assistantPreview(
      {
        id: 'assistant-1',
        type: 'assistant',
        agent: 'build',
        model: { id: 'gpt-5', providerID: 'openai' },
        content: [
          { type: 'reasoning', text: 'Look for the page first' },
          { type: 'reasoning', text: '  ' },
          tool(
            'grep',
            {
              pattern: 'find',
              path: '/home/jet/Projects/clara/docs/features/capabilities.md',
            },
            'tool-1'
          ),
          tool('shell', { command: 'git status --short' }, 'tool-2'),
          tool('grep', { pattern: 'fold' }, 'tool-3'),
        ],
        time: { created: 1 },
      },
      ACTIVITY_ON,
      '/home/jet/Projects/clara'
    )

    expect(preview).toEqual({
      kind: 'verbs',
      verbs: [
        { verb: 'Thinking', count: 1 },
        { verb: 'grep', count: 2 },
        { verb: 'shell', count: 1 },
      ],
    })
  })

  it('keeps the argument of a single tool call', () => {
    const preview = assistantPreview(
      {
        id: 'assistant-4',
        type: 'assistant',
        agent: 'build',
        model: { id: 'gpt-5', providerID: 'openai' },
        content: [
          { type: 'reasoning', text: 'Check the tree' },
          tool('shell', { command: 'git status --short' }),
        ],
        time: { created: 1 },
      },
      ACTIVITY_ON
    )

    expect(preview).toEqual({ kind: 'call', name: 'shell', detail: 'git status --short' })
  })

  it('keeps tool calls behind Activity', () => {
    const preview = assistantPreview(
      {
        id: 'assistant-2',
        type: 'assistant',
        agent: 'build',
        model: { id: 'gpt-5', providerID: 'openai' },
        content: [tool('grep', { path: 'README.md' }, 'tool-1')],
        time: { created: 1 },
      },
      BASE,
      '/home/jet/Projects/clara'
    )

    expect(preview).toEqual({ kind: 'text', text: '', omitted: false })
  })

  it('adds the verb counts to a reply that also has text', () => {
    const preview = assistantPreview(
      {
        id: 'assistant-3',
        type: 'assistant',
        agent: 'build',
        model: { id: 'gpt-5', providerID: 'openai' },
        content: [
          tool('grep', { path: 'README.md' }, 'tool-1'),
          { type: 'text', text: 'Found the file' },
        ],
        time: { created: 1 },
      },
      ACTIVITY_ON,
      '/home/jet/Projects/clara'
    )

    expect(preview).toEqual({
      kind: 'markdown',
      text: 'Found the file',
      omitted: false,
      verbs: [{ verb: 'grep', count: 1 }],
    })
  })

  it('leaves the verbs off a reply with text while Activity is off', () => {
    const preview = assistantPreview(
      {
        id: 'assistant-5',
        type: 'assistant',
        agent: 'build',
        model: { id: 'gpt-5', providerID: 'openai' },
        content: [{ type: 'text', text: 'Found the file' }, tool('grep', { path: 'README.md' })],
        time: { created: 1 },
      },
      BASE
    )

    expect(preview).toEqual({ kind: 'markdown', text: 'Found the file', omitted: false })
  })
})

describe('userPreview', () => {
  it.each([
    ['```ts\nconst a = 1\n```', 'const a = 1', false],
    ['---\n\n**Done**', '**Done**', false],
    ['* * *\nNext', 'Next', false],
    ['**Bold** start\nmore', '**Bold** start', true],
    ['- item', '- item', false],
    ['Short\n\n', 'Short', false],
  ])('summarizes visible prose in %j as %j', (text, expected, omitted) => {
    expect(userPreview({ id: 'user-1', type: 'user', time: { created: 1 }, text })).toEqual({
      kind: 'markdown',
      text: expected,
      omitted,
    })
  })

  it('marks a heading with more prose beneath it', () => {
    expect(
      userPreview({
        id: 'user-1',
        type: 'user',
        time: { created: 1 },
        text: '## Fixed parser\n\nBody text',
      })
    ).toEqual({ kind: 'markdown', text: '## Fixed parser', omitted: true })
  })
})

describe('assistantPreview omission', () => {
  const reply = (content: ClaraThreadMessageAssistant['content']) => ({
    id: 'assistant-1',
    type: 'assistant' as const,
    agent: 'build',
    model: { id: 'gpt-5', providerID: 'openai' },
    content,
    time: { created: 1 },
  })

  it('marks another prose line in the same text part', () => {
    const preview = assistantPreview(
      reply([{ type: 'text', text: 'First line\nSecond line' }]),
      BASE
    )

    expect(preview).toEqual({ kind: 'markdown', text: 'First line', omitted: true })
  })

  it('marks another text part after the summarized one', () => {
    const preview = assistantPreview(
      reply([
        { type: 'text', text: 'First part' },
        { type: 'text', text: 'Second part' },
      ]),
      BASE
    )

    expect(preview).toEqual({ kind: 'markdown', text: 'First part', omitted: true })
  })

  it('leaves a complete single line unmarked even when tools follow', () => {
    const preview = assistantPreview(
      reply([{ type: 'text', text: 'Done' }, tool('grep', { path: 'README.md' })]),
      ACTIVITY_ON
    )

    expect(preview).toEqual({
      kind: 'markdown',
      text: 'Done',
      omitted: false,
      verbs: [{ verb: 'grep', count: 1 }],
    })
  })

  it('marks prose left out of a reasoning fallback', () => {
    const preview = assistantPreview(
      reply([{ type: 'reasoning', text: 'First thought\nSecond thought' }]),
      ACTIVITY_ON
    )

    expect(preview).toEqual({ kind: 'markdown', text: 'First thought', omitted: true })
  })
})
