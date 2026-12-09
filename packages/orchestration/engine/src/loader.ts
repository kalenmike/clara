import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Limits, PermissionRule, StepPolicy } from '@clara/policy'
import { parseMarkdownDocument, parseYamlRecord } from './frontmatter.ts'
import type {
  AgentDefinition,
  CompiledNode,
  CompiledRecovery,
  CompiledRoute,
  CompiledRun,
  ImportSpec,
  LoadedCatalog,
  LoadedPackage,
  ModelSelection,
  PackageEntry,
  PackageManifest,
  PackageOverrides,
  PipelineDefinition,
  RouteDefinition,
  RouterDefinition,
  RoutingOverrides,
  ScriptDefinition,
  ScriptResultMode,
  ScriptSpec,
  StepDefinition,
  WorkspaceBinding,
  WorkspaceOverrides,
  WrapperDefinition,
} from './types.ts'

export interface LoadOptions {
  stdDir?: string
  maxImportDepth?: number
}

export class OrchestrationError extends Error {
  readonly path: string
  constructor(path: string, message: string) {
    super(`${path}: ${message}`)
    this.name = 'OrchestrationError'
    this.path = path
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined
}

function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function bool(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function normalizeEntry(value: unknown, path: string): PackageEntry {
  if (value === undefined) return {}
  if (typeof value === 'string') {
    if (!value.trim()) throw new OrchestrationError(path, 'entry must not be empty')
    return { pipeline: value }
  }
  if (!isRecord(value)) throw new OrchestrationError(path, 'entry must be a string or object')
  const pipeline = str(value.pipeline)
  const router = str(value.router)
  if (!pipeline && !router) throw new OrchestrationError(path, 'entry needs pipeline or router')
  return { ...(pipeline ? { pipeline } : {}), ...(router ? { router } : {}) }
}

function normalizeImports(
  value: unknown,
  path: string
): Record<string, Array<ImportSpec | string>> {
  if (value === undefined) return {}
  if (!isRecord(value)) throw new OrchestrationError(path, 'imports must be an object')
  const result: Record<string, Array<ImportSpec | string>> = {}
  for (const [namespace, raw] of Object.entries(value)) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(namespace)) {
      throw new OrchestrationError(path, `import namespace "${namespace}" is invalid`)
    }
    result[namespace] = list(raw).map((item) => {
      if (typeof item === 'string') return item
      if (!isRecord(item)) throw new OrchestrationError(path, `imports.${namespace}: invalid entry`)
      const entryPath = str(item.path)
      if (!entryPath) throw new OrchestrationError(path, `imports.${namespace}: path is required`)
      return {
        path: entryPath,
        ...(Array.isArray(item.select)
          ? { select: item.select.filter((name): name is string => typeof name === 'string') }
          : {}),
        ...(str(item.wrap) ? { wrap: String(item.wrap) } : {}),
      }
    })
  }
  return result
}

function optionalString(
  raw: Record<string, unknown>,
  key: string,
  source: string,
  path: string
): string | undefined {
  if (!(key in raw)) return undefined
  const value = str(raw[key])
  if (!value) throw new OrchestrationError(source, `${path}.${key} must be a non-empty string`)
  return value
}

function assertKnownKeys(
  raw: Record<string, unknown>,
  allowed: readonly string[],
  source: string,
  path: string
): void {
  for (const key of Object.keys(raw)) {
    if (!allowed.includes(key)) {
      throw new OrchestrationError(source, `${path}.${key} is not supported`)
    }
  }
}

function normalizeModelSelection(
  raw: Record<string, unknown>,
  source: string,
  path: string
): ModelSelection {
  assertKnownKeys(raw, ['adapter', 'model', 'provider'], source, path)
  return {
    ...(optionalString(raw, 'adapter', source, path) ? { adapter: String(raw.adapter) } : {}),
    ...(optionalString(raw, 'model', source, path) ? { model: String(raw.model) } : {}),
    ...(optionalString(raw, 'provider', source, path) ? { provider: String(raw.provider) } : {}),
  }
}

function normalizeOverrides(value: unknown, source: string): WorkspaceOverrides {
  if (value === undefined) return {}
  if (!isRecord(value)) throw new OrchestrationError(source, 'overrides must be an object')
  const result: WorkspaceOverrides = {}
  for (const [ref, raw] of Object.entries(value)) {
    const path = `overrides.${ref}`
    const parsed = parseRef(ref)
    if (!parsed.namespace || parsed.pipeline) {
      throw new OrchestrationError(
        source,
        `${path} must be namespace:package, for example std:software`
      )
    }
    if (!isRecord(raw)) throw new OrchestrationError(source, `${path} must be an object`)
    assertKnownKeys(raw, ['defaults', 'pipelines', 'agents'], source, path)
    const override: PackageOverrides = {}
    if (raw.defaults !== undefined) {
      if (!isRecord(raw.defaults)) {
        throw new OrchestrationError(source, `${path}.defaults must be an object`)
      }
      override.defaults = normalizeModelSelection(raw.defaults, source, `${path}.defaults`)
    }
    if (raw.pipelines !== undefined) {
      if (!isRecord(raw.pipelines)) {
        throw new OrchestrationError(source, `${path}.pipelines must be an object`)
      }
      override.pipelines = {}
      for (const [id, patch] of Object.entries(raw.pipelines)) {
        const pipelinePath = `${path}.pipelines.${id}`
        if (!isRecord(patch)) {
          throw new OrchestrationError(source, `${pipelinePath} must be an object`)
        }
        assertKnownKeys(
          patch,
          ['default_adapter', 'default_model', 'default_provider'],
          source,
          pipelinePath
        )
        override.pipelines[id] = {
          ...(optionalString(patch, 'default_adapter', source, pipelinePath)
            ? { default_adapter: String(patch.default_adapter) }
            : {}),
          ...(optionalString(patch, 'default_model', source, pipelinePath)
            ? { default_model: String(patch.default_model) }
            : {}),
          ...(optionalString(patch, 'default_provider', source, pipelinePath)
            ? { default_provider: String(patch.default_provider) }
            : {}),
        }
      }
    }
    if (raw.agents !== undefined) {
      if (!isRecord(raw.agents)) {
        throw new OrchestrationError(source, `${path}.agents must be an object`)
      }
      override.agents = {}
      for (const [name, patch] of Object.entries(raw.agents)) {
        const agentPath = `${path}.agents.${name}`
        if (!isRecord(patch)) {
          throw new OrchestrationError(source, `${agentPath} must be an object`)
        }
        override.agents[name] = normalizeModelSelection(patch, source, agentPath)
      }
    }
    result[ref] = override
  }
  return result
}

function normalizeManifest(raw: Record<string, unknown>, source: string): PackageManifest {
  const id = str(raw.id) ?? basename(dirname(source))
  if (!id) throw new OrchestrationError(source, 'id is required')
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) {
    throw new OrchestrationError(source, 'id must be lowercase letters, digits, and dashes')
  }
  const name = str(raw.name) ?? id
  const version = num(raw.version) ?? 1
  if (!Number.isInteger(version) || version < 1) {
    throw new OrchestrationError(source, 'version must be a positive integer')
  }
  const defaults = isRecord(raw.defaults) ? raw.defaults : {}
  const defaultAdapter = str(defaults.adapter) ?? str(raw.default_adapter)
  const defaultModel = str(defaults.model) ?? str(raw.default_model)
  const defaultProvider = str(defaults.provider) ?? str(raw.default_provider)
  const router = isRecord(raw.router)
    ? {
        ...(str(raw.router.path) ? { path: String(raw.router.path) } : {}),
        ...(str(raw.router.id) ? { id: String(raw.router.id) } : {}),
        ...(str(raw.router.strategy)
          ? { strategy: String(raw.router.strategy) as RouterDefinition['strategy'] }
          : {}),
        ...(Array.isArray(raw.router.routes) ? { routes: normalizeRoutes(raw.router.routes) } : {}),
      }
    : undefined

  return {
    schemaVersion: num(raw.schemaVersion),
    id,
    name,
    version,
    ...(str(raw.description) ? { description: String(raw.description) } : {}),
    ...(bool(raw.is_active) !== undefined ? { is_active: Boolean(raw.is_active) } : {}),
    ...(raw.entry !== undefined ? { entry: normalizeEntry(raw.entry, source) } : {}),
    imports: normalizeImports(raw.imports, source),
    ...(defaultAdapter || defaultModel || defaultProvider || Object.keys(defaults).length
      ? {
          defaults: {
            ...(defaultAdapter ? { adapter: defaultAdapter } : {}),
            ...(defaultModel ? { model: defaultModel } : {}),
            ...(defaultProvider ? { provider: defaultProvider } : {}),
            ...(str(defaults.agent_dir) ? { agent_dir: String(defaults.agent_dir) } : {}),
            ...(str(defaults.script_dir) ? { script_dir: String(defaults.script_dir) } : {}),
            ...(str(defaults.enforcement)
              ? {
                  enforcement: String(defaults.enforcement) as NonNullable<
                    PackageManifest['defaults']
                  >['enforcement'],
                }
              : {}),
          },
        }
      : {}),
    ...(router ? { router } : {}),
    ...(isRecord(raw.pipelines)
      ? { pipelines: raw.pipelines as Record<string, PipelineDefinition> }
      : {}),
    ...(isRecord(raw.wrappers)
      ? { wrappers: raw.wrappers as Record<string, WrapperDefinition> }
      : {}),
    source,
  }
}

function normalizeRoutes(value: unknown): RouteDefinition[] {
  return list(value).flatMap((item) => {
    if (!isRecord(item)) return []
    const when = str(item.when) ?? str(item.route)
    const run = str(item.run)
    if (!when || !run) return []
    return [
      {
        when,
        run,
        ...(str(item.criteria) ? { criteria: String(item.criteria) } : {}),
        ...(str(item.description) ? { description: String(item.description) } : {}),
      },
    ]
  })
}

function renderRouteList(routes: RouteDefinition[]): string {
  return routes
    .map((route) => {
      const criteria = (route.criteria ?? route.description)?.replace(/\s+/g, ' ').trim()
      return criteria ? `- \`${route.when}\` — ${criteria}` : `- \`${route.when}\``
    })
    .join('\n')
}

function renderRouterPrompt(instructions: string, routes: RouteDefinition[]): string {
  const list = renderRouteList(routes)
  if (!list) return instructions
  if (instructions.includes('[ROUTES]')) {
    return instructions.split('[ROUTES]').join(list)
  }
  return instructions.trim()
    ? `${instructions.trimEnd()}\n\n## Routes\n\n${list}`
    : `## Routes\n\n${list}`
}

