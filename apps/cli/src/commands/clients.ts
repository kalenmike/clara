import { bold } from '../ui/color.ts'
import { fetchClientStatusReport } from '../status/client-status.ts'
import { renderClientsReport } from '../status/client-view.ts'

const CLIENTS_HELP = `${bold('Clara clients')}

Show paired client devices and their connections.

Usage:
  clara clients status [--json]

Options:
  --json  machine-readable client status report`

export function renderClientsHelp(args: readonly string[] = []): string {
  if (args[0] && args[0] !== 'status' && args[0] !== '--help' && args[0] !== '-h') {
    return `unknown clients command: ${args[0]} (try \`clara clients --help\`)`
  }
  return CLIENTS_HELP
}

export async function runClientsCommand(args: readonly string[]): Promise<number> {
  const [sub = 'status', ...rest] = args
  if (sub === '--help' || sub === '-h' || sub === 'help') {
    console.log(CLIENTS_HELP)
    return 0
  }
  if (sub !== 'status') {
    throw new Error(`unknown clients command: ${sub} (try \`clara clients --help\`)`)
  }
  let json = false
  for (const arg of rest) {
    if (arg === '--json') {
      json = true
      continue
    }
    if (arg.startsWith('-')) throw new Error(`unknown option: ${arg}`)
    throw new Error(`clients status does not accept targets: ${arg}`)
  }
  const report = await fetchClientStatusReport()
  if (json) console.log(JSON.stringify(report, null, 2))
  else console.log(renderClientsReport(report))
  return 0
}
