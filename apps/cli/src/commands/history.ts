import type { HistoryUpdate } from './control-types.ts'
import { requireHubClient } from '../hub/api.ts'
import { bold } from '../ui/color.ts'
import {
  confirmDestructive,
  intOption,
  option,
  parseControlArgs,
  parseOnOff,
  printJson,
  requireNoPositionals,
} from './control-args.ts'

const HELP = `${bold('Clara history')}

Read and change retained thread history settings, or clear saved history.

Usage:
  clara history [--json]
  clara history set [on|off] [--archive-seal-days <n>] [--retention-days <n>] [--json]
  clara history clear [--thread <threadID>] [--yes] [--json]

Options:
  --thread <id>   clear saved history for one thread
  --yes           do not ask for confirmation
  --json          machine-readable output`

export function renderHistoryHelp(): string {
  return HELP
}

export async function runHistoryCommand(args: readonly string[]): Promise<number> {
  const [first, ...tail] = args
  if (first === 'help' || first === '--help' || first === '-h') {
    console.log(HELP)
    return 0
  }
  const sub = first?.startsWith('-') ? 'show' : (first ?? 'show')
  const rest = first?.startsWith('-') ? args : tail
  if (sub === 'show') return showHistory(rest)
  if (sub === 'set') return setHistory(rest)
  if (sub === 'clear') return clearHistory(rest)
  throw new Error(`unknown history command: ${sub} (try \`clara history --help\`)`)
}

async function showHistory(args: readonly string[]): Promise<number> {
  const parsed = parseControlArgs(args, { booleans: ['json'] })
  requireNoPositionals(parsed, 'history')
  const { client } = requireHubClient()
  const result = await client.history.settings()
  const history = result.controls.history
  if (!history) throw new Error('Retained history is unavailable on this hub.')
  if (parsed.flags.has('json')) printJson({ history })
  else {
    console.log(`Retained history: ${history.enabled ? 'on' : 'off'}`)
    console.log(`Archive seal days: ${history.archiveSealDays} (0 disables)`)
    console.log(`Retention days: ${history.retentionDays} (0 keeps indefinitely)`)
    if (history.maintenance) {
      console.log(
        `Maintenance: ${history.maintenance.status}${history.maintenance.lastError ? ` (${history.maintenance.lastError})` : ''}`
      )
    }
  }
  return 0
}

async function setHistory(args: readonly string[]): Promise<number> {
  const parsed = parseControlArgs(args, {
    booleans: ['json'],
    values: ['archive-seal-days', 'retention-days'],
  })
  if (parsed.positionals.length > 1) {
    throw new Error(
      'usage: clara history set [on|off] [--archive-seal-days <n>] [--retention-days <n>]'
    )
  }
  const update: HistoryUpdate = {}
  if (parsed.positionals.length > 0) {
    update.enabled = parseOnOff(parsed.positionals[0], 'history state')
  }
  const seal = intOption(parsed, 'archive-seal-days')
  if (seal !== undefined) update.archiveSealDays = seal
  const retention = intOption(parsed, 'retention-days')
  if (retention !== undefined) update.retentionDays = retention
  if (Object.keys(update).length === 0) {
    throw new Error('history set needs on/off, --archive-seal-days, or --retention-days')
  }
  const { client } = requireHubClient()
  const result = await client.history.updateSettings(update)
  if (parsed.flags.has('json')) printJson(result)
  else console.log('Retained history settings saved.')
  return 0
}

async function clearHistory(args: readonly string[]): Promise<number> {
  const parsed = parseControlArgs(args, {
    booleans: ['yes', 'json'],
    values: ['thread'],
  })
  requireNoPositionals(parsed, 'history clear')
  const threadID = option(parsed, 'thread')
  await confirmDestructive(
    parsed.flags.has('yes'),
    threadID
      ? `Clear saved history for thread ${threadID}? Live threads are untouched.`
      : 'Clear every saved transcript? Live Clara threads are untouched.'
  )
  const { client } = requireHubClient()
  if (threadID) {
    await client.history.clearThread({ threadID })
    if (parsed.flags.has('json')) printJson({ threadID, cleared: 1 })
    else console.log(`Cleared saved history for thread ${threadID}.`)
    return 0
  }
  const result = await client.history.clear()
  if (parsed.flags.has('json')) printJson(result)
  else console.log(`Cleared saved history for ${result.cleared} thread(s).`)
  return 0
}
