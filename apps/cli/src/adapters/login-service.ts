import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { AdapterKind } from './registry.ts'

/** Best-effort disable of an adapter-installed user login service. */
export function disableAdapterLoginService(
  kind: AdapterKind,
  env: NodeJS.ProcessEnv = process.env
): void {
  if (process.platform === 'linux') {
    const configHome = env.XDG_CONFIG_HOME?.trim() || join(env.HOME || homedir(), '.config')
    const unit = join(configHome, 'systemd', 'user', `clara-adapter-${kind}.service`)
    if (existsSync(unit)) {
      spawnSync('systemctl', ['--user', 'disable', '--now', `clara-adapter-${kind}`], {
        stdio: 'ignore',
        timeout: 10_000,
      })
    }
  }
  if (process.platform === 'darwin') {
    const home = env.HOME || homedir()
    const plist = join(home, 'Library', 'LaunchAgents', `ai.clara.adapter-${kind}.plist`)
    if (existsSync(plist)) {
      spawnSync('launchctl', ['unload', '-w', plist], { stdio: 'ignore', timeout: 10_000 })
    }
  }
}
