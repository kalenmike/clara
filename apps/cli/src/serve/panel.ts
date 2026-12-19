import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startPanelProxyServer } from '@clara/hub-server/panel-proxy'
import { createLogger } from '@clara/logging'
import { panelBackendFile, panelRegistrationFile } from '@clara/runtime-state'
import { installShutdownHandlers } from '@clara/service-control'
import { resolvePorts } from '../ports.ts'
import { version } from '../version.ts'

/**
 * Serve the public hub panel process. The hub core owns state and its private
 * backend; this process serves panel assets and proxies the panel API using the
 * launch handoff token. A source checkout reads `apps/hub/panel/dist`, while a
 * packaged binary supplies `CLARA_PANEL_ASSETS_DIR` after extracting its copy.
 */
export async function servePanel(): Promise<void> {
  const logger = createLogger('panel')
  const ports = resolvePorts()
  const root = panelAssetsRoot()
  if (!root) {
    logger.error('panel assets are not built; run `pnpm --filter @clara/hub-panel build`')
  }
  const host = process.env.CLARA_PANEL_BIND_HOST?.trim()
  const server = await startPanelProxyServer({
    port: ports.hubPanel,
    ...(host ? { host } : {}),
    allowRemote: readBooleanEnv('CLARA_PANEL_ALLOW_REMOTE'),
    ...(root ? { assetsDir: root } : {}),
    backendHandoffFile: panelBackendFile(),
    registrationFile: panelRegistrationFile(),
    version: version(),
    log: (message, detail) => logger.error(message, detail),
  })
  logger.info(`listening on ${server.url}`)
  if (root) logger.info(`serving ${root}`)
  installShutdownHandlers({ label: 'clara-panel', close: () => server.close() })
}

export function panelAssetsRoot(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const configured = env.CLARA_PANEL_ASSETS_DIR?.trim()
  if (configured) {
    return existsSync(join(configured, 'index.html')) ? resolve(configured) : undefined
  }
  const here = dirname(fileURLToPath(import.meta.url))
  const candidate = resolve(here, '../../../hub/panel/dist')
  return existsSync(join(candidate, 'index.html')) ? candidate : undefined
}

function readBooleanEnv(name: string): boolean {
  const value = process.env[name]?.trim().toLowerCase()
  return value === '1' || value === 'true' || value === 'yes'
}
