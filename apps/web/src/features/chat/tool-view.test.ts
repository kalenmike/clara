import { describe, expect, it } from 'vitest'
import type { ClaraThreadMessageAssistantTool } from '@clara/api-contract'
import { stripAnsi, toolView } from '@/features/chat/tool-view'

type State = ClaraThreadMessageAssistantTool['state']
type Input = Extract<State, { status: 'completed' }>['input']

function call(name: string, state: State): ClaraThreadMessageAssistantTool {
  return { type: 'tool', id: 'tool-1', name, state, time: { created: 1 } }
}

function done(
  name: string,
  input: Input,
  text = 'ok',
  metadata: Input = {}
): ClaraThreadMessageAssistantTool {
  return call(name, {
    status: 'completed',
    input,
    content: [{ type: 'text', text }],
    metadata,
  })
}

function diffOf(tool: ClaraThreadMessageAssistantTool) {
  const { body } = toolView(tool)
  if (body?.kind !== 'diff') throw new Error(`expected a diff, got ${body?.kind}`)
  return body.diff
}

function signed(tool: ClaraThreadMessageAssistantTool) {
  return diffOf(tool).lines.map(({ kind, text }) => `${kind}:${text}`)
}

describe('toolView fallback', () => {
  it.each([
    ['an unknown tool', 'mcp__board__note', { text: 'hi' }],
    ['a command that is not a string', 'Bash', { command: ['ls'] }],
    ['an edit without its replacement', 'edit', { path: 'a.ts', oldString: 'a' }],
    ['one malformed entry in a list of edits', 'edit', { path: 'a', edits: [{ oldText: 'a' }] }],
    ['a todo Clara cannot read', 'todowrite', { todos: [{ content: 'x', status: 'odd' }] }],
    ['a tool named like an object member', 'constructor', { path: 'a' }],
  ] satisfies [string, string, Input][])('keeps JSON for %s', (_, name, input) => {
    expect(toolView(done(name, input))).toEqual({
      details: [],
      body: { kind: 'raw', text: JSON.stringify(input, null, 2) },
      outputs: [{ kind: 'text', text: 'ok' }],
    })
  })

  it('keeps partial input as it streams', () => {
    const view = toolView(call('bash', { status: 'streaming', input: '{"comm' }))
    expect(view.body).toEqual({ kind: 'raw', text: '{"comm' })
  })
})

describe('toolView empty output', () => {
  it.each([
    ['a command', 'bash', { command: 'true' }, ''],
    ['a command that only resets colors', 'bash', { command: 'true' }, '\u001b[0m\n'],
    ['a read', 'Read', { file_path: 'a' }, ''],
    ['an unknown tool', 'mcp__x__y', { a: 1 }, ' \n'],
  ] satisfies [string, string, Input, string][])('shows nothing for %s', (_, name, input, text) => {
    expect(toolView(done(name, input, text)).outputs).toEqual([null])
  })
})

describe('toolView commands', () => {
  it('shows the command, a failed exit, and arguments without a place', () => {
    const view = toolView(
      done(
        'shell',
        { command: 'ls', description: 'List files', workdir: '/repo', background: true },
        '\u001b[01;34mapps\u001b[0m',
        { exit: 2 }
      )
    )
    expect(view).toEqual({
      details: [
        { value: 'List files' },
        { label: 'exit', value: '2' },
        { label: 'workdir', value: '/repo' },
        { label: 'background', value: 'true' },
      ],
      body: { kind: 'code', text: 'ls', language: 'bash' },
      outputs: [{ kind: 'text', text: 'apps' }],
    })
  })

  it('strips colors and titles from terminal output', () => {
    expect(stripAnsi('\u001b]0;title\u0007\u001b[1;32mok\u001b[0m [1] done')).toBe('ok [1] done')
  })
})

