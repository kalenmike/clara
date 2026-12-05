import type { ClaraForm, ClaraFormField } from '@clara/sdk'
import { describe, expect, it } from 'vitest'
import {
  backspaceQuestionAnswer,
  confirmQuestion,
  createQuestionPrompt,
  currentQuestionField,
  moveQuestionField,
  moveQuestionOption,
  questionAnswerPayload,
  questionPromptHeight,
  toggleQuestionOption,
  typeQuestionAnswer,
} from './questions.ts'

function form(fields: ClaraFormField[], title = 'Clara needs input'): ClaraForm {
  return {
    id: 'form-1',
    sessionID: 'session-1',
    title,
    fields: fields as ClaraForm['fields'],
  }
}

const choice: ClaraFormField = {
  key: 'approach',
  type: 'string',
  title: 'Which approach?',
  description: 'Choose one.',
  options: [
    { value: 'small', label: 'Small change', description: 'Keep it focused.' },
    { value: 'large', label: 'Large change' },
  ],
}

const notes: ClaraFormField = {
  key: 'notes',
  type: 'string',
  title: 'Anything else?',
  placeholder: 'Optional note',
}

describe('question prompts', () => {
  it('starts on the first visible field with defaults', () => {
    const prompt = createQuestionPrompt(
      form([
        { key: 'hidden', type: 'string', title: 'Hidden', hidden: true },
        { key: 'enabled', type: 'boolean', title: 'Enabled', default: true },
        choice,
      ])
    )

    expect(prompt.index).toBe(0)
    expect(prompt.fields.map((field) => field.key)).toEqual(['enabled', 'approach'])
    expect(prompt.answers.enabled).toBe(true)
    expect(currentQuestionField(prompt)?.key).toBe('enabled')
  })

  it('moves one question at a time and keeps earlier answers', () => {
    const start = createQuestionPrompt(form([choice, notes]))
    const selected = toggleQuestionOption(start)
    expect(selected.answers.approach).toBe('small')

    const next = moveQuestionField(confirmQuestion(selected).prompt, 1)
    expect(next.index).toBe(1)
    expect(currentQuestionField(next)?.key).toBe('notes')
    expect(next.answers.approach).toBe('small')
  })

  it('wraps option navigation', () => {
    const prompt = createQuestionPrompt(form([choice]))
    expect(prompt.option).toBe(0)
    expect(moveQuestionOption(prompt, -1).option).toBe(1)
    expect(moveQuestionOption(prompt, 1).option).toBe(1)
    expect(moveQuestionOption(moveQuestionOption(prompt, 1), 1).option).toBe(0)
  })

  it('toggles multiselect values on and off', () => {
    const prompt = createQuestionPrompt(
      form([
        {
          key: 'targets',
          type: 'multiselect',
          title: 'Targets',
          options: [
            { value: 'web', label: 'Web' },
            { value: 'tui', label: 'Terminal' },
          ],
        },
      ])
    )

    const first = toggleQuestionOption(prompt)
    expect(first.answers.targets).toEqual(['web'])
    const second = toggleQuestionOption(moveQuestionOption(first, 1))
    expect(second.answers.targets).toEqual(['web', 'tui'])
    const removed = toggleQuestionOption(moveQuestionOption(second, -1))
    expect(removed.answers.targets).toEqual(['tui'])
  })

  it('types a free-text answer and moves on', () => {
    const prompt = createQuestionPrompt(form([notes]))
    const typed = typeQuestionAnswer(prompt, 'ship it')
    expect(typed.text).toBe('ship it')

    const confirmed = confirmQuestion(typed)
    expect(confirmed.submit).toBe(true)
    expect(confirmed.prompt.answers.notes).toBe('ship it')
    expect(backspaceQuestionAnswer(typed).text).toBe('ship i')
  })

  it('accepts only number characters for numeric fields', () => {
    const prompt = createQuestionPrompt(
      form([{ key: 'count', type: 'integer', title: 'How many?' }])
    )
    expect(typeQuestionAnswer(prompt, 'a1b2.3').text).toBe('12.3')
  })

  it('omits empty and external answers from the reply', () => {
    const prompt = createQuestionPrompt(
      form([choice, notes, { key: 'link', type: 'external', url: 'https://example.com' }])
    )
    const answered = toggleQuestionOption(prompt)
    expect(questionAnswerPayload(answered)).toEqual({ approach: 'small' })
  })

  it('reserves rows for the progress line, field, options, and border', () => {
    const prompt = createQuestionPrompt(form([choice]))
    expect(questionPromptHeight(prompt)).toBe(7)
  })
})
