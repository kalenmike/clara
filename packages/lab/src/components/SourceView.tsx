import { useEffect, useState } from 'react'
import { EmptyState } from '@clara/ui/patterns/empty-state'
import { CodeBlock, InlineCode, Text } from '@clara/ui/components/typography'
import { getSource } from '../api'
import { CopyButton } from './Json'

export function SourceView({ path }: { path?: string }) {
  const [source, setSource] = useState<{ path: string; text: string; truncated: boolean } | null>(
    null
  )
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!path) return
    let alive = true
    setSource(null)
    setError(null)
    void getSource(path)
      .then((value) => {
        if (alive) setSource(value)
      })
      .catch((cause: unknown) => {
        if (alive) setError(cause instanceof Error ? cause.message : String(cause))
      })
    return () => {
      alive = false
    }
  }, [path])

  if (!path) return <EmptyState>No source file is recorded for this node.</EmptyState>
  if (error) return <EmptyState>{error}</EmptyState>
  if (!source) return <EmptyState>Loading {path}…</EmptyState>

  const lines = source.text.split('\n')
  return (
    <div className="source">
      <div className="source-head">
        <InlineCode>{path}</InlineCode>
        <CopyButton value={source.text} />
      </div>
      {source.truncated ? (
        <Text as="div" variant="inherit" tone="muted">
          Showing the first 512 KB.
        </Text>
      ) : null}
      <CodeBlock className="contents" preClassName="source-code">
        {lines.map((line, index) => (
          <span key={index} className="source-line">
            <span className="source-number">{index + 1}</span>
            {line}
            {'\n'}
          </span>
        ))}
      </CodeBlock>
    </div>
  )
}
