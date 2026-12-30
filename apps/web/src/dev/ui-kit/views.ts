export type KitViewId = 'typography' | 'colors' | 'icons'

export const KIT_VIEWS = [
  { id: 'typography', label: 'Typography' },
  { id: 'colors', label: 'Colors' },
  { id: 'icons', label: 'Icons' },
] as const satisfies readonly { id: KitViewId; label: string }[]

export function viewLabel(id: KitViewId): string {
  return KIT_VIEWS.find((view) => view.id === id)?.label ?? id
}
