import { join } from 'node:path'
import {
  startPanelBackendServer,
  type PanelBackendServer,
  type PanelBackendServerOptions,
} from '../../src/panel/server.ts'
import { startPanelProxyServer, type PanelProxyServer } from '../../src/panel/proxy.ts'

export type PanelStackOptions = {
  dir: string
  backend: Omit<PanelBackendServerOptions, 'port' | 'handoffFile'>
  backendPort?: number
  proxy?: {
    port?: number
    host?: string
    allowRemote?: boolean
    assetsDir?: string
    secureCookie?: boolean
    version?: string
  }
}

export type PanelStack = {
  backend: PanelBackendServer
  proxy: PanelProxyServer
  url: string
  port: number
  backendUrl: string
  handoffFile: string
  registrationFile: string
  close: () => Promise<void>
}

/** Start the private hub core backend and the public panel proxy together. */
export async function startPanelStack(options: PanelStackOptions): Promise<PanelStack> {
  const backendHandoffFile = join(options.dir, 'panel-backend.json')
  const registrationFile = join(options.dir, 'panel.json')
  const backend = await startPanelBackendServer({
    ...options.backend,
    port: options.backendPort ?? 0,
    handoffFile: backendHandoffFile,
  })
  let proxy: PanelProxyServer
  try {
    const proxyOptions = options.proxy ?? {}
    proxy = await startPanelProxyServer({
      port: proxyOptions.port ?? 0,
      ...(proxyOptions.host ? { host: proxyOptions.host } : {}),
      ...(proxyOptions.allowRemote !== undefined ? { allowRemote: proxyOptions.allowRemote } : {}),
      ...(proxyOptions.assetsDir ? { assetsDir: proxyOptions.assetsDir } : {}),
      ...(proxyOptions.secureCookie !== undefined
        ? { secureCookie: proxyOptions.secureCookie }
        : {}),
      ...(proxyOptions.version ? { version: proxyOptions.version } : {}),
      backendHandoffFile,
      registrationFile,
    })
  } catch (cause) {
    await backend.close()
    throw cause
  }
  let closed = false
  return {
    backend,
    proxy,
    url: proxy.url,
    port: proxy.port,
    backendUrl: backend.url,
    handoffFile: backendHandoffFile,
    registrationFile,
    close: async () => {
      if (closed) return
      closed = true
      await proxy.close()
      await backend.close()
    },
  }
}
