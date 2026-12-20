import type { Flags } from './flags.ts'
import { optionalHubClient } from '../hub/api.ts'
import { dim } from '../ui/color.ts'
import { failure, success, warn } from '../ui/index.ts'

export type InterfaceCliKind = 'desktop' | 'tui'
export type InterfaceCliAction = 'install' | 'upgrade' | 'status' | 'uninstall'


export async function runHubInterfaceCommand(
  kind: InterfaceCliKind,
  action: InterfaceCliAction,
  parsed: Flags
): Promise<number | undefined> {
  const hub = optionalHubClient()
  if (!hub) return undefined
  const label = kind === 'desktop' ? 'Clara Desktop' : 'Clara Terminal'
  const json = parsed.flags.has('json')

  if (action === 'status') {
    const response = await hub.client.interfaces.list()
    const value = response.interfaces.find((item) => item.kind === kind)
    const status = value ?? { kind, installed: false }
    if (json) {
      console.log(JSON.stringify(status, null, 2))
      return 0
    }
    if (!status.installed) {
      console.log(dim(`${label} is not installed.`))
      return 0
    }
    console.log(`${label} ${status.version}${status.platform ? ` (${status.platform})` : ''}`)
    const location = status.path ?? status.link
    if (location) console.log(dim(`  ${location}`))
    return 0
  }

  const input: Record<string, unknown> = {}
  const registry = parsed.options.get('registry')
  const baseUrl = parsed.options.get('base-url')
  const version = parsed.options.get('version')
  const target = parsed.options.get('target')
  const binDir = parsed.options.get('bin-dir')
  if (registry) input.registryId = registry
  if (baseUrl) input.baseUrl = baseUrl
  if (version) input.version = version
  if (target) input.target = target
  if (binDir) input.binDir = binDir
  if (parsed.flags.has('optional')) input.optional = true
  if (parsed.flags.has('purge')) input.purge = true

  let response
  try {
    response = await hub.client.interfaces.mutate({
      kind,
      action,
      ...(input as {
        readonly registryId?: string
        readonly baseUrl?: string
        readonly version?: string
        readonly target?: string
        readonly binDir?: string
        readonly optional?: boolean
        readonly purge?: boolean
      }),
    })
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause)
    if (json) console.log(JSON.stringify({ schemaVersion: 1, error: message }, null, 2))
    else console.error(failure(message))
    return 1
  }

  const status = response.interfaces.find((item) => item.kind === kind)
  if (json) {
    console.log(
      JSON.stringify(
        {
          schemaVersion: 1,
          action,
          ...(status ?? { kind, installed: false }),
        },
        null,
        2
      )
    )
    return 0
  }
  if (action === 'uninstall') {
    if (status?.installed) console.log(warn(`${label} is still installed.`))
    else console.log(success(`Removed ${label}.`))
    return 0
  }
  if (!status?.installed) {
    console.error(failure(`${label} is not installed after ${action}.`))
    return 1
  }
  if (action === 'install') console.log(success(`Installed ${label} ${status.version}.`))
  else console.log(success(`Upgraded ${label} to ${status.version}.`))
  if (status.path ?? status.link) console.log(dim(`  ${status.path ?? status.link}`))
  return 0
}