function normalizeWiring(
  value: unknown,
  field: string,
  source: string
): Record<string, string> | undefined {
  if (value === undefined) return undefined
  const result: Record<string, string> = {}
  const add = (label: string, target: string): void => {
    const name = label.trim()
    if (!name) throw new OrchestrationError(source, `${field} has an empty label`)
    const ref = target.trim()
    if (!ref) throw new OrchestrationError(source, `${field}.${name} is empty`)
    if (result[name] !== undefined)
      throw new OrchestrationError(source, `${field}.${name} is declared twice`)
    result[name] = ref
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      if (typeof item !== 'string' || !item.trim())
        throw new OrchestrationError(source, `${field} entries must be non-empty strings`)
      add(item, item)
    }
    return result
  }
  if (isRecord(value)) {
    for (const [label, item] of Object.entries(value)) {
      if (typeof item !== 'string')
        throw new OrchestrationError(source, `${field}.${label} must be a step name or path`)
      add(label, item)
    }
    return result
  }
  throw new OrchestrationError(source, `${field} must be a list or a mapping`)
}

function stringRecord(
  value: unknown,
  source: string,
  path: string
): Record<string, string> | undefined {
  if (value === undefined) return undefined
  if (!isRecord(value)) throw new OrchestrationError(source, `${path} must be an object`)
  const result: Record<string, string> = {}
  for (const [key, item] of Object.entries(value)) {
    if (typeof item !== 'string') {
      throw new OrchestrationError(source, `${path}.${key} must be a string`)
    }
    result[key] = item
  }
  return result
}

function stringList(value: unknown, source: string, path: string): string[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    throw new OrchestrationError(source, `${path} must be a list of strings`)
  }
  return value as string[]
}

function numberList(value: unknown, source: string, path: string): number[] | undefined {
  if (value === undefined) return undefined
  if (
    !Array.isArray(value) ||
    value.some((item) => typeof item !== 'number' || !Number.isFinite(item))
  ) {
    throw new OrchestrationError(source, `${path} must be a list of numbers`)
  }
  return value as number[]
}

function positiveNumber(value: unknown, source: string, path: string): number | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new OrchestrationError(source, `${path} must be a positive number`)
  }
  return value
}

const RESULT_MODES: ScriptResultMode[] = ['auto', 'json', 'text', 'exit', 'tail']

function resultMode(value: unknown, source: string, path: string): ScriptResultMode | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string' || !RESULT_MODES.includes(value as ScriptResultMode)) {
    throw new OrchestrationError(source, `${path} must be one of ${RESULT_MODES.join(', ')}`)
  }
  return value as ScriptResultMode
}

function normalizeStep(raw: unknown, source: string, index: number): StepDefinition {
  if (!isRecord(raw)) throw new OrchestrationError(source, `steps[${index}] must be an object`)
  const name = str(raw.name) ?? str(raw.id)
  if (!name) throw new OrchestrationError(source, `steps[${index}].name is required`)
  const type = (str(raw.type) ?? (raw.steps ? 'group' : 'agent')) as StepDefinition['type']
  if (!['agent', 'script', 'pipeline', 'router', 'group'].includes(type)) {
    throw new OrchestrationError(source, `steps[${index}].type is invalid`)
  }
  if (type === 'script') {
    if (raw.prompt !== undefined) {
      throw new OrchestrationError(
        source,
        `steps[${index}].prompt is not supported on a script step`
      )
    }
    if (raw.model !== undefined || raw.provider !== undefined) {
      throw new OrchestrationError(
        source,
        `steps[${index}].model and provider are not supported on a script step`
      )
    }
    if (raw.script !== undefined && raw.command !== undefined) {
      throw new OrchestrationError(
        source,
        `steps[${index}] must set either script or command, not both`
      )
    }
    if (raw.script === undefined && raw.command === undefined) {
      throw new OrchestrationError(source, `steps[${index}] script step needs script or command`)
    }
  } else if (raw.command !== undefined || raw.script !== undefined) {
    throw new OrchestrationError(
      source,
      `steps[${index}].script and command are only supported on a script step`
    )
  }
  const inputs = normalizeWiring(raw.inputs, `steps[${index}].inputs`, source)
  const artifacts = normalizeWiring(raw.artifacts, `steps[${index}].artifacts`, source)
  const env = stringRecord(raw.env, source, `steps[${index}].env`)
  const passEnv = stringList(raw.pass_env, source, `steps[${index}].pass_env`)
  const successCodes = numberList(raw.success_codes, source, `steps[${index}].success_codes`)
  const mode = resultMode(raw.result_mode, source, `steps[${index}].result_mode`)
  const timeoutSeconds = positiveNumber(
    raw.timeout_seconds,
    source,
    `steps[${index}].timeout_seconds`
  )
  const maxOutputBytes = positiveNumber(
    raw.max_output_bytes,
    source,
    `steps[${index}].max_output_bytes`
  )
  const onFailureRaw = isRecord(raw.on_failure) ? raw.on_failure : undefined
  const onFailureMaxCycles =
    onFailureRaw?.max_cycles === undefined ? undefined : num(onFailureRaw.max_cycles)
  if (onFailureRaw?.max_cycles !== undefined && onFailureMaxCycles === undefined) {
    throw new OrchestrationError(source, `steps[${index}].on_failure.max_cycles must be a number`)
  }
  const onFailure = onFailureRaw
    ? {
        ...(onFailureMaxCycles !== undefined ? { max_cycles: onFailureMaxCycles } : {}),
        ...(bool(onFailureRaw.retry) !== undefined ? { retry: Boolean(onFailureRaw.retry) } : {}),
        steps: Array.isArray(onFailureRaw.steps)
          ? onFailureRaw.steps.map((step, child) => normalizeStep(step, source, child))
          : [],
      }
    : undefined
  return {
    name,
    type,
    ...(str(raw.title) ? { title: String(raw.title) } : {}),
    ...(str(raw.description) ? { description: String(raw.description) } : {}),
    ...(str(raw.prompt) ? { prompt: String(raw.prompt) } : {}),
    ...(str(raw.agent) ? { agent: String(raw.agent) } : {}),
    ...(str(raw.script) ? { script: String(raw.script) } : {}),
    ...(str(raw.command) ? { command: String(raw.command) } : {}),
    ...(str(raw.interpreter) ? { interpreter: String(raw.interpreter) } : {}),
    ...(str(raw.cwd) ? { cwd: String(raw.cwd) } : {}),
    ...(env ? { env } : {}),
    ...(passEnv ? { pass_env: passEnv } : {}),
    ...(timeoutSeconds !== undefined ? { timeout_seconds: timeoutSeconds } : {}),
    ...(successCodes ? { success_codes: successCodes } : {}),
    ...(mode ? { result_mode: mode } : {}),
    ...(maxOutputBytes !== undefined ? { max_output_bytes: maxOutputBytes } : {}),
    ...(str(raw.ref) ? { ref: String(raw.ref) } : {}),
    ...(str(raw.path) ? { path: String(raw.path) } : {}),
    ...(inputs ? { inputs } : {}),
    ...(artifacts ? { artifacts } : {}),
    ...(bool(raw.request) !== undefined ? { request: Boolean(raw.request) } : {}),
    ...(Array.isArray(raw.routes) ? { routes: normalizeRoutes(raw.routes) } : {}),
    ...(str(raw.strategy) ? { strategy: String(raw.strategy) as StepDefinition['strategy'] } : {}),
    ...(Array.isArray(raw.steps)
      ? { steps: raw.steps.map((step, child) => normalizeStep(step, source, child)) }
      : {}),
    ...(bool(raw.background) !== undefined ? { background: Boolean(raw.background) } : {}),
    ...(str(raw.adapter) ? { adapter: String(raw.adapter) } : {}),
    ...(str(raw.model) ? { model: String(raw.model) } : {}),
    ...(str(raw.provider) ? { provider: String(raw.provider) } : {}),
    ...(Array.isArray(raw.permissions) ? { permissions: raw.permissions as PermissionRule[] } : {}),
    ...(isRecord(raw.policy) ? { policy: raw.policy as StepPolicy } : {}),
    ...(isRecord(raw.limits) ? { limits: raw.limits as Limits } : {}),
    ...(isRecord(raw.retries) ? { retries: raw.retries as { auto_attempts?: number } } : {}),
    ...(onFailure ? { on_failure: onFailure } : {}),
    ...(str(raw.enforcement)
      ? { enforcement: String(raw.enforcement) as StepDefinition['enforcement'] }
      : {}),
    ...(isRecord(raw.requires)
      ? {
          requires: {
            ...(str(raw.requires.adapter) ? { adapter: String(raw.requires.adapter) } : {}),
            ...(str(raw.requires.runner) ? { runner: String(raw.requires.runner) } : {}),
            ...(Array.isArray(raw.requires.capabilities)
              ? {
                  capabilities: raw.requires.capabilities.filter(
                    (item): item is string => typeof item === 'string'
                  ),
                }
              : {}),
          },
        }
      : {}),
  }
}

function normalizePipeline(
  raw: Record<string, unknown>,
  id: string,
  source: string
): PipelineDefinition {
  const steps = list(raw.steps).map((step, index) => normalizeStep(step, source, index))
  if (!steps.length) throw new OrchestrationError(source, `pipeline ${id} has no steps`)
  return {
    id,
    name: str(raw.name) ?? id,
    version: num(raw.version) ?? 1,
    ...(str(raw.description) ? { description: String(raw.description) } : {}),
    ...(str(raw.default_adapter) ? { default_adapter: String(raw.default_adapter) } : {}),
    ...(str(raw.default_model) ? { default_model: String(raw.default_model) } : {}),
    ...(str(raw.default_provider) ? { default_provider: String(raw.default_provider) } : {}),
    ...(str(raw.enforcement)
      ? { enforcement: String(raw.enforcement) as PipelineDefinition['enforcement'] }
      : {}),
    ...(isRecord(raw.policy) ? { policy: raw.policy as StepPolicy } : {}),
    ...(isRecord(raw.limits) ? { limits: raw.limits as Limits } : {}),
    ...(isRecord(raw.requires) ? { requires: raw.requires as PipelineDefinition['requires'] } : {}),
    ...(isRecord(raw.notification)
      ? { notification: raw.notification as PipelineDefinition['notification'] }
      : {}),
    steps,
    source,
  }
}

