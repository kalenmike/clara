import { Button } from '@clara/ui/components/button'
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
  categories,
  total,
  filter,
  onFilter,
  className,
}: {
  categories: readonly KitCategory[]
  total: number
  filter: KitFilter
  onFilter: (filter: KitFilter) => void
  className?: string
}) {
  return (
    <aside className={cn('bg-background/60', className)}>
      <nav aria-label="UI kit sections" className="space-y-4 p-3">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-pressed={filter.kind === 'all'}
          onClick={() => onFilter({ kind: 'all' })}
          className={cn('h-7 w-full justify-between px-2', filter.kind === 'all' && SELECTED_CLASS)}
        >
          <Text as="span" variant="caption" weight="medium">
            All
          </Text>
          <Text as="span" variant="micro" tone="muted" weight="medium" className="tabular-nums">
            {total}
          </Text>
        </Button>
        <div className="space-y-1 border-t border-border pt-3">
          <Text
            as="p"
            variant="micro"
            tone="muted"
            weight="semibold"
            overline
            className="px-2 pb-1"
          >
            Views
          </Text>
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
        {categories.map((category) => (
          <TocGroup key={category.id} category={category} filter={filter} onFilter={onFilter} />
        ))}
      </nav>
    </aside>
  )
}
