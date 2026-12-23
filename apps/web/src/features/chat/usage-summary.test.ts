import { describe, expect, it } from 'vitest'
import type {
  ClaraThreadMessage,
  ClaraThreadMessageAssistant,
  ClaraThreadMessageAssistantTool,
} from '@clara/api-contract'
import {
  formatThinkingSummary,
  formatTokenUsage,
  formatUsageSummary,
  summarizeLatestTurn,
  summarizeSteps,
} from './usage-summary'

function step(
  content: ClaraThreadMessageAssistant['content'],
  tokens?: ClaraThreadMessageAssistant['tokens'],
  cost?: number
): ClaraThreadMessageAssistant {
  return {
    id: 'assistant-1',
    type: 'assistant',
    time: { created: 1 },
    agent: 'build',
    model: { id: 'model', providerID: 'provider' },
    content,
    tokens,
    cost,
  }
}

function user(text: string, created = 1): ClaraThreadMessage {
  return { id: `user-${created}`, type: 'user', time: { created }, text }
}

function tool(): ClaraThreadMessageAssistantTool {
  return {
    type: 'tool',
    id: 'tool-1',
    name: 'read',
    time: { created: 1, completed: 2 },
    state: {
      status: 'completed',
      input: {},
      content: [{ type: 'text', text: 'ok' }],
      metadata: {},
    },
  }
}

describe('summarizeSteps', () => {
  it('sums reasoning, tokens, cost, tools, and turns', () => {
    const summary = summarizeSteps([
      step(
        [{ type: 'reasoning', text: 'plan' }, tool()],
        { input: 100, output: 10, reasoning: 2, cache: { read: 0, write: 0 } },
        0.01
      ),
      step([{ type: 'text', text: 'Done' }], {
        input: 50,
        output: 5,
        reasoning: 0,
        cache: { read: 0, write: 0 },
      }),
    ])

    expect(summary).toEqual({
      chars: 4,
      input: 150,
      cacheRead: 0,
      output: 15,
      cost: 0.01,
      costEstimated: false,
      tools: 1,
      turns: 2,
      hasTokens: true,
    })
  })

  it('counts cached prompt tokens as input across steps', () => {
    const summary = summarizeSteps([
      step([tool()], {
        input: 2,
        output: 245,
        reasoning: 0,
        cache: { read: 72_419, write: 1_138 },
      }),
      step([{ type: 'text', text: 'Done' }], {
        input: 2,
        output: 2_285,
        reasoning: 0,
        cache: { read: 73_557, write: 3_759 },
      }),
    ])

    expect(summary).toMatchObject({ input: 150_877, cacheRead: 145_976, output: 2_530 })
    expect(formatUsageSummary(summary)).toContain('150.9K in (96% cached) · 2.5K out')
  })

  it('uses an estimator and marks the cost as estimated', () => {
    const summary = summarizeSteps(
      [
        step([{ type: 'text', text: 'Done' }], {
          input: 100,
          output: 10,
          reasoning: 0,
          cache: { read: 0, write: 0 },
        }),
      ],
      { estimateCost: () => 0.02 }
    )

    expect(summary.cost).toBe(0.02)
    expect(summary.costEstimated).toBe(true)
    expect(formatUsageSummary(summary)).toContain('~$0.020')
  })

  it('falls back to the reported step cost when the estimator has no price', () => {
    const summary = summarizeSteps(
      [
        step(
          [{ type: 'text', text: 'Done' }],
          { input: 100, output: 10, reasoning: 0, cache: { read: 0, write: 0 } },
          0.01
        ),
      ],
      { estimateCost: () => undefined }
    )

    expect(summary.cost).toBe(0.01)
    expect(summary.costEstimated).toBe(true)
  })

  it('handles a step with no tokens or usage yet', () => {
    const summary = summarizeSteps([step([{ type: 'reasoning', text: 'waiting' }])])

    expect(summary).toMatchObject({
      chars: 7,
      input: 0,
      output: 0,
      cost: 0,
      costEstimated: false,
      tools: 0,
      turns: 1,
      hasTokens: false,
    })
  })
})

describe('summarizeLatestTurn', () => {
  it('sums only the steps after the newest user prompt', () => {
    const summary = summarizeLatestTurn([
      user('First', 1),
      step([{ type: 'reasoning', text: 'old' }], {
        input: 100,
        output: 10,
        reasoning: 0,
        cache: { read: 0, write: 0 },
      }),
      user('Again', 4),
      step([{ type: 'reasoning', text: 'new' }, tool()], {
        input: 50,
        output: 5,
        reasoning: 0,
        cache: { read: 0, write: 0 },
      }),
    ])

    expect(summary).toMatchObject({
      chars: 3,
      input: 50,
      output: 5,
      tools: 1,
      turns: 1,
    })
  })

  it('returns nothing before the first step', () => {
    expect(summarizeLatestTurn([user('Go')])).toBeUndefined()
  })
})

describe('formatTokenUsage', () => {
  it('shows the cached share of the prompt', () => {
    expect(formatTokenUsage({ input: 77_318, cacheRead: 73_557, output: 2_285 })).toBe(
      '77.3K in (95% cached) · 2.3K out'
    )
  })

  it('does not round a partly cached prompt up to 100%', () => {
    expect(formatTokenUsage({ input: 123_859, cacheRead: 123_531, output: 544 })).toContain(
      '(99% cached)'
    )
  })

  it('omits the share when nothing was cached', () => {
    expect(formatTokenUsage({ input: 100, cacheRead: 0, output: 10 })).toBe('100 in · 10 out')
  })
})

describe('formatUsageSummary', () => {
  it('keeps tokens and cost before the hidden-work counts', () => {
    const text = formatUsageSummary({
      chars: 812,
      input: 1_800,
      cacheRead: 0,
      output: 720,
      cost: 0.007,
      costEstimated: false,
      tools: 3,
      turns: 3,
      hasTokens: true,
    })

    expect(text).toContain('1.8K in')
    expect(text).toContain('720 out')
    expect(text).toContain('$0.007')
    expect(text).toContain('812 chars')
    expect(text).toContain('3 tools')
    expect(text).toContain('3 turns')
  })

  it('pluralizes one tool and one turn', () => {
    const text = formatUsageSummary({
      chars: 0,
      input: 0,
      cacheRead: 0,
      output: 0,
      cost: 0,
      costEstimated: false,
      tools: 1,
      turns: 1,
      hasTokens: false,
    })

    expect(text).toBe('1 tool · 1 turn')
  })
})

describe('formatThinkingSummary', () => {
  it('puts the character count after the label and keeps usage order', () => {
    const text = formatThinkingSummary({
      chars: 812,
      input: 1_800,
      cacheRead: 0,
      output: 720,
      cost: 0.007,
      costEstimated: false,
      tools: 3,
      turns: 3,
      hasTokens: true,
    })

    expect(text).toBe('Thinking (812 chars) · 1.8K in · 720 out · $0.0070 · 3 tools · 3 turns')
  })

  it('omits an empty character count', () => {
    const text = formatThinkingSummary({
      chars: 0,
      input: 0,
      cacheRead: 0,
      output: 0,
      cost: 0,
      costEstimated: false,
      tools: 1,
      turns: 1,
      hasTokens: false,
    })

    expect(text).toBe('Thinking · 1 tool · 1 turn')
  })
})
