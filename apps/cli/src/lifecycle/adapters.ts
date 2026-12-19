import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { startContainer, stopContainer, type DockerRunner } from '../adapters/container.ts'
import {
  adapterCommand,
  adapterEntryPath,
  runAdapterCommand,
  type BinaryRunner,
} from '../adapters/install.ts'
import { ADAPTER_KINDS, type AdapterKind } from '../adapters/registry.ts'
import {
  adapterEnv,
  adapterRuntimeState,
  readAdapterRecords,
  type AdapterInstallRecord,
  type AdapterRuntimeState,
  type AdapterStateFile,
} from '../adapters/state.ts'
import type { ClaraPaths } from '../paths.ts'
import {
  adapterDesired,
  desiredAdapters,
  readComposition,
  updateComposition,
  withAdapterIntent,
} from './composition.ts'
import { lifecycleResult, type LifecycleItemResult, type LifecycleResult } from './result.ts'

export type AdapterOpOutcome = {
  ok: boolean
  already?: boolean
  error?: string
  state?: 'failed' | 'unreachable'
}

export type AdapterLifecycleDeps = {
  env?: NodeJS.ProcessEnv
  readRecords?: (paths: ClaraPaths) => AdapterStateFile
  runtimeState?: (
    kind: AdapterKind,
    record: AdapterInstallRecord,
    paths: ClaraPaths
  ) => AdapterRuntimeState
  runBinary?: BinaryRunner
  docker?: DockerRunner
  performStart?: (record: AdapterInstallRecord, paths: ClaraPaths) => Promise<AdapterOpOutcome>
  performStop?: (record: AdapterInstallRecord, paths: ClaraPaths) => Promise<AdapterOpOutcome>
}

export type AdapterLifecycleOptions = {
  paths: ClaraPaths
  env?: NodeJS.ProcessEnv
  /** Scoped adapter kinds. Omit for the global composition operation. */
  kinds?: readonly AdapterKind[]
  /** Stop/restart without changing persisted intent (used by top-level stop). */
  preserveIntent?: boolean
  deps?: AdapterLifecycleDeps
}

type Resolved = {
  paths: ClaraPaths
  env: NodeJS.ProcessEnv
  deps: AdapterLifecycleDeps
}

function resolveDeps(options: AdapterLifecycleOptions): Resolved {
  return {
    paths: options.paths,
    env: options.env ?? options.deps?.env ?? process.env,
    deps: options.deps ?? {},
  }
}

function recordsFor(ctx: Resolved): AdapterStateFile {
  return (ctx.deps.readRecords ?? readAdapterRecords)(ctx.paths)
}

function runtimeFor(
  ctx: Resolved,
  kind: AdapterKind,
  record: AdapterInstallRecord
): AdapterRuntimeState {
  if (ctx.deps.runtimeState) return ctx.deps.runtimeState(kind, record, ctx.paths)
  return adapterRuntimeState(kind, {
    env: adapterEnv(ctx.paths, kind, ctx.env),
    ...(record.container
      ? {
          container: record.container.name,
          ...(ctx.deps.docker ? { docker: ctx.deps.docker } : {}),
        }
      : {}),
  })
}

function normalizeKinds(kinds: readonly AdapterKind[]): AdapterKind[] {
  const wanted = new Set(kinds)
  return ADAPTER_KINDS.filter((kind) => wanted.has(kind))
}

function applyIntent(ctx: Resolved, kinds: readonly AdapterKind[], desired: boolean): void {
  if (kinds.length === 0) return
  updateComposition(
    ctx.paths,
    (current) => kinds.reduce((next, kind) => withAdapterIntent(next, kind, desired), current),
    ctx.env
  )
}

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