function normalizeWrapper(raw: unknown, id: string, source: string): WrapperDefinition {
  if (!isRecord(raw)) throw new OrchestrationError(source, `wrapper ${id} must be an object`)
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) {
    throw new OrchestrationError(
      source,
      `wrapper id "${id}" must be lowercase letters, digits, and dashes`
    )
  }
  const workspaceRaw = isRecord(raw.workspace) ? raw.workspace : undefined
  if (workspaceRaw) {
    assertKnownKeys(workspaceRaw, ['from', 'field'], source, `wrappers.${id}.workspace`)
  }
  const from = workspaceRaw ? str(workspaceRaw.from) : undefined
  if (workspaceRaw && !from) {
    throw new OrchestrationError(source, `wrappers.${id}.workspace.from is required`)
  }
  const field = workspaceRaw ? str(workspaceRaw.field) : undefined
  const steps = (value: unknown, key: string): StepDefinition[] => {
    if (value === undefined) return []
    if (!Array.isArray(value)) {
      throw new OrchestrationError(source, `wrappers.${id}.${key} must be a list`)
    }
    return value.map((step, index) => normalizeStep(step, source, index))
  }
  const before = steps(raw.before, 'before')
  const after = steps(raw.after, 'after')
  const cleanup = steps(raw.cleanup, 'cleanup')
  if (!before.length && !after.length && !cleanup.length) {
    throw new OrchestrationError(source, `wrapper ${id} needs before, after, or cleanup steps`)
  }
  const workspace: WorkspaceBinding | undefined =
    workspaceRaw && from ? { from, ...(field ? { field } : {}) } : undefined
  if (workspace && !before.length) {
    throw new OrchestrationError(
      source,
      `wrapper ${id} declares a workspace but has no before steps to resolve it`
    )
  }
  return {
    id,
    ...(str(raw.name) ? { name: String(raw.name) } : {}),
    ...(str(raw.description) ? { description: String(raw.description) } : {}),
    ...(workspace ? { workspace } : {}),
    before,
    after,
    cleanup,
    source,
  }
}

function loadWrapperFile(path: string): WrapperDefinition {
  const raw = parseYamlRecord(readFileSync(path, 'utf8'), path)
  const id = str(raw.id) ?? basename(path, extname(path))
  return normalizeWrapper(raw, id, path)
}

function loadPipelineFile(path: string): Map<string, PipelineDefinition> {
  const raw = parseYamlRecord(readFileSync(path, 'utf8'), path)
  const pipelines = new Map<string, PipelineDefinition>()
  if (isRecord(raw.pipelines)) {
    for (const [id, definition] of Object.entries(raw.pipelines)) {
      if (!isRecord(definition))
        throw new OrchestrationError(path, `pipelines.${id} must be an object`)
      pipelines.set(id, normalizePipeline(definition, id, path))
    }
    return pipelines
  }
  const id = str(raw.id)
  if (!id) throw new OrchestrationError(path, 'pipeline file needs id or a pipelines map')
  pipelines.set(id, normalizePipeline(raw, id, path))
  return pipelines
}

function loadRouterFile(path: string): RouterDefinition {
  const document = parseMarkdownDocument(readFileSync(path, 'utf8'), path)
  const data = document.data
  const id = str(data.id) ?? basename(path, extname(path))
  return {
    id,
    ...(str(data.description) ? { description: String(data.description) } : {}),
    ...(str(data.adapter) ? { adapter: String(data.adapter) } : {}),
    ...(str(data.model) ? { model: String(data.model) } : {}),
    ...(str(data.provider) ? { provider: String(data.provider) } : {}),
    ...(str(data.strategy)
      ? { strategy: String(data.strategy) as RouterDefinition['strategy'] }
      : {}),
    instructions: document.body,
    routes: normalizeRoutes(data.routes),
    ...(Array.isArray(data.permissions)
      ? { permissions: data.permissions as PermissionRule[] }
      : {}),
    ...(isRecord(data.policy) ? { policy: data.policy as StepPolicy } : {}),
    ...(isRecord(data.limits) ? { limits: data.limits as Limits } : {}),
    ...(str(data.enforcement)
      ? { enforcement: String(data.enforcement) as RouterDefinition['enforcement'] }
      : {}),
    ...(isRecord(data.requires) ? { requires: data.requires as RouterDefinition['requires'] } : {}),
    source: path,
  }
}

function loadAgentFile(path: string, agentRoot: string): AgentDefinition {
  const document = parseMarkdownDocument(readFileSync(path, 'utf8'), path)
  const data = document.data
  const relativePath = relative(agentRoot, path).replace(/\\/g, '/')
  const name = str(data.id) ?? relativePath.replace(/\.(md|markdown)$/i, '')
  return {
    name,
    ...(str(data.description) ? { description: String(data.description) } : {}),
    prompt: document.body,
    ...(str(data.adapter) ? { adapter: String(data.adapter) } : {}),
    ...(str(data.model) ? { model: String(data.model) } : {}),
    ...(str(data.provider) ? { provider: String(data.provider) } : {}),
    ...(Array.isArray(data.permissions)
      ? { permissions: data.permissions as PermissionRule[] }
      : {}),
    ...(isRecord(data.policy) ? { policy: data.policy as StepPolicy } : {}),
    ...(isRecord(data.limits) ? { limits: data.limits as Limits } : {}),
    ...(isRecord(data.retries) ? { retries: data.retries as AgentDefinition['retries'] } : {}),
    source: path,
  }
}

function loadScriptFile(path: string, scriptRoot: string): ScriptDefinition {
  const raw = parseYamlRecord(readFileSync(path, 'utf8'), path)
  const relativePath = relative(scriptRoot, path).replace(/\\/g, '/')
  const name = str(raw.name) ?? str(raw.id) ?? relativePath.replace(/\.(ya?ml)$/i, '')
  const command = str(raw.command)
  if (!command) throw new OrchestrationError(path, 'script command is required')
  const env = stringRecord(raw.env, path, 'env')
  const passEnv = stringList(raw.pass_env, path, 'pass_env')
  const successCodes = numberList(raw.success_codes, path, 'success_codes')
  const mode = resultMode(raw.result_mode, path, 'result_mode')
  const timeoutSeconds = positiveNumber(raw.timeout_seconds, path, 'timeout_seconds')
  const maxOutputBytes = positiveNumber(raw.max_output_bytes, path, 'max_output_bytes')
  return {
    name,
    ...(str(raw.description) ? { description: String(raw.description) } : {}),
    command,
    ...(str(raw.interpreter) ? { interpreter: String(raw.interpreter) } : {}),
    ...(str(raw.cwd) ? { cwd: String(raw.cwd) } : {}),
    ...(env ? { env } : {}),
    ...(passEnv ? { passEnv } : {}),
    ...(timeoutSeconds !== undefined ? { timeoutSeconds } : {}),
    ...(successCodes ? { successCodes } : {}),
    ...(mode ? { resultMode: mode } : {}),
    ...(maxOutputBytes !== undefined ? { maxOutputBytes } : {}),
    source: path,
  }
}

function yamlFiles(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((file) => file.endsWith('.yml') || file.endsWith('.yaml'))
    .sort()
    .map((file) => join(dir, file))
}

function markdownFiles(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((file) => file.endsWith('.md') || file.endsWith('.markdown'))
    .sort()
    .map((file) => join(dir, file))
}

function indexPath(path: string): string {
  if (existsSync(path) && statSync(path).isDirectory()) {
    for (const name of ['index.yml', 'index.yaml']) {
      const candidate = join(path, name)
      if (existsSync(candidate)) return candidate
    }
    throw new OrchestrationError(path, 'no index.yml or index.yaml')
  }
  return path
}

/**
 * The Bun executable extracts its embedded assets to a cache directory and
 * points here. A source checkout and the Node bundle resolve beside the module
 * instead.
 */
function configuredAssetsDir(): string | undefined {
  const configured =
    process.env.CLARA_ENGINE_ASSETS_DIR?.trim() ||
    process.env.CLARA_ORCHESTRATION_ASSETS_DIR?.trim()
  return configured ? resolve(configured) : undefined
}

/**
 * The standard packages ship with the engine. A source checkout resolves them
 * next to this module; a bundled service resolves the copy placed beside its
 * bundle, or the extracted copy named by `CLARA_ENGINE_ASSETS_DIR`.
 */
export function bundledStdDir(): string | undefined {
  const configured = configuredAssetsDir()
  if (configured) {
    const candidate = join(configured, 'std')
    if (existsSync(candidate)) return resolve(candidate)
  }
  for (const candidate of [
    fileURLToPath(new URL('../std/', import.meta.url)),
    fileURLToPath(new URL('./std/', import.meta.url)),
  ]) {
    if (existsSync(candidate)) return resolve(candidate)
  }
  return
}

/**
 * A workspace owns its routing config in `orchestration/index.yml`, beside the
 * packages it imports. Discovery is opt-in: without the file, the engine keeps
 * using the explicit config or the bundled default.
 */
export function workspaceConfigPath(workspace: string): string | undefined {
  const candidate = join(resolve(workspace), 'orchestration', 'index.yml')
  return existsSync(candidate) ? candidate : undefined
}

/**
 * The default routing config ships with the engine. A source checkout resolves
 * it next to this module; a bundled service resolves the copy placed beside its
 * bundle, or the extracted copy named by `CLARA_ENGINE_ASSETS_DIR`.
 */
export function defaultConfigPath(): string | undefined {
  const configured = configuredAssetsDir()
  if (configured) {
    const candidate = join(configured, 'default/index.yml')
    if (existsSync(candidate)) return resolve(candidate)
  }
  for (const candidate of [
    fileURLToPath(new URL('../default/index.yml', import.meta.url)),
    fileURLToPath(new URL('./default/index.yml', import.meta.url)),
  ]) {
    if (existsSync(candidate)) return resolve(candidate)
  }
  return
}

function resolveImportPath(
  namespace: string,
  spec: string,
  fromDir: string,
  stdDir: string | undefined
): string {
  if (isAbsolute(spec)) return spec
  if (spec.startsWith('./') || spec.startsWith('../')) return resolve(fromDir, spec)
  if (namespace === 'std' && stdDir) return resolve(stdDir, spec)
  return resolve(fromDir, spec)
}

