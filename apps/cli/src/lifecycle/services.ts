import type { ClaraPaths } from '../paths.ts'
import type { Ports, ServiceName } from '../ports.ts'
import { controlServices } from '../service/control.ts'
import { liveState, startStack, statusStack, type StatusReport } from '../service/lifecycle.ts'
import { isServiceName, ordered, START_ORDER, STOP_ORDER } from '../service/specs.ts'
import { stopStack, waitForStackStop, type StopResult } from '../service/stop.ts'
import { processAlive, readServicesState, type ServicesState } from '../state/services.ts'
import type { ControlResult } from '../state/control.ts'
import {
  desiredServices,
  readComposition,
  serviceDesired,
  updateComposition,
  withServiceIntent,
} from './composition.ts'
import {
  lifecycleResult,
  type LifecycleAction,
  type LifecycleItemResult,
  type LifecycleResult,
} from './result.ts'

export type ServicesLifecycleDeps = {
  control?: typeof controlServices
  startStack?: typeof startStack
  stopStack?: typeof stopStack
  statusStack?: (
    paths: ClaraPaths,
    ports: Ports,
    services: readonly ServiceName[]
  ) => Promise<StatusReport>
  liveState?: typeof liveState
  waitForStackStop?: typeof waitForStackStop
  readServicesState?: typeof readServicesState
}

export type ServicesLifecycleOptions = {
  paths: ClaraPaths
  ports: Ports
  env?: NodeJS.ProcessEnv
  /** Scoped service names. Omit for the global composition operation. */
  services?: readonly ServiceName[]
  /** Do not change persisted intent (used by top-level stop/restart). */
  preserveIntent?: boolean
  foreground?: boolean
  binary?: string
  onProgress?: (message: string) => void
  deps?: ServicesLifecycleDeps
}

type Resolved = {
  paths: ClaraPaths
  ports: Ports
  env: NodeJS.ProcessEnv
  deps: Required<
    Pick<
      ServicesLifecycleDeps,
      | 'control'
      | 'startStack'
      | 'stopStack'
      | 'statusStack'
      | 'liveState'
      | 'waitForStackStop'
      | 'readServicesState'
    >
  >
}

function resolveDeps(options: ServicesLifecycleOptions): Resolved {
  const deps = options.deps ?? {}
  return {
    paths: options.paths,
    ports: options.ports,
    env: options.env ?? process.env,
    deps: {
      control: deps.control ?? controlServices,
      startStack: deps.startStack ?? startStack,
      stopStack: deps.stopStack ?? stopStack,
      statusStack: deps.statusStack ?? statusStack,
      liveState: deps.liveState ?? liveState,
      waitForStackStop: deps.waitForStackStop ?? waitForStackStop,
      readServicesState: deps.readServicesState ?? readServicesState,
    },
  }
}

function normalizeServices(names: readonly ServiceName[]): ServiceName[] {
  for (const name of names) {
    if (!isServiceName(name)) throw new Error(`unknown service: ${name}`)
  }
  return ordered([...new Set(names)], START_ORDER)
}

function applyIntent(ctx: Resolved, names: readonly ServiceName[], desired: boolean): void {
  const optional = names.filter((name) => name !== 'hub')
  if (optional.length === 0) return
  updateComposition(
    ctx.paths,
    (current) => optional.reduce((next, name) => withServiceIntent(next, name, desired), current),
    ctx.env
  )
}

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

function item(
  name: string,
  state: LifecycleItemResult['state'],
  desired: boolean,
  already: boolean,
  error?: string
): LifecycleItemResult {
  return {
    kind: 'service',
    name,
    state,
    desired,
    already,
    ...(error ? { error } : {}),
  }
}

function mapControlResult(
  result: ControlResult,
  action: LifecycleAction,
  desiredFor: (name: ServiceName) => boolean
): LifecycleItemResult[] {
  return result.services.map((entry) => {
    const desired = desiredFor(entry.name)
    if (action === 'start') {
      const ok = entry.state === 'running' && entry.error === undefined
      return item(
        entry.name,
        ok ? 'running' : 'failed',
        desired,
        entry.already,
        ok ? undefined : (entry.error ?? `${entry.name} did not start`)
      )
    }
    if (action === 'stop') {
      const ok = entry.state === 'stopped' && entry.error === undefined
      return item(
        entry.name,
        ok ? 'stopped' : 'failed',
        desired,
        entry.already,
        ok ? undefined : (entry.error ?? `${entry.name} did not stop`)
      )
    }
    const ok = entry.state === 'running' && entry.error === undefined
    return item(
      entry.name,
      ok ? 'running' : 'failed',
      desired,
      false,
      ok ? undefined : (entry.error ?? `${entry.name} did not restart`)
    )
  })
}

