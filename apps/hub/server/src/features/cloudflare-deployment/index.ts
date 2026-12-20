import { registerCloudflareRoutes } from './hub-routes.ts'
import { CloudflareDeploymentState } from './state.ts'
import type { CloudflareDeployment, CreateCloudflareDeploymentOptions } from './types.ts'

export function createCloudflareDeployment(
  options: CreateCloudflareDeploymentOptions
): CloudflareDeployment {
  const state = new CloudflareDeploymentState(options)

  return {
    registerRoutes: (app) => registerCloudflareRoutes(app, state),
    snapshot: () => state.snapshot(),
    attachRuntime: (runtime) => state.attachRuntime(runtime),
    forgetDeployment: () => state.forgetDeployment(),
    close: () => {
      // No background resources.
    },
  }
}
