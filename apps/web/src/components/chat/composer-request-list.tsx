import type { ClaraForm } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import { FormFields } from '@/components/chat/form-fields'
import { THREAD_COLUMN } from '@/components/chat/thread-column'
import {
  type ComposerRequestAnswers,
  type ComposerRequestSelection,
} from '@/features/chat/composer-requests'
import type { FormAnswerValue } from '@/features/chat/use-forms'
import { ATTENTION_TONE } from '@/features/notifications/attention-tone'
import { Text } from '@clara/ui/components/typography'
import { cn } from '@clara/ui/lib/utils'
import { CaretDownIcon, QuestionIcon } from '@phosphor-icons/react'

/**
 * Pending question forms stacked above the composer's editor. One form is
 * selected at a time; clicking the selected header returns to message-only
 * mode. The composer's primary button carries the action, so the cards do not
 * repeat Submit or Skip controls. The list has no scroller of its own: it
 * scrolls with the composer so a tall form never hides the editor.
 */
export function ComposerRequestList({
  forms,
  selection,
  answers,
  touchedForms,
  pending,
  onSelectionChange,
  onAnswersChange,
}: {
  forms: readonly ClaraForm[]
  selection: ComposerRequestSelection
  answers: ComposerRequestAnswers
  touchedForms: Readonly<Record<string, boolean>>
  pending: boolean
  onSelectionChange: (selection: ComposerRequestSelection) => void
  onAnswersChange: (formID: string, answers: Record<string, FormAnswerValue>) => void
}) {
  if (forms.length === 0) return null

  const selectedFormID =
    selection !== null && selection !== 'none' && selection.kind === 'form'
      ? selection.formID
      : null

  return (
    <div className="shrink-0 border-b bg-muted/20 px-2">
      <div className={cn(THREAD_COLUMN, 'space-y-1.5 py-2')}>
        {forms.map((form) => {
          const selected = selectedFormID === form.id
          const formAnswers = answers[form.id] ?? {}
          const fields = form.fields.filter((field) => !('hidden' in field && field.hidden))

          return (
            <section
              key={form.id}
              className={cn(
                'overflow-hidden rounded-popover border bg-card',
                selected && cn('ring-1', ATTENTION_TONE.question.ring)
              )}
            >
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-expanded={selected}
                onClick={() =>
                  onSelectionChange(selected ? 'none' : { kind: 'form', formID: form.id })
                }
                className="flex h-auto w-full items-center justify-start gap-2 rounded-none px-2.5 py-2 text-left font-normal transition-colors hover:state-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-none! max-md:min-h-11"
              >
                <QuestionIcon
                  className={cn('size-4 shrink-0', ATTENTION_TONE.question.text)}
                  aria-hidden="true"
                />
                <Text
                  as="span"
                  variant="caption"
                  weight="medium"
                  className="min-w-0 flex-1 truncate"
                >
                  {form.title}
                </Text>
                {!selected && (
                  <Text as="span" variant="micro" tone="muted" className="shrink-0">
                    {touchedForms[form.id] ? 'Answered' : 'Needs input'}
                  </Text>
                )}
                <CaretDownIcon
                  aria-hidden="true"
                  className={cn(
                    'size-4 shrink-0 text-muted-foreground transition-transform',
                    selected && 'rotate-180'
                  )}
                />
              </Button>
              {selected && (
                <div className="border-t px-2.5 py-2.5">
                  <FormFields
                    fields={fields}
                    answers={formAnswers}
                    disabled={pending}
                    onChange={(key, value) =>
                      onAnswersChange(form.id, { ...formAnswers, [key]: value })
                    }
                  />
                  <Text as="p" variant="micro" tone="muted" className="mt-2">
                    Leave it empty to skip, or answer and Send.
                  </Text>
                </div>
              )}
            </section>
          )
        })}
      </div>
    </div>
  )
}
