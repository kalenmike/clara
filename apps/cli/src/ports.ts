import type { ServiceName } from '@clara/service-control'

export type { ServiceName }

export type Ports = {
  hubPanel: number
  panelBackend: number
  hubLocal: number
  engine: number
  web: number
  lab: number
  voice: number
}

const DEFAULTS: Ports = {
  hubPanel: 8790,
  panelBackend: 8792,
  hubLocal: 8788,
  engine: 8789,
  web: 8080,
  lab: 8791,
  voice: 8880,
}

export function resolvePorts(env: NodeJS.ProcessEnv = process.env): Ports {
  return {
    hubPanel: positive(env.CLARA_PANEL_PORT, DEFAULTS.hubPanel),
    panelBackend: positive(env.CLARA_PANEL_BACKEND_PORT, DEFAULTS.panelBackend),
    hubLocal: positive(env.CLARA_LOCAL_PORT, DEFAULTS.hubLocal),
    engine: positive(env.CLARA_ENGINE_PORT, DEFAULTS.engine),
    web: positive(env.CLARA_WEB_PORT, DEFAULTS.web),
    lab: positive(env.CLARA_LAB_PORT, DEFAULTS.lab),
    voice: positive(env.CLARA_VOICE_PORT, DEFAULTS.voice),
  }
}

export function portFor(service: ServiceName, ports: Ports): number {
  if (service === 'hub') return ports.panelBackend
  if (service === 'panel') return ports.hubPanel
  if (service === 'engine') return ports.engine
  if (service === 'lab') return ports.lab
  if (service === 'voice') return ports.voice
  return ports.web
}

function positive(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(String(value ?? ''), 10)
  return Number.isInteger(parsed) && parsed > 0 && parsed <= 65_535 ? parsed : fallback
}
