import { defaultBinDir } from '@clara/release'
import type { ClaraPaths } from '../paths.ts'
import { refreshInstalledLoginService } from '../service-manager/refresh.ts'
import { warn } from '../ui/index.ts'

/**
 * Keep an installed login service on the active command. Runs before the
 * restart so a launchd job never respawns the previous binary.
 */
export function refreshLoginService(
  paths: ClaraPaths,
  binary: string,
  detach: boolean,
  onWarning?: (message: string) => void
): void {
  const result = refreshInstalledLoginService({
    paths,
    binDir: defaultBinDir(),
    fallbackExecPath: binary,
    detach,
  })
  if (result.errors.length === 0) return
  const message =
    `The login service still points at the previous install: ${result.errors.join('; ')}. ` +
    'Run `clara setup` to repair the login service.'
  if (onWarning) onWarning(message)
  else console.log(warn(message))
}
