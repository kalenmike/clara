import { useMemo, useState } from 'react'
import { MagnifyingGlassIcon } from '@phosphor-icons/react'
import { Badge } from '@clara/ui/components/badge'
import { Button } from '@clara/ui/components/button'
import { Input } from '@clara/ui/components/input'
import { Heading, Text } from '@clara/ui/components/typography'
import { cn } from '@clara/ui/lib/utils'
import { Notice } from '@clara/ui/patterns/notice'
import {
  filterIconCatalog,
  ICON_FILTERS,
  ICON_SOURCE_LABELS,
  type IconSourceFilter,
} from './icon-filter'
import { ICON_CATALOG, type IconCatalogEntry } from './icon-catalog.generated'

function IconSourceFilterButtons({
  source,
  onChange,
}: {
  source: IconSourceFilter
  onChange: (source: IconSourceFilter) => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-1">
      {ICON_FILTERS.map((filter) => {
        const selected = source === filter.id
        return (
          <Button
            key={filter.id}
            type="button"
            variant="ghost"
            size="sm"
            aria-pressed={selected}
            onClick={() => onChange(filter.id)}
            className={cn(
              'h-7 gap-1.5 px-2 text-muted-foreground',
              selected && 'state-selected text-foreground'
            )}
          >
            <Text as="span" variant="caption" weight="medium">
              {filter.label}
            </Text>
            <Text as="span" variant="micro" tone="muted" weight="medium" className="tabular-nums">
              {filter.count}
            </Text>
          </Button>
        )
      })}
    </div>
  )
}

function IconTile({ entry }: { entry: IconCatalogEntry }) {
  return (
    <div
      data-icon-entry={entry.name}
      className="flex min-w-0 flex-col gap-3 rounded-popover border border-border bg-card p-3"
    >
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-control border border-border bg-background text-foreground">
          <entry.Icon />
        </div>
        <div className="min-w-0">
          <Text as="p" variant="caption" weight="medium" className="truncate">
            {entry.label}
          </Text>
          <Text as="p" variant="micro" font="mono" tone="muted" className="truncate">
            {entry.name}
          </Text>
        </div>
      </div>
      <div className="flex flex-wrap gap-1">
        {entry.sources.map((item) => (
          <Badge key={item} variant="outline">
            {ICON_SOURCE_LABELS[item]}
          </Badge>
        ))}
      </div>
    </div>
  )
}

export function IconsView() {
  const [query, setQuery] = useState('')
  const [source, setSource] = useState<IconSourceFilter>('all')
  const visible = useMemo(() => filterIconCatalog(ICON_CATALOG, query, source), [query, source])

  return (
    <div id="icons" className="space-y-6">
      <div>
        <Heading level={1}>Icons</Heading>
        <Text as="p" tone="muted" className="mt-1 max-w-2xl">
          Every Phosphor icon imported by shared UI, web, panel, or lab production code. Source
          labels show where each icon is imported; previews use the current IconProvider defaults.
        </Text>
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
            placeholder="Filter icons"
            aria-label="Filter icons"
            className="w-64 pl-8"
          />
        </div>
        <IconSourceFilterButtons source={source} onChange={setSource} />
      </div>

      <Text as="p" variant="micro" font="mono" tone="muted">
        {visible.length} of {ICON_CATALOG.length} icons
      </Text>

      {visible.length === 0 ? (
        <Notice tone="info">No icons match “{query.trim()}”.</Notice>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {visible.map((entry) => (
            <IconTile key={entry.name} entry={entry} />
          ))}
        </div>
      )}
    </div>
  )
}
