import { useState } from 'react'
import { Button } from '@clara/ui/components/button'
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
        <span className="muted">Result</span>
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
              <div className="muted">Result is not valid JSON; showing raw text.</div>
              <pre className="prompt">{resultText}</pre>
            </>
          )
        ) : (
          <pre className="prompt">{resultText}</pre>
        )
      ) : (
        <div className="muted">No result recorded.</div>
      )}
    </div>
  )
}
