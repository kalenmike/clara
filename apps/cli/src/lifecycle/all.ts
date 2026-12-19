import type { ClaraPaths } from '../paths.ts'
import type { Ports } from '../ports.ts'
import { stopAdapters, startAdapters, type AdapterLifecycleDeps } from './adapters.ts'
import { clearRunnerHold, startRunners, stopRunners, type RunnerLifecycleDeps } from './runners.ts'
import { startServices, stopServices, type ServicesLifecycleDeps } from './services.ts'
import { combineResults, type LifecycleResult } from './result.ts'

export type LifecycleDeps = {
  services?: ServicesLifecycleDeps
  adapters?: AdapterLifecycleDeps
  runners?: RunnerLifecycleDeps
}

export type AllLifecycleOptions = {
  paths: ClaraPaths
  ports: Ports
  env?: NodeJS.ProcessEnv
  binary?: string
  foreground?: boolean
  onProgress?: (message: string) => void
  deps?: LifecycleDeps
}

function envOf(options: AllLifecycleOptions): NodeJS.ProcessEnv {
  return options.env ?? process.env
}

/**
 * Stop every local Clara resource: adapters first, then the shared runner
 * manager/child, then optional services, and hub-server last. The persisted
 * desired composition is never changed.
 */
export async function stopAll(options: AllLifecycleOptions): Promise<LifecycleResult> {
  const env = envOf(options)
  const adapters = await stopAdapters({
    paths: options.paths,
    env,
    preserveIntent: true,
    ...(options.deps?.adapters ? { deps: options.deps.adapters } : {}),
  })
  const runners = await stopRunners({
    paths: options.paths,
    env,
    preserveIntent: true,
    ...(options.deps?.runners ? { deps: options.deps.runners } : {}),
  })
  const services = await stopServices({
    paths: options.paths,
    ports: options.ports,
    env,
    preserveIntent: true,
    ...(options.onProgress ? { onProgress: options.onProgress } : {}),
    ...(options.deps?.services ? { deps: options.deps.services } : {}),
  })
  if (services.ok) clearRunnerHold(options.paths, env)
  return combineResults('stop', 'all', [adapters, runners, services])
}

/**
 * Start hub-server and converge the rest of the desired composition: optional
 * services in order, then desired adapters and the desired hub runner.
 */
export async function startAll(options: AllLifecycleOptions): Promise<LifecycleResult> {
  const env = envOf(options)
  clearRunnerHold(options.paths, env)
  const services = await startServices({
    paths: options.paths,
    ports: options.ports,
    env,
    ...(options.binary ? { binary: options.binary } : {}),
    ...(options.foreground !== undefined ? { foreground: options.foreground } : {}),
    ...(options.onProgress ? { onProgress: options.onProgress } : {}),
    ...(options.deps?.services ? { deps: options.deps.services } : {}),
  })
  const adapters = await startAdapters({
    paths: options.paths,
    env,
    ...(options.deps?.adapters ? { deps: options.deps.adapters } : {}),
  })
  const runners = await startRunners({
    paths: options.paths,
    env,
    ...(options.deps?.runners ? { deps: options.deps.runners } : {}),
  })
  return combineResults('start', 'all', [services, adapters, runners])
}

/** Stop everything, then start everything the persisted composition desires. */
export async function restartAll(options: AllLifecycleOptions): Promise<LifecycleResult> {
  const stopped = await stopAll(options)
  if (!stopped.ok) {
    return combineResults('restart', 'all', [stopped], { survivors: stopped.survivors })
  }
  const started = await startAll(options)
  return combineResults('restart', 'all', [stopped, started])
}
