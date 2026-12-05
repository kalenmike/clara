import type { ClaraJsonValue, ClaraSessionMessageAssistantTool } from '@clara/sdk'
import type { TranscriptLine } from '../types.ts'

type QuestionInput = {
  header?: string
  question: string
  options: QuestionOption[]
  multiple: boolean
}

type QuestionOption = {
  label: string
  description?: string
}

/**
 * The built-in OpenCode `question` tool and Claude's `AskUserQuestion` both
 * carry a `questions` array, so the transcript can render either shape.
 */
export function isQuestionTool(part: { type: string; name?: string }): boolean {
  return part.type === 'tool' && isQuestionName(part.name)
}

function isQuestionName(name: string | undefined): boolean {
  if (!name) return false
  const normalized = name.toLowerCase().replace(/[^a-z]/g, '')
  return normalized === 'question' || normalized === 'askuserquestion'
}

/**
 * Render a question tool as a readable block instead of a generic tool row.
 * Pending questions keep their options visible; completed questions show the
 * answers the harness recorded in the tool metadata.
 */
export function formatQuestionTool(tool: ClaraSessionMessageAssistantTool): TranscriptLine[] {
  const state = tool.state
  if (state.status === 'streaming') {
    return [{ text: 'question  preparing…', tone: 'dim' }]
  }

  const questions = readQuestions(state.input)
  if (questions.length === 0) {
    return [{ text: 'question  asked a question', tone: 'dim' }]
  }

  const answers = readAnswers(state.metadata)
  const pending = state.status === 'running'
  const header = questions[0]?.header?.trim() || 'Question'
  const lines: TranscriptLine[] = [{ text: `question  ${header}`, tone: 'question', bold: true }]

  questions.forEach((question, index) => {
    lines.push({ text: `Q  ${question.question}`, tone: 'assistant' })
    if (pending) {
      if (question.options.length === 0) {
        lines.push({ text: '   enter an answer', tone: 'dim' })
      } else {
        for (const option of question.options) {
          const description = option.description ? `  ${option.description}` : ''
          lines.push({
            text: `   ${question.multiple ? '[ ]' : '○'} ${option.label}${description}`,
            tone: 'dim',
          })
        }
      }
      return
    }

    const answer = answers[index]?.join(', ').trim() || 'Unanswered'
    lines.push({ text: `A  ${answer}`, tone: answer === 'Unanswered' ? 'dim' : 'success' })
  })

  if (state.status === 'error') {
    lines.push({ text: `question dismissed · ${state.error.message}`, tone: 'error' })
  }

  return lines
}

function readQuestions(input: Record<string, ClaraJsonValue>): QuestionInput[] {
  const raw = input.questions
  if (!Array.isArray(raw)) return []

  const questions: QuestionInput[] = []
  for (const item of raw) {
    if (!isRecord(item)) continue
    const question = item.question
    if (typeof question !== 'string' || question.trim() === '') continue
    const options = readOptions(item.options)
    questions.push({
      header: typeof item.header === 'string' ? item.header : undefined,
      question: question.trim(),
      options,
      multiple: item.multiple === true || item.multiSelect === true,
    })
  }
  return questions
}

function readOptions(value: ClaraJsonValue | undefined): QuestionOption[] {
  if (!Array.isArray(value)) return []
  const options: QuestionOption[] = []
  for (const item of value) {
    if (!isRecord(item)) continue
    const label = item.label
    if (typeof label !== 'string' || label.trim() === '') continue
    options.push({
      label: label.trim(),
      description:
        typeof item.description === 'string' && item.description.trim() !== ''
          ? item.description.trim()
          : undefined,
    })
  }
  return options
}

function readAnswers(metadata: Record<string, ClaraJsonValue> | undefined): string[][] {
  const raw = metadata?.answers
  if (!Array.isArray(raw)) return []
  return raw.map((item) => {
    if (!Array.isArray(item)) return []
    return item.filter((value): value is string => typeof value === 'string' && value.trim() !== '')
  })
}

function isRecord(value: unknown): value is Record<string, ClaraJsonValue> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
