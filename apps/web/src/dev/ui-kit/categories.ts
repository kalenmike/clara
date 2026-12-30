import type { KitEntry } from './discover'

type GroupId = 'primitives' | 'composites' | 'blocks'

export type CategoryId = GroupId | 'uncategorized'

export type KitCategoryDefinition = {
  id: GroupId
  label: string
}

export type KitCategory = {
  id: CategoryId
  label: string
  entries: KitEntry[]
}

export const KIT_CATEGORIES: readonly KitCategoryDefinition[] = [
  { id: 'primitives', label: 'Primitives' },
  { id: 'composites', label: 'Composites' },
  { id: 'blocks', label: 'Blocks' },
]

const CATEGORY_BY_MODULE: Record<string, CategoryId> = {
  avatar: 'primitives',
  badge: 'primitives',
  button: 'primitives',
  checkbox: 'primitives',
  'file-input': 'primitives',
  'icon-provider': 'primitives',
  input: 'primitives',
  label: 'primitives',
  'radio-group': 'primitives',
  'scroll-area': 'primitives',
  separator: 'primitives',
  'side-panel-toggle-icon': 'primitives',
  skeleton: 'primitives',
  slider: 'primitives',
  switch: 'primitives',
  textarea: 'primitives',
  typography: 'primitives',
  alert: 'composites',
  card: 'composites',
  collapsible: 'composites',
  command: 'composites',
  'confirm-dialog': 'composites',
  'context-menu': 'composites',
  'copy-button': 'composites',
  dialog: 'composites',
  disclosure: 'composites',
  'dropdown-menu': 'composites',
  'empty-state': 'composites',
  'field-set': 'composites',
  'hover-card': 'composites',
  'attention-empty-mark': 'composites',
  'info-tip': 'composites',
  'input-group': 'composites',
  'key-value': 'composites',
  'native-dialog': 'composites',
  notice: 'composites',
  popover: 'composites',
  'section-card': 'composites',
  select: 'composites',
  sheet: 'composites',
  'sidebar-section': 'composites',
  sonner: 'composites',
  'status-badge': 'composites',
  'suggestion-input': 'composites',
  table: 'composites',
  tabs: 'composites',
  tooltip: 'composites',
  'host-resources': 'blocks',
  'thread-sidebar-row': 'blocks',
}

export function categoryOf(moduleId: string): CategoryId {
  return CATEGORY_BY_MODULE[moduleId] ?? 'uncategorized'
}

export function groupByCategory(entries: readonly KitEntry[]): KitCategory[] {
  const buckets = new Map<CategoryId, KitEntry[]>()
  for (const entry of entries) {
    const id = categoryOf(entry.id)
    const bucket = buckets.get(id)
    if (bucket) bucket.push(entry)
    else buckets.set(id, [entry])
  }

  const categories: KitCategory[] = []
  for (const definition of KIT_CATEGORIES) {
    const bucket = buckets.get(definition.id)
    if (!bucket || bucket.length === 0) continue
    categories.push({
      ...definition,
      entries: [...bucket].sort((left, right) => left.name.localeCompare(right.name)),
    })
  }

  const uncategorized = buckets.get('uncategorized')
  if (uncategorized && uncategorized.length > 0) {
    categories.push({
      id: 'uncategorized',
      label: 'Uncategorized',
      entries: [...uncategorized].sort((left, right) => left.name.localeCompare(right.name)),
    })
  }
  return categories
}
