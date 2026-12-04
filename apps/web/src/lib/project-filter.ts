/**
 * The stored project filter for one space. `null` means every project is
 * visible; an array names the visible projects.
 */
export type ProjectFilter = string[] | null

/**
 * Read a stored filter. Anything that is not an array is "all projects"; an
 * array keeps only its distinct, non-empty string IDs in their original order.
 */
export function normalizeProjectFilter(value: unknown): ProjectFilter {
  if (!Array.isArray(value)) return null
  const seen = new Set<string>()
  const next: string[] = []
  for (const item of value) {
    if (typeof item !== 'string' || !item || seen.has(item)) continue
    seen.add(item)
    next.push(item)
  }
  return next
}
