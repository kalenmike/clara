import { MagnifyingGlassIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { Input } from '@clara/ui/components/input'
import { List, ListItem, Text } from '@clara/ui/components/typography'
import { cn } from '@clara/ui/lib/utils'
import type { KitCategory } from './categories'
import type { KitFilter } from './filter'
import { KIT_VIEWS } from './views'

const SELECTED_CLASS = 'state-selected text-foreground'

function TocGroup({
  category,
  filter,
  onFilter,
}: {
  category: KitCategory
  filter: KitFilter
  onFilter: (filter: KitFilter) => void
}) {
  const categorySelected = filter.kind === 'category' && filter.id === category.id

  return (
    <div className="space-y-1">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-pressed={categorySelected}
        onClick={() => onFilter({ kind: 'category', id: category.id })}
        className={cn(
          'h-7 w-full justify-between px-2',
          categorySelected ? SELECTED_CLASS : 'text-muted-foreground'
        )}
      >
        <Text as="span" variant="caption" weight="medium" className="truncate">
          {category.label}
        </Text>
        <Text as="span" variant="micro" tone="muted" weight="medium" className="tabular-nums">
          {category.entries.length}
        </Text>
      </Button>
      <List plain className="space-y-0.5 pl-3">
        {category.entries.map((entry) => {
          const itemSelected = filter.kind === 'item' && filter.id === entry.id
          return (
            <ListItem key={entry.id}>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-pressed={itemSelected}
                onClick={() => onFilter({ kind: 'item', id: entry.id })}
                className={cn(
                  'h-7 w-full justify-start px-2',
                  itemSelected ? SELECTED_CLASS : 'text-muted-foreground'
                )}
              >
                <Text as="span" variant="caption" className="truncate">
                  {entry.name}
                </Text>
              </Button>
            </ListItem>
          )
        })}
      </List>
    </div>
  )
}

export function KitToc({
  groups,
  total,
  filter,
  onFilter,
  query,
  onQueryChange,
  className,
}: {
  groups: readonly KitCategory[]
  total: number
  filter: KitFilter
  onFilter: (filter: KitFilter) => void
  query: string
  onQueryChange: (value: string) => void
  className?: string
}) {
  return (
    <aside className={cn('flex flex-col bg-background/60', className)}>
      <div className="shrink-0 border-b border-border p-3">
        <div className="relative">
          <MagnifyingGlassIcon
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="Filter components or exports"
            aria-label="Filter components"
            className="w-full pl-8"
          />
        </div>
      </div>
      <nav aria-label="UI kit sections" className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
        <div className="space-y-1">
          {KIT_VIEWS.map((view) => {
            const selected = filter.kind === 'view' && filter.id === view.id
            return (
              <Button
                key={view.id}
                type="button"
                variant="ghost"
                size="sm"
                aria-pressed={selected}
                onClick={() => onFilter({ kind: 'view', id: view.id })}
                className={cn('h-7 w-full justify-start px-2', selected && SELECTED_CLASS)}
              >
                <Text as="span" variant="caption" weight="medium" className="truncate">
                  {view.label}
                </Text>
              </Button>
            )
          })}
        </div>
        <div className="space-y-1 border-t border-border pt-3">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-pressed={filter.kind === 'all'}
            onClick={() => onFilter({ kind: 'all' })}
            className={cn(
              'h-7 w-full justify-between px-2',
              filter.kind === 'all' && SELECTED_CLASS
            )}
          >
            <Text as="span" variant="caption" weight="medium">
              Components
            </Text>
            <Text as="span" variant="micro" tone="muted" weight="medium" className="tabular-nums">
              {total}
            </Text>
          </Button>
          {groups.length === 0 ? (
            <Text as="p" variant="caption" tone="muted" className="px-2 py-1">
              No matches
            </Text>
          ) : (
            <div className="space-y-1 pl-3">
              {groups.map((group) => (
                <TocGroup key={group.id} category={group} filter={filter} onFilter={onFilter} />
              ))}
            </div>
          )}
        </div>
      </nav>
    </aside>
  )
}