async function defaultStart(
  ctx: Resolved,
  record: AdapterInstallRecord
): Promise<AdapterOpOutcome> {
  try {
    if (record.container) {
      const result = ctx.deps.docker
        ? startContainer(record.container.name, ctx.deps.docker)
        : startContainer(record.container.name)
      return result.code === 0
        ? { ok: true }
        : { ok: false, error: result.stderr.trim() || `docker start exited ${result.code}` }
    }
    if (!existsSync(adapterEntryPath(record))) {
      return {
        ok: false,
        state: 'unreachable',
        error: `missing adapter entry ${adapterEntryPath(record)}`,
      }
    }
    const result = await runAdapterCommand(
      {
        paths: ctx.paths,
        ...(ctx.deps.runBinary ? { runBinary: ctx.deps.runBinary } : {}),
      },
      adapterCommand(record),
      ['start'],
      record.kind,
      { capture: true }
    )
    return result.code === 0
      ? { ok: true }
      : { ok: false, error: result.stderr.trim() || `adapter start exited ${result.code}` }
  } catch (cause) {
    return { ok: false, error: errorText(cause) }
  }
}

async function defaultStop(ctx: Resolved, record: AdapterInstallRecord): Promise<AdapterOpOutcome> {
  try {
    if (record.container) {
      const result = ctx.deps.docker
        ? stopContainer(record.container.name, ctx.deps.docker)
        : stopContainer(record.container.name)
      return result.code === 0
        ? { ok: true }
        : { ok: false, error: result.stderr.trim() || `docker stop exited ${result.code}` }
    }
    disableAdapterLoginService(record.kind, ctx.env)
    if (!existsSync(adapterEntryPath(record))) {
      return { ok: true, already: true }
    }
    const result = await runAdapterCommand(
      {
        paths: ctx.paths,
        ...(ctx.deps.runBinary ? { runBinary: ctx.deps.runBinary } : {}),
      },
      adapterCommand(record),
      ['stop'],
      record.kind,
      { capture: true }
    )
    return result.code === 0
      ? { ok: true }
      : { ok: false, error: result.stderr.trim() || `adapter stop exited ${result.code}` }
  } catch (cause) {
    return { ok: false, error: errorText(cause) }
  }
}

/** Best-effort disable of an adapter-installed user login service. */
export function disableAdapterLoginService(
  kind: AdapterKind,
  env: NodeJS.ProcessEnv = process.env
): void {
  if (process.platform === 'linux') {
    const configHome = env.XDG_CONFIG_HOME?.trim() || join(env.HOME || homedir(), '.config')
    const unit = join(configHome, 'systemd', 'user', `clara-adapter-${kind}.service`)
    if (existsSync(unit)) {
      spawnSync('systemctl', ['--user', 'disable', '--now', `clara-adapter-${kind}`], {
        stdio: 'ignore',
        timeout: 10_000,
      })
    }
  }
  if (process.platform === 'darwin') {
    const home = env.HOME || homedir()
    const plist = join(home, 'Library', 'LaunchAgents', `ai.clara.adapter-${kind}.plist`)
    if (existsSync(plist)) {
      spawnSync('launchctl', ['unload', '-w', plist], { stdio: 'ignore', timeout: 10_000 })
    }
  }
}

async function startOne(
  ctx: Resolved,
  kind: AdapterKind,
  desired: boolean
): Promise<LifecycleItemResult> {
  const record = recordsFor(ctx).adapters[kind]
  if (!record) {
    return {
      kind: 'adapter',
      name: kind,
      state: 'failed',
      desired,
      already: false,
      error: `${kind} adapter is not installed`,
    }
  }
  const current = runtimeFor(ctx, kind, record)
  if (current === 'running') {
    return { kind: 'adapter', name: kind, state: 'running', desired, already: true }
  }
  const outcome = ctx.deps.performStart
    ? await ctx.deps.performStart(record, ctx.paths)
    : await defaultStart(ctx, record)
  if (!outcome.ok) {
    return {
      kind: 'adapter',
      name: kind,
      state: outcome.state ?? 'failed',
      desired,
      already: false,
      ...(outcome.error ? { error: outcome.error } : {}),
    }
  }
  return {
    kind: 'adapter',
    name: kind,
    state: 'running',
    desired,
    already: outcome.already === true,
  }
}

