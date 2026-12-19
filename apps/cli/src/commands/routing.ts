import { engineEndpoint } from '../state/runner.ts'
import { dim } from '../ui/color.ts'
import { renderTable } from '../ui/table.ts'
import { parseFlags } from './flags.ts'

const SCOPES = ['workspace', 'space', 'project', 'package', 'pipeline', 'step'] as const

type RoutingScopeType = (typeof SCOPES)[number]

interface RoutingScope {
  scope_type: string
  scope_id: string
  adapter: string | null
  provider: string | null
  model: string | null
  updated_at: string
}

interface RoutingResponse {
  workspace: string
  scopes: RoutingScope[]
}

const HELP = [
  'Manage orchestration routing defaults',
  '',
  'Routing resolves adapter, provider, and model from the most specific layer:',
  'step config, step default, pipeline, agent/router, package, Space/Project,',
  'workspace, then the harness default.',
  '',
  'Usage:',
  '  clara services engine routing show [--workspace <path>] [--json]',
  '  clara services engine routing set --scope <type> [--scope-id <id>]',
  '                            [--adapter <kind>] [--provider <id>] [--model <id>]',
  '                            [--workspace <path>] [--json]',
  '  clara services engine routing set --step <compiled-step-path> [--adapter <kind>]',
  '                            [--provider <id>] [--model <id>]',
  '  clara services engine routing clear --scope <type> --scope-id <id> [--workspace <path>]',
  '',
  `Scopes: ${SCOPES.join(', ')}`,
].join('\n')

export function renderRoutingHelp(): string {
  return HELP
}

/** `clara services engine routing <show|set|clear>` */
export async function runRoutingCommand(args: readonly string[]): Promise<number> {
  const [sub = '', ...rest] = args
  if (sub === 'show') return show(rest)
  if (sub === 'set') return set(rest)
  if (sub === 'clear') return clear(rest)
  if (sub === '' || sub === 'help' || sub === '--help' || sub === '-h') {
    console.log(HELP)
    return 0
  }
  throw new Error(`unknown routing command: ${sub} (try \`clara services engine routing --help\`)`)
}

async function show(args: readonly string[]): Promise<number> {
  const parsed = parseFlags(args)
  const workspace = parsed.options.get('workspace')
  const result = await request<RoutingResponse>(
    'GET',
    `/v1/routing${workspace ? `?workspace=${encodeURIComponent(workspace)}` : ''}`
  )
  if (parsed.flags.has('json')) {
    console.log(JSON.stringify(result, null, 2))
    return 0
  }
  console.log(`workspace: ${result.workspace}`)
  if (!result.scopes.length) {
    console.log(dim('No routing defaults. Steps inherit the harness default.'))
    return 0
  }
  console.log(
    renderTable(result.scopes, [
      { header: 'SCOPE', value: (row) => row.scope_type },
      { header: 'SCOPE ID', value: (row) => row.scope_id },
      { header: 'ADAPTER', value: (row) => row.adapter ?? '-' },
      { header: 'PROVIDER', value: (row) => row.provider ?? '-' },
      { header: 'MODEL', value: (row) => row.model ?? '-' },
    ])
  )
  return 0
}

async function set(args: readonly string[]): Promise<number> {
  const parsed = parseFlags(args)
  const scope = scopeFrom(parsed)
  const selection = {
    ...(parsed.options.get('adapter') ? { adapter: parsed.options.get('adapter') } : {}),
    ...(parsed.options.get('provider') ? { provider: parsed.options.get('provider') } : {}),
    ...(parsed.options.get('model') ? { model: parsed.options.get('model') } : {}),
  }
  if (!selection.adapter && !selection.provider && !selection.model) {
    throw new Error('set needs at least one of --adapter, --provider, or --model')
  }
  return write(parsed, scope, selection)
}

async function clear(args: readonly string[]): Promise<number> {
  const parsed = parseFlags(args)
  const scope = scopeFrom(parsed)
  if (scope.type === 'workspace') {
    // Clearing a workspace row is the same as writing an empty selection.
    return write(parsed, scope, {})
  }
  return write(parsed, scope, {})
}

async function write(
  parsed: ReturnType<typeof parseFlags>,
  scope: { type: RoutingScopeType; id?: string },
  selection: { adapter?: string; provider?: string; model?: string }
): Promise<number> {
  const workspace = parsed.options.get('workspace')
  const result = await request<RoutingResponse>('PUT', '/v1/routing', {
    ...(workspace ? { workspace } : {}),
    scope_type: scope.type,
    ...(scope.id ? { scope_id: scope.id } : {}),
    ...selection,
  })
  if (parsed.flags.has('json')) {
    console.log(JSON.stringify(result, null, 2))
    return 0
  }
  const id = scope.id ? ` ${scope.id}` : ''
  console.log(`Updated ${scope.type}${id} routing in ${result.workspace}.`)
  return 0
}

function scopeFrom(parsed: ReturnType<typeof parseFlags>): {
  type: RoutingScopeType
  id?: string
} {
  const step = parsed.options.get('step')
  if (step) return { type: 'step', id: step }
  const raw = parsed.options.get('scope') ?? 'workspace'
  if (!SCOPES.includes(raw as RoutingScopeType)) {
    throw new Error(`--scope must be one of ${SCOPES.join(', ')}`)
  }
  const type = raw as RoutingScopeType
  const id = parsed.options.get('scope-id')
  if (type !== 'workspace' && !id) {
    throw new Error(`--scope ${type} needs --scope-id <id>`)
  }
  return { type, ...(id ? { id } : {}) }
}

async function request<T>(
  method: 'GET' | 'PUT',
  path: string,
  payload?: Record<string, unknown>
): Promise<T> {
  const { url, token } = engineEndpoint()
  if (!token) {
    throw new Error(
      'No engine token found. Start the engine with `clara services engine start` or set CLARA_ENGINE_TOKEN.'
    )
  }
  let response: Response
  try {
    response = await fetch(`${url}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(payload ? { 'content-type': 'application/json' } : {}),
      },
      ...(payload ? { body: JSON.stringify(payload) } : {}),
      signal: AbortSignal.timeout(5_000),
    })
  } catch (cause) {
    throw new Error(
      `Could not reach the engine at ${url}: ${cause instanceof Error ? cause.message : String(cause)}`,
      { cause }
    )
  }
  const text = await response.text()
  let parsed: unknown
  if (text) {
    try {
      parsed = JSON.parse(text)
    } catch {
      throw new Error(`${url}${path} returned a non-JSON response`)
    }
  }
  if (!response.ok) {
    const message =
      parsed && typeof parsed === 'object' && 'error' in parsed
        ? String(
            (parsed as { error?: { message?: unknown } }).error?.message ?? response.statusText
          )
        : response.statusText
    throw new Error(message)
  }
  return parsed as T
}
