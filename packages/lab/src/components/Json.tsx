import { CopyButton as SharedCopyButton } from '@clara/ui/patterns/copy-button'
import { CodeBlock, Text } from '@clara/ui/components/typography'
import { json } from '../lib/format'

export function JsonView({
  value,
  maxHeight,
  empty = '—',
}: {
  value: unknown
  maxHeight?: number | string
  empty?: string
}) {
  if (value === undefined || value === null || value === '') {
    return (
      <Text as="div" variant="inherit" tone="muted">
        {empty}
      </Text>
    )
  }
  return (
    <CodeBlock
      className="overflow-auto rounded-none border-0 bg-transparent p-0"
      preClassName="json"
      style={
        maxHeight === undefined
          ? undefined
          : { maxHeight: typeof maxHeight === 'number' ? `${maxHeight / 16}rem` : maxHeight }
      }
    >
      {json(value)}
    </CodeBlock>
  )
}

export function CopyButton({ value, label = 'Copy' }: { value: unknown; label?: string }) {
  return <SharedCopyButton value={json(value)} label={label} />
}
