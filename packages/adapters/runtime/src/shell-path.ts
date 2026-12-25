import { mergePath, readShellPath, userShell, type ShellPathOptions } from '@clara/adapter-install'

type ShellPathLogger = {
  info: (message: string) => void
  warn: (message: string) => void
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
