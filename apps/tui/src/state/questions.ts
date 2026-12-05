import type { ClaraForm, ClaraFormField, ClaraFormOption } from '@clara/sdk'
import type {
  AnsweredQuestion,
  AnsweredQuestionItem,
  FormAnswerValue,
  QuestionPrompt,
} from '../types.ts'

/** Options shown at once before the list windows around the active row. */
export const QUESTION_OPTION_ROWS = 5

/**
 * Turn a pending form into a one-question-at-a-time prompt. Defaults seed the
 * answers the same way the web composer seeds a form, while hidden fields never
 * get a screen of their own.
 */
export function createQuestionPrompt(form: ClaraForm): QuestionPrompt {
  const fields = visibleQuestionFields(form)
  const prompt: QuestionPrompt = {
    form,
    fields,
    index: 0,
    option: 0,
    answers: initialQuestionAnswers(fields),
    text: '',
  }
  return focusQuestionField(prompt, 0)
}

/** Fields a person can see; conditional `when` rules stay unsupported. */
function visibleQuestionFields(form: ClaraForm): ClaraFormField[] {
  return form.fields.filter((field) => !('hidden' in field && field.hidden))
}

function initialQuestionAnswers(
  fields: readonly ClaraFormField[]
): Record<string, FormAnswerValue> {
  const answers: Record<string, FormAnswerValue> = {}
  for (const field of fields) {
    switch (field.type) {
      case 'string':
        if (field.default !== undefined) answers[field.key] = field.default
        break
      case 'number':
      case 'integer':
        if (typeof field.default === 'number') answers[field.key] = field.default
        break
      case 'boolean':
        answers[field.key] = field.default ?? false
        break
      case 'multiselect':
        if (field.default && field.default.length > 0) answers[field.key] = [...field.default]
        break
      case 'external':
        break
    }
  }
  return answers
}

export function currentQuestionField(prompt: QuestionPrompt): ClaraFormField | undefined {
  return prompt.fields[prompt.index]
}

/** The selectable options for a field; external and free-text fields have none. */
export function questionOptionValues(
  field: ClaraFormField | undefined
): readonly ClaraFormOption[] {
  if (!field) return []
  if (field.type === 'multiselect') return field.options
  if (field.type === 'string' && field.options && field.options.length > 0) return field.options
  return []
}

/** Whether typing goes into a single answer line instead of an option list. */
export function isTextAnswerField(field: ClaraFormField | undefined): boolean {
  if (!field) return false
  if (field.type === 'number' || field.type === 'integer') return true
  return field.type === 'string' && questionOptionValues(field).length === 0
}

export function moveQuestionOption(prompt: QuestionPrompt, direction: 1 | -1): QuestionPrompt {
  const options = questionOptionValues(currentQuestionField(prompt))
  if (options.length === 0) return prompt
  return {
    ...prompt,
    option: (prompt.option + direction + options.length) % options.length,
  }
}

/**
 * Toggle the highlighted option for a multiselect, select it for a single
 * choice, or flip a boolean. Free-text fields ignore this action.
 */
export function toggleQuestionOption(prompt: QuestionPrompt): QuestionPrompt {
  const field = currentQuestionField(prompt)
  if (!field) return prompt

  if (field.type === 'boolean') {
    return {
      ...prompt,
      answers: { ...prompt.answers, [field.key]: prompt.answers[field.key] !== true },
    }
  }

  const options = questionOptionValues(field)
  const option = options[prompt.option]
  if (!option) return prompt

  if (field.type === 'multiselect') {
    const answer = prompt.answers[field.key]
    const current = Array.isArray(answer) ? answer : []
    const next = current.includes(option.value)
      ? current.filter((item) => item !== option.value)
      : [...current, option.value]
    return { ...prompt, answers: { ...prompt.answers, [field.key]: next } }
  }

  if (field.type === 'string') {
    return { ...prompt, answers: { ...prompt.answers, [field.key]: option.value } }
  }

  return prompt
}

