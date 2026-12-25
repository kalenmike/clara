import type { ClaraFileDiff, ClaraVcsFileStatus } from '@clara/api-contract'

export type FileStatus = ClaraVcsFileStatus['status']

/** One color and letter per status, shared by Git Changes and the file tree. */
export const FILE_STATUS_COLOR: Record<FileStatus, string> = {
  added: 'text-emerald-600 dark:text-emerald-400',
  modified: 'text-amber-600 dark:text-amber-400',
  deleted: 'text-rose-600 dark:text-rose-400',
}

export const FILE_STATUS_LABEL: Record<FileStatus, string> = {
  added: 'A',
  modified: 'M',
  deleted: 'D',
}

export const FILE_STATUS_NAME: Record<FileStatus, string> = {
  added: 'Added',
  modified: 'Modified',
  deleted: 'Deleted',
}

/**
 * The status the patch's own header gives. Older adapters call a file deleted
 * or added when those words appear anywhere in its changes. A patch without
 * `---` and `+++` lines, such as a binary one, keeps the reported status.
 */
export function diffStatus({ patch, status }: Pick<ClaraFileDiff, 'patch' | 'status'>): FileStatus {
  const hunks = patch.indexOf('\n@@ ')
  const header = (hunks < 0 ? patch : patch.slice(0, hunks)).split('\n')
  const before = header.find((line) => line.startsWith('--- '))
  const after = header.find((line) => line.startsWith('+++ '))
  if (!before || !after) return status
  if (before === '--- /dev/null') return 'added'
  return after === '+++ /dev/null' ? 'deleted' : 'modified'
}

/** Whether a relative path is a dotfile or sits inside a dot folder. */
export function isHiddenPath(path: string): boolean {
  return path.split('/').some((segment) => segment.startsWith('.'))
}

type TreeStatus = Exclude<FileStatus, 'deleted'>

export type TreeStatuses = {
  files: ReadonlyMap<string, TreeStatus>
  /** Folders with a changed file inside: added only when every change is new. */
  folders: ReadonlyMap<string, TreeStatus>
}

/**
 * Marks for the files the tree can show. Deleted files are gone from it, so
 * they mark nothing, and hidden changes mark nothing while hidden files are off.
 */
export function treeStatuses(
  changes: readonly ClaraVcsFileStatus[],
  showHidden: boolean
): TreeStatuses {
  const files = new Map<string, TreeStatus>()
  const folders = new Map<string, TreeStatus>()
  for (const { file, status } of changes) {
    if (status === 'deleted' || (!showHidden && isHiddenPath(file))) continue
    files.set(file, status)
    for (let end = file.lastIndexOf('/'); end > 0; end = file.lastIndexOf('/', end - 1)) {
      const folder = file.slice(0, end)
      const known = folders.get(folder)
      folders.set(folder, known === undefined || known === status ? status : 'modified')
    }
  }
  return { files, folders }
}
