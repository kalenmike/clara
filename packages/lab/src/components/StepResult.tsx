import { useState } from 'react'
import { Button } from '@clara/ui/components/button'
import { CodeBlock, Text } from '@clara/ui/components/typography'
import { JsonView } from './Json'
import { Markdown } from './Markdown'

type ResultFormat = 'md' | 'json' | 'raw'

export function FormatToggle<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: ReadonlyArray<{ value: T; label: string }>
  onChange: (value: T) => void
}) {
  return (
    <span
      className="segmented summary-toggle"
      role="group"
      aria-label={label}
      onClick={(event) => {
        event.preventDefault()
        event.stopPropagation()
      }}
    >
      {options.map((option) => (
        <Button
          key={option.value}
          type="button"
          variant="ghost"
          size="sm"
          className={`segmented-item ${option.value === value ? 'active' : ''}`}
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </Button>
      ))}
    </span>
  )
}

function parseResult(value: string): { value: unknown; valid: boolean } {
  try {
    return { value: JSON.parse(value) as unknown, valid: true }
  } catch {
    return { value, valid: false }
  }
}

export function StepResult({ result }: { result?: string | null }) {
  const [format, setFormat] = useState<ResultFormat>('md')
  const resultText = result ?? ''
  const parsed = resultText ? parseResult(resultText) : undefined

  return (
    <div className="step-result">
      <div className="row-between">
        <Text as="span" variant="inherit" tone="muted">
          Result
        </Text>
        <FormatToggle
          label="Result format"
          value={format}
          options={[
            { value: 'md', label: 'MD' },
            { value: 'json', label: 'JSON' },
            { value: 'raw', label: 'RAW' },
          ]}
          onChange={setFormat}
        />
      </div>
      {resultText ? (
        format === 'md' ? (
          <Markdown breaks>{resultText}</Markdown>
        ) : format === 'json' ? (
          parsed?.valid ? (
            <JsonView value={parsed.value} maxHeight={280} />
          ) : (
            <>
              <Text as="div" variant="inherit" tone="muted">
                Result is not valid JSON; showing raw text.
              </Text>
              <CodeBlock className="contents" preClassName="prompt">
                {resultText}
              </CodeBlock>
            </>
          )
        ) : (
          <CodeBlock className="contents" preClassName="prompt">
            {resultText}
          </CodeBlock>
        )
      ) : (
        <Text as="div" variant="inherit" tone="muted">
          No result recorded.
        </Text>
      )}
    </div>
  )
}