/** Move to another question, committing the current answer first. */
export function moveQuestionField(prompt: QuestionPrompt, direction: 1 | -1): QuestionPrompt {
  if (prompt.fields.length === 0) return prompt
  const committed = commitQuestionField(prompt)
  const index = Math.max(0, Math.min(prompt.fields.length - 1, committed.index + direction))
  return focusQuestionField(committed, index)
}

/**
 * Record the current question and move on. Returning `submit` means the last
 * question was answered, so the caller should reply to the form.
 */
export function confirmQuestion(prompt: QuestionPrompt): {
  prompt: QuestionPrompt
  submit: boolean
} {
  const committed = commitQuestionField(prompt)
  if (committed.fields.length === 0 || committed.index >= committed.fields.length - 1) {
    return { prompt: committed, submit: true }
  }
  return { prompt: focusQuestionField(committed, committed.index + 1), submit: false }
}

export function typeQuestionAnswer(prompt: QuestionPrompt, text: string): QuestionPrompt {
  const field = currentQuestionField(prompt)
  if (!field || !isTextAnswerField(field)) return prompt
  const input =
    field.type === 'number' || field.type === 'integer'
      ? [...text].filter((character) => /[0-9.+-]/.test(character)).join('')
      : text
  if (input === '') return prompt
  return { ...prompt, text: `${prompt.text}${input}` }
}

export function backspaceQuestionAnswer(prompt: QuestionPrompt): QuestionPrompt {
  const field = currentQuestionField(prompt)
  if (!field || !isTextAnswerField(field)) return prompt
  return { ...prompt, text: prompt.text.slice(0, -1) }
}

/** The form reply payload; empty answers are omitted, as in the web client. */
export function questionAnswerPayload(prompt: QuestionPrompt): Record<string, FormAnswerValue> {
  const answers: Record<string, FormAnswerValue> = {}
  for (const field of prompt.fields) {
    if (field.type === 'external') continue
    const value = prompt.answers[field.key]
    if (typeof value === 'string') {
      if (value.trim() !== '') answers[field.key] = value
    } else if (typeof value === 'number') {
      if (Number.isFinite(value)) answers[field.key] = value
    } else if (typeof value === 'boolean') {
      answers[field.key] = value
    } else if (Array.isArray(value) && value.length > 0) {
      answers[field.key] = value
    }
  }
  return answers
}

/**
 * The submitted form as a transcript record. It is kept locally so an answer is
 * visible immediately even when the harness does not project the question tool
 * into persisted messages.
 */
export function answeredQuestionFromPrompt(prompt: QuestionPrompt, time: number): AnsweredQuestion {
  const items: AnsweredQuestionItem[] = []
  for (const field of prompt.fields) {
    if (field.type === 'external') continue
    items.push({
      question: field.description?.trim() || field.title?.trim() || field.key,
      answer: formatFieldAnswer(field, prompt.answers[field.key]),
    })
  }
  return {
    id: `question:${prompt.form.id}`,
    sessionID: prompt.form.sessionID,
    time,
    title: prompt.form.title,
    items,
  }
}

function formatFieldAnswer(
  field: Exclude<ClaraFormField, { type: 'external' }>,
  value: FormAnswerValue | undefined
): string {
  if (field.type === 'boolean') return value === true ? 'Yes' : 'No'

  if (field.type === 'multiselect') {
    if (!Array.isArray(value) || value.length === 0) return 'Unanswered'
    return value.map((item) => optionLabel(field.options, item)).join(', ')
  }

  if (field.type === 'string' && field.options && field.options.length > 0) {
    if (typeof value !== 'string' || value.trim() === '') return 'Unanswered'
    return optionLabel(field.options, value)
  }

  if (field.type === 'number' || field.type === 'integer') {
    return typeof value === 'number' && Number.isFinite(value) ? String(value) : 'Unanswered'
  }

  return typeof value === 'string' && value.trim() !== '' ? value : 'Unanswered'
}

