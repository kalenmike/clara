import type {
  ChatSnapshot,
  ClaraJsonValue,
  ClaraSessionMessageAssistant,
  ClaraSessionMessageAssistantTool,
} from '@clara/sdk'
import { describe, expect, it } from 'vitest'
import { formatTranscript } from './format.ts'
import { isQuestionTool } from './questions.ts'

const input = {
  questions: [
    {
      header: 'Approach',
      question: 'Which approach should Clara take?',
      options: [
        { label: 'Small change', description: 'Keep it focused.' },
        { label: 'Large change' },
      ],
    },
  ],
} as Record<string, ClaraJsonValue>

function questionTool(
  state: ClaraSessionMessageAssistantTool['state'],
  name = 'question'
): ClaraSessionMessageAssistantTool {
  return { type: 'tool', id: 'q1', name, state, time: { created: 2 } }
}

function format(tool: ClaraSessionMessageAssistantTool): string[] {
  const message: ClaraSessionMessageAssistant = {
    id: 'assistant',
    type: 'assistant',
    agent: 'build',
    model: { id: 'openai/gpt-5', providerID: 'openai' },
    content: [tool],
    time: { created: 2 },
  }
  const snapshot: ChatSnapshot = {
    messages: [message],
    sent: [],
    status: { type: 'idle' },
    cost: 0,
    revision: 0,
    historyRevision: 0,
    hasOlder: false,
  }
  return formatTranscript(snapshot, { verbosity: 'focus' }).map((line) => line.text)
}

describe('question transcript rows', () => {
  it('recognises the built-in question and Claude shapes', () => {
    expect(isQuestionTool({ type: 'tool', name: 'question' })).toBe(true)
    expect(isQuestionTool({ type: 'tool', name: 'AskUserQuestion' })).toBe(true)
    expect(isQuestionTool({ type: 'tool', name: 'read' })).toBe(false)
    expect(isQuestionTool({ type: 'text' })).toBe(false)
  })

  it('shows a pending question and its options at focus', () => {
    const lines = format(questionTool({ status: 'running', input, metadata: {} }))
    expect(lines).toContain('question  Approach')
    expect(lines).toContain('Q  Which approach should Clara take?')
    expect(lines).toContain('   ○ Small change  Keep it focused.')
    expect(lines).toContain('   ○ Large change')
  })

  it('shows the answers after the question completes', () => {
    const lines = format(
      questionTool({
        status: 'completed',
        input,
        content: [{ type: 'text', text: 'answered' }],
        metadata: { answers: [['Small change']] },
      })
    )
    expect(lines).toContain('A  Small change')
    expect(lines).not.toContain('   ○ Large change')
  })

  it('marks a dismissed question', () => {
    const lines = format(
      questionTool({
        status: 'error',
        input,
        error: { type: 'unknown', message: 'user dismissed the question' },
      })
    )
    expect(lines).toContain('A  Unanswered')
    expect(lines).toContain('question dismissed · user dismissed the question')
  })

  it('shows a placeholder while the question streams', () => {
    expect(format(questionTool({ status: 'streaming', input: '{"questions":' }))).toEqual([
      'question  preparing…',
    ])
  })
})
