import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { homedir, userInfo } from 'node:os'
import { delimiter, isAbsolute } from 'node:path'

/** How long a login shell may take before the adapter starts without it. */
export const SHELL_PATH_TIMEOUT_MS = 5_000

/** Startup files that print more than this are not worth waiting for. */
const MAX_OUTPUT_CHARS = 1_000_000

export type ShellPathOptions = {
  env?: NodeJS.ProcessEnv
  timeoutMs?: number
}

type ShellPathLogger = {
  info: (message: string) => void
  warn: (message: string) => void
}

function userShell(env: NodeJS.ProcessEnv): string | undefined {
  if (process.platform === 'win32') return undefined
  const configured = env.SHELL?.trim()
  if (configured) return configured
  try {
    return userInfo().shell?.trim() || undefined
  } catch {
    // A container user can have no passwd entry.
    return undefined
  }
}

/**
 * The PATH the user's own shell sets up, or undefined when it cannot be read.
 * The shell is interactive and a login shell because tool managers install
 * themselves in either kind of startup file. Its output is never logged:
 * startup files can print secrets.
 */
export async function readShellPath(options: ShellPathOptions = {}): Promise<string | undefined> {
  const env = options.env ?? process.env
  const shell = userShell(env)
  if (!shell) return undefined
  // Startup files can print banners, so only the text between markers counts.
  const marker = `clara-path-${randomUUID()}`
  const script = `echo ${marker}; command printenv PATH; echo ${marker}`

  return new Promise((resolve) => {
    let output = ''
    let settled = false
    // A separate session keeps an interactive shell away from any terminal and
    // lets a timeout stop everything the startup files launched.
    const child = spawn(shell, ['-i', '-l', '-c', script], {
      cwd: homedir(),
      detached: true,
      env,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    const finish = (path?: string) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      child.stdout.destroy()
      child.unref()
      resolve(path)
    }
    const stop = () => {
      if (child.pid !== undefined) {
        try {
          process.kill(-child.pid, 'SIGKILL')
        } catch {
          // Already gone.
        }
      }
      finish()
    }
    const timer = setTimeout(stop, options.timeoutMs ?? SHELL_PATH_TIMEOUT_MS)
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      output += chunk
      // Finish on the closing marker: a job started by a startup file can hold
      // the pipe open long after the shell itself is done.
      const parts = output.split(`${marker}\n`)
      if (parts.length >= 3) finish(parts[1]?.trim() || undefined)
      else if (output.length > MAX_OUTPUT_CHARS) stop()
    })
    child.once('error', () => finish())
    child.once('close', () => finish())
  })
}

/** Shell entries first, then current entries the shell did not list. */
export function mergePath(shellPath: string, currentPath = ''): string {
  const entries = [...shellPath.split(delimiter), ...currentPath.split(delimiter)]
  // A relative entry would resolve against whichever project an agent opens.
  return [...new Set(entries.filter((entry) => isAbsolute(entry)))].join(delimiter)
}

/**
 * Give this process, and every harness it starts, the user's shell PATH.
 * systemd and launchd start adapters with a system PATH that has none of the
 * tools a user installed. Failure keeps the current PATH.
 */
export async function applyShellPath(
  logger: ShellPathLogger,
  options: ShellPathOptions & { interactive?: boolean } = {}
): Promise<void> {
  const env = options.env ?? process.env
  if (env.CLARA_ADAPTER_SHELL_PATH?.trim().toLowerCase() === 'off') return
  // A foreground run already has the PATH of the terminal that started it.
  if (options.interactive ?? Boolean(process.stdin.isTTY)) return
  if (!userShell(env)) return
  const shellPath = await readShellPath(options)
  const merged = shellPath ? mergePath(shellPath, env.PATH) : ''
  if (!merged) {
    logger.warn(
      'could not read PATH from the login shell; agents may not find tools you installed. Set CLARA_ADAPTER_SHELL_PATH=off to skip this check'
    )
    return
  }
  env.PATH = merged
  logger.info('using PATH from the login shell')
}
