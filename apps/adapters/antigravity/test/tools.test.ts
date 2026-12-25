import { describe, expect, it } from 'vitest'
import { toolInput } from '../src/acp/tools.ts'
import { Transcript } from '../src/acp/transcript.ts'
import { modelRef } from '../src/models.ts'

describe('Antigravity tools', () => {
  it('uses the names and arguments Clara renders', () => {
    const call = (name: string, rawInput: Record<string, unknown>) =>
      toolInput({ toolCallId: 'x', name, rawInput })
    expect(call('read_file', { Path: '/a', StartLine: 5, EndLine: 9 })).toEqual({
      name: 'read',
      input: { path: '/a', offset: 5, limit: 5 },
    })
    expect(call('write_file', { Path: '/a', Content: 'hi', Overwrite: true })).toEqual({
      name: 'write',
      input: { path: '/a', content: 'hi' },
    })
    expect(call('edit_file', { Path: '/a', Target: 'x', Replacement: 'y' })).toEqual({
      name: 'edit',
      input: { path: '/a', oldText: 'x', newText: 'y' },
    })
    expect(call('browser_open', { Url: 'https://example.com' })).toEqual({
      name: 'browser_open',
      input: { Url: 'https://example.com' },
    })
  })

  it('names an edit with several changes before its diffs arrive', () => {
    const transcript = new Transcript(modelRef('gemini-helium'))
    const call = { toolCallId: 'x', name: 'edit_file', rawInput: { Path: '/a', Edits: [] } }
    const [, started] = transcript.apply(
      { sessionUpdate: 'tool_call', ...call, status: 'in_progress' },
      1
    )
    expect(started).toMatchObject({ type: 'tool-started', tool: { name: 'edit' } })
    transcript.apply(
      {
        sessionUpdate: 'tool_call_update',
        ...call,
        status: 'completed',
        content: [{ type: 'diff', path: '/a', oldText: 'x', newText: 'y' }],
      },
      2
    )
    expect(transcript.messages[0]).toMatchObject({
      content: [
        {
          name: 'edit',
          state: { status: 'completed', input: { edits: [{ oldText: 'x', newText: 'y' }] } },
        },
      ],
    })
  })
})
