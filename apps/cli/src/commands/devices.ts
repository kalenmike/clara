import { requireHubClient } from '../hub/api.ts'
import { collectStatusSnapshot } from '../status/collect.ts'
import { printDevicesDetail } from '../status/details.ts'
import { bold, green, red } from '../ui/color.ts'
import { renderTable } from '../ui/table.ts'

const DEVICES_HELP = `${bold('Clara devices')}

Show observed devices and manage paired client devices.

Usage:
  clara devices status [--json]
  clara devices list [--json]
  clara devices alias <id> [<name> | --clear] [--json]
  clara devices revoke <id> [--json]
  clara devices revoke --all [--json]
  clara devices purge <id> [--json]

Options:
  --all    revoke every paired device
  --clear  clear the device alias
  --json   machine-readable output`

const SUBCOMMANDS = new Set(['status', 'list', 'alias', 'revoke', 'purge'])

export function renderDevicesHelp(args: readonly string[] = []): string {
  if (args[0] && !SUBCOMMANDS.has(args[0]) && args[0] !== '--help' && args[0] !== '-h') {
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
  if (sub === 'status') return runDevicesStatus(rest)
  if (sub === 'list') return runDevicesList(rest)
  if (sub === 'alias') return runDevicesAlias(rest)
  if (sub === 'revoke') return runDevicesRevoke(rest)
  if (sub === 'purge') return runDevicesPurge(rest)
  throw new Error(`unknown devices command: ${sub} (try \`clara devices --help\`)`)
}

async function runDevicesStatus(rest: readonly string[]): Promise<number> {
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

async function runDevicesList(rest: readonly string[]): Promise<number> {
  let json = false
  for (const arg of rest) {
    if (arg === '--json') {
      json = true
      continue
    }
    if (arg.startsWith('-')) throw new Error(`unknown option: ${arg}`)
    throw new Error(`devices list does not accept targets: ${arg}`)
  }
  const { client } = requireHubClient()
  const result = await client.devices.list()
  if (json) {
    console.log(JSON.stringify(result, null, 2))
    return 0
  }
  if (result.devices.length === 0) {
    console.log('No paired client devices are registered.')
    return 0
  }
  console.log(
    renderTable(result.devices, [
      { header: 'DEVICE', value: (device) => device.label },
      { header: 'ALIAS', value: (device) => device.alias ?? '-' },
      {
        header: 'STATE',
        value: (device) => (device.revokedAt ? red('revoked') : green('active')),
      },
      { header: 'LIVE', value: (device) => String(device.liveSessions), align: 'right' },
      { header: 'FINGERPRINT', value: (device) => device.fingerprint },
      { header: 'ID', value: (device) => device.id },
    ])
  )
  return 0
}

async function runDevicesAlias(rest: readonly string[]): Promise<number> {
  let json = false
  let clear = false
  let id: string | undefined
  const names: string[] = []
  for (const arg of rest) {
    if (arg === '--json') {
      json = true
      continue
    }
    if (arg === '--clear') {
      clear = true
      continue
    }
    if (arg.startsWith('-')) throw new Error(`unknown option: ${arg}`)
    if (id === undefined) id = arg
    else names.push(arg)
  }
  if (id === undefined) throw new Error('usage: clara devices alias <id> [<name> | --clear]')
  if (clear && names.length > 0) throw new Error('--clear cannot be combined with a name')
  if (!clear && names.length === 0) {
    throw new Error('usage: clara devices alias <id> [<name> | --clear]')
  }
  const alias = clear ? null : names.join(' ').trim()
  if (alias !== null && alias.length === 0) {
    throw new Error('usage: clara devices alias <id> [<name> | --clear]')
  }
  const { client } = requireHubClient()
  const result = await client.devices.setAlias({ id, alias })
  if (json) {
    console.log(JSON.stringify(result, null, 2))
    return 0
  }
  if (result.alias === null) console.log(`Cleared alias for device ${result.id}.`)
  else console.log(`Set alias for device ${result.id} to ${result.alias}.`)
  return 0
}

async function runDevicesRevoke(rest: readonly string[]): Promise<number> {
  let json = false
  let all = false
  const ids: string[] = []
  for (const arg of rest) {
    if (arg === '--json') {
      json = true
      continue
    }
    if (arg === '--all') {
      all = true
      continue
    }
    if (arg.startsWith('-')) throw new Error(`unknown option: ${arg}`)
    ids.push(arg)
  }
  if (all) {
    if (ids.length > 0) throw new Error('revoke --all does not accept a device id')
    const { client } = requireHubClient()
    const result = await client.devices.revokeAll()
    if (json) console.log(JSON.stringify(result, null, 2))
    else console.log(`Revoked ${result.revoked} device(s).`)
    return 0
  }
  if (ids.length === 0) throw new Error('usage: clara devices revoke <id> | --all')
  if (ids.length > 1) throw new Error('clara devices revoke accepts one device id')
  const { client } = requireHubClient()
  const result = await client.devices.revoke({ id: ids[0]! })
  if (json) console.log(JSON.stringify(result, null, 2))
  else console.log(`Revoked device ${result.id}.`)
  return 0
}

async function runDevicesPurge(rest: readonly string[]): Promise<number> {
  let json = false
  const ids: string[] = []
  for (const arg of rest) {
    if (arg === '--json') {
      json = true
      continue
    }
    if (arg.startsWith('-')) throw new Error(`unknown option: ${arg}`)
    ids.push(arg)
  }
  if (ids.length === 0) throw new Error('usage: clara devices purge <id>')
  if (ids.length > 1) throw new Error('clara devices purge accepts one device id')
  const { client } = requireHubClient()
  const result = await client.devices.purge({ id: ids[0]! })
  if (json) console.log(JSON.stringify(result, null, 2))
  else console.log(`Purged device ${result.id}.`)
  return 0
}
