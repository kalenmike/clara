import type { ClaraFormField } from '@clara/api-contract'
import { ExternalLink } from '@/components/external-link'
import { Checkbox } from '@clara/ui/components/checkbox'
import { Input } from '@clara/ui/components/input'
import { Label } from '@clara/ui/components/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@clara/ui/components/select'
import { Text } from '@clara/ui/components/typography'
import type { FormAnswerValue } from '@/features/chat/use-forms'

const CLEAR_SELECTION = '__clear__'
const OPTION_PREFIX = 'option:'

function optionID(value: string) {
  return `${OPTION_PREFIX}${value}`
}

/** Controlled renderer for a question form's visible fields. */
export function FormFields({
  fields,
  answers,
  onChange,
  disabled,
}: {
  fields: readonly ClaraFormField[]
  answers: Record<string, FormAnswerValue>
  onChange: (key: string, value: FormAnswerValue) => void
  disabled?: boolean
}) {
  return (
    <div className="space-y-3">
      {fields.map((field) => (
        <Field
          key={field.key}
          field={field}
          value={answers[field.key]}
          onChange={(value) => onChange(field.key, value)}
          disabled={disabled}
        />
      ))}
    </div>
  )
}

function Field({
  field,
  value,
  onChange,
  disabled,
}: {
  field: ClaraFormField
  value: FormAnswerValue | undefined
  onChange: (value: FormAnswerValue) => void
  disabled?: boolean
}) {
  if (field.type === 'external') {
    return (
      <Text as="div" variant="caption">
        <ExternalLink href={field.url} className="underline">
          {field.title ?? field.url}
        </ExternalLink>
        {field.description && (
          <Text as="p" variant="caption" tone="muted" className="mt-1">
            {field.description}
          </Text>
        )}
      </Text>
    )
  }

  if (field.type === 'boolean') {
    return (
      <Label variant="caption" className="leading-4 font-normal">
        <Checkbox
          checked={Boolean(value)}
          disabled={disabled}
          onCheckedChange={(checked) => onChange(checked === true)}
        />
        {field.title ?? field.key}
      </Label>
    )
  }

  if (field.type === 'multiselect') {
    const selected = Array.isArray(value) ? value : []
    return (
      <div className="space-y-1">
        <Text as="div" variant="caption" weight="medium">
          {field.title ?? field.key}
        </Text>
        <div className="flex flex-wrap gap-2">
          {field.options.map((option) => (
            <Label key={option.value} variant="caption" className="gap-1.5 leading-4 font-normal">
              <Checkbox
                checked={selected.includes(option.value)}
                disabled={disabled}
                onCheckedChange={(checked) => {
                  onChange(
                    checked === true
                      ? [...selected, option.value]
                      : selected.filter((item) => item !== option.value)
                  )
                }}
              />
              {option.label}
            </Label>
          ))}
        </div>
      </div>
    )
  }

  if (field.type === 'string' && field.options) {
    const current = typeof value === 'string' && value !== '' ? optionID(value) : CLEAR_SELECTION
    // Passing the label here stops Radix from mirroring the whole option
    // (label + description) into the closed trigger.
    const selectedLabel =
      typeof value === 'string'
        ? field.options.find((option) => option.value === value)?.label
        : undefined
    return (
      <div className="space-y-1">
        <Text as="span" variant="caption" weight="medium">
          {field.title ?? field.key}
        </Text>
        {field.description && (
          <Text as="span" variant="caption" tone="muted" className="block">
            {field.description}
          </Text>
        )}
        <Select
          value={current}
          disabled={disabled}
          onValueChange={(next) =>
            onChange(next === CLEAR_SELECTION ? '' : next.slice(OPTION_PREFIX.length))
          }
        >
          <SelectTrigger className="h-8 w-full" aria-label={field.title ?? field.key}>
            <SelectValue placeholder="Select…">{selectedLabel}</SelectValue>
          </SelectTrigger>
          <SelectContent position="popper">
            <SelectItem value={CLEAR_SELECTION}>Select…</SelectItem>
            {field.options.map((option) => (
              <SelectItem key={option.value} value={optionID(option.value)}>
                {option.description ? (
                  <span className="flex flex-col">
                    <span>{option.label}</span>
                    <Text as="span" variant="caption" tone="muted">
                      {option.description}
                    </Text>
                  </span>
                ) : (
                  option.label
                )}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    )
  }

  if (field.type === 'number' || field.type === 'integer') {
    return (
      <Label className="block space-y-1 select-text">
        <Text as="span" variant="caption" weight="medium">
          {field.title ?? field.key}
        </Text>
        <Input
          type="number"
          value={typeof value === 'number' ? value : ''}
          disabled={disabled}
          onChange={(event) => onChange(Number(event.target.value))}
          className="h-8"
        />
      </Label>
    )
  }

  return (
    <Label className="block space-y-1 select-text">
      <Text as="span" variant="caption" weight="medium">
        {field.title ?? field.key}
      </Text>
      {field.description && (
        <Text as="span" variant="caption" tone="muted" className="block">
          {field.description}
        </Text>
      )}
      <Input
        value={typeof value === 'string' ? value : ''}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        placeholder={field.type === 'string' ? field.placeholder : undefined}
        className="h-8"
      />
    </Label>
  )
}
