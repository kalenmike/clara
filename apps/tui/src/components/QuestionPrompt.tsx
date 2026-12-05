import { Box, Text } from 'ink'
import type { ClaraFormField, ClaraFormOption } from '@clara/sdk'
import {
  currentQuestionField,
  isTextAnswerField,
  questionOptionValues,
  QUESTION_OPTION_ROWS,
} from '../state/questions.ts'
import { COLORS } from '../theme.ts'
import type { FormAnswerValue, QuestionPrompt as QuestionPromptState } from '../types.ts'
import { truncateToWidth } from './ContextBar.tsx'
import { padToWidth, visibleRange } from './Palette.tsx'

export function QuestionPrompt({
  prompt,
  width,
  optionRows = QUESTION_OPTION_ROWS,
}: {
  prompt: QuestionPromptState
  width: number
  optionRows?: number
}) {
  const field = currentQuestionField(prompt)
  const contentWidth = Math.max(1, width - 4)
  const count = prompt.fields.length
  const progress = count === 0 ? 'Question' : `Question ${prompt.index + 1}/${count}`
  const title = truncateToWidth(`${progress} · ${prompt.form.title}`, contentWidth)

  return (
    <Box
      flexDirection="column"
      width={width}
      borderStyle="round"
      borderColor={COLORS.question}
      paddingX={1}
    >
      <Text bold color={COLORS.question}>
        {title}
      </Text>
      {field ? (
        <Field
          field={field}
          value={prompt.answers[field.key]}
          text={prompt.text}
          option={prompt.option}
          optionRows={optionRows}
          width={contentWidth}
        />
      ) : (
        <Text dimColor>No answer fields. Press Esc to skip.</Text>
      )}
    </Box>
  )
}

function Field({
  field,
  value,
  text,
  option,
  optionRows,
  width,
}: {
  field: ClaraFormField
  value: FormAnswerValue | undefined
  text: string
  option: number
  optionRows: number
  width: number
}) {
  const label = truncateToWidth(field.title?.trim() || field.key, width)
  const description =
    field.description !== undefined ? truncateToWidth(field.description, width) : undefined

  return (
    <>
      <Text bold color={COLORS.assistant}>
        {label}
      </Text>
      {description ? <Text dimColor>{description}</Text> : null}
      <Control
        field={field}
        value={value}
        text={text}
        option={option}
        optionRows={optionRows}
        width={width}
      />
    </>
  )
}

function Control({
  field,
  value,
  text,
  option,
  optionRows,
  width,
}: {
  field: ClaraFormField
  value: FormAnswerValue | undefined
  text: string
  option: number
  optionRows: number
  width: number
}) {
  if (field.type === 'external') {
    return <Text color={COLORS.info}>{truncateToWidth(field.url, width)}</Text>
  }

  if (field.type === 'boolean') {
    const checked = value === true
    const row = `${checked ? '[x]' : '[ ]'} ${checked ? 'Yes' : 'No'}`
    return <Text color={checked ? COLORS.success : COLORS.assistant}>{row}</Text>
  }

  if (isTextAnswerField(field)) {
    const placeholder = field.type === 'string' ? field.placeholder : undefined
    const shown = text === '' ? (placeholder ?? '') : text
    return (
      <Text>
        <Text color={COLORS.question}>{'> '}</Text>
        <Text color={text === '' ? COLORS.faint : COLORS.assistant}>{shown}</Text>
        <Text inverse> </Text>
      </Text>
    )
  }

  const options = questionOptionValues(field)
  if (options.length === 0) {
    return <Text dimColor>Press Enter to continue.</Text>
  }

  const rows = Math.max(1, optionRows)
  const { start, end } = visibleRange(options.length, option, rows)
  return (
    <Box flexDirection="column">
      {options.slice(start, end).map((item, offset) => (
        <OptionRow
          key={item.value}
          option={item}
          index={start + offset}
          active={start + offset === option}
          multiple={field.type === 'multiselect'}
          selected={isSelected(field, value, item)}
          width={width}
        />
      ))}
    </Box>
  )
}

function OptionRow({
  option,
  index,
  active,
  multiple,
  selected,
  width,
}: {
  option: ClaraFormOption
  index: number
  active: boolean
  multiple: boolean
  selected: boolean
  width: number
}) {
  const marker = multiple ? (selected ? '[x]' : '[ ]') : selected ? '●' : '○'
  const label = `${marker} ${index + 1}. ${option.label}`
  const description = option.description ? `  ${option.description}` : ''
  const row = padToWidth(truncateToWidth(`${label}${description}`, width), width)

  if (active) {
    return (
      <Text inverse bold color={COLORS.question}>
        {row}
      </Text>
    )
  }

  return <Text color={selected ? COLORS.success : COLORS.assistant}>{row}</Text>
}

function isSelected(
  field: ClaraFormField,
  value: FormAnswerValue | undefined,
  option: ClaraFormOption
): boolean {
  if (field.type === 'multiselect') {
    return Array.isArray(value) && value.includes(option.value)
  }
  return value === option.value
}