function syntheticPackage(path: string, spec: ImportSpec): LoadedPackage {
  const raw = parseYamlRecord(readFileSync(path, 'utf8'), path)
  const id = str(raw.id) ?? basename(path, extname(path))
  const pipelines = loadPipelineFile(path)
  const names = spec.select?.length ? new Set(spec.select) : undefined
  const selected = new Map([...pipelines].filter(([name]) => !names || names.has(name)))
  const manifest: PackageManifest = {
    id,
    name: str(raw.name) ?? id,
    version: num(raw.version) ?? 1,
    source: path,
  }
  return {
    manifest,
    dir: dirname(path),
    pipelines: selected,
    routers: new Map(),
    agents: new Map(),
    scripts: new Map(),
    wrappers: new Map(),
    imports: new Map(),
    entry: { pipeline: selected.keys().next().value as string | undefined },
    sources: [path],
  }
}

function loadPackageDirectory(
  directory: string,
  options: LoadOptions,
  stdDir: string | undefined,
  stack: Set<string>,
  depth: number
): LoadedPackage {
  const index = indexPath(directory)
  const manifest = normalizeManifest(parseYamlRecord(readFileSync(index, 'utf8'), index), index)
  if (manifest.is_active === false) {
    throw new OrchestrationError(index, `package ${manifest.id} is not active`)
  }
  const dir = dirname(index)
  const key = resolve(dir)
  if (stack.has(key)) throw new OrchestrationError(index, 'package import cycle detected')
  if (depth > (options.maxImportDepth ?? 8)) {
    throw new OrchestrationError(index, 'package import depth exceeded')
  }
  stack.add(key)

  const routers = new Map<string, RouterDefinition>()
  for (const file of markdownFiles(join(dir, 'routers'))) {
    const router = loadRouterFile(file)
    routers.set(router.id, router)
  }
  const routerDef = manifest.router
  const routerID =
    routerDef?.id ??
    (routerDef?.path ? basename(routerDef.path, extname(routerDef.path)) : undefined)
  if (routerDef) {
    if (!routerID) throw new OrchestrationError(index, 'router.id or router.path is required')
    const existing = routers.get(routerID) ?? {
      id: routerID,
      instructions: '',
      routes: [],
      source: routerDef.path ? resolve(dir, routerDef.path) : index,
    }
    routers.set(routerID, {
      ...existing,
      ...(routerDef.strategy ? { strategy: routerDef.strategy } : {}),
      ...(routerDef.routes ? { routes: routerDef.routes } : {}),
      ...(routerDef.path ? { source: resolve(dir, routerDef.path) } : {}),
    })
  }

  const pipelines = new Map<string, PipelineDefinition>()
  for (const file of yamlFiles(join(dir, 'pipelines'))) {
    for (const [id, pipeline] of loadPipelineFile(file)) pipelines.set(id, pipeline)
  }
  if (manifest.pipelines) {
    for (const [id, raw] of Object.entries(manifest.pipelines)) {
      pipelines.set(id, normalizePipeline(raw as unknown as Record<string, unknown>, id, index))
    }
  }

  const agents = new Map<string, AgentDefinition>()
  const agentDir = manifest.defaults?.agent_dir
    ? resolve(dir, manifest.defaults.agent_dir)
    : join(dir, 'agents')
  for (const file of markdownFiles(agentDir)) {
    const agent = loadAgentFile(file, agentDir)
    agents.set(agent.name, agent)
  }

  const scripts = new Map<string, ScriptDefinition>()
  const scriptDir = manifest.defaults?.script_dir
    ? resolve(dir, manifest.defaults.script_dir)
    : join(dir, 'scripts')
  for (const file of yamlFiles(scriptDir)) {
    const script = loadScriptFile(file, scriptDir)
    scripts.set(script.name, script)
  }

  const wrappers = new Map<string, WrapperDefinition>()
  for (const file of yamlFiles(join(dir, 'wrappers'))) {
    const wrapper = loadWrapperFile(file)
    wrappers.set(wrapper.id, wrapper)
  }
  if (manifest.wrappers) {
    for (const [id, raw] of Object.entries(manifest.wrappers)) {
      wrappers.set(id, normalizeWrapper(raw, id, index))
    }
  }

  const imports = new Map<string, LoadedPackage[]>()
  for (const [namespace, entries] of Object.entries(manifest.imports ?? {})) {
    const loaded: LoadedPackage[] = []
    for (const item of entries) {
      const spec: ImportSpec = typeof item === 'string' ? { path: item } : item
      const target = resolveImportPath(namespace, spec.path, dir, stdDir)
      const candidate = existsSync(target) ? target : indexPath(target)
      const child =
        existsSync(candidate) && statSync(candidate).isDirectory()
          ? loadPackageDirectory(candidate, options, stdDir, stack, depth + 1)
          : syntheticPackage(candidate, spec)
      if (spec.wrap) child.wrap = spec.wrap
      if (spec.select?.length) {
        const allowed = new Set(spec.select)
        child.pipelines = new Map([...child.pipelines].filter(([id]) => allowed.has(id)))
        if (child.entry.pipeline && !child.pipelines.has(child.entry.pipeline)) {
          const first = child.pipelines.keys().next().value as string | undefined
          child.entry = first ? { pipeline: first } : {}
        }
      }
      loaded.push(child)
    }
    imports.set(namespace, loaded)
  }

  const entry: PackageEntry =
    manifest.entry && (manifest.entry.pipeline || manifest.entry.router)
      ? manifest.entry
      : routers.size === 1
        ? { router: routers.keys().next().value as string }
        : pipelines.size === 1
          ? { pipeline: pipelines.keys().next().value as string }
          : {}

  const pkg: LoadedPackage = {
    manifest,
    dir,
    pipelines,
    routers,
    agents,
    scripts,
    wrappers,
    imports,
    entry,
    sources: [
      index,
      ...[...pipelines.values()].flatMap((pipeline) => (pipeline.source ? [pipeline.source] : [])),
      ...[...routers.values()].flatMap((router) => (router.source ? [router.source] : [])),
      ...[...agents.values()].flatMap((agent) => (agent.source ? [agent.source] : [])),
      ...[...scripts.values()].flatMap((script) => (script.source ? [script.source] : [])),
      ...[...wrappers.values()].flatMap((wrapper) => (wrapper.source ? [wrapper.source] : [])),
    ],
  }
  stack.delete(key)
  return pkg
}

function applyOverrides(root: LoadedPackage, overrides: WorkspaceOverrides, source: string): void {
  for (const [ref, override] of Object.entries(overrides)) {
    const parsed = parseRef(ref)
    const target = parsed.namespace
      ? importedPackage(root, parsed.namespace, parsed.alias)
      : undefined
    if (!target) {
      const loaded = [...root.imports.entries()].flatMap(([namespace, packages]) =>
        packages.map((pkg) => `${namespace}:${pkg.manifest.id}`)
      )
      throw new OrchestrationError(
        source,
        `overrides.${ref}: unknown package import${
          loaded.length ? `; loaded imports are ${loaded.join(', ')}` : ''
        }`
      )
    }
    if (override.defaults) {
      target.manifest.defaults = {
        ...(target.manifest.defaults ?? {}),
        ...override.defaults,
      }
    }
    for (const [id, patch] of Object.entries(override.pipelines ?? {})) {
      const pipeline = target.pipelines.get(id)
      if (!pipeline) {
        throw new OrchestrationError(
          source,
          `overrides.${ref}.pipelines.${id}: pipeline not found in ${target.manifest.id}`
        )
      }
      target.pipelines.set(id, { ...pipeline, ...patch })
    }
    for (const [name, patch] of Object.entries(override.agents ?? {})) {
      const agent = target.agents.get(name)
      if (!agent) {
        throw new OrchestrationError(
          source,
          `overrides.${ref}.agents.${name}: agent not found in ${target.manifest.id}`
        )
      }
      target.agents.set(name, { ...agent, ...patch })
    }
  }
}

export function loadCatalog(configPath: string, options: LoadOptions = {}): LoadedCatalog {
  const index = indexPath(resolve(configPath))
  const stdDir = options.stdDir ? resolve(options.stdDir) : bundledStdDir()
  const raw = parseYamlRecord(readFileSync(index, 'utf8'), index)
  const root = loadPackageDirectory(index, options, stdDir, new Set(), 0)
  const packages: LoadedPackage[] = [root]
  const seen = new Set<string>([resolve(root.dir)])
  const visit = (pkg: LoadedPackage): void => {
    for (const entries of pkg.imports.values()) {
      for (const child of entries) {
        const key = resolve(child.dir)
        if (seen.has(key)) continue
        seen.add(key)
        packages.push(child)
        visit(child)
      }
    }
  }
  visit(root)
  applyOverrides(root, normalizeOverrides(raw.overrides, index), index)
  return { root, packages, configPath: index, stdDir }
}

function parseRef(ref: string): { namespace?: string; alias: string; pipeline?: string } {
  const colon = ref.indexOf(':')
  if (colon === -1) {
    const slash = ref.indexOf('/')
    if (slash === -1) return { alias: ref }
    return { alias: ref.slice(0, slash), pipeline: ref.slice(slash + 1) }
  }
  const namespace = ref.slice(0, colon)
  const rest = ref.slice(colon + 1)
  const slash = rest.indexOf('/')
  if (slash === -1) return { namespace, alias: rest }
  return { namespace, alias: rest.slice(0, slash), pipeline: rest.slice(slash + 1) }
}

function importedPackage(
  pkg: LoadedPackage,
  namespace: string,
  alias: string
): LoadedPackage | undefined {
  const entries = pkg.imports.get(namespace)
  return entries?.find((entry) => entry.manifest.id === alias || basename(entry.dir) === alias)
}

interface CompileContext {
  /** Already inside a wrapper; wrappers are not re-entrant. */
  wrapped: boolean
  /** Package that owns the router selecting this target. */
  routeFrom?: LoadedPackage
  /** Operator routing layers for this compile. */
  routing?: RoutingOverrides
  /** Nearest enclosing pipeline path, used by pipeline-scoped settings. */
  pipelinePath?: string
  /** Adapter inherited from the enclosing pipeline or router. */
  inheritedAdapter?: string
  /** Source of the inherited adapter value. */
  inheritedAdapterSource?: string
  /** Model/provider inherited from an enclosing pipeline, router, or wrapper. */
  inheritedModelSource?: string
  inheritedProviderSource?: string
  /** Workspace/global adapter fallback for this compile. */
  fallbackAdapter?: string
}

interface ResolvedRef {
  pkg: LoadedPackage
  kind: 'entry' | 'pipeline'
  id?: string
}

