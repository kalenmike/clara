import { Badge } from '@clara/ui/components/badge'
import { Card } from '@clara/ui/components/card'
import { Notice } from '@clara/ui/patterns/notice'
import { DemoErrorBoundary } from './demo-error-boundary'
import { displayPath, type KitEntry } from './discover'

export function KitCard({ entry }: { entry: KitEntry }) {
  const Demo = entry.Demo
  return (
    <Card id={`kit-${entry.id}`} className="flex flex-col gap-4 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-medium">{entry.name}</h2>
          <p className="mt-0.5 font-mono text-[11px] break-all text-muted-foreground">
            {displayPath(entry.path)}
          </p>
        </div>
        <div className="flex max-w-full flex-wrap justify-end gap-1">
          {entry.exports.map((name) => (
            <Badge key={name} variant="outline" className="font-mono text-[10px]">
              {name}
            </Badge>
          ))}
        </div>
      </div>
      <div className="min-h-24 rounded-lg border border-border bg-background/40 p-4">
        {Demo ? (
          <DemoErrorBoundary name={entry.name}>
            <Demo />
          </DemoErrorBoundary>
        ) : (
          <Notice tone="warning" title="Example needed">
            Add <code>{displayPath(entry.demoPath)}</code> next to this module so the kit root can
            render an example.
          </Notice>
        )}
      </div>
    </Card>
  )
}
