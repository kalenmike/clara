import { lstatSync, mkdirSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { AdapterError } from './errors.ts'

/** One browsable host directory entry. */
export type HostDirectoryEntry = {
  name: string
  path: string
}

/** A page of host directories under one folder. */
export type HostDirectoryListing = {
  path: string
  parent?: string
  home: string
  data: HostDirectoryEntry[]
  truncated?: boolean
}

/** A directory created under a parent folder. */
export type CreatedHostDirectory = {
  name: string
  path: string
}

export type ListHostDirectoriesInput = {
  path?: string
  home?: string
}

export type CreateHostDirectoryInput = {
  parent: string
  path: string
}

const MAX_DIRECTORY_ENTRIES = 500

/**
 * List the host directories under an absolute path, or the adapter user's home
 * when no path is given. Hidden directories are included and no build-folder
 * filtering applies because this backs a host folder picker.
 */
export function listHostDirectories(input: ListHostDirectoriesInput = {}): HostDirectoryListing {
  const home = canonicalDirectory(
    typeof input.home === 'string' && input.home ? input.home : homedir(),
    'home directory'
  )

  const requested = input.path
  let target: string
  if (requested === undefined || requested === '') {
    target = home
  } else {
    if (typeof requested !== 'string' || requested.includes('\0') || !isAbsolute(requested)) {
      throw new AdapterError(400, 'invalid_path', 'An absolute directory path is required')
    }
    target = canonicalDirectory(requested, 'directory')
  }

  let dirents
  try {
    dirents = readdirSync(target, { withFileTypes: true })
  } catch (cause) {
    throw readError(cause)
  }

  const entries: HostDirectoryEntry[] = []
  for (const dirent of dirents) {
    const path = join(target, dirent.name)
    let info
    try {
      // Follow symlinks only for the stat; broken links and files are skipped.
      info = statSync(path)
    } catch {
      continue
    }
    if (!info.isDirectory()) continue
    entries.push({ name: dirent.name, path })
  }

  entries.sort((left, right) =>
    left.name.localeCompare(right.name, undefined, { sensitivity: 'base' })
  )

  const truncated = entries.length > MAX_DIRECTORY_ENTRIES
  const data = truncated ? entries.slice(0, MAX_DIRECTORY_ENTRIES) : entries
  const parent = dirname(target)

  return {
    path: target,
    ...(parent === target ? {} : { parent }),
    home,
    data,
    ...(truncated ? { truncated: true } : {}),
  }
}

/**
 * Recursively create a relative directory path under an absolute parent. The
 * final path must not already exist, while existing intermediate directories
 * are allowed.
 */
export function createHostDirectory(input: CreateHostDirectoryInput): CreatedHostDirectory {
  const parentInput = input.parent
  if (
    typeof parentInput !== 'string' ||
    parentInput === '' ||
    parentInput.includes('\0') ||
    !isAbsolute(parentInput)
  ) {
    throw new AdapterError(400, 'invalid_path', 'An absolute parent directory is required')
  }
  const segments = relativeSegments(input.path)
  const parent = canonicalDirectory(parentInput, 'parent directory')
  const candidate = resolve(parent, ...segments)
  if (!within(parent, candidate)) {
    throw new AdapterError(400, 'invalid_path', 'That path is outside the parent directory')
  }

  let exists = true
  try {
    lstatSync(candidate)
  } catch (cause) {
    const code = errnoCode(cause)
    if (code === 'ENOENT') {
      exists = false
    } else if (code === 'ENOTDIR') {
      throw new AdapterError(400, 'not_a_directory', 'A parent path is not a directory')
    } else if (code === 'EACCES' || code === 'EPERM') {
      throw new AdapterError(403, 'unreadable', 'That directory could not be read')
    } else {
      throw createError(cause)
    }
  }
  if (exists) {
    throw new AdapterError(409, 'already_exists', 'A file or directory already exists at that path')
  }

  try {
    mkdirSync(candidate, { recursive: true })
  } catch (cause) {
    throw createError(cause)
  }

  let finalPath: string
  try {
    finalPath = realpathSync(candidate)
  } catch (cause) {
    throw createError(cause)
  }
  if (!within(parent, finalPath)) {
    throw new AdapterError(400, 'invalid_path', 'That path is outside the parent directory')
  }
  return { name: basename(finalPath), path: finalPath }
}

function canonicalDirectory(path: string, label: string): string {
  if (path.includes('\0') || !isAbsolute(path)) {
    throw new AdapterError(400, 'invalid_path', `That ${label} path is not valid`)
  }
  let canonical: string
  try {
    canonical = realpathSync(path)
  } catch (cause) {
    const code = errnoCode(cause)
    if (code === 'ENOENT') {
      throw new AdapterError(404, 'not_found', `That ${label} does not exist`)
    }
    if (code === 'ENOTDIR') {
      throw new AdapterError(400, 'not_a_directory', `That ${label} is not a directory`)
    }
    if (code === 'EACCES' || code === 'EPERM') {
      throw new AdapterError(403, 'unreadable', `That ${label} could not be read`)
    }
    if (code === 'EINVAL' || code === 'ENAMETOOLONG') {
      throw new AdapterError(400, 'invalid_path', `That ${label} path is not valid`)
    }
    throw new AdapterError(404, 'not_found', `That ${label} does not exist`)
  }

  let info
  try {
    info = statSync(canonical)
  } catch (cause) {
    const code = errnoCode(cause)
    if (code === 'ENOENT') {
      throw new AdapterError(404, 'not_found', `That ${label} does not exist`)
    }
    if (code === 'EACCES' || code === 'EPERM') {
      throw new AdapterError(403, 'unreadable', `That ${label} could not be read`)
    }
    throw new AdapterError(400, 'invalid_path', `That ${label} is not accessible`)
  }
  if (!info.isDirectory()) {
    throw new AdapterError(400, 'not_a_directory', `That ${label} is not a directory`)
  }
  return canonical
}

function relativeSegments(value: unknown): string[] {
  if (typeof value !== 'string' || value.length === 0) {
    throw new AdapterError(400, 'invalid_path', 'A relative directory path is required')
  }
  if (value.includes('\0')) {
    throw new AdapterError(400, 'invalid_path', 'That path contains an invalid character')
  }
  if (isAbsolute(value) || /^[A-Za-z]:([\\/]|$)/.test(value)) {
    throw new AdapterError(
      400,
      'invalid_path',
      'That path must be relative to the parent directory'
    )
  }
  const segments = value.split(/[\\/]/)
  for (const segment of segments) {
    if (segment === '' || segment === '.' || segment === '..') {
      throw new AdapterError(400, 'invalid_path', 'That path contains an invalid segment')
    }
  }
  return segments
}

function within(root: string, candidate: string): boolean {
  const path = relative(root, candidate)
  return path === '' || (path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path))
}

