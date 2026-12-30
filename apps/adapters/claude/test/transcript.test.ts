import { describe, expect, it } from 'vitest'
import { mapTranscript, transcriptUsage, type TranscriptEntry } from '../src/transcript.ts'

function assistant(id: string, usage: Record<string, number>): TranscriptEntry {
  return {
    type: 'assistant',
    message: { id, model: 'claude-sonnet', role: 'assistant', content: [], usage },
  } as TranscriptEntry
}

describe('Claude transcript usage', () => {
  it('counts each API message once when it spans several block entries', () => {
    const first = { input_tokens: 3, output_tokens: 40, cache_read_input_tokens: 1_000 }
    const second = { input_tokens: 2, output_tokens: 60, cache_read_input_tokens: 1_100 }
    const usage = transcriptUsage([
      assistant('msg_1', { ...first, output_tokens: 1 }),
      assistant('msg_1', first),
      assistant('msg_2', second),
      assistant('msg_2', second),
    ])

    expect(usage).toEqual({
      cost: 0,
      model: 'claude-sonnet',
      tokens: { input: 5, output: 100, reasoning: 0, cache: { read: 2_100, write: 0 } },
    })
  })
})

const NOTIFICATION = `<task-notification>
<task-id>b1</task-id>
<tool-use-id>toolu_1</tool-use-id>
<output-file>/tmp/b1.output</output-file>
<status>failed</status>
<summary>Background command "Run checks" failed with exit code 1</summary>
</task-notification>`

function user(content: unknown, extra: Record<string, unknown> = {}): TranscriptEntry {
  return { type: 'user', uuid: 'u1', message: { role: 'user', content }, ...extra }
}

function map(entries: TranscriptEntry[], synthetics?: Parameters<typeof mapTranscript>[3]) {
  return mapTranscript(entries, 0, 'anthropic', synthetics)
}

describe('Claude transcript message origin', () => {
  const taskOrigin = { origin: { kind: 'task-notification', producer: 'session-task' } }

  it('maps a background task notification with its original command', () => {
    const call: TranscriptEntry = {
      type: 'assistant',
      message: {
        id: 'm1',
        content: [
          { type: 'tool_use', id: 'toolu_1', name: 'Bash', input: { command: 'pnpm check' } },
        ],
      },
    }
    const summary = 'Background command "Run checks" failed with exit code 1'
    expect(map([call, user(NOTIFICATION, taskOrigin)])[1]).toMatchObject({
      id: 'u1',
      type: 'synthetic',
      origin: { kind: 'harness' },
      description: summary,
      text: `${summary}\nStatus: failed\nOutput: /tmp/b1.output`,
      metadata: {
        backgroundTask: {
          status: 'failed',
          taskID: 'b1',
          toolUseID: 'toolu_1',
          outputFile: '/tmp/b1.output',
          command: 'pnpm check',
        },
      },
    })
  })

  it('keeps notes and results, including tags inside a result', () => {
    const text =
      '<task-notification><status>stopped</status><summary>Agent stopped</summary>' +
      '<note>No record</note><result>See <status>completed</status></result></task-notification>'
    expect(map([user(text, taskOrigin)])[0]).toMatchObject({
      metadata: {
        backgroundTask: {
          status: 'stopped',
          note: 'No record',
          result: 'See <status>completed</status>',
        },
      },
    })
  })

  it('keeps a notification without a summary readable', () => {
    expect(map([user('CI finished', taskOrigin)])[0]).toMatchObject({
      type: 'synthetic',
      text: 'CI finished',
      metadata: { backgroundTask: {} },
    })
    expect(
      map([user('<task-notification><status>failed</status></task-notification>', taskOrigin)])[0]
    ).toMatchObject({ description: 'Background task failed' })
  })

  it.each([{}, { origin: { kind: 'human' } }])(
    'leaves pasted notification XML as a prompt with %o',
    (extra) => {
      const [message] = map([user(NOTIFICATION, extra)])
      expect(message).toMatchObject({ type: 'user', text: NOTIFICATION })
      expect(message).not.toHaveProperty('origin')
    }
  )

  it.each([
    [{ kind: 'task-notification', subkind: 'scheduled-trigger' }, { kind: 'automation' }],
    [{ kind: 'task-notification', subkind: 'peer-send-message' }, { kind: 'agent' }],
    [
      { kind: 'peer', from: 'x', name: 'reviewer' },
      { kind: 'agent', label: 'reviewer' },
    ],
    [{ kind: 'coordinator' }, { kind: 'agent' }],
    [{ kind: 'observer', from: 'x', senderTaskId: 't' }, { kind: 'agent' }],
  ])('keeps %o as a prompt from its sender', (origin, expected) => {
    expect(map([user('Do it', { origin, isMeta: true })])).toMatchObject([
      { type: 'user', text: 'Do it', origin: expected },
    ])
  })

  it.each([
    [
      { kind: 'channel', server: 'slack' },
      { kind: 'harness', label: 'slack' },
    ],
    [{ kind: 'auto-continuation' }, { kind: 'harness' }],
    [{ kind: 'task-notification', subkind: 'session-inbox' }, { kind: 'harness' }],
    [{ kind: 'something-new' }, { kind: 'harness' }],
  ])('maps %o to a harness notice', (origin, expected) => {
    expect(map([user('Notice', { origin })])).toMatchObject([
      { type: 'synthetic', text: 'Notice', origin: expected },
    ])
  })

  it('prefers the decoded body of a peer message', () => {
    const origin = { kind: 'peer', from: 'x', body: 'Ship it' }
    expect(map([user('<envelope>Ship it</envelope>', { origin })])).toMatchObject([
      { type: 'user', text: 'Ship it' },
    ])
  })

  it('restores the labels of a synthetic input Clara sent', () => {
    const entry = user('[MESSAGE FROM NON-USER SOURCE - NOT USER INPUT]\nStart working on it.', {
      isMeta: true,
      origin: { kind: 'unclassified' },
    })
    const record = { description: 'Started work', metadata: { clara: { kind: 'build-start' } } }
    const [known] = map([entry], { u1: record })
    expect(known).toMatchObject({ type: 'synthetic', text: 'Start working on it.', ...record })
    expect(known).not.toHaveProperty('origin')
    expect(map([entry])).toMatchObject([
      { type: 'synthetic', text: 'Start working on it.', origin: { kind: 'harness' } },
    ])
  })

  it('folds a compaction summary into its compaction row', () => {
    const messages = map([
      { type: 'system', subtype: 'compact_boundary', uuid: 'c1' },
      { type: 'attachment' },
      user('The summary', { isCompactSummary: true }),
    ])
    expect(messages).toMatchObject([{ id: 'c1', type: 'compaction', summary: 'The summary' }])
  })

  it('treats only an unsourced interrupt marker as a notice', () => {
    const marker = [{ type: 'text', text: '[Request interrupted by user]' }]
    expect(map([user(marker)])).toMatchObject([{ type: 'synthetic', origin: { kind: 'harness' } }])
    expect(map([user(marker, { promptSource: 'sdk' })])).toMatchObject([{ type: 'user' }])
  })

  it('leaves system reminders and meta entries untagged', () => {
    const messages = map([
      user('<system-reminder>Plan mode</system-reminder>'),
      user('Skill base directory', { isMeta: true }),
    ])
    expect(messages.map((message) => message.type)).toEqual(['synthetic', 'synthetic'])
    for (const message of messages) expect(message).not.toHaveProperty('origin')
  })
})

