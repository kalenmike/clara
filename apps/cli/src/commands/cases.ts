import type { CasesUpdate } from './control-types.ts'
import { requireHubClient } from '../hub/api.ts'
import { bold } from '../ui/color.ts'
import { renderTable } from '../ui/table.ts'
import {
  intOption,
  option,
  parseControlArgs,
  parseOnOff,
  printJson,
  requireNoPositionals,
} from './control-args.ts'

const HELP = `${bold('Clara cases')}

Read and change hub-wide Case management settings, and inspect model catalogs.

Usage:
  clara cases settings [--json]
  clara cases settings set [on|off] [--target thread|fixed]
        [--adapter <id>] [--provider <id>] [--model <id>]
        [--user-turns <n>] [--assistant-messages <n>]
        [--min-summary-interval <seconds>] [--json]
  clara cases catalog --adapter <id> [--json]

Options:
  --adapter <id>  adapter credential or harness id
  --json          machine-readable output`

export function renderCasesHelp(): string {
  return HELP
}

export async function runCasesCommand(args: readonly string[]): Promise<number> {
  const [sub = 'settings', ...rest] = args
  if (sub === 'help' || sub === '--help' || sub === '-h') {
    console.log(HELP)
    return 0
  }
  if (sub === 'settings') return casesSettings(rest)
  if (sub === 'catalog') return casesCatalog(rest)
  throw new Error(`unknown cases command: ${sub} (try \`clara cases --help\`)`)
}

async function casesSettings(args: readonly string[]): Promise<number> {
  const [first, ...tail] = args
  const action = first?.startsWith('-') ? 'show' : (first ?? 'show')
  const rest = first?.startsWith('-') ? args : tail
  if (action === 'set') return updateCasesSettings(rest)
  if (action !== 'show') throw new Error(`unknown cases settings command: ${action}`)
  const parsed = parseControlArgs(rest, { booleans: ['json'] })
  requireNoPositionals(parsed, 'cases settings')
  const { client } = requireHubClient()
  const result = await client.cases.settings()
  if (parsed.flags.has('json')) printJson(result)
  else printCaseSettings(result.cases)
  return 0
}

function printCaseSettings(cases: {
  enabled: boolean
  target: string
  adapterId: string
  provider: string
  model: string
  userTurnThreshold: number
  assistantMessageInterval: number
  minSummaryIntervalMs?: number
  warning?: string
}): void {
  console.log(`Case management: ${cases.enabled ? 'on' : 'off'}`)
  console.log(`Target: ${cases.target}`)
  if (cases.target === 'fixed') {
    console.log(`Adapter: ${cases.adapterId || '-'}`)
    console.log(`Provider/model: ${cases.provider || '-'} / ${cases.model || '-'}`)
  }
  console.log(`User turns: ${cases.userTurnThreshold}`)
  console.log(`Assistant messages: ${cases.assistantMessageInterval}`)
  console.log(`Minimum summary interval: ${cases.minSummaryIntervalMs ?? 0}ms`)
  if (cases.warning) console.log(`Warning: ${cases.warning}`)
}

async function updateCasesSettings(args: readonly string[]): Promise<number> {
  const parsed = parseControlArgs(args, {
    booleans: ['json'],
    values: [
      'target',
      'adapter',
      'provider',
      'model',
      'user-turns',
      'assistant-messages',
      'min-summary-interval',
    ],
  })
  if (parsed.positionals.length > 1) {
    throw new Error('usage: clara cases settings set [on|off] [options]')
  }
  const update: CasesUpdate = {}
  if (parsed.positionals.length > 0) {
    update.enabled = parseOnOff(parsed.positionals[0], 'Case management state')
  }
  const target = option(parsed, 'target')
  if (target !== undefined) {
    if (target !== 'thread' && target !== 'fixed')
      throw new Error('--target must be thread or fixed')
    update.target = target
  }
  const adapterId = option(parsed, 'adapter')
  if (adapterId !== undefined) update.adapterId = adapterId
  const provider = option(parsed, 'provider')
  if (provider !== undefined) update.provider = provider
  const model = option(parsed, 'model')
  if (model !== undefined) update.model = model
  const userTurns = intOption(parsed, 'user-turns')
  if (userTurns !== undefined) {
    if (userTurns < 1 || userTurns > 1000)
      throw new Error('--user-turns must be between 1 and 1000')
    update.userTurnThreshold = userTurns
  }
  const assistantMessages = intOption(parsed, 'assistant-messages')
  if (assistantMessages !== undefined) {
    if (assistantMessages < 1 || assistantMessages > 1000) {
      throw new Error('--assistant-messages must be between 1 and 1000')
    }
    update.assistantMessageInterval = assistantMessages
  }
  const minInterval = intOption(parsed, 'min-summary-interval')
  if (minInterval !== undefined) {
    if (minInterval > 604_800) throw new Error('--min-summary-interval is too large')
    update.minSummaryIntervalMs = minInterval * 1000
  }
  if (Object.keys(update).length === 0) {
    throw new Error('cases settings set needs at least one setting')
  }
  const { client } = requireHubClient()
  const result = await client.cases.updateSettings(update)
  if (parsed.flags.has('json')) printJson(result)
  else {
    console.log('Case settings saved.')
    printCaseSettings(result.cases)
  }
  return 0
}

async function casesCatalog(args: readonly string[]): Promise<number> {
  const parsed = parseControlArgs(args, { booleans: ['json'], values: ['adapter'] })
  requireNoPositionals(parsed, 'cases catalog')
  const adapterId = option(parsed, 'adapter')
  if (!adapterId) throw new Error('--adapter is required')
  const { client } = requireHubClient()
  const result = await client.cases.catalog({ adapterId })
  if (parsed.flags.has('json')) printJson(result)
  else if (result.providers.length === 0) console.log('No models were returned for that adapter.')
  else {
    const rows = result.providers.flatMap((provider) =>
      provider.models.map((model) => ({ provider, model }))
    )
    console.log(
      renderTable(rows, [
        { header: 'PROVIDER', value: (row) => row.provider.name },
        { header: 'MODEL', value: (row) => row.model.name },
        { header: 'ENABLED', value: (row) => (row.model.enabled ? 'yes' : 'no') },
        { header: 'ID', value: (row) => `${row.provider.id}/${row.model.id}` },
      ])
    )
  }
  return 0
}