function readError(cause: unknown): AdapterError {
  const code = errnoCode(cause)
  if (code === 'ENOENT') {
    return new AdapterError(404, 'not_found', 'That directory does not exist')
  }
  if (code === 'ENOTDIR') {
    return new AdapterError(400, 'not_a_directory', 'That path is not a directory')
  }
  return new AdapterError(403, 'unreadable', 'That directory could not be read')
}

function createError(cause: unknown): AdapterError {
  const code = errnoCode(cause)
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') {
    return new AdapterError(403, 'unreadable', 'That directory could not be created')
  }
  if (code === 'ENOTDIR') {
    return new AdapterError(400, 'not_a_directory', 'A parent path is not a directory')
  }
  if (code === 'EEXIST') {
    return new AdapterError(
      409,
      'already_exists',
      'A file or directory already exists at that path'
    )
  }
  if (code === 'ENOENT') {
    return new AdapterError(404, 'not_found', 'That parent directory does not exist')
  }
  if (code === 'EINVAL' || code === 'ENAMETOOLONG') {
    return new AdapterError(400, 'invalid_path', 'That directory path is not valid')
  }
  return new AdapterError(
    500,
    'adapter_error',
    cause instanceof Error ? cause.message : 'That directory could not be created'
  )
}

function errnoCode(cause: unknown): string | undefined {
  if (!cause || typeof cause !== 'object') return undefined
  const code = (cause as NodeJS.ErrnoException).code
  return typeof code === 'string' ? code : undefined
}