describe('Claude steered prompts', () => {
  const steered = (attachment: Record<string, unknown> = {}): TranscriptEntry => ({
    type: 'attachment',
    uuid: 'entry-1',
    attachment: {
      type: 'queued_command',
      commandMode: 'prompt',
      source_uuid: 'inbox-1',
      prompt: 'Also this',
      ...attachment,
    },
  })
  const block = (text: string): TranscriptEntry => ({
    type: 'assistant',
    message: { id: 'm1', content: [{ type: 'text', text }] },
  })

  it('maps a prompt sent mid-run to a user message under the ID Clara sent', () => {
    const messages = map([user('Go'), block('One'), steered(), block('Two')])

    expect(messages).toMatchObject([
      { id: 'u1', type: 'user' },
      { id: 'm1', content: [{ text: 'One' }, { text: 'Two' }] },
      { id: 'inbox-1', type: 'user', text: 'Also this' },
    ])
    expect(messages).toHaveLength(3)
  })

  it('reads block content and skips other queued commands', () => {
    expect(map([steered({ prompt: [{ type: 'text', text: 'Blocks' }] })])).toMatchObject([
      { id: 'inbox-1', text: 'Blocks' },
    ])
    expect(map([steered({ commandMode: 'task-notification' })])).toEqual([])
  })

  it('restores the labels of synthetic input that ran or was steered', () => {
    const record = { description: 'Started work' }
    expect(map([user('Start')], { u1: record })).toMatchObject([
      { id: 'u1', type: 'synthetic', text: 'Start', ...record },
    ])
    expect(map([steered()], { 'inbox-1': record })).toMatchObject([
      { id: 'inbox-1', type: 'synthetic', text: 'Also this', ...record },
    ])
  })

  it('does not repeat a prompt that also has a user entry', () => {
    expect(map([steered(), user('Also this', { uuid: 'inbox-1' })])).toHaveLength(1)
  })
})
