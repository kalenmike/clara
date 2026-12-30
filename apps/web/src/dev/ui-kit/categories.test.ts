import { describe, expect, it } from 'vitest'
import { KIT_CATEGORIES, categoryOf, groupByCategory } from './categories'
import { UI_KIT_ENTRIES } from './discover'

const entries = UI_KIT_ENTRIES

describe('UI kit categories', () => {
  it('declares the three groups in order with labels', () => {
    expect(KIT_CATEGORIES).toEqual([
      { id: 'primitives', label: 'Primitives' },
      { id: 'composites', label: 'Composites' },
      { id: 'blocks', label: 'Blocks' },
    ])
  })

  it('assigns every discovered module to a known category', () => {
    const uncategorized = entries
      .filter((entry) => categoryOf(entry.id) === 'uncategorized')
      .map((entry) => entry.id)
    expect(uncategorized).toEqual([])
  })

  it('uses every declared category and puts the blocks in blocks', () => {
    const used = new Set(entries.map((entry) => categoryOf(entry.id)))
    const unused = KIT_CATEGORIES.filter((category) => !used.has(category.id)).map(
      (category) => category.id
    )
    expect(unused).toEqual([])
    expect(categoryOf('host-resources')).toBe('blocks')
    expect(categoryOf('thread-sidebar-row')).toBe('blocks')
  })

  it('has the agreed module counts per group', () => {
    const groups = groupByCategory(entries)
    const counts = Object.fromEntries(groups.map((group) => [group.id, group.entries.length]))
    expect(counts).toEqual({ primitives: 16, composites: 26, blocks: 2 })
    expect(entries).toHaveLength(44)
  })

  it('groups every entry once in category order', () => {
    const groups = groupByCategory(entries)
    expect(groups.map((group) => group.id)).toEqual(KIT_CATEGORIES.map((category) => category.id))
    const groupedIds = groups.flatMap((group) => group.entries.map((entry) => entry.id)).sort()
    expect(groupedIds).toEqual(entries.map((entry) => entry.id).sort())
  })

  it('sorts entries by display name within each group', () => {
    for (const group of groupByCategory(entries)) {
      const names = group.entries.map((entry) => entry.name)
      expect(names).toEqual([...names].sort((left, right) => left.localeCompare(right)))
    }
  })
})
