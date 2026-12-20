import type { Hono } from 'hono'
import type { ClaraHubRelayDeployment } from '@clara/api-contract'
import type { ApiVariables } from '../../api/context.ts'
import type { RelayConfig, ServerConfig } from '../../config.ts'
import type { SecretKeyInfo } from '../../store/secret-key.ts'
import type { SettingsStore } from '../../store/settings.ts'

export type CreateCloudflareDeploymentOptions = {
  config: ServerConfig
  secretKey: SecretKeyInfo
  log: (message: string, detail?: unknown) => void
}

type RelayRuntime = {
  applyRelayConfig: (relay?: RelayConfig) => void
}

export type CloudflareDeployment = {
  registerRoutes: (app: Hono<{ Variables: ApiVariables }>) => void
  snapshot: () => ClaraHubRelayDeployment
  attachRuntime: (runtime: { controller: RelayRuntime; settings: SettingsStore }) => void
  forgetDeployment: () => void
  close: () => void
}
