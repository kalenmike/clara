export type KitViewId = 'typography' | 'colors'

export const KIT_VIEWS = [
  { id: 'typography', label: 'Typography' },
  { id: 'colors', label: 'Colors' },
] as const satisfies readonly { id: KitViewId; label: string }[]

export function viewLabel(id: KitViewId): string {
  return KIT_VIEWS.find((view) => view.id === id)?.label ?? id
}
