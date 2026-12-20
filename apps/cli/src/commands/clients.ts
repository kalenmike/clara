import { requireHubClient } from '../hub/api.ts'
import { resolvePaths } from '../paths.ts'
import { detectRole } from '../state/role.ts'
import { fetchClientStatusReport } from '../status/client-status.ts'
import { renderClientsReport } from '../status/client-view.ts'
import { bold } from '../ui/color.ts'
import { printClientPairing } from './pairing-view.ts'
import { pairingGuard } from './role-guard.ts'

const CLIENTS_HELP = `${bold('Clara clients')}

Show paired client devices and print a browser pairing code.

Usage:
  clara clients status [--json]
  clara clients pair [--no-relay] [--no-qr] [--cancel <pairing-id>] [--json]

Options:
  --no-relay          create a local-only pairing code without the relay
  --no-qr             skip the pairing QR code
  --cancel <id>       cancel a pairing code before it is used
  --json              machine-readable output`

export function renderClientsHelp(args: readonly string[] = []): string {
  if (
    args[0] &&
    args[0] !== 'status' &&
    args[0] !== 'pair' &&
    args[0] !== '--help' &&
    args[0] !== '-h'
  ) {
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
  if (sub === 'status') return runClientsStatus(rest)
  if (sub === 'pair') return runClientsPair(rest)
  throw new Error(`unknown clients command: ${sub} (try \`clara clients --help\`)`)
}

async function runClientsStatus(rest: readonly string[]): Promise<number> {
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

async function runClientsPair(rest: readonly string[]): Promise<number> {
  let noRelay = false
  let noQr = false
  let json = false
  let cancel: string | undefined
  const targets: string[] = []
  for (let index = 0; index < rest.length; index++) {
    const arg = rest[index]!
    if (arg === '--no-relay') {
      noRelay = true
      continue
    }
    if (arg === '--no-qr') {
      noQr = true
      continue
    }
    if (arg === '--json') {
      json = true
      continue
    }
    if (arg === '--cancel') {
      const value = rest[++index]
      if (!value || value.startsWith('-')) throw new Error('--cancel needs a pairing id')
      cancel = value
      continue
    }
    if (arg.startsWith('--cancel=')) {
      const value = arg.slice('--cancel='.length)
      if (!value || value.startsWith('-')) throw new Error('--cancel needs a pairing id')
      cancel = value
      continue
    }
    if (arg.startsWith('-')) throw new Error(`unknown option: ${arg}`)
    targets.push(arg)
  }
  if (targets.length > 0) {
    throw new Error(`clients pair does not accept targets: ${targets[0]}`)
  }
  if (cancel !== undefined && (noRelay || noQr)) {
    throw new Error('--cancel cannot be combined with --no-relay or --no-qr')
  }

  const guard = pairingGuard(detectRole(resolvePaths()), 'hub')
  if (guard) {
    console.error(guard)
    return 1
  }

  const { client } = requireHubClient()
  if (cancel !== undefined) {
    const result = await client.devices.cancelPairing({ pairingId: cancel })
    if (json) console.log(JSON.stringify(result, null, 2))
    else console.log(`Cancelled pairing ${cancel}.`)
    return 0
  }

  const result = await client.devices.createPairing({ localOnly: noRelay })
  if (json) {
    console.log(JSON.stringify(result, null, 2))
    return 0
  }
  printClientPairing(result.pairing, { noRelay, noQr })
  return 0
}
