import { describe, expect, it } from 'vitest'
import { transcriptUsage, type TranscriptEntry } from '../src/transcript.ts'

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
