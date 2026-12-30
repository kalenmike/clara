import { realpathSync } from 'node:fs'
import type { ClaraModelRef } from '@clara/api-contract'
import { AdapterError } from './errors.ts'

const MAX_PAGE = 100

/** The real path of a directory, or the path as given when it cannot be resolved. */
export function canonicalDirectory(directory: string): string {
  try {
    return realpathSync(directory)
  } catch {
    return directory
  }
}

/** The real path of a directory that must exist on the harness machine. */
export function existingDirectory(directory: string): string {
  try {
    return realpathSync(directory)
  } catch {
    throw new AdapterError(
      404,
      'LocationNotFoundError',
      `The directory ${directory} does not exist on the harness machine`,
      { directory }
    )
  }
}

/** A requested page size, held between 1 and the largest page. */
export function pageLimit(value: number | undefined, max = MAX_PAGE): number {
  if (value === undefined) return max
  return Math.min(Math.max(Math.trunc(value), 1), max)
}

/** The offset an `offset:<n>` or bare-number cursor names; 0 when it names none. */
export function cursorOffset(cursor: string | undefined): number {
  if (!cursor) return 0
  const value = cursor.startsWith('offset:')
    ? Number(cursor.slice('offset:'.length))
    : Number(cursor)
  return Number.isInteger(value) && value >= 0 ? value : 0
}

/** A model reference read from untyped input, when it has the required fields. */
export function parseModelRef(value: unknown): ClaraModelRef | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  if (typeof record.id !== 'string' || typeof record.providerID !== 'string') return undefined
  return {
    id: record.id,
    providerID: record.providerID,
    ...(typeof record.variant === 'string' ? { variant: record.variant } : {}),
  }
}