function resolveRefTarget(pkg: LoadedPackage, ref: string, path: string): ResolvedRef {
  const parsed = parseRef(ref)
  if (parsed.namespace) {
    const target = importedPackage(pkg, parsed.namespace, parsed.alias)
    if (!target) {
      throw new OrchestrationError(path, `unknown import ${parsed.namespace}:${parsed.alias}`)
    }
    if (parsed.pipeline) return { pkg: target, kind: 'pipeline', id: parsed.pipeline }
    return { pkg: target, kind: 'entry' }
  }
  if (parsed.pipeline) return { pkg, kind: 'pipeline', id: parsed.pipeline }
  if (parsed.alias === pkg.manifest.id && !pkg.pipelines.has(parsed.alias)) {
    return { pkg, kind: 'entry' }
  }
  return { pkg, kind: 'pipeline', id: parsed.alias }
}

function resolveWrapper(
  host: LoadedPackage,
  ref: string,
  path: string
): { pkg: LoadedPackage; wrapper: WrapperDefinition } {
  const parsed = parseRef(ref)
  let pkg = host
  let name: string | undefined = parsed.pipeline ?? parsed.alias
  if (parsed.namespace) {
    const target = importedPackage(host, parsed.namespace, parsed.alias)
    if (!target) {
      throw new OrchestrationError(path, `unknown import ${parsed.namespace}:${parsed.alias}`)
    }
    pkg = target
    name = parsed.pipeline
    if (!name) {
      if (pkg.wrappers.size !== 1) {
        throw new OrchestrationError(path, `wrapper ref ${ref} needs a wrapper name`)
      }
      name = pkg.wrappers.keys().next().value as string
    }
  } else if (parsed.pipeline) {
    name = parsed.pipeline
  }
  const wrapper = name ? pkg.wrappers.get(name) : undefined
  if (!wrapper) throw new OrchestrationError(path, `wrapper not found: ${ref}`)
  return { pkg, wrapper }
}

function policyFromStep(
  step: StepDefinition,
  agent?: AgentDefinition,
  inherited?: StepPolicy,
  permissions?: PermissionRule[]
): StepPolicy | undefined {
  const base = inherited ?? {}
  const direct = step.policy ?? agent?.policy
  const rules = [
    ...(base.rules ?? []),
    ...(direct?.rules ?? []),
    ...(permissions ?? []),
    ...(agent?.permissions ?? []),
    ...(step.permissions ?? []),
  ]
  const merged: StepPolicy = {
    ...base,
    ...direct,
    ...(rules.length ? { rules } : {}),
  }
  return Object.keys(merged).length ? merged : undefined
}

type PromptSource = NonNullable<CompiledNode['promptSource']>

function agentPrompt(
  pkg: LoadedPackage,
  step: StepDefinition
): { agent?: AgentDefinition; prompt: string; source: PromptSource } {
  const requested = step.agent ?? step.name
  const agent =
    pkg.agents.get(requested) ??
    pkg.agents.get(requested.replace(/^[^:]+:/, '')) ??
    pkg.agents.get(step.name) ??
    pkg.agents.get(step.name.replace(/^[^:]+:/, ''))
  const prompt =
    step.prompt ??
    agent?.prompt ??
    step.description ??
    `Execute the pipeline step "${step.name}". Use the context provided by the orchestrator and return a concise result.`
  const source: PromptSource = step.prompt
    ? 'step'
    : agent?.prompt
      ? 'agent'
      : step.description
        ? 'description'
        : 'fallback'
  return { ...(agent ? { agent } : {}), prompt, source }
}

const STEP_FIELDS = [
  'adapter',
  'model',
  'provider',
  'policy',
  'limits',
  'enforcement',
  'background',
  'retries',
  'on_failure',
  'permissions',
  'requires',
  'strategy',
  'routes',
  'path',
  'agent',
  'script',
  'command',
  'interpreter',
  'cwd',
  'env',
  'pass_env',
  'timeout_seconds',
  'success_codes',
  'result_mode',
  'max_output_bytes',
  'ref',
  'inputs',
  'artifacts',
  'request',
] as const

const PIPELINE_FIELDS = [
  'default_adapter',
  'default_model',
  'default_provider',
  'policy',
  'limits',
  'enforcement',
  'requires',
  'notification',
] as const

const ROUTER_FIELDS = [
  'adapter',
  'model',
  'provider',
  'strategy',
  'policy',
  'limits',
  'enforcement',
  'requires',
] as const

function declaredFields(raw: Record<string, unknown>, keys: readonly string[]): string[] {
  return keys.filter((key) => raw[key] !== undefined)
}

function mergeDeclared(...groups: Array<string[] | undefined>): string[] {
  return [...new Set(groups.flatMap((group) => group ?? []))]
}

function routerForStep(pkg: LoadedPackage, step: StepDefinition, path: string): RouterDefinition {
  if (step.path) {
    const target = resolve(pkg.dir, step.path)
    const byID = basename(target, extname(target))
    const found =
      pkg.routers.get(byID) ?? [...pkg.routers.values()].find((router) => router.source === target)
    if (!found) throw new OrchestrationError(path, `router file not found: ${step.path}`)
    return {
      ...found,
      ...(step.strategy ? { strategy: step.strategy } : {}),
      ...(step.routes ? { routes: step.routes } : {}),
      ...(step.policy ? { policy: step.policy } : {}),
      ...(step.limits ? { limits: step.limits } : {}),
      ...(step.enforcement ? { enforcement: step.enforcement } : {}),
      ...(step.requires ? { requires: step.requires } : {}),
    }
  }
  if (!step.routes?.length) throw new OrchestrationError(path, 'router step needs path or routes')
  return {
    id: step.name,
    instructions:
      step.prompt ??
      step.description ??
      `Choose one of the routes for ${step.name} and return the route key.`,
    routes: step.routes,
    ...(step.strategy ? { strategy: step.strategy } : {}),
    ...(step.policy ? { policy: step.policy } : {}),
    ...(step.limits ? { limits: step.limits } : {}),
    ...(step.enforcement ? { enforcement: step.enforcement } : {}),
    ...(step.requires ? { requires: step.requires } : {}),
  }
}

function scriptSpec(pkg: LoadedPackage, step: StepDefinition, path: string): ScriptSpec {
  const asset = step.script ? pkg.scripts.get(step.script) : undefined
  if (step.script && !asset) {
    throw new OrchestrationError(path, `script not found: ${step.script}`)
  }
  const command = asset?.command ?? step.command
  if (!command) {
    throw new OrchestrationError(path, `script step ${step.name} did not resolve a command`)
  }
  const interpreter = step.interpreter ?? asset?.interpreter
  const cwd = step.cwd ?? asset?.cwd
  const env = { ...(asset?.env ?? {}), ...(step.env ?? {}) }
  const passEnv = step.pass_env ?? asset?.passEnv
  const timeoutSeconds =
    step.timeout_seconds ?? asset?.timeoutSeconds ?? step.limits?.wall_clock_seconds
  const successCodes = step.success_codes ?? asset?.successCodes
  const resultMode = step.result_mode ?? asset?.resultMode
  const maxOutputBytes = step.max_output_bytes ?? asset?.maxOutputBytes
  return {
    command,
    ...(interpreter ? { interpreter } : {}),
    ...(cwd ? { cwd } : {}),
    ...(Object.keys(env).length ? { env } : {}),
    ...(passEnv ? { passEnv } : {}),
    ...(timeoutSeconds !== undefined ? { timeoutSeconds } : {}),
    ...(successCodes ? { successCodes } : {}),
    ...(resultMode ? { resultMode } : {}),
    ...(maxOutputBytes !== undefined ? { maxOutputBytes } : {}),
  }
}

function compileOnFailure(
  pkg: LoadedPackage,
  step: StepDefinition,
  path: string,
  stack: Set<string>,
  model: string | undefined,
  provider: string | undefined,
  policy: StepPolicy | undefined,
  limits: Limits | undefined,
  source: string | undefined,
  fallbackModel?: string,
  fallbackProvider?: string,
  context: CompileContext = { wrapped: false }
): CompiledRecovery | undefined {
  const definition = step.on_failure
  if (!definition) return undefined
  const maxCycles = definition.max_cycles ?? 1
  if (!Number.isInteger(maxCycles) || maxCycles < 1 || maxCycles > 3) {
    throw new OrchestrationError(path, 'on_failure.max_cycles must be an integer between 1 and 3')
  }
  if (!Array.isArray(definition.steps) || !definition.steps.length) {
    throw new OrchestrationError(path, 'on_failure needs at least one step')
  }
  if (definition.retry !== undefined && typeof definition.retry !== 'boolean') {
    throw new OrchestrationError(path, 'on_failure.retry must be a boolean')
  }
  const children = definition.steps.map((child, index) => {
    const childPath = `${path}/on_failure/${index + 1}-${child.name}`
    const node = compileStep(
      pkg,
      child,
      childPath,
      stack,
      model,
      provider,
      policy,
      limits,
      source,
      fallbackModel,
      fallbackProvider,
      true,
      context
    )
    return { ...node, recoveryFor: path }
  })
  return { maxCycles, retry: definition.retry ?? true, children }
}

type RoutingField = 'adapter' | 'model' | 'provider'
interface RoutingChoice {
  value?: string
  source?: string
}

/** The first non-empty routing value wins; the source names the layer that won. */
function chooseRouting(...choices: Array<[string | undefined, string]>): RoutingChoice {
  for (const [value, source] of choices) {
    if (value) return { value, source }
  }
  return {}
}

function routingSources(
  choices: Record<RoutingField, RoutingChoice>
): CompiledNode['routingSource'] | undefined {
  const source: Partial<Record<RoutingField, string>> = {}
  for (const field of ['adapter', 'model', 'provider'] as const) {
    const choice = choices[field]
    if (choice.value && choice.source) source[field] = choice.source
  }
  return Object.keys(source).length ? source : undefined
}

