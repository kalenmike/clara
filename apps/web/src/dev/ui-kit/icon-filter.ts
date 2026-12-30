import {
  ICON_CATALOG,
  ICON_SOURCES,
  type IconCatalogEntry,
  type IconSource,
} from './icon-catalog.generated'

export const ICON_SOURCE_LABELS: Record<IconSource, string> = {
  shared: 'Shared UI',
  web: 'Web',
  panel: 'Panel',
  lab: 'Lab',
}

export type IconSourceFilter = IconSource | 'all'

function sourceCount(source: IconSourceFilter): number {
  if (source === 'all') return ICON_CATALOG.length
  return ICON_CATALOG.filter((entry) => entry.sources.includes(source)).length
}

export const ICON_FILTERS: readonly {
  id: IconSourceFilter
  label: string
  count: number
}[] = [
  { id: 'all', label: 'All', count: sourceCount('all') },
  ...ICON_SOURCES.map((id) => ({
    id,
    label: ICON_SOURCE_LABELS[id],
    count: sourceCount(id),
  })),
]

export function filterIconCatalog(
  entries: readonly IconCatalogEntry[],
  query: string,
  source: IconSourceFilter
): IconCatalogEntry[] {
  const needle = query.trim().toLowerCase()
  return entries.filter((entry) => {
    if (source !== 'all' && !entry.sources.includes(source)) return false
    if (!needle) return true
    return entry.name.toLowerCase().includes(needle) || entry.label.toLowerCase().includes(needle)
  })
}
