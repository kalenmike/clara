import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { SERVICE_START_ORDER, type ServiceName } from './services.ts'

const COMPOSITION_SCHEMA_VERSION = 1

export type OptionalServiceName = Exclude<ServiceName, 'hub'>
export type RunnerName = 'hub'

export const OPTIONAL_SERVICES: readonly OptionalServiceName[] = ['engine', 'lab', 'panel', 'web']
/** Service names an older composition file may still carry. */
const RETIRED_SERVICES: readonly string[] = ['voice']
export const RUNNER_NAMES: readonly RunnerName[] = ['hub']

export const ADAPTER_KINDS = ['opencode', 'claude', 'pi', 'antigravity', 'codex'] as const
export type AdapterKind = (typeof ADAPTER_KINDS)[number]

export function isAdapterKind(value: string): value is AdapterKind {
  return (ADAPTER_KINDS as readonly string[]).includes(value)
}

export type Composition = {
  schemaVersion: typeof COMPOSITION_SCHEMA_VERSION
  services: Record<OptionalServiceName, boolean>
  adapters: Record<AdapterKind, boolean>
  runners: Record<RunnerName, boolean>
}

export function defaultComposition(): Composition {
  return {
    schemaVersion: COMPOSITION_SCHEMA_VERSION,
    services: { engine: false, lab: false, panel: false, web: false },
    adapters: { opencode: false, claude: false, pi: false, antigravity: false, codex: false },
    runners: { hub: false },
  }
}

/**
 * Resolve the persisted composition file. Tests can inject `CLARA_COMPOSITION_FILE`
 * or pass a paths object with a temporary `configDir`.
 */
export function compositionPath(
  paths: { configDir: string },
  env: NodeJS.ProcessEnv = process.env
): string {
  return env.CLARA_COMPOSITION_FILE?.trim() || join(paths.configDir, 'composition.json')
}

/** Validate an unknown JSON value. Missing sections default to all-off. */
export function parseComposition(value: unknown): Composition | undefined {
  if (!isRecord(value)) return undefined
  if (value.schemaVersion !== COMPOSITION_SCHEMA_VERSION) return undefined
  const known = new Set(['schemaVersion', 'services', 'adapters', 'runners'])
  if (!Object.keys(value).every((key) => known.has(key))) return undefined
  const services = parseServices(value.services)
  const adapters = parseAdapters(value.adapters)
  const runners = parseRunners(value.runners)
  if (!services || !adapters || !runners) return undefined
  return { schemaVersion: COMPOSITION_SCHEMA_VERSION, services, adapters, runners }
}

function parseServices(value: unknown): Composition['services'] | undefined {
  const result: Composition['services'] = {
    engine: false,
    lab: false,
    panel: false,
    web: false,
  }
  if (value === undefined) return result
  if (!isRecord(value)) return undefined
  for (const [key, entry] of Object.entries(value)) {
    // Older releases supervised Blab as `voice`. Drop the saved choice instead
    // of rejecting the file, which would reset every other choice to off.
    if (RETIRED_SERVICES.includes(key)) continue
    if (!(OPTIONAL_SERVICES as readonly string[]).includes(key)) return undefined
    if (typeof entry !== 'boolean') return undefined
    result[key as OptionalServiceName] = entry
  }
  return result
}

function parseAdapters(value: unknown): Composition['adapters'] | undefined {
  const result: Composition['adapters'] = {
    opencode: false,
    claude: false,
    pi: false,
    antigravity: false,
    codex: false,
  }
  if (value === undefined) return result
  if (!isRecord(value)) return undefined
  for (const [key, entry] of Object.entries(value)) {
    if (!isAdapterKind(key)) return undefined
    if (typeof entry !== 'boolean') return undefined
    result[key] = entry
  }
  return result
}

function parseRunners(value: unknown): Composition['runners'] | undefined {
  const result: Composition['runners'] = { hub: false }
  if (value === undefined) return result
  if (!isRecord(value)) return undefined
  for (const [key, entry] of Object.entries(value)) {
    if (!(RUNNER_NAMES as readonly string[]).includes(key)) return undefined
    if (typeof entry !== 'boolean') return undefined
    result[key as RunnerName] = entry
  }
  return result
}

