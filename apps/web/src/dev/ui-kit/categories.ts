import type { KitEntry } from './discover'

export type CategoryId =
  'actions' | 'forms' | 'layout' | 'feedback' | 'overlays' | 'display' | 'uncategorized'

export type KitCategoryDefinition = {
  id: Exclude<CategoryId, 'uncategorized'>
  label: string
}

export type KitCategory = {
  id: CategoryId
  label: string
  entries: KitEntry[]
}

export const KIT_CATEGORIES: readonly KitCategoryDefinition[] = [
  { id: 'actions', label: 'Actions' },
  { id: 'forms', label: 'Forms & inputs' },
  { id: 'layout', label: 'Layout & surfaces' },
  { id: 'feedback', label: 'Feedback & status' },
  { id: 'overlays', label: 'Overlays & menus' },
  { id: 'display', label: 'Display' },
]

const CATEGORY_BY_MODULE: Record<string, CategoryId> = {
  button: 'actions',
  'copy-button': 'actions',
  checkbox: 'forms',
  'file-input': 'forms',
  input: 'forms',
  'input-group': 'forms',
  label: 'forms',
  'radio-group': 'forms',
  select: 'forms',
  slider: 'forms',
  switch: 'forms',
  textarea: 'forms',
  card: 'layout',
  collapsible: 'layout',
  'empty-state': 'layout',
  'key-value': 'layout',
  'scroll-area': 'layout',
  'section-card': 'layout',
  'sidebar-section': 'layout',
  separator: 'layout',
  skeleton: 'layout',
  tabs: 'layout',
  alert: 'feedback',
  'confirm-dialog': 'feedback',
  notice: 'feedback',
  sonner: 'feedback',
  'status-badge': 'feedback',
  command: 'overlays',
  'context-menu': 'overlays',
  dialog: 'overlays',
  'dropdown-menu': 'overlays',
  'hover-card': 'overlays',
  'info-tip': 'overlays',
  'native-dialog': 'overlays',
  popover: 'overlays',
  sheet: 'overlays',
  tooltip: 'overlays',
  avatar: 'display',
  badge: 'display',
  'host-resources': 'display',
  'icon-provider': 'display',
  table: 'display',
  typography: 'display',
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
