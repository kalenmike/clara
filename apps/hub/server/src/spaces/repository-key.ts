import type { ClaraRepository } from '@clara/api-contract'

/** Hosts whose repository paths ignore case. */
const CASE_INSENSITIVE_HOSTS = new Set(['github.com', 'gitlab.com', 'bitbucket.org'])

/** SSH-over-HTTPS endpoints that serve the same repositories as the main host. */
const HOST_ALIASES: Record<string, string> = {
  'ssh.github.com': 'github.com',
  'altssh.gitlab.com': 'gitlab.com',
  'altssh.bitbucket.org': 'bitbucket.org',
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

/**
 * One comparable key for a repository, so its SSH and HTTPS clones match on
 * every machine. Remotes that only mean something on one machine, such as a
 * path or a loopback server, have no key.
 */
export function repositoryKey(repository: ClaraRepository | undefined): string | undefined {
  const parsed = repository ? parseRemote(repository.remote.trim()) : undefined
  if (!repository || !parsed) return undefined
  const host = HOST_ALIASES[parsed.host] ?? parsed.host
  if (LOOPBACK_HOSTS.has(host)) return undefined
  const path = parsed.path
    .replace(/^\/+|\/+$/g, '')
    .replace(/\.git$/i, '')
    .replace(/\/+$/, '')
  if (!path) return undefined
  const subpath = repository.subpath?.replace(/^\/+|\/+$/g, '')
  const name = CASE_INSENSITIVE_HOSTS.has(host) ? path.toLowerCase() : path
  return `${host}/${name}${subpath ? `#${subpath}` : ''}`
}

function parseRemote(remote: string): { host: string; path: string } | undefined {
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(remote)) {
    try {
      const url = new URL(remote)
      if (url.protocol === 'file:' || !url.hostname) return undefined
      return { host: url.hostname.toLowerCase(), path: decodePath(url.pathname) }
    } catch {
      return undefined
    }
  }
  // SCP style, `git@host:owner/repo`. One letter before the colon is a drive.
  const match = /^(?:[^@/\\]+@)?([^:/\\]{2,}):(.+)$/.exec(remote)
  return match ? { host: match[1]!.toLowerCase(), path: match[2]! } : undefined
}

function decodePath(path: string): string {
  try {
    return decodeURIComponent(path)
  } catch {
    return path
  }
}
