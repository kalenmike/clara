import { Badge } from '@clara/ui/components/badge'
import { Card } from '@clara/ui/components/card'
import { Heading, InlineCode, Text } from '@clara/ui/components/typography'
import { Notice } from '@clara/ui/patterns/notice'
import { DemoErrorBoundary } from './demo-error-boundary'
import { displayPath, type KitEntry } from './discover'

export function KitCard({ entry }: { entry: KitEntry }) {
  const Demo = entry.Demo
  return (
    <Card id={`kit-${entry.id}`} className="flex flex-col gap-4 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Heading level={4} className="font-medium">
            {entry.name}
          </Heading>
          <Text as="p" variant="caption" tone="muted" font="mono" className="mt-0.5 break-all">
            {displayPath(entry.path)}
          </Text>
        </div>
        <div className="flex max-w-full flex-wrap justify-end gap-1">
          {entry.exports.map((name) => (
            <Badge key={name} variant="outline">
              <Text as="span" variant="micro" font="mono" weight="medium">
                {name}
              </Text>
            </Badge>
          ))}
        </div>
      </div>
      <div className="min-h-24 rounded-popover border border-border bg-background/40 p-4">
        {Demo ? (
          <DemoErrorBoundary name={entry.name}>
            <Demo />
          </DemoErrorBoundary>
        ) : (
          <Notice tone="warning" title="Example needed">
            Add <InlineCode>{displayPath(entry.demoPath)}</InlineCode> next to this module so the
            kit root can render an example.
          </Notice>
        )}
      </div>
    </Card>
  )
}
