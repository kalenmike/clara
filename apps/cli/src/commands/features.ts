import type { FeatureName } from './control-types.ts'
import { requireHubClient } from '../hub/api.ts'
import { bold } from '../ui/color.ts'
import { parseControlArgs, parseOnOff, printJson, requireNoPositionals } from './control-args.ts'

const HELP = `${bold('Clara features')}

Read or change the hub's global feature switches.
The harness switch is the wire feature \`opencode\`.

Usage:
  clara features [--json]
  clara features <harness|local|relay|push> <on|off> [--json]

Options:
  --json  machine-readable output`

export function renderFeaturesHelp(): string {
  return HELP
}

export async function runFeaturesCommand(args: readonly string[]): Promise<number> {
  const [first] = args
  if (first === 'help' || first === '--help' || first === '-h') {
    console.log(HELP)
    return 0
  }
  const input = parseControlArgs(args, { booleans: ['json'] })
  const json = input.flags.has('json')
  const { client } = requireHubClient()
  if (input.positionals.length === 0) {
    requireNoPositionals(input, 'features')
    const result = await client.controls.get()
    if (json) printJson(result)
    else {
      for (const feature of result.controls.features) {
        const label = feature.name === 'opencode' ? 'harness' : feature.name
        console.log(
          `${label}: desired ${feature.desired ? 'on' : 'off'}, effective ${feature.effective ? 'on' : 'off'}${feature.error ? ` (${feature.error})` : ''}`
        )
      }
    }
    return 0
  }
  if (input.positionals.length !== 2) {
    throw new Error('usage: clara features <harness|local|relay|push> <on|off>')
  }
  const name = featureName(input.positionals[0])
  const enabled = parseOnOff(input.positionals[1], 'feature state')
  const result = await client.controls.setFeature({ feature: name, enabled })
  if (json) printJson(result)
  else console.log(`${name === 'opencode' ? 'harness' : name} ${enabled ? 'enabled' : 'disabled'}.`)
  return 0
}

function featureName(value: string): FeatureName {
  if (value === 'harness' || value === 'opencode') return 'opencode'
  if (value === 'local' || value === 'relay' || value === 'push') return value
  throw new Error('feature must be harness, local, relay, or push')
}
