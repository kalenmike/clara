import { categoryOf, type CategoryId } from './categories'
import type { KitEntry } from './discover'
import type { KitViewId } from './views'

export type KitFilter =
  | { kind: 'all' }
  | { kind: 'category'; id: CategoryId }
  | { kind: 'item'; id: string }
  | { kind: 'view'; id: KitViewId }

export function filterEntries(
  entries: readonly KitEntry[],
  filter: KitFilter,
  query: string
): KitEntry[] {
  if (filter.kind === 'view') return []
  const needle = query.trim().toLowerCase()
  return entries.filter((entry) => {
    if (filter.kind === 'category' && categoryOf(entry.id) !== filter.id) return false
    if (filter.kind === 'item' && entry.id !== filter.id) return false
    if (!needle) return true
    return (
      entry.id.toLowerCase().includes(needle) ||
      entry.name.toLowerCase().includes(needle) ||
      entry.path.toLowerCase().includes(needle) ||
      entry.exports.some((name) => name.toLowerCase().includes(needle))
    )
  })
}