async function stopOne(
  ctx: Resolved,
  kind: AdapterKind,
  desired: boolean
): Promise<LifecycleItemResult> {
  const record = recordsFor(ctx).adapters[kind]
  if (!record) {
    return { kind: 'adapter', name: kind, state: 'stopped', desired, already: true }
  }
  const current = runtimeFor(ctx, kind, record)
  if (current === 'stopped') {
    return { kind: 'adapter', name: kind, state: 'stopped', desired, already: true }
  }
  const outcome = ctx.deps.performStop
    ? await ctx.deps.performStop(record, ctx.paths)
    : await defaultStop(ctx, record)
  if (!outcome.ok) {
    return {
      kind: 'adapter',
      name: kind,
      state: outcome.state ?? 'failed',
      desired,
      already: false,
      ...(outcome.error ? { error: outcome.error } : {}),
    }
  }
  return {
    kind: 'adapter',
    name: kind,
    state: 'stopped',
    desired,
    already: outcome.already === true,
  }
}

export async function startAdapters(options: AdapterLifecycleOptions): Promise<LifecycleResult> {
  const ctx = resolveDeps(options)
  const scoped = options.kinds !== undefined
  const targets = scoped
    ? normalizeKinds(options.kinds ?? [])
    : desiredAdapters(readComposition(ctx.paths, ctx.env))
  if (scoped && !options.preserveIntent) applyIntent(ctx, targets, true)
  const composition = readComposition(ctx.paths, ctx.env)
  const items: LifecycleItemResult[] = []
  for (const kind of targets) {
    items.push(await startOne(ctx, kind, adapterDesired(composition, kind) || scoped))
  }
  return lifecycleResult('start', 'adapters', items)
}

export async function stopAdapters(options: AdapterLifecycleOptions): Promise<LifecycleResult> {
  const ctx = resolveDeps(options)
  const scoped = options.kinds !== undefined
  const preserve = options.preserveIntent ?? !scoped
  const targets = scoped
    ? normalizeKinds(options.kinds ?? [])
    : ADAPTER_KINDS.filter((kind) => recordsFor(ctx).adapters[kind] !== undefined)
  if (!preserve) applyIntent(ctx, targets, false)
  const composition = readComposition(ctx.paths, ctx.env)
  const items: LifecycleItemResult[] = []
  for (const kind of targets) {
    items.push(await stopOne(ctx, kind, adapterDesired(composition, kind)))
  }
  const survivors = items.filter((item) => item.state === 'failed').map((item) => item.name)
  return lifecycleResult('stop', 'adapters', items, { survivors })
}

export async function restartAdapters(options: AdapterLifecycleOptions): Promise<LifecycleResult> {
  const ctx = resolveDeps(options)
  const scoped = options.kinds !== undefined
  const targets = scoped
    ? normalizeKinds(options.kinds ?? [])
    : desiredAdapters(readComposition(ctx.paths, ctx.env))
  if (scoped && !options.preserveIntent) applyIntent(ctx, targets, true)
  const composition = readComposition(ctx.paths, ctx.env)
  const items: LifecycleItemResult[] = []
  const survivors: string[] = []
  for (const kind of targets) {
    const desired = adapterDesired(composition, kind) || scoped
    const record = recordsFor(ctx).adapters[kind]
    if (!record) {
      items.push({
        kind: 'adapter',
        name: kind,
        state: 'failed',
        desired,
        already: false,
        error: `${kind} adapter is not installed`,
      })
      continue
    }
    const current = runtimeFor(ctx, kind, record)
    if (current !== 'stopped') {
      const stopped = await stopOne(ctx, kind, desired)
      if (stopped.state === 'failed') {
        items.push({ ...stopped })
        survivors.push(kind)
        continue
      }
    }
    items.push({ ...(await startOne(ctx, kind, desired)), already: false })
  }
  return lifecycleResult('restart', 'adapters', items, { survivors })
}
