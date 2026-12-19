import { bold } from '../ui/color.ts'
import { collectStatusSnapshot } from '../status/collect.ts'
import { printDevicesDetail } from '../status/details.ts'

const DEVICES_HELP = `${bold('Clara devices')}

Show the full observed device table.

Usage:
  clara devices status [--json]

Options:
  --json  machine-readable snapshot`

export function renderDevicesHelp(args: readonly string[] = []): string {
  if (args[0] && args[0] !== 'status' && args[0] !== '--help' && args[0] !== '-h') {
    return `unknown devices command: ${args[0]} (try \`clara devices --help\`)`
  }
  return DEVICES_HELP
}

export async function runDevicesCommand(args: readonly string[]): Promise<number> {
  const [sub = 'status', ...rest] = args
  if (sub === '--help' || sub === '-h' || sub === 'help') {
    console.log(DEVICES_HELP)
    return 0
  }
  if (sub !== 'status') {
    throw new Error(`unknown devices command: ${sub} (try \`clara devices --help\`)`)
  }
  let json = false
  for (const arg of rest) {
    if (arg === '--json') {
      json = true
      continue
    }
    if (arg.startsWith('-')) throw new Error(`unknown option: ${arg}`)
    throw new Error(`devices status does not accept targets: ${arg}`)
  }
  const snapshot = await collectStatusSnapshot()
  if (json) console.log(JSON.stringify(snapshot, null, 2))
  else printDevicesDetail(snapshot)
  return 0
}
