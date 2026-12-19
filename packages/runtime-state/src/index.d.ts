export type RuntimeMode = 'local' | 'container'

export type RuntimeEndpoint = {
  host: string
  port: number
  url: string
}

export type RuntimeLocalEndpoint = RuntimeEndpoint & {
  wsUrl: string
}

export type RuntimePanelEndpoint = RuntimeEndpoint

export type RuntimeState = {
  schema: 1
  state: 'running' | 'stopped'
  pid: number
  startedAt: string
  updatedAt: string
  version: string
  mode: RuntimeMode
  configDir: string
  dataDir: string
  local?: RuntimeLocalEndpoint
  panel?: RuntimePanelEndpoint
}

export type RuntimeLock =
  | {
      acquired: true
      path: string
      release: () => void
    }
  | {
      acquired: false
      path: string
      pid?: number
    }

export function runtimeFile(env?: NodeJS.ProcessEnv): string
export function readRuntimeState(file?: string): RuntimeState | undefined
export function writeRuntimeState(state: RuntimeState, file?: string): string
export function stopRuntimeState(file?: string, pid?: number): void
export function clearDeadRuntimeState(file?: string): void
export function isProcessAlive(pid: number): boolean
export function isRuntimeLive(state: RuntimeState | undefined): boolean
export function acquireRuntimeLock(file?: string): RuntimeLock

export const PANEL_BACKEND_TOKEN_HEADER: 'x-clara-panel-backend-token'
export const CLIENT_STATUS_TOKEN_HEADER: 'x-clara-client-status-token'

export type ClientStatusHandoff = {
  schema: 1
  pid: number
  host: string
  port: number
  url: string
  token: string
  startedAt: string
}

export function clientStatusPath(dataDir: string): string
export function clientStatusFile(env?: NodeJS.ProcessEnv): string
export function readClientStatusHandoff(file?: string): ClientStatusHandoff | undefined
export function writeClientStatusHandoff(handoff: ClientStatusHandoff, file?: string): string
export function clearClientStatusHandoff(pid?: number, file?: string): void
export function isClientStatusHandoffLive(handoff: ClientStatusHandoff | undefined): boolean
export function liveClientStatusHandoff(file?: string): ClientStatusHandoff | undefined

export type PanelRegistration = {
  schema: 1
  pid: number
  host: string
  port: number
  url: string
  startedAt: string
  version: string
}

export type PanelBackendHandoff = PanelRegistration & {
  token: string
}

export function panelBackendPath(dataDir: string): string
export function panelRegistrationPath(dataDir: string): string
export function panelBackendFile(env?: NodeJS.ProcessEnv): string
export function panelRegistrationFile(env?: NodeJS.ProcessEnv): string
export function readPanelBackendHandoff(file?: string): PanelBackendHandoff | undefined
export function writePanelBackendHandoff(handoff: PanelBackendHandoff, file?: string): string
export function clearPanelBackendHandoff(pid?: number, file?: string): void
export function isPanelBackendHandoffLive(handoff: PanelBackendHandoff | undefined): boolean
export function livePanelBackendHandoff(file?: string): PanelBackendHandoff | undefined
export function readPanelRegistration(file?: string): PanelRegistration | undefined
export function writePanelRegistration(registration: PanelRegistration, file?: string): string
export function clearPanelRegistration(pid?: number, file?: string): void
export function isPanelRegistrationLive(registration: PanelRegistration | undefined): boolean
export function livePanelRegistration(file?: string): PanelRegistration | undefined