function compileStep(
  pkg: LoadedPackage,
  step: StepDefinition,
  path: string,
  stack: Set<string>,
  inheritedModel?: string,
  inheritedProvider?: string,
  inheritedPolicy?: StepPolicy,
  inheritedLimits?: Limits,
  inheritedSource?: string,
  fallbackModel?: string,
  fallbackProvider?: string,
  inRecovery = false,
  context: CompileContext = { wrapped: false }
): CompiledNode {
  if (inRecovery && step.on_failure) {
    throw new OrchestrationError(path, 'a recovery step cannot declare on_failure')
  }
  if (!inRecovery && step.on_failure && !['agent', 'script', 'router'].includes(step.type)) {
    throw new OrchestrationError(
      path,
      'on_failure is only supported on agent, script, and router steps'
    )
  }
  const resolvedAgent = step.type === 'agent' ? agentPrompt(pkg, step) : undefined
  const resolvedScript = step.type === 'script' ? scriptSpec(pkg, step, path) : undefined
  const resolvedRouter = step.type === 'router' ? routerForStep(pkg, step, path) : undefined
  const stepSetting = context.routing?.steps?.[path]
  const packageSetting = context.routing?.packages?.[pkg.manifest.id]
  const modelChoice = chooseRouting(
    [step.model, 'step'],
    [stepSetting?.model, 'step-default'],
    [inheritedModel, context.inheritedModelSource ?? 'pipeline'],
    [resolvedRouter?.model, 'router'],
    [resolvedAgent?.agent?.model, 'agent'],
    [pkg.manifest.defaults?.model, 'package'],
    [packageSetting?.model, 'package-default'],
    [fallbackModel, 'workspace']
  )
  const providerChoice = chooseRouting(
    [step.provider, 'step'],
    [stepSetting?.provider, 'step-default'],
    [inheritedProvider, context.inheritedProviderSource ?? 'pipeline'],
    [resolvedRouter?.provider, 'router'],
    [resolvedAgent?.agent?.provider, 'agent'],
    [pkg.manifest.defaults?.provider, 'package'],
    [packageSetting?.provider, 'package-default'],
    [fallbackProvider, 'workspace']
  )
  const adapterChoice = chooseRouting(
    [step.adapter, 'step'],
    [step.requires?.adapter, 'step'],
    [stepSetting?.adapter, 'step-default'],
    [context.inheritedAdapter, context.inheritedAdapterSource ?? 'pipeline'],
    [resolvedRouter?.adapter, 'router'],
    [resolvedRouter?.requires?.adapter, 'router'],
    [resolvedAgent?.agent?.adapter, 'agent'],
    [pkg.manifest.defaults?.adapter, 'package'],
    [packageSetting?.adapter, 'package-default'],
    [context.fallbackAdapter, 'workspace']
  )
  const effectiveModel = modelChoice.value
  const effectiveProvider = providerChoice.value
  const effectiveAdapter = adapterChoice.value
  const model = step.type === 'script' ? undefined : effectiveModel
  const provider = step.type === 'script' ? undefined : effectiveProvider
  const adapter = step.type === 'script' ? undefined : effectiveAdapter
  const policy = policyFromStep(step, undefined, inheritedPolicy)
  const limits = step.limits ?? inheritedLimits
  const enforcement = step.enforcement ?? pkg.manifest.defaults?.enforcement
  const source = step.source ?? inheritedSource
  const routingSource = routingSources({
    adapter: adapterChoice,
    model: modelChoice,
    provider: providerChoice,
  })
  const requires =
    step.type !== 'script' && adapter ? { ...(step.requires ?? {}), adapter } : step.requires
  const base = {
    path,
    name: step.name,
    title: step.title ?? step.name,
    packageId: pkg.manifest.id,
    declared: declaredFields(step as unknown as Record<string, unknown>, STEP_FIELDS),
    ...(step.description ? { description: step.description } : {}),
    ...(model ? { model } : {}),
    ...(provider ? { provider } : {}),
    ...(adapter ? { adapter } : {}),
    ...(routingSource ? { routingSource } : {}),
    ...(policy ? { policy } : {}),
    ...(limits ? { limits } : {}),
    ...(enforcement ? { enforcement } : {}),
    ...(requires ? { requires } : {}),
    ...(step.background !== undefined ? { background: step.background } : {}),
    ...(step.retries ? { retries: step.retries } : {}),
    ...(step.inputs ? { inputs: { ...step.inputs } } : {}),
    ...(step.artifacts ? { artifacts: { ...step.artifacts } } : {}),
    ...(step.request !== undefined ? { request: step.request } : {}),
    ...(source ? { source } : {}),
  }
  const recovery =
    step.type === 'agent' || step.type === 'script' || step.type === 'router'
      ? compileOnFailure(
          pkg,
          step,
          path,
          stack,
          effectiveModel,
          effectiveProvider,
          policy,
          limits,
          source,
          fallbackModel,
          fallbackProvider,
          {
            ...context,
            inheritedAdapter: effectiveAdapter ?? context.inheritedAdapter,
            ...(adapterChoice.value && adapterChoice.source
              ? { inheritedAdapterSource: adapterChoice.source }
              : {}),
            ...(modelChoice.value && modelChoice.source
              ? { inheritedModelSource: modelChoice.source }
              : {}),
            ...(providerChoice.value && providerChoice.source
              ? { inheritedProviderSource: providerChoice.source }
              : {}),
          }
        )
      : undefined

  if (step.type === 'agent') {
    if (!resolvedAgent)
      throw new OrchestrationError(path, `agent step ${step.name} did not resolve`)
    return {
      ...base,
      kind: 'agent',
      prompt: resolvedAgent.prompt,
      promptSource: resolvedAgent.source,
      ...(recovery ? { onFailure: recovery } : {}),
      ...(resolvedAgent.agent ? { agent: resolvedAgent.agent.name } : {}),
      ...(resolvedAgent.agent?.source ? { source: resolvedAgent.agent.source } : {}),
      ...(policyFromStep(step, resolvedAgent.agent, inheritedPolicy)
        ? { policy: policyFromStep(step, resolvedAgent.agent, inheritedPolicy) }
        : {}),
      ...((step.limits ?? resolvedAgent.agent?.limits ?? inheritedLimits)
        ? { limits: step.limits ?? resolvedAgent.agent?.limits ?? inheritedLimits }
        : {}),
      ...((step.retries ?? resolvedAgent.agent?.retries)
        ? { retries: step.retries ?? resolvedAgent.agent?.retries }
        : {}),
    }
  }

  if (step.type === 'script') {
    if (!resolvedScript)
      throw new OrchestrationError(path, `script step ${step.name} did not resolve`)
    return {
      ...base,
      kind: 'script',
      script: resolvedScript,
      ...(recovery ? { onFailure: recovery } : {}),
      retries: step.retries ?? { auto_attempts: 1 },
    }
  }

  if (step.type === 'pipeline') {
    if (step.ref) {
      const target = compileRef(pkg, step.ref, path, stack, model, provider, {
        ...context,
        inheritedAdapter: effectiveAdapter ?? context.inheritedAdapter,
      })
      return {
        ...target,
        path,
        declared: mergeDeclared(
          target.declared,
          declaredFields(step as unknown as Record<string, unknown>, STEP_FIELDS)
        ),
        ...(step.background !== undefined ? { background: step.background } : {}),
        ...(step.model ? { model: step.model } : {}),
        ...(step.provider ? { provider: step.provider } : {}),
        ...(step.adapter ? { adapter: step.adapter } : {}),
        ...(step.policy ? { policy: policyFromStep(step, undefined, target.policy) } : {}),
        ...(step.limits ? { limits: step.limits } : {}),
        ...(step.enforcement ? { enforcement: step.enforcement } : {}),
        ...(step.retries ? { retries: step.retries } : {}),
        ...(step.inputs ? { inputs: { ...step.inputs } } : {}),
        ...(step.artifacts ? { artifacts: { ...step.artifacts } } : {}),
        ...(step.request !== undefined ? { request: step.request } : {}),
      }
    }
    if (!step.steps?.length) throw new OrchestrationError(path, 'pipeline step needs ref or steps')
    return {
      ...base,
      kind: 'group',
      children: step.steps.map((child, index) =>
        compileStep(
          pkg,
          child,
          `${path}/${index + 1}-${child.name}`,
          stack,
          step.model ?? inheritedModel,
          step.provider ?? inheritedProvider,
          policy,
          limits,
          base.source,
          fallbackModel,
          fallbackProvider,
          inRecovery,
          {
            ...context,
            pipelinePath: path,
            inheritedAdapter: effectiveAdapter ?? context.inheritedAdapter,
            ...(adapterChoice.value && adapterChoice.source
              ? { inheritedAdapterSource: adapterChoice.source }
              : {}),
            ...(modelChoice.value && modelChoice.source
              ? { inheritedModelSource: modelChoice.source }
              : {}),
            ...(providerChoice.value && providerChoice.source
              ? { inheritedProviderSource: providerChoice.source }
              : {}),
          }
        )
      ),
    }
  }

  if (step.type === 'group') {
    if (!step.steps?.length) throw new OrchestrationError(path, 'group step needs steps')
    return {
      ...base,
      kind: 'group',
      children: step.steps.map((child, index) =>
        compileStep(
          pkg,
          child,
          `${path}/${index + 1}-${child.name}`,
          stack,
          step.model ?? inheritedModel,
          step.provider ?? inheritedProvider,
          policy,
          limits,
          base.source,
          fallbackModel,
          fallbackProvider,
          inRecovery,
          {
            ...context,
            inheritedAdapter: effectiveAdapter ?? context.inheritedAdapter,
            ...(adapterChoice.value && adapterChoice.source
              ? { inheritedAdapterSource: adapterChoice.source }
              : {}),
            ...(modelChoice.value && modelChoice.source
              ? { inheritedModelSource: modelChoice.source }
              : {}),
            ...(providerChoice.value && providerChoice.source
              ? { inheritedProviderSource: providerChoice.source }
              : {}),
          }
        )
      ),
    }
  }

  const router = resolvedRouter ?? routerForStep(pkg, step, path)
  const routerKey = `${pkg.dir}#router:${router.id}`
  if (stack.has(routerKey)) throw new OrchestrationError(path, `router cycle at ${router.id}`)
  stack.add(routerKey)
  const routes: CompiledRoute[] = router.routes.map((route) => ({
    ...route,
    target: compileRef(pkg, route.run, `${path}/route-${route.when}`, stack, model, provider, {
      ...context,
      inheritedAdapter: effectiveAdapter ?? context.inheritedAdapter,
      routeFrom: pkg,
    }),
  }))
  stack.delete(routerKey)
  return {
    ...base,
    kind: 'router',
    prompt: renderRouterPrompt(router.instructions, router.routes),
    promptSource: 'router',
    ...(recovery ? { onFailure: recovery } : {}),
    ...(router.source ? { source: router.source } : {}),
    routes,
    ...(router.strategy ? { strategy: router.strategy } : {}),
    ...(router.policy ? { policy: policyFromStep(step, undefined, router.policy) } : {}),
    ...(router.limits ? { limits: router.limits } : {}),
    ...(router.enforcement ? { enforcement: router.enforcement } : {}),
  }
}

