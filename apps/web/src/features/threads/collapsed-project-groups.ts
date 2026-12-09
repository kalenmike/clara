const COLLAPSED_PROJECT_GROUPS_KEY = 'clara.collapsedProjectGroups'

/** A project group's collapse key stays scoped to its Space and section. */
export function projectGroupKey(
  spaceID: string | null,
  sectionID: string,
  groupKey: string
): string {
  return `${spaceID ?? 'no-space'}:${sectionID}:${groupKey}`
}

/** Keep distinct, non-empty project group keys in their original order. */
export function normalizeCollapsedProjectGroups(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const next: string[] = []
  for (const item of value) {
    if (typeof item !== 'string' || !item || seen.has(item)) continue
    seen.add(item)
    next.push(item)
  }
  return next
}

/** The project groups a person has collapsed in the sidebar. */
export function readCollapsedProjectGroups(): string[] {
  if (typeof window === 'undefined') return []
  const raw = window.localStorage.getItem(COLLAPSED_PROJECT_GROUPS_KEY)
  if (!raw) return []
  try {
    return normalizeCollapsedProjectGroups(JSON.parse(raw) as unknown)
  } catch {
    return []
  }
}

export function saveCollapsedProjectGroups(keys: readonly string[]): void {
  if (typeof window === 'undefined') return
  const normalized = normalizeCollapsedProjectGroups(keys)
  if (normalized.length === 0) {
    window.localStorage.removeItem(COLLAPSED_PROJECT_GROUPS_KEY)
    return
  }
  window.localStorage.setItem(COLLAPSED_PROJECT_GROUPS_KEY, JSON.stringify(normalized))
}
