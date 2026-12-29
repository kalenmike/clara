import type { ReactNode } from 'react'
import { Alert, AlertDescription } from '@clara/ui/components/alert'
import { Heading, Text } from '@clara/ui/components/typography'
import { CommandLine } from './command-line'

export function SetupCard({
  title,
  description,
  command,
  error,
  children,
}: {
  title: string
  description: string
  command?: string
  error: string | null
  children: ReactNode
}) {
  return (
    <section className="space-y-4 rounded-popover border bg-card p-5">
      <div className="space-y-1">
        <Heading level={1} variant="body" className="font-semibold tracking-normal">
          {title}
        </Heading>
        <Text as="p" variant="caption" tone="muted">
          {description}
        </Text>
      </div>
      {command && <CommandLine command={command} />}
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {children}
    </section>
  )
}
