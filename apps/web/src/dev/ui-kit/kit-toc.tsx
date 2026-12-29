import { Button } from '@clara/ui/components/button'
import { cn } from '@clara/ui/lib/utils'
import type { KitCategory } from './categories'
import type { KitFilter } from './filter'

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
          'h-7 w-full justify-between px-2 text-xs font-medium',
          categorySelected ? SELECTED_CLASS : 'text-muted-foreground'
        )}
      >
        <span className="truncate">{category.label}</span>
        <span className="text-[10px] text-muted-foreground tabular-nums">
          {category.entries.length}
        </span>
      </Button>
      <ul className="space-y-0.5 pl-3">
        {category.entries.map((entry) => {
          const itemSelected = filter.kind === 'item' && filter.id === entry.id
          return (
            <li key={entry.id}>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-pressed={itemSelected}
                onClick={() => onFilter({ kind: 'item', id: entry.id })}
                className={cn(
                  'h-7 w-full justify-start px-2 text-xs font-normal',
                  itemSelected ? SELECTED_CLASS : 'text-muted-foreground'
                )}
              >
                <span className="truncate">{entry.name}</span>
              </Button>
            </li>
          )
        })}
      </ul>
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
          className={cn(
            'h-7 w-full justify-between px-2 text-xs',
            filter.kind === 'all' && SELECTED_CLASS
          )}
        >
          <span>All</span>
          <span className="text-[10px] text-muted-foreground tabular-nums">{total}</span>
        </Button>
        {categories.map((category) => (
          <TocGroup key={category.id} category={category} filter={filter} onFilter={onFilter} />
        ))}
      </nav>
    </aside>
  )
}
