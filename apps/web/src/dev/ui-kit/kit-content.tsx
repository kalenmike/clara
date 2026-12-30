import { lazy, Suspense } from 'react'
import type { StoredTheme } from '@clara/theme'
import { Badge } from '@clara/ui/components/badge'
import { Heading, Text } from '@clara/ui/components/typography'
import { Notice } from '@clara/ui/patterns/notice'
import type { KitCategory } from './categories'
import { ColorsView } from './colors-view'
import type { KitViewId } from './views'
import { KitCard } from './kit-card'
import { TypographyView } from './typography-view'

const IconsView = lazy(async () => {
  const module = await import('./icons-view')
  return { default: module.IconsView }
})

export function KitContent({
  activeView,
  visibleGroups,
  query,
  activeTheme,
  dark,
}: {
  activeView: KitViewId | null
  visibleGroups: readonly KitCategory[]
  query: string
  activeTheme: StoredTheme | undefined
  dark: boolean
}) {
  if (activeView === 'typography') return <TypographyView />
  if (activeView === 'colors') {
    return activeTheme ? <ColorsView theme={activeTheme} dark={dark} /> : null
  }
  if (activeView === 'icons') {
    return (
      <Suspense
        fallback={
          <Text as="p" variant="caption" tone="muted">
            Loading icons…
          </Text>
        }
      >
        <IconsView />
      </Suspense>
    )
  }

  if (visibleGroups.length === 0) {
    return <Notice tone="info">No components match “{query.trim()}”.</Notice>
  }

  return (
    <>
      {visibleGroups.map((group) => (
        <section key={group.id} aria-labelledby={`kit-group-${group.id}`}>
          <div className="mb-3 flex items-center gap-2">
            <Heading level={3} id={`kit-group-${group.id}`}>
              {group.label}
            </Heading>
            <Badge variant="outline">{group.entries.length}</Badge>
          </div>
          <div className="grid items-start gap-4 xl:grid-cols-2">
            {group.entries.map((entry) => (
              <KitCard key={entry.id} entry={entry} />
            ))}
          </div>
        </section>
      ))}
    </>
  )
}