/**
 * Read the desired composition. A missing or invalid file is treated as a
 * fresh, all-off composition so a corrupt store never blocks startup.
 */
export function readComposition(
  paths: { configDir: string },
  env: NodeJS.ProcessEnv = process.env
): Composition {
  const file = compositionPath(paths, env)
  try {
    if (!existsSync(file)) return defaultComposition()
    const parsed = parseComposition(JSON.parse(readFileSync(file, 'utf8')) as unknown)
    return parsed ?? defaultComposition()
  } catch {
    return defaultComposition()
  }
}

/** Validate and write the composition atomically. */
export function writeComposition(
  paths: { configDir: string },
  composition: Composition,
  env: NodeJS.ProcessEnv = process.env
): void {
  const validated = parseComposition(composition)
  if (!validated)
    throw new Error('Invalid composition: expected schemaVersion 1 with boolean intents.')
  const file = compositionPath(paths, env)
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  const temp = `${file}.${process.pid}.${randomUUID()}.tmp`
  writeFileSync(temp, `${JSON.stringify(validated, null, 2)}\n`, { mode: 0o600 })
  try {
    renameSync(temp, file)
  } catch (cause) {
    rmSync(temp, { force: true })
    throw cause
  }
}

export function updateComposition(
  paths: { configDir: string },
  update: (current: Composition) => Composition,
  env: NodeJS.ProcessEnv = process.env
): Composition {
  const next = update(readComposition(paths, env))
  writeComposition(paths, next, env)
  return parseComposition(next) ?? defaultComposition()
}

export function serviceDesired(composition: Composition, name: ServiceName): boolean {
  return name === 'hub' ? true : composition.services[name]
}

/** Hub is always first; the remaining enabled services follow start order. */
export function desiredServices(composition: Composition): ServiceName[] {
  return SERVICE_START_ORDER.filter((name) => serviceDesired(composition, name))
}

export function withServiceIntent(
  composition: Composition,
  name: ServiceName,
  desired: boolean
): Composition {
  if (name === 'hub') return composition
  return {
    ...composition,
    services: { ...composition.services, [name]: desired },
  }
}

export function adapterDesired(composition: Composition, kind: AdapterKind): boolean {
  return composition.adapters[kind] === true
}

export function desiredAdapters(composition: Composition): AdapterKind[] {
  return ADAPTER_KINDS.filter((kind) => adapterDesired(composition, kind))
}

export function withAdapterIntent(
  composition: Composition,
  kind: AdapterKind,
  desired: boolean
): Composition {
  return {
    ...composition,
    adapters: { ...composition.adapters, [kind]: desired },
  }
}

export function runnerDesired(composition: Composition, runner: RunnerName): boolean {
  return composition.runners[runner] === true
}

export function desiredRunners(composition: Composition): RunnerName[] {
  return RUNNER_NAMES.filter((runner) => runnerDesired(composition, runner))
}

export function withRunnerIntent(
  composition: Composition,
  runner: RunnerName,
  desired: boolean
): Composition {
  return {
    ...composition,
    runners: { ...composition.runners, [runner]: desired },
  }
}

export function setServiceIntent(
  paths: { configDir: string },
  name: ServiceName,
  desired: boolean,
  env: NodeJS.ProcessEnv = process.env
): Composition {
  if (name === 'hub') return readComposition(paths, env)
  return updateComposition(paths, (current) => withServiceIntent(current, name, desired), env)
}

export function setAdapterIntent(
  paths: { configDir: string },
  kind: AdapterKind,
  desired: boolean,
  env: NodeJS.ProcessEnv = process.env
): Composition {
  return updateComposition(paths, (current) => withAdapterIntent(current, kind, desired), env)
}

export function setRunnerIntent(
  paths: { configDir: string },
  runner: RunnerName,
  desired: boolean,
  env: NodeJS.ProcessEnv = process.env
): Composition {
  return updateComposition(paths, (current) => withRunnerIntent(current, runner, desired), env)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
