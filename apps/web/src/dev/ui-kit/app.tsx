import { useMemo, useState } from 'react'
import { useTheme } from 'next-themes'
import { MagnifyingGlassIcon, MoonIcon, SunIcon } from '@phosphor-icons/react'
import { Badge } from '@clara/ui/components/badge'
import { Button } from '@clara/ui/components/button'
import { Card } from '@clara/ui/components/card'
import { Input } from '@clara/ui/components/input'
import { Notice } from '@clara/ui/patterns/notice'
import { DemoErrorBoundary } from './demo-error-boundary'
import { UI_KIT_GROUPS, displayPath, type KitEntry } from './discover'

function KitCard({ entry }: { entry: KitEntry }) {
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

export function DevUiApp() {
  const { resolvedTheme, setTheme } = useTheme()
  const [query, setQuery] = useState('')
  const needle = query.trim().toLowerCase()

  const groups = useMemo(
    () =>
      UI_KIT_GROUPS.map((group) => ({
        ...group,
        entries: needle
          ? group.entries.filter(
              (entry) =>
                entry.id.includes(needle) ||
                entry.exports.some((name) => name.toLowerCase().includes(needle))
            )
          : group.entries,
      })).filter((group) => group.entries.length > 0),
    [needle]
  )

  const total = UI_KIT_GROUPS.reduce((sum, group) => sum + group.entries.length, 0)
  const missingDemos = UI_KIT_GROUPS.reduce(
    (sum, group) => sum + group.entries.filter((entry) => !entry.Demo).length,
    0
  )

  return (
    <div data-clara-ui-kit className="min-h-full bg-background text-foreground">
      <header className="sticky top-0 z-10 border-b border-border bg-background/90 px-6 py-4 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[10px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
              Dev only
            </p>
            <h1 className="text-xl font-semibold">Clara UI kit</h1>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Auto-discovered from packages/ui · {total} modules ·{' '}
              {missingDemos === 0 ? 'all demos present' : `${missingDemos} missing demos`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <MagnifyingGlassIcon
                className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Filter components or exports"
                aria-label="Filter components"
                className="w-64 pl-8"
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
            >
              {resolvedTheme === 'dark' ? (
                <SunIcon className="size-3.5" aria-hidden="true" />
              ) : (
                <MoonIcon className="size-3.5" aria-hidden="true" />
              )}
              {resolvedTheme === 'dark' ? 'Light' : 'Dark'}
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-10 px-6 py-8">
        {groups.length === 0 ? (
          <Notice tone="info">No components match “{query.trim()}”.</Notice>
        ) : (
          groups.map((group) => (
            <section key={group.id} aria-labelledby={`kit-group-${group.id}`}>
              <div className="mb-3 flex items-center gap-2">
                <h2 id={`kit-group-${group.id}`} className="text-lg font-semibold">
                  {group.label}
                </h2>
                <Badge variant="outline">{group.entries.length}</Badge>
              </div>
              <div className="grid items-start gap-4 lg:grid-cols-2">
                {group.entries.map((entry) => (
                  <KitCard key={`${group.id}-${entry.id}`} entry={entry} />
                ))}
              </div>
            </section>
          ))
        )}
      </main>
    </div>
  )
}
