import { categoryOf, type CategoryId } from './categories'
import type { KitEntry } from './discover'

export type KitFilter =
  { kind: 'all' } | { kind: 'category'; id: CategoryId } | { kind: 'item'; id: string }

export function filterEntries(
  entries: readonly KitEntry[],
  filter: KitFilter,
  query: string
): KitEntry[] {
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
