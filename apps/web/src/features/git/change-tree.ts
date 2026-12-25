import type { ClaraVcsFileStatus } from '@clara/api-contract'

export type ChangeFolder = {
  name: string
  path: string
  folders: ChangeFolder[]
  files: ClaraVcsFileStatus[]
}

/** Where the shared adapter runtime stops listing changes, without saying so. */
const TEXT_LIMIT = 200
const TEXTLESS_LIMIT = 1000

/** Whether the list is long enough that the adapter may have cut it. */
export function mayBeCut(changes: readonly ClaraVcsFileStatus[]): boolean {
  const text = changes.filter((change) => change.additions + change.deletions > 0).length
  return text >= TEXT_LIMIT || changes.length - text >= TEXTLESS_LIMIT
}

/** Changed files whose path contains the query, sorted by path. */
export function filterChanges(
  changes: readonly ClaraVcsFileStatus[],
  query: string
): ClaraVcsFileStatus[] {
  const text = query.trim().toLowerCase()
  return changes
    .filter(({ file }) => file.toLowerCase().includes(text))
    .sort((left, right) => left.file.localeCompare(right.file))
}

/**
 * Folders that lead to changed files, built from the changes alone, so deleted
 * files keep their place. Files keep the order they came in.
 */
export function changeTree(changes: readonly ClaraVcsFileStatus[]): ChangeFolder {
  const root: ChangeFolder = { name: '', path: '', folders: [], files: [] }
  const known = new Map([['', root]])

  const folderAt = (path: string): ChangeFolder => {
    const existing = known.get(path)
    if (existing) return existing
    const slash = path.lastIndexOf('/')
    const folder = { name: path.slice(slash + 1), path, folders: [], files: [] }
    known.set(path, folder)
    folderAt(path.slice(0, Math.max(slash, 0))).folders.push(folder)
    return folder
  }

  for (const change of changes) {
    folderAt(change.file.slice(0, Math.max(change.file.lastIndexOf('/'), 0))).files.push(change)
  }
  for (const folder of known.values()) {
    folder.folders.sort((left, right) => left.name.localeCompare(right.name))
  }
  return root
}
