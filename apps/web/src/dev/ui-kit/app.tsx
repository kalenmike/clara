import { useMemo, useState } from 'react'
import { groupByCategory } from './categories'
import { UI_KIT_GROUPS } from './discover'
import { filterEntries, type KitFilter } from './filter'
import { KitContent } from './kit-content'
import { KitHeader } from './kit-header'
import { KitToc } from './kit-toc'
import { useKitTheme } from './use-kit-theme'
import { viewLabel } from './views'

const ALL_ENTRIES = UI_KIT_GROUPS.flatMap((group) => group.entries)
const ALL_CATEGORIES = groupByCategory(ALL_ENTRIES)
const MISSING_DEMOS = ALL_ENTRIES.filter((entry) => !entry.Demo).length

export function DevUiApp() {
  const { themeId, themes, chooseTheme, radius, radii, chooseRadius, dark, toggleMode } =
    useKitTheme()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<KitFilter>({ kind: 'all' })

  const activeView = filter.kind === 'view' ? filter.id : null
  const activeTheme = themes.find((theme) => theme.id === themeId) ?? themes[0]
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
        view={activeView ? viewLabel(activeView) : undefined}
        themeId={themeId}
        themes={themes}
        onThemeChange={chooseTheme}
        radius={radius}
        radii={radii}
        onRadiusChange={chooseRadius}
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
            <KitContent
              activeView={activeView}
              visibleGroups={visibleGroups}
              query={query}
              activeTheme={activeTheme}
              dark={dark}
            />
          </div>
        </main>
      </div>
    </div>
  )
}
