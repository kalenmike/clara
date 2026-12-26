import { execFile } from 'node:child_process'
import { accessSync, constants, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import { mergePath, readShellPath } from './shell-path.ts'

const VERSION_TIMEOUT_MS = 5_000

/** Each harness command, and where its own installer puts it under the home. */
const HARNESS_COMMANDS: Record<
  string,
  { command: string; homeDirs: string[][]; env?: Record<string, string> }
> = {
  opencode: { command: 'opencode', homeDirs: [['.opencode', 'bin']] },
  claude: { command: 'claude', homeDirs: [['.claude', 'local']] },
  pi: { command: 'pi', homeDirs: [['.pi', 'agent', 'bin']] },
  antigravity: {
    command: 'agy',
    homeDirs: [],
    // Any `agy` command can replace the installed binary; looking must not.
    env: { AGY_CLI_DISABLE_AUTO_UPDATE: '1' },
  },
  codex: { command: 'codex', homeDirs: [] },
}

const COMMON_HOME_DIRS = [['.local', 'bin'], ['bin']]

export type DetectedHarness = {
  kind: string
  installed: boolean
  version?: string
}

export type HarnessDetectionOptions = {
  env?: NodeJS.ProcessEnv
  homeDir?: string
}

/**
 * The PATH a user's terminal has, plus the directories harness installers use.
 * A hub started at login has a system PATH with none of these.
 */
export async function userToolPath(options: HarnessDetectionOptions = {}): Promise<string> {
  const env = options.env ?? process.env
  const home = options.homeDir ?? homedir()
  const current = env.PATH ?? env.Path ?? ''
  const installerDirs = [
    ...Object.values(HARNESS_COMMANDS).flatMap((harness) => harness.homeDirs),
    ...COMMON_HOME_DIRS,
  ].map((parts) => join(home, ...parts))
  const shellPath = (await readShellPath({ env })) ?? ''
  return mergePath(shellPath, [current, ...installerDirs].join(delimiter))
}

/** Which harnesses this machine's user has installed. */
export async function detectHarnesses(
  options: HarnessDetectionOptions = {}
): Promise<DetectedHarness[]> {
  const env = options.env ?? process.env
  const path = await userToolPath(options)
  return Promise.all(
    Object.entries(HARNESS_COMMANDS).map(async ([kind, { command, env: extra }]) => {
      const binary = findCommand(command, path)
      if (!binary) return { kind, installed: false }
      const version = await readVersion(binary, { ...env, ...extra, PATH: path })
      return { kind, installed: true, ...(version ? { version } : {}) }
    })
  )
}

function findCommand(command: string, path: string): string | undefined {
  const extensions = process.platform === 'win32' ? ['.exe', '.cmd', '.bat'] : ['']
  for (const directory of path.split(delimiter)) {
    for (const extension of extensions) {
      const candidate = join(directory, `${command}${extension}`)
      try {
        accessSync(candidate, constants.X_OK)
        if (statSync(candidate).isFile()) return candidate
      } catch {
        // Not here.
      }
    }
  }
  return undefined
}

/** A harness that cannot report its version is still installed. */
function readVersion(binary: string, env: NodeJS.ProcessEnv): Promise<string | undefined> {
  return new Promise((resolve) => {
    try {
      const options = { env, timeout: VERSION_TIMEOUT_MS, windowsHide: true }
      execFile(binary, ['--version'], options, (cause, stdout) => {
        resolve(cause ? undefined : /\d+\.\d+\.\d+(?:[-+][\w.-]+)?/.exec(stdout)?.[0])
      }).stdin?.end()
    } catch {
      // Windows refuses to run a .cmd launcher without a shell.
      resolve(undefined)
    }
  })
}
