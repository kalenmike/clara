import { requireHubClient } from '../hub/api.ts'
import { bold } from '../ui/color.ts'
import { parseControlArgs, parseOnOff, printJson } from './control-args.ts'

const HELP = `${bold('Clara YOLO')}

Approve every permission request from every harness, including plans.
Questions from an agent still wait for an answer.

Usage:
  clara yolo [status] [--json]
  clara yolo <on|off> [--json]

Options:
  --json  machine-readable output`

export function renderYoloHelp(): string {
  return HELP
}

export async function runYoloCommand(args: readonly string[]): Promise<number> {
  const [first] = args
  if (first === 'help' || first === '--help' || first === '-h') {
    console.log(HELP)
    return 0
  }
  const input = parseControlArgs(args, { booleans: ['json'] })
  if (input.positionals.length > 1) throw new Error('usage: clara yolo [status|on|off] [--json]')
  const action = input.positionals[0] ?? 'status'
  const enabled = action === 'status' ? undefined : parseOnOff(action, 'YOLO')
  const { client } = requireHubClient()
  const result =
    enabled === undefined
      ? await client.yolo.settings()
      : await client.yolo.updateSettings({ enabled })
  if (input.flags.has('json')) printJson(result)
  else {
    console.log(
      result.enabled
        ? 'YOLO is on. Every permission request is approved.'
        : 'YOLO is off. Permission requests wait for you.'
    )
  }
  return 0
}
