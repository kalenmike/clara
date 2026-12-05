import { render } from 'ink-testing-library'
import type { ClaraForm, ClaraFormField } from '@clara/sdk'
import { describe, expect, it } from 'vitest'
import {
  createQuestionPrompt,
  moveQuestionField,
  toggleQuestionOption,
} from '../state/questions.ts'
import { QuestionPrompt } from './QuestionPrompt.tsx'

function form(fields: ClaraFormField[]): ClaraForm {
  return {
    id: 'form-1',
    sessionID: 'session-1',
    title: 'Clara needs input',
    fields: fields as ClaraForm['fields'],
  }
}

describe('QuestionPrompt', () => {
  it('renders one question with its options and progress', () => {
    const prompt = createQuestionPrompt(
      form([
        {
          key: 'approach',
          type: 'string',
          title: 'Which approach?',
          description: 'Choose one.',
          options: [
            { value: 'small', label: 'Small change', description: 'Keep it focused.' },
            { value: 'large', label: 'Large change' },
          ],
        },
        { key: 'notes', type: 'string', title: 'Anything else?' },
      ])
    )
    const { lastFrame, unmount } = render(<QuestionPrompt prompt={prompt} width={60} />)
    const frame = lastFrame() ?? ''
    expect(frame).toContain('Question 1/2 · Clara needs input')
    expect(frame).toContain('Which approach?')
    expect(frame).toContain('Small change')
    expect(frame).toContain('Large change')
    expect(frame).not.toContain('Anything else?')
    unmount()
  })

  it('advances to the next question and shows a text answer line', () => {
    const prompt = moveQuestionField(
      createQuestionPrompt(
        form([
          { key: 'one', type: 'string', title: 'First', options: [{ value: 'a', label: 'A' }] },
          { key: 'notes', type: 'string', title: 'Anything else?', placeholder: 'Optional note' },
        ])
      ),
      1
    )
    const { lastFrame, unmount } = render(<QuestionPrompt prompt={prompt} width={60} />)
    const frame = lastFrame() ?? ''
    expect(frame).toContain('Question 2/2')
    expect(frame).toContain('Anything else?')
    expect(frame).toContain('Optional note')
    unmount()
  })

  it('marks a selected multiselect option', () => {
    const prompt = toggleQuestionOption(
      createQuestionPrompt(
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
    )
    const { lastFrame, unmount } = render(<QuestionPrompt prompt={prompt} width={60} />)
    const frame = lastFrame() ?? ''
    expect(frame).toContain('[x] 1. Web')
    expect(frame).toContain('[ ] 2. Terminal')
    unmount()
  })
})
