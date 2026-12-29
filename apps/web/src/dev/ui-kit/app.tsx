import { useMemo, useState } from 'react'
import { Badge } from '@clara/ui/components/badge'
import { Notice } from '@clara/ui/patterns/notice'
import { groupByCategory } from './categories'
import { UI_KIT_GROUPS } from './discover'
import { filterEntries, type KitFilter } from './filter'
import { KitCard } from './kit-card'
import { KitHeader } from './kit-header'
import { KitToc } from './kit-toc'
import { useKitTheme } from './use-kit-theme'

const ALL_ENTRIES = UI_KIT_GROUPS.flatMap((group) => group.entries)
const ALL_CATEGORIES = groupByCategory(ALL_ENTRIES)
const MISSING_DEMOS = ALL_ENTRIES.filter((entry) => !entry.Demo).length

export function DevUiApp() {
  const { themeId, themes, chooseTheme, dark, toggleMode } = useKitTheme()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<KitFilter>({ kind: 'all' })

  const visibleEntries = useMemo(() => filterEntries(ALL_ENTRIES, filter, query), [filter, query])
  const visibleGroups = useMemo(() => groupByCategory(visibleEntries), [visibleEntries])

  const chooseFilter = (next: KitFilter) => {
    setFilter(next)
    setQuery('')
  }

  const changeQuery = (next: string) => {
    setQuery(next)
    setFilter({ kind: 'all' })
  }

  return (
    <div data-clara-ui-kit className="flex h-dvh min-h-0 flex-col bg-background text-foreground">
      <KitHeader
        total={ALL_ENTRIES.length}
        visible={visibleEntries.length}
        missingDemos={MISSING_DEMOS}
        query={query}
        onQueryChange={changeQuery}
        themeId={themeId}
        themes={themes}
        onThemeChange={chooseTheme}
        dark={dark}
        onToggleTheme={toggleMode}
      />
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <KitToc
          categories={ALL_CATEGORIES}
          total={ALL_ENTRIES.length}
          filter={filter}
          onFilter={chooseFilter}
          className="max-h-56 shrink-0 overflow-y-auto border-b border-border md:max-h-none md:w-64 md:border-r md:border-b-0"
        />
        <main className="min-h-0 min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-7xl space-y-10 px-6 py-8">
            {visibleGroups.length === 0 ? (
              <Notice tone="info">No components match “{query.trim()}”.</Notice>
            ) : (
              visibleGroups.map((group) => (
                <section key={group.id} aria-labelledby={`kit-group-${group.id}`}>
                  <div className="mb-3 flex items-center gap-2">
                    <h2 id={`kit-group-${group.id}`} className="text-lg font-semibold">
                      {group.label}
                    </h2>
                    <Badge variant="outline">{group.entries.length}</Badge>
                  </div>
                  <div className="grid items-start gap-4 lg:grid-cols-2">
                    {group.entries.map((entry) => (
                      <KitCard key={entry.id} entry={entry} />
                    ))}
                  </div>
                </section>
              ))
            )}
          </div>
        </main>
      </div>
    </div>
  )
}