function compilePipeline(
  pkg: LoadedPackage,
  id: string,
  path: string,
  stack: Set<string>,
  fallbackModel?: string,
  fallbackProvider?: string,
  context: CompileContext = { wrapped: false }
): CompiledNode {
  const pipeline = pkg.pipelines.get(id)
  if (!pipeline)
    throw new OrchestrationError(path, `pipeline not found: ${id} in ${pkg.manifest.id}`)
  const key = `${pkg.dir}#pipeline:${id}`
  if (stack.has(key)) throw new OrchestrationError(path, `pipeline ref cycle at ${id}`)
  stack.add(key)
  const pipelineSetting = context.routing?.pipelines?.[path]
  const packageSetting = context.routing?.packages?.[pkg.manifest.id]
  const modelChoice = chooseRouting(
    [pipeline.default_model, 'pipeline'],
    [pipelineSetting?.model, 'pipeline-default'],
    [pkg.manifest.defaults?.model, 'package'],
    [packageSetting?.model, 'package-default'],
    [fallbackModel, 'workspace']
  )
  const providerChoice = chooseRouting(
    [pipeline.default_provider, 'pipeline'],
    [pipelineSetting?.provider, 'pipeline-default'],
    [pkg.manifest.defaults?.provider, 'package'],
    [packageSetting?.provider, 'package-default'],
    [fallbackProvider, 'workspace']
  )
  const adapterChoice = chooseRouting(
    [pipeline.default_adapter, 'pipeline'],
    [pipelineSetting?.adapter, 'pipeline-default'],
    [context.inheritedAdapter, context.inheritedAdapterSource ?? 'router'],
    [pkg.manifest.defaults?.adapter, 'package'],
    [packageSetting?.adapter, 'package-default'],
    [context.fallbackAdapter, 'workspace']
  )
  const routingSource = routingSources({
    adapter: adapterChoice,
    model: modelChoice,
    provider: providerChoice,
  })
  const requires =
    adapterChoice.value || pipeline.requires
      ? {
          ...(pipeline.requires ?? {}),
          ...(adapterChoice.value ? { adapter: adapterChoice.value } : {}),
        }
      : undefined
  const inheritedModel = pipeline.default_model ?? pipelineSetting?.model
  const inheritedProvider = pipeline.default_provider ?? pipelineSetting?.provider
  const inheritedAdapter =
    pipeline.default_adapter ?? pipelineSetting?.adapter ?? context.inheritedAdapter
  const inheritedModelSource = pipeline.default_model
    ? 'pipeline'
    : pipelineSetting?.model
      ? 'pipeline-default'
      : context.inheritedModelSource
  const inheritedProviderSource = pipeline.default_provider
    ? 'pipeline'
    : pipelineSetting?.provider
      ? 'pipeline-default'
      : context.inheritedProviderSource
  const inheritedAdapterSource = pipeline.default_adapter
    ? 'pipeline'
    : pipelineSetting?.adapter
      ? 'pipeline-default'
      : adapterChoice.source
  const childContext: CompileContext = {
    ...context,
    pipelinePath: path,
    ...(inheritedAdapter ? { inheritedAdapter } : {}),
    ...(inheritedAdapterSource ? { inheritedAdapterSource } : {}),
    ...(inheritedModelSource ? { inheritedModelSource } : {}),
    ...(inheritedProviderSource ? { inheritedProviderSource } : {}),
  }
  const node: CompiledNode = {
    path,
    kind: 'pipeline',
    name: pipeline.id,
    title: pipeline.name,
    packageId: pkg.manifest.id,
    declared: declaredFields(pipeline as unknown as Record<string, unknown>, PIPELINE_FIELDS),
    ...(pipeline.description ? { description: pipeline.description } : {}),
    ...(modelChoice.value ? { model: modelChoice.value } : {}),
    ...(providerChoice.value ? { provider: providerChoice.value } : {}),
    ...(adapterChoice.value ? { adapter: adapterChoice.value } : {}),
    ...(routingSource ? { routingSource } : {}),
    ...(pipeline.policy ? { policy: pipeline.policy } : {}),
    ...(pipeline.limits ? { limits: pipeline.limits } : {}),
    ...((pipeline.enforcement ?? pkg.manifest.defaults?.enforcement)
      ? { enforcement: pipeline.enforcement ?? pkg.manifest.defaults?.enforcement }
      : {}),
    ...(requires ? { requires } : {}),
    children: pipeline.steps.map((step, index) =>
      compileStep(
        pkg,
        step,
        `${path}/${index + 1}-${step.name}`,
        stack,
        inheritedModel,
        inheritedProvider,
        pipeline.policy,
        pipeline.limits,
        pipeline.source,
        fallbackModel,
        fallbackProvider,
        false,
        childContext
      )
    ),
    ...(pipeline.source ? { source: pipeline.source } : {}),
  }
  stack.delete(key)
  return node
}

function compileEntry(
  pkg: LoadedPackage,
  path: string,
  stack: Set<string>,
  fallbackModel?: string,
  fallbackProvider?: string,
  context: CompileContext = { wrapped: false }
): CompiledNode {
  const entry = pkg.entry
  if (entry.router) {
    const router = pkg.routers.get(entry.router)
    if (!router) throw new OrchestrationError(path, `entry router not found: ${entry.router}`)
    const routerKey = `${pkg.dir}#router:${router.id}`
    if (stack.has(routerKey)) throw new OrchestrationError(path, `router cycle at ${router.id}`)
    stack.add(routerKey)
    const routerSetting = context.routing?.pipelines?.[path]
    const packageSetting = context.routing?.packages?.[pkg.manifest.id]
    const modelChoice = chooseRouting(
      [router.model, 'router'],
      [routerSetting?.model, 'pipeline-default'],
      [pkg.manifest.defaults?.model, 'package'],
      [packageSetting?.model, 'package-default'],
      [fallbackModel, 'workspace']
    )
    const providerChoice = chooseRouting(
      [router.provider, 'router'],
      [routerSetting?.provider, 'pipeline-default'],
      [pkg.manifest.defaults?.provider, 'package'],
      [packageSetting?.provider, 'package-default'],
      [fallbackProvider, 'workspace']
    )
    const adapterChoice = chooseRouting(
      [router.adapter, 'router'],
      [router.requires?.adapter, 'router'],
      [routerSetting?.adapter, 'pipeline-default'],
      [context.inheritedAdapter, context.inheritedAdapterSource ?? 'router'],
      [pkg.manifest.defaults?.adapter, 'package'],
      [packageSetting?.adapter, 'package-default'],
      [context.fallbackAdapter, 'workspace']
    )
    const routingSource = routingSources({
      adapter: adapterChoice,
      model: modelChoice,
      provider: providerChoice,
    })
    const requires =
      adapterChoice.value || router.requires
        ? {
            ...(router.requires ?? {}),
            ...(adapterChoice.value ? { adapter: adapterChoice.value } : {}),
          }
        : undefined
    const childContext: CompileContext = {
      ...context,
      pipelinePath: path,
      inheritedAdapter: adapterChoice.value ?? context.inheritedAdapter,
      ...(adapterChoice.value && adapterChoice.source
        ? { inheritedAdapterSource: adapterChoice.source }
        : context.inheritedAdapterSource
          ? { inheritedAdapterSource: context.inheritedAdapterSource }
          : {}),
      ...(modelChoice.value && modelChoice.source
        ? { inheritedModelSource: modelChoice.source }
        : context.inheritedModelSource
          ? { inheritedModelSource: context.inheritedModelSource }
          : {}),
      ...(providerChoice.value && providerChoice.source
        ? { inheritedProviderSource: providerChoice.source }
        : context.inheritedProviderSource
          ? { inheritedProviderSource: context.inheritedProviderSource }
          : {}),
    }
    const routes = router.routes.map((route) => ({
      ...route,
      target: compileRef(
        pkg,
        route.run,
        `${path}/route-${route.when}`,
        stack,
        modelChoice.value,
        providerChoice.value,
        { ...childContext, routeFrom: pkg }
      ),
    }))
    stack.delete(routerKey)
    const node: CompiledNode = {
      path,
      kind: 'router',
      name: router.id,
      title: router.id,
      packageId: pkg.manifest.id,
      declared: declaredFields(router as unknown as Record<string, unknown>, ROUTER_FIELDS),
      prompt: renderRouterPrompt(router.instructions, router.routes),
      promptSource: 'router',
      routes,
      ...(modelChoice.value ? { model: modelChoice.value } : {}),
      ...(providerChoice.value ? { provider: providerChoice.value } : {}),
      ...(adapterChoice.value ? { adapter: adapterChoice.value } : {}),
      ...(routingSource ? { routingSource } : {}),
      ...(router.description ? { description: router.description } : {}),
      ...(router.strategy ? { strategy: router.strategy } : {}),
      ...(router.policy ? { policy: router.policy } : {}),
      ...(router.limits ? { limits: router.limits } : {}),
      ...((router.enforcement ?? pkg.manifest.defaults?.enforcement)
        ? { enforcement: router.enforcement ?? pkg.manifest.defaults?.enforcement }
        : {}),
      ...(requires ? { requires } : {}),
      ...(router.source ? { source: router.source } : {}),
    }
    return node
  }
  if (entry.pipeline) {
    return compilePipeline(
      pkg,
      entry.pipeline,
      path,
      stack,
      fallbackModel,
      fallbackProvider,
      context
    )
  }
  throw new OrchestrationError(path, `package ${pkg.manifest.id} has no entry`)
}

function applyScope(node: CompiledNode, scopePath: string): void {
  if (!node.scopePath) node.scopePath = scopePath
  for (const child of node.children ?? []) applyScope(child, scopePath)
  for (const child of node.onFailure?.children ?? []) applyScope(child, scopePath)
  for (const route of node.routes ?? []) {
    if (route.target) applyScope(route.target, scopePath)
  }
}

