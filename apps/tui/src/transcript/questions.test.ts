import type {
  ChatSnapshot,
  ClaraJsonValue,
  ClaraThreadMessageAssistant,
  ClaraThreadMessageAssistantTool,
} from '@clara/sdk'
import { describe, expect, it } from 'vitest'
import type { AnsweredQuestion, TranscriptLine } from '../types.ts'
import { formatTranscript } from './format.ts'
import {
  answeredQuestionSignature,
  completedQuestionSignatures,
  formatAnsweredQuestion,
  formatQuestionTool,
  isQuestionTool,
} from './questions.ts'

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
  state: ClaraThreadMessageAssistantTool['state'],
  name = 'question'
): ClaraThreadMessageAssistantTool {
  return { type: 'tool', id: 'q1', name, state, time: { created: 2 } }
}

function format(tool: ClaraThreadMessageAssistantTool): string[] {
  const message: ClaraThreadMessageAssistant = {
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
  return withoutGaps(formatTranscript(snapshot, { verbosity: 'focus' })).map((line) => line.text)
}

/** Drop the structural gap and the filled padding rows around user blocks. */
function withoutGaps(lines: TranscriptLine[]): TranscriptLine[] {
  return lines.filter((line) => !(line.text === '' && (line.tone === 'dim' || line.block)))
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

function answeredRecord(time = 3): AnsweredQuestion {
  return {
    id: 'question:form-1',
    threadID: 'thread-1',
    time,
    title: 'Clara needs input',
    items: [{ question: 'Which approach should Clara take?', answer: 'Small change' }],
  }
}

function snapshot(messages: ChatSnapshot['messages']): ChatSnapshot {
  return {
    messages,
    sent: [],
    status: { type: 'idle' },
    cost: 0,
    revision: 0,
    historyRevision: 0,
    hasOlder: false,
  }
}

describe('answered question transcript rows', () => {
  it('renders the submitted answers with the user message background', () => {
    const lines = formatAnsweredQuestion(answeredRecord())
    expect(lines.map((line) => line.text)).toEqual([
      'question  Answered 1 question',
      'Q  Which approach should Clara take?',
      'A  Small change',
    ])
    expect(lines.every((line) => line.block === true)).toBe(true)
  })

  it('uses the user background only once a question has settled', () => {
    const pending = formatQuestionTool(questionTool({ status: 'running', input, metadata: {} }))
    const completed = formatQuestionTool(
      questionTool({
        status: 'completed',
        input,
        content: [{ type: 'text', text: 'answered' }],
        metadata: { answers: [['Small change']] },
      })
    )
    expect(pending.every((line) => line.block !== true)).toBe(true)
    expect(completed.every((line) => line.block === true)).toBe(true)
  })

  it('merges local answers with messages by time', () => {
    const lines = withoutGaps(
      formatTranscript(
        snapshot([
          { id: 'u1', type: 'user', text: 'before', time: { created: 1 } },
          {
            id: 'a1',
            type: 'assistant',
            agent: 'build',
            model: { id: 'gpt-5', providerID: 'openai' },
            content: [{ type: 'text', text: 'after' }],
            time: { created: 4 },
          },
        ]),
        { verbosity: 'focus', answeredQuestions: [answeredRecord(3)] }
      )
    ).map((line) => line.text)

    expect(lines).toEqual([
      'before',
      'question  Answered 1 question',
      'Q  Which approach should Clara take?',
      'A  Small change',
      'after',
    ])
  })

  it('suppresses the local row when the completed tool already logs it', () => {
    const tool = questionTool({
      status: 'completed',
      input,
      content: [{ type: 'text', text: 'answered' }],
      metadata: { answers: [['Small change']] },
    })
    const message: ClaraThreadMessageAssistant = {
      id: 'assistant',
      type: 'assistant',
      agent: 'build',
      model: { id: 'gpt-5', providerID: 'openai' },
      content: [tool],
      time: { created: 2 },
    }

    const lines = formatTranscript(snapshot([message]), {
      verbosity: 'focus',
      answeredQuestions: [answeredRecord(3)],
    }).map((line) => line.text)

    expect(lines).toContain('A  Small change')
    expect(lines).not.toContain('question  Answered 1 question')
    expect(completedQuestionSignatures([message])[0]?.signature).toBe(
      answeredQuestionSignature(answeredRecord())
    )
  })
})
