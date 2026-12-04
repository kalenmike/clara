/** Normalize separators for comparing directory paths across platforms. */
export function normalizePath(value: string): string {
  return value.replace(/\\/g, '/').replace(/\/+$/, '')
}

/** The final segment of a file-system path. */
export function pathBasename(value: string): string {
  const trimmed = normalizePath(value)
  const slash = trimmed.lastIndexOf('/')
  return slash >= 0 ? trimmed.slice(slash + 1) : trimmed
}

/** Whether two directory paths point at the same folder. */
export function samePath(left: string | undefined, right: string | undefined): boolean {
  if (!left || !right) return false
  return normalizePath(left) === normalizePath(right)
}