function compileWrapper(
  host: LoadedPackage,
  wrapRef: string,
  path: string,
  stack: Set<string>,
  fallbackModel: string | undefined,
  fallbackProvider: string | undefined,
  fallbackAdapter: string | undefined,
  compileBody: (bodyPath: string) => CompiledNode,
  context: CompileContext
): CompiledNode {
  const { pkg, wrapper } = resolveWrapper(host, wrapRef, path)
  const workPath = `${path}/${wrapper.before.length + 1}-work`
  // Compile the wrapped body first. Wrapper steps and their recovery agents
  // inherit the body's effective routing, not just the root fallback.
  const body = compileBody(`${workPath}/1-body`)
  const wrapperModel = pkg.manifest.defaults?.model ?? body.model ?? fallbackModel
  const wrapperProvider = pkg.manifest.defaults?.provider ?? body.provider ?? fallbackProvider
  const wrapperAdapter = pkg.manifest.defaults?.adapter ?? body.adapter ?? fallbackAdapter
  const wrapperModelSource = pkg.manifest.defaults?.model
    ? 'package'
    : (body.routingSource?.model ?? 'workspace')
  const wrapperProviderSource = pkg.manifest.defaults?.provider
    ? 'package'
    : (body.routingSource?.provider ?? 'workspace')
  const wrapperAdapterSource = pkg.manifest.defaults?.adapter
    ? 'package'
    : (body.routingSource?.adapter ?? 'workspace')
  const subsequentContext: CompileContext = {
    ...context,
    wrapped: true,
    pipelinePath: workPath,
    inheritedAdapter: wrapperAdapter,
    inheritedAdapterSource: wrapperAdapterSource,
    inheritedModelSource: wrapperModelSource,
    inheritedProviderSource: wrapperProviderSource,
    fallbackAdapter,
  }
  const compile = (step: StepDefinition, stepPath: string): CompiledNode =>
    compileStep(
      pkg,
      step,
      stepPath,
      stack,
      wrapperModel,
      wrapperProvider,
      undefined,
      undefined,
      wrapper.source,
      fallbackModel,
      fallbackProvider,
      false,
      subsequentContext
    )
  const before = wrapper.before.map((step, index) =>
    compile(step, `${path}/${index + 1}-${step.name}`)
  )
  let binding: CompiledNode['workspace']
  if (wrapper.workspace) {
    const from = wrapper.workspace.from
    const producers = before.filter((step) => step.name === from)
    if (producers.length !== 1) {
      throw new OrchestrationError(
        path,
        `wrapper ${wrapper.id} workspace.from "${from}" must name one before step`
      )
    }
    const producer = producers[0]
    if (producer.kind === 'group' || producer.kind === 'pipeline') {
      throw new OrchestrationError(
        path,
        `wrapper ${wrapper.id} workspace.from "${from}" must be a leaf step`
      )
    }
    binding = { path: producer.path, field: wrapper.workspace.field ?? 'path' }
  }
  const after = wrapper.after.map((step, index) =>
    compile(step, `${workPath}/${index + 2}-${step.name}`)
  )
  const work: CompiledNode = {
    path: workPath,
    kind: 'group',
    name: 'work',
    title: 'Work',
    packageId: pkg.manifest.id,
    ...(binding ? { workspace: binding } : {}),
    ...(body.adapter ? { adapter: body.adapter } : {}),
    children: [body, ...after],
    ...(wrapper.source ? { source: wrapper.source } : {}),
  }
  applyScope(work, workPath)
  const cleanup = wrapper.cleanup.map((step, index) =>
    compile(step, `${path}/${wrapper.before.length + 2 + index}-${step.name}`)
  )
  return {
    path,
    kind: 'group',
    name: `wrapper:${wrapper.id}`,
    title: wrapper.name ?? `Wrapper ${wrapper.id}`,
    packageId: pkg.manifest.id,
    ...(wrapperAdapter ? { adapter: wrapperAdapter } : {}),
    children: [...before, work, ...cleanup],
    ...(body.enforcement ? { enforcement: body.enforcement } : {}),
    ...(body.requires ? { requires: body.requires } : {}),
    ...(wrapper.source ? { source: wrapper.source } : {}),
  }
}

export function compileRef(
  pkg: LoadedPackage,
  ref: string,
  path: string,
  stack: Set<string> = new Set(),
  fallbackModel?: string,
  fallbackProvider?: string,
  context: CompileContext = { wrapped: false }
): CompiledNode {
  const resolved = resolveRefTarget(pkg, ref, path)
  const compileAt = (targetPath: string, wrapped: boolean): CompiledNode =>
    resolved.kind === 'pipeline'
      ? compilePipeline(
          resolved.pkg,
          resolved.id as string,
          targetPath,
          stack,
          fallbackModel,
          fallbackProvider,
          { ...context, wrapped }
        )
      : compileEntry(resolved.pkg, targetPath, stack, fallbackModel, fallbackProvider, {
          ...context,
          wrapped,
        })
  if (
    context.routeFrom &&
    context.routeFrom !== resolved.pkg &&
    !context.wrapped &&
    resolved.pkg.wrap
  ) {
    return compileWrapper(
      pkg,
      resolved.pkg.wrap,
      path,
      stack,
      fallbackModel,
      fallbackProvider,
      context.fallbackAdapter,
      (bodyPath) => compileAt(bodyPath, true),
      context
    )
  }
  return compileAt(path, context.wrapped)
}

function resolveWiring(root: CompiledNode): void {
  const resolveContainer = (container: CompiledNode): void => {
    if (container.onFailure) {
      resolveContainer({
        path: container.path,
        name: `${container.name} recovery`,
        title: `${container.title} recovery`,
        kind: 'group',
        children: container.onFailure.children,
      })
    }
    const children = container.children ?? []
    const byName = new Map<string, CompiledNode>()
    for (const child of children) {
      if (byName.has(child.name)) {
        throw new OrchestrationError(
          container.path,
          `duplicate step name "${child.name}" in ${container.name}`
        )
      }
      byName.set(child.name, child)
    }
    for (const [index, child] of children.entries()) {
      if (child.inputs) {
        const resolved: Record<string, string> = {}
        for (const [label, ref] of Object.entries(child.inputs)) {
          const target = byName.get(ref)
          if (!target) {
            const names = [...byName.keys()].filter((name) => name !== child.name)
            throw new OrchestrationError(
              child.path,
              `inputs.${label}: step "${ref}" is not in this pipeline${
                names.length ? ` (available: ${names.join(', ')})` : ''
              }`
            )
          }
          if (target === child) {
            throw new OrchestrationError(
              child.path,
              `inputs.${label}: a step cannot reference itself`
            )
          }
          if (children.indexOf(target) > index) {
            throw new OrchestrationError(
              child.path,
              `inputs.${label}: "${ref}" comes later in the pipeline; inputs must reference an earlier step`
            )
          }
          if (target.background) {
            throw new OrchestrationError(
              child.path,
              `inputs.${label}: "${ref}" is background, so its result is not guaranteed when this step starts`
            )
          }
          resolved[label] = target.path
        }
        child.inputs = resolved
      }
      for (const [label, artifact] of Object.entries(child.artifacts ?? {})) {
        if (isAbsolute(artifact) || artifact.split(/[\\/]/).includes('..')) {
          throw new OrchestrationError(
            child.path,
            `artifacts.${label}: "${artifact}" must be a workspace-relative path`
          )
        }
      }
      resolveContainer(child)
    }
    for (const route of container.routes ?? []) {
      if (route.target) resolveContainer(route.target)
    }
  }
  resolveContainer(root)
}

function finishCompiledRun(catalog: LoadedCatalog, root: CompiledNode): CompiledRun {
  const sources = [...new Set(catalog.packages.flatMap((pkg) => pkg.sources))].sort()
  const snapshot = JSON.stringify({
    root,
    sources,
    packages: catalog.packages.map((pkg) => ({
      id: pkg.manifest.id,
      version: pkg.manifest.version,
      dir: pkg.dir,
    })),
  })
  const hash = `sha256:${createHash('sha256').update(snapshot).digest('hex')}`
  return { root, hash, snapshot, sources, catalog }
}

function globalRouting(
  defaults: PackageManifest['defaults'] | undefined,
  routing: RoutingOverrides | undefined
): ModelSelection {
  return {
    ...(defaults?.adapter ||
    routing?.workspace?.adapter ||
    routing?.space?.adapter ||
    routing?.project?.adapter
      ? {
          adapter:
            routing?.project?.adapter ??
            routing?.space?.adapter ??
            routing?.workspace?.adapter ??
            defaults?.adapter,
        }
      : {}),
    ...(defaults?.model ||
    routing?.workspace?.model ||
    routing?.space?.model ||
    routing?.project?.model
      ? {
          model:
            routing?.project?.model ??
            routing?.space?.model ??
            routing?.workspace?.model ??
            defaults?.model,
        }
      : {}),
    ...(defaults?.provider ||
    routing?.workspace?.provider ||
    routing?.space?.provider ||
    routing?.project?.provider
      ? {
          provider:
            routing?.project?.provider ??
            routing?.space?.provider ??
            routing?.workspace?.provider ??
            defaults?.provider,
        }
      : {}),
  }
}

export function compileRun(
  catalog: LoadedCatalog,
  targetRef?: string,
  routing?: RoutingOverrides
): CompiledRun {
  const global = globalRouting(catalog.root.manifest.defaults, routing)
  const context: CompileContext = {
    wrapped: false,
    ...(routing ? { routing } : {}),
    ...(global.adapter ? { fallbackAdapter: global.adapter } : {}),
  }
  const root = targetRef
    ? compileRef(
        catalog.root,
        targetRef,
        targetRef,
        new Set(),
        global.model,
        global.provider,
        context
      )
    : compileEntry(
        catalog.root,
        catalog.root.manifest.id,
        new Set(),
        global.model,
        global.provider,
        context
      )
  resolveWiring(root)
  return finishCompiledRun(catalog, root)
}

/**
 * Compile a wrapper on its own for Lab previews. The wrapped pipeline is
 * represented by a visible slot node because the runtime body comes from the
 * router that selects the wrapper.
 */
export function compileWrapperRun(
  catalog: LoadedCatalog,
  wrapperRef: string,
  routing?: RoutingOverrides
): CompiledRun {
  const global = globalRouting(catalog.root.manifest.defaults, routing)
  const context: CompileContext = {
    wrapped: false,
    ...(routing ? { routing } : {}),
    ...(global.adapter ? { fallbackAdapter: global.adapter } : {}),
  }
  const root = compileWrapper(
    catalog.root,
    wrapperRef,
    wrapperRef,
    new Set(),
    global.model,
    global.provider,
    global.adapter,
    (bodyPath) => ({
      path: bodyPath,
      kind: 'pipeline',
      name: 'wrapped',
      title: 'Wrapped pipeline',
      description: 'The routed pipeline runs in this slot at runtime.',
      slot: true,
    }),
    context
  )
  resolveWiring(root)
  return finishCompiledRun(catalog, root)
}

export function catalogSummary(catalog: LoadedCatalog) {
  return catalog.packages.map((pkg) => ({
    id: pkg.manifest.id,
    name: pkg.manifest.name,
    version: pkg.manifest.version,
    path: pkg.dir,
    entry: pkg.entry,
    pipelines: [...pkg.pipelines.keys()],
    routers: [...pkg.routers.keys()],
    agents: [...pkg.agents.keys()],
    scripts: [...pkg.scripts.keys()],
    wrappers: [...pkg.wrappers.keys()],
  }))
}