async function startViaStack(
  ctx: Resolved,
  options: ServicesLifecycleOptions,
  names: readonly ServiceName[],
  action: LifecycleAction,
  desiredFor: (name: ServiceName) => boolean
): Promise<LifecycleResult> {
  const code = await ctx.deps.startStack({
    paths: ctx.paths,
    ports: ctx.ports,
    services: names,
    foreground: options.foreground ?? false,
    ...(options.binary ? { binary: options.binary } : {}),
    ...(options.onProgress ? { onProgress: options.onProgress } : {}),
  })
  if (code === 0) {
    const items = names.map((name) => item(name, 'running', desiredFor(name), false))
    return lifecycleResult(action, 'services', items)
  }
  const live = ctx.deps.liveState(ctx.paths)
  if (live) {
    const items = names.map((name) => {
      const record = live.services[name]
      if (record?.state === 'running') return item(name, 'running', desiredFor(name), false)
      return item(
        name,
        'failed',
        desiredFor(name),
        false,
        `${name} did not become healthy${record ? ` (${record.state})` : ''}`
      )
    })
    return lifecycleResult(action, 'services', items)
  }
  const items = names.map((name) =>
    item(name, 'failed', desiredFor(name), false, `${name} did not start (exit ${code})`)
  )
  return lifecycleResult(action, 'services', items)
}

export async function startServices(options: ServicesLifecycleOptions): Promise<LifecycleResult> {
  const ctx = resolveDeps(options)
  const scoped = options.services !== undefined && options.services.length > 0
  const requested = scoped ? normalizeServices(options.services ?? []) : []
  if (scoped && !options.preserveIntent) applyIntent(ctx, requested, true)
  const composition = readComposition(ctx.paths, ctx.env)
  const names = scoped ? normalizeServices([...requested, 'hub']) : desiredServices(composition)
  const desiredFor = (name: ServiceName): boolean =>
    scoped && requested.includes(name) && !options.preserveIntent
      ? true
      : serviceDesired(composition, name)
  if (names.length === 0) return lifecycleResult('start', 'services', [])

  let live = ctx.deps.liveState(ctx.paths)
  if (live?.supervisor.state === 'stopping') {
    await ctx.deps.waitForStackStop(ctx.paths)
    live = ctx.deps.liveState(ctx.paths)
  }
  if (!live) return startViaStack(ctx, options, names, 'start', desiredFor)

  try {
    const result = await ctx.deps.control(ctx.paths, 'start', names)
    return lifecycleResult('start', 'services', mapControlResult(result, 'start', desiredFor))
  } catch (cause) {
    const error = errorText(cause)
    return lifecycleResult(
      'start',
      'services',
      names.map((name) => item(name, 'failed', desiredFor(name), false, error))
    )
  }
}

function activeRecord(state: ServicesState, name: ServiceName): boolean {
  const record = state.services[name]
  if (!record) return false
  return (
    record.state === 'running' ||
    record.state === 'starting' ||
    record.state === 'degraded' ||
    processAlive(record.pid)
  )
}

function observedNames(state: ServicesState): ServiceName[] {
  const names = new Set<ServiceName>([
    ...(state.supervisor.desired ?? []),
    ...state.supervisor.services,
    ...(Object.keys(state.services) as ServiceName[]),
  ])
  return STOP_ORDER.filter((name) => names.has(name))
}

export async function stopServices(options: ServicesLifecycleOptions): Promise<LifecycleResult> {
  const ctx = resolveDeps(options)
  const scoped = options.services !== undefined && options.services.length > 0
  if (scoped) return stopScopedServices(ctx, options)

  const preserve = options.preserveIntent ?? true
  if (!preserve) {
    updateComposition(
      ctx.paths,
      (current) =>
        (['engine', 'lab', 'panel', 'web', 'voice'] as const).reduce(
          (next, name) => withServiceIntent(next, name, false),
          current
        ),
      ctx.env
    )
  }
  const composition = readComposition(ctx.paths, ctx.env)
  const desiredFor = (name: ServiceName): boolean => serviceDesired(composition, name)
  const live = ctx.deps.liveState(ctx.paths)
  const recorded = ctx.deps.readServicesState(ctx.paths.stateFile)
  const items: LifecycleItemResult[] = []
  const source = live ?? recorded
  const activeOptional = source
    ? STOP_ORDER.filter((name) => name !== 'hub' && activeRecord(source, name))
    : []
  if (live && activeOptional.length > 0) {
    try {
      const result = await ctx.deps.control(ctx.paths, 'stop', activeOptional)
      items.push(...mapControlResult(result, 'stop', desiredFor))
    } catch (cause) {
      const error = errorText(cause)
      for (const name of activeOptional) {
        items.push(item(name, 'failed', desiredFor(name), false, error))
      }
    }
  }

  let stopped: StopResult | undefined
  try {
    stopped = await ctx.deps.stopStack(ctx.paths, {
      ...(options.onProgress ? { onProgress: options.onProgress } : {}),
    })
  } catch (cause) {
    for (const name of activeOptional) {
      if (!items.some((entry) => entry.name === name)) {
        items.push(item(name, 'failed', desiredFor(name), false, errorText(cause)))
      }
    }
    return lifecycleResult('stop', 'services', items, {
      survivors: activeOptional.length > 0 ? activeOptional : ['hub'],
    })
  }
  if (!live && recorded) {
    for (const name of activeOptional) {
      items.push(item(name, 'stopped', desiredFor(name), false))
    }
  }

  const survivorNames = new Set(stopped.survivors)
  for (const entry of items) {
    if (entry.state === 'failed' && !survivorNames.has(entry.name as ServiceName)) {
      entry.state = 'stopped'
      entry.already = false
      delete entry.error
    }
  }
  for (const name of stopped.survivors) {
    const existing = items.find((entry) => entry.name === name)
    if (existing) {
      existing.state = 'failed'
      existing.error = `${name} did not stop`
    } else {
      items.push(item(name, 'failed', desiredFor(name), false, `${name} did not stop`))
    }
  }
  const hadHub = live ? activeRecord(live, 'hub') : recorded ? activeRecord(recorded, 'hub') : false
  if (!items.some((entry) => entry.name === 'hub')) {
    if (silentNoNames(source) && stopped.code === 0) {
      // Nothing was running; report nothing rather than inventing a service.
    } else {
      const hubFailed = survivorNames.has('hub')
      items.unshift(
        item(
          'hub',
          hubFailed ? 'failed' : 'stopped',
          true,
          !hadHub,
          hubFailed ? 'hub did not stop' : undefined
        )
      )
    }
  }
  const orderedItems = STOP_ORDER.flatMap((name) => items.filter((entry) => entry.name === name))
  return lifecycleResult('stop', 'services', orderedItems, { survivors: stopped.survivors })
}

