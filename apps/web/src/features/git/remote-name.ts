/** The `owner/repo` end of a remote URL or path; the input when it has none. */
export function remoteName(url: string): string {
  const path = url
    .trim()
    .replace(/\/+$/, '')
    .replace(/\.git$/, '')
    .replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*\//i, '')
    .replace(/^[^/:]+:/, '')
  const segments = path.split('/').filter(Boolean)
  return segments.slice(-2).join('/') || url
}
