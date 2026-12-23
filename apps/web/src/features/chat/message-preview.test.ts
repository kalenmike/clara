import { describe, expect, it } from 'vitest'
import type { ClaraThreadMessageAssistantTool } from '@clara/api-contract'
import { assistantPreview, toolCallPreview, userPreview } from '@/features/chat/message-preview'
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

describe('toolCallPreview', () => {
  it('strips the session directory from a path argument', () => {
    expect(
      toolCallPreview(
        tool('grep', {
          pattern: 'capabilities',
          path: '/home/jet/Projects/clara/docs/features/capabilities.md',
        }),
        '/home/jet/Projects/clara'
      )
    ).toBe('grep(docs/features/capabilities.md)')
  })

  it('names a search of the whole directory by its pattern', () => {
    const search = tool('Grep', { pattern: 'toolView', path: '/repo' })
    expect(toolCallPreview(search, '/repo')).toBe('Grep(toolView)')
  })

  it('keeps the end of a long path', () => {
    const path = `/home/jet/Projects/clara/${'deep/'.repeat(20)}capabilities.md`
    const preview = toolCallPreview(tool('read', { filePath: path }), '/home/jet/Projects/clara')

    expect(preview.startsWith('read(…')).toBe(true)
    expect(preview.endsWith('capabilities.md)')).toBe(true)
    expect(preview).not.toContain('/home/jet/Projects/clara')
  })

  it('keeps the start of a long command', () => {
    const command = `git status --short && ${'pnpm task session start '.repeat(8)}`
    const preview = toolCallPreview(tool('shell', { command }))

    expect(preview.startsWith('shell(git status --short && ')).toBe(true)
    expect(preview.endsWith('…)')).toBe(true)
  })

  it('keeps the tool name when the input has no string argument', () => {
    const part = tool('execute', {})
    expect(toolCallPreview(part)).toBe('execute')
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

    expect(preview).toEqual({ kind: 'text', text: 'shell(git status --short)' })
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

    expect(preview).toEqual({ kind: 'text', text: '' })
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

    expect(preview).toEqual({ kind: 'markdown', text: 'Found the file' })
  })
})

describe('userPreview', () => {
  it.each([
    ['```ts\nconst a = 1\n```', 'const a = 1'],
    ['---\n\n**Done**', '**Done**'],
    ['* * *\nNext', 'Next'],
    ['**Bold** start\nmore', '**Bold** start'],
    ['- item', '- item'],
  ])('skips lines that render no text in %j', (text, expected) => {
    expect(userPreview({ id: 'user-1', type: 'user', time: { created: 1 }, text })).toEqual({
      kind: 'markdown',
      text: expected,
    })
  })
})