function silentNoNames(state: ServicesState | undefined): boolean {
  if (!state) return true
  return observedNames(state).length === 0 && Object.keys(state.services).length === 0
}

async function stopScopedServices(
  ctx: Resolved,
  options: ServicesLifecycleOptions
): Promise<LifecycleResult> {
  const requested = normalizeServices(options.services ?? [])
  const targets = ordered(requested, STOP_ORDER)
  if (!options.preserveIntent) applyIntent(ctx, requested, false)
  const composition = readComposition(ctx.paths, ctx.env)
  const desiredFor = (name: ServiceName): boolean => serviceDesired(composition, name)
  if (targets.length === 0) return lifecycleResult('stop', 'services', [])

  let live = ctx.deps.liveState(ctx.paths)
  if (live?.supervisor.state === 'stopping') {
    await ctx.deps.waitForStackStop(ctx.paths)
    live = ctx.deps.liveState(ctx.paths)
  }
  if (!live) {
    const items = targets.map((name) => item(name, 'stopped', desiredFor(name), true))
    return lifecycleResult('stop', 'services', items)
  }
  try {
    const result = await ctx.deps.control(ctx.paths, 'stop', targets)
    const items = mapControlResult(result, 'stop', desiredFor)
    const survivors = items.filter((entry) => entry.state === 'failed').map((entry) => entry.name)
    return lifecycleResult('stop', 'services', items, { survivors })
  } catch (cause) {
    const error = errorText(cause)
    const items = targets.map((name) => item(name, 'failed', desiredFor(name), false, error))
    return lifecycleResult('stop', 'services', items, { survivors: targets })
  }
}

export async function restartServices(options: ServicesLifecycleOptions): Promise<LifecycleResult> {
  const ctx = resolveDeps(options)
  const scoped = options.services !== undefined && options.services.length > 0
  const requested = scoped ? normalizeServices(options.services ?? []) : []
  if (scoped && !options.preserveIntent) applyIntent(ctx, requested, true)
  const composition = readComposition(ctx.paths, ctx.env)
  const targets = scoped ? requested : desiredServices(composition)
  const desiredFor = (name: ServiceName): boolean => serviceDesired(composition, name)
  if (targets.length === 0) return lifecycleResult('restart', 'services', [])

  let live = ctx.deps.liveState(ctx.paths)
  if (live?.supervisor.state === 'stopping') {
    await ctx.deps.waitForStackStop(ctx.paths)
    live = ctx.deps.liveState(ctx.paths)
  }
  if (live) {
    try {
      const result = await ctx.deps.control(ctx.paths, 'restart', targets)
      const items = mapControlResult(result, 'restart', desiredFor)
      const survivors = items
        .filter((entry) => entry.state === 'failed' && entry.error?.includes('did not stop'))
        .map((entry) => entry.name)
      return lifecycleResult('restart', 'services', items, { survivors })
    } catch (cause) {
      const error = errorText(cause)
      const items = targets.map((name) => item(name, 'failed', desiredFor(name), false, error))
      return lifecycleResult('restart', 'services', items)
    }
  }
  const names = scoped ? normalizeServices([...targets, 'hub']) : targets
  const actualDesired = (name: ServiceName): boolean =>
    scoped && targets.includes(name) && !options.preserveIntent ? true : desiredFor(name)
  return startViaStack(ctx, options, names, 'restart', actualDesired)
}