describe('toolView reads', () => {
  it('moves OpenCode line numbers out of the text', () => {
    const text =
      'Read file /r/a.ts, lines 9-11\n9: const a = 1\n10: \n11: 12: x\n[Output truncated. Continue reading with offset: 12]'
    const view = toolView(
      done('read', { path: '/r/a.ts', offset: 9, limit: 3 }, text, { truncated: true })
    )
    expect(view.details).toEqual([{ value: '/r/a.ts' }, { label: 'lines', value: '9–11' }])
    expect(view.outputs).toEqual([
      {
        kind: 'file',
        filename: '/r/a.ts',
        firstLine: 9,
        text: 'const a = 1\n\n12: x',
        note: '[Output truncated. Continue reading with offset: 12]',
      },
    ])
  })

  it('keeps the OpenCode remark about an offset past the end', () => {
    const remark = 'offset 9 is past the end; the file has 1 lines'
    const text = `Read file a.ts, lines 1-1 (${remark})\n1: x`
    const view = toolView(done('read', { path: 'a.ts', offset: 9 }, text, { truncated: false }))
    expect(view.outputs).toEqual([
      { kind: 'file', filename: 'a.ts', firstLine: 1, text: 'x', note: remark },
    ])
  })

  it('moves Claude Code line numbers out of the text', () => {
    const view = toolView(done('Read', { file_path: '/r/a.ts' }, '1\timport a\n2\t\tb'))
    expect(view.outputs).toEqual([
      { kind: 'file', filename: '/r/a.ts', firstLine: 1, text: 'import a\n\tb' },
    ])
  })

  it('numbers Pi files from the requested offset', () => {
    const view = toolView(
      done('read', { path: 'a.md', offset: 5 }, 'five\nsix\n\n[Use offset=7 to continue.]')
    )
    expect(view.outputs).toEqual([
      {
        kind: 'file',
        filename: 'a.md',
        firstLine: 5,
        text: 'five\nsix',
        note: '[Use offset=7 to continue.]',
      },
    ])
  })

  it('leaves results that are not file text plain', () => {
    const directory = 'Read directory /r\na.ts'
    expect(toolView(done('read', { path: '/r' }, directory, { truncated: false })).outputs).toEqual(
      [{ kind: 'text', text: directory }]
    )
    // Numbers that resume after a gap mean the framing was misread.
    const odd = '1\ta\nnot numbered\n3\tb'
    expect(toolView(done('Read', { file_path: 'a' }, odd)).outputs).toEqual([
      { kind: 'text', text: odd },
    ])
  })
})

describe('toolView changes', () => {
  const lines = ['context:a', 'removed:b', 'added:c']

  it('reads every harness spelling of an edit', () => {
    const before = 'a\nb'
    const after = 'a\nc'
    expect(signed(done('edit', { path: 'x', oldString: before, newString: after }))).toEqual(lines)
    expect(signed(done('Edit', { file_path: 'x', old_string: before, new_string: after }))).toEqual(
      lines
    )
    expect(
      signed(done('edit', { path: 'x', edits: [{ oldText: before, newText: after }] }))
    ).toEqual(lines)
  })

  it('prefers the harness patch, which knows the line numbers', () => {
    const patch = '--- x\n+++ x\n@@ -40,2 +40,2 @@\n a\n-b\n+c\n'
    const diff = diffOf(
      done('edit', { path: 'x', oldString: 'b', newString: 'c' }, 'ok', { files: [{ patch }] })
    )
    expect(diff).toEqual({
      lines: [
        { kind: 'context', text: 'a', start: 0, number: 40 },
        { kind: 'removed', text: 'b', start: 2, number: 41 },
        { kind: 'added', text: 'c', start: 4, number: 41 },
      ],
      text: 'a\nb\nc',
      additions: 1,
      deletions: 1,
    })
  })

  it('falls back to the strings when a patch cannot be parsed', () => {
    const files = [{ patch: '@@ -1,9 +1,9 @@\n+c' }]
    expect(
      signed(done('edit', { path: 'x', oldString: 'a\nb', newString: 'a\nc' }, 'ok', { files }))
    ).toEqual(lines)
  })

  it('shows a write as added lines and hides only a one-line confirmation', () => {
    const input = { file_path: 'x', content: 'a\nb\n' }
    expect(signed(done('Write', input))).toEqual(['added:a', 'added:b'])
    expect(toolView(done('Write', input, 'Created x')).outputs).toEqual([null])
    expect(toolView(done('Write', input, 'Created x\nerror: bad type')).outputs).toEqual([
      { kind: 'text', text: 'Created x\nerror: bad type' },
    ])
  })
})
