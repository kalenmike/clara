export type LiteralMatch = {
  start: number
  end: number
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Find case-insensitive literal matches in offset order. Matches never overlap.
 * Shared by transcript find and file find so both report the same ranges.
 */
export function findLiteralMatches(text: string, query: string): LiteralMatch[] {
  if (query.length === 0) return []
  const pattern = new RegExp(escapeRegExp(query), 'gi')
  const matches: LiteralMatch[] = []
  let found: RegExpExecArray | null
  while ((found = pattern.exec(text)) !== null) {
    const value = found[0]
    if (value.length === 0) {
      pattern.lastIndex += 1
      continue
    }
    const start = found.index
    matches.push({ start, end: start + value.length })
  }
  return matches
}