function optionLabel(options: readonly ClaraFormOption[], value: string): string {
  return options.find((option) => option.value === value)?.label ?? value
}

/** Rows the panel reserves, including its border, for the App's layout. */
export function questionPromptHeight(
  prompt: QuestionPrompt,
  optionRows = QUESTION_OPTION_ROWS
): number {
  const field = currentQuestionField(prompt)
  const options = questionOptionValues(field)
  let rows = 2 // border
  rows += 1 // progress and form title
  if (!field) return rows + 1
  rows += 1 // field title
  if (field.description) rows += 1
  if (options.length > 0) rows += Math.min(options.length, Math.max(1, optionRows))
  else rows += 1
  return rows
}

/** The bottom hint for the active question field. */
export function questionPromptHint(prompt: QuestionPrompt): string {
  const field = currentQuestionField(prompt)
  if (!field) return 'Esc skip'
  const submit = prompt.index >= prompt.fields.length - 1 ? 'submit' : 'next'
  if (isTextAnswerField(field)) {
    return `type answer · Enter ${submit} · ←/→ question · Esc skip`
  }
  if (field.type === 'boolean') {
    return `Space toggle · Enter ${submit} · ←/→ question · Esc skip`
  }
  if (field.type === 'external') {
    return `Enter ${submit} · ←/→ question · Esc skip`
  }
  return `↑/↓ choose · Enter ${submit} · Space toggle · ←/→ question · Esc skip`
}

function focusQuestionField(prompt: QuestionPrompt, index: number): QuestionPrompt {
  if (prompt.fields.length === 0) {
    return { ...prompt, index: 0, option: 0, text: '' }
  }
  const next = Math.max(0, Math.min(prompt.fields.length - 1, index))
  const field = prompt.fields[next]
  if (!field) return { ...prompt, index: next, option: 0, text: '' }

  const options = questionOptionValues(field)
  const answer = prompt.answers[field.key]
  let option = 0
  if (typeof answer === 'string') {
    const found = options.findIndex((candidate) => candidate.value === answer)
    if (found >= 0) option = found
  } else if (Array.isArray(answer)) {
    const found = options.findIndex((candidate) => answer.includes(candidate.value))
    if (found >= 0) option = found
  }

  let text = ''
  if (isTextAnswerField(field)) {
    if (typeof answer === 'string') text = answer
    else if (typeof answer === 'number') text = String(answer)
  }

  return { ...prompt, index: next, option, text }
}

function commitQuestionField(prompt: QuestionPrompt): QuestionPrompt {
  const field = currentQuestionField(prompt)
  if (!field) return prompt

  if (field.type === 'number' || field.type === 'integer') {
    const text = prompt.text.trim()
    if (text === '') return removeAnswer(prompt, field.key)
    const value = Number(text)
    if (!Number.isFinite(value)) return removeAnswer(prompt, field.key)
    return { ...prompt, answers: { ...prompt.answers, [field.key]: value } }
  }

  if (field.type === 'string') {
    if (questionOptionValues(field).length > 0) {
      const option = questionOptionValues(field)[prompt.option]
      if (!option) return prompt
      return { ...prompt, answers: { ...prompt.answers, [field.key]: option.value } }
    }
    const text = prompt.text
    if (text.trim() === '') return removeAnswer(prompt, field.key)
    return { ...prompt, answers: { ...prompt.answers, [field.key]: text } }
  }

  if (field.type === 'boolean' && typeof prompt.answers[field.key] !== 'boolean') {
    return { ...prompt, answers: { ...prompt.answers, [field.key]: false } }
  }

  return prompt
}

function removeAnswer(prompt: QuestionPrompt, key: string): QuestionPrompt {
  if (prompt.answers[key] === undefined) return prompt
  const answers = { ...prompt.answers }
  delete answers[key]
  return { ...prompt, answers }
}
