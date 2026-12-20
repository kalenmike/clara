import type { CloudflareDeployInput, ConfigUpdate } from './control-types.ts'
import { requireHubClient, type HubApiClient } from '../hub/api.ts'
import { bold } from '../ui/color.ts'
import { readStdin } from '../ui/prompt.ts'
import {
  confirmDestructive,
  intOption,
  option,
  parseControlArgs,
  parseOnOff,
  printJson,
  requireNoPositionals,
  type ControlArgs,
} from './control-args.ts'

const HELP = `${bold('Clara network')}

Inspect and control hub connectivity, configuration, and traffic.

Usage:
  clara network status [--json]
  clara network offline --yes [--json] | online [--json]
  clara network config [--json]
  clara network config set [--local-access <mode>] [--bind-host <host>]
                           [--clear-bind-host] [--web-url <url> | --clear-web-url]
                           [--vapid-subject <value> | --clear-vapid-subject] [--json]
  clara network relay [--json]
  clara network relay set [--url <url>] [--token-stdin] [--json]
  clara network relay room regenerate --yes [--json]
  clara network relay clear --yes [--json]
  clara network relay cloudflare [--json]
  clara network relay cloudflare accounts [--token-stdin] [--json]
  clara network relay cloudflare zones --account <id> [--token-stdin] [--json]
  clara network relay cloudflare deploy --account <id> [--token-stdin] ... [--json]
  clara network relay cloudflare forget --yes [--json]
  clara network push [--json] | push retry [--json] | push reset --yes [--json]
  clara network monitoring [on|off] [--json]
  clara network traffic [--json]
  clara network sync [on|off] [--interval <seconds>] [--json]

Options:
  --json          machine-readable output
  --yes           confirm a destructive action without prompting
  --token-stdin   read a token from stdin; it is never printed`

export function renderNetworkHelp(): string {
  return HELP
}

export async function runNetworkCommand(args: readonly string[]): Promise<number> {
  const [sub = 'status', ...rest] = args
  if (sub === 'help' || sub === '--help' || sub === '-h') {
    console.log(HELP)
    return 0
  }
  if (sub === 'status') return showStatus(rest)
  if (sub === 'offline' || sub === 'online') return setOnline(sub === 'online', rest)
  if (sub === 'config') return configCommand(rest)
  if (sub === 'relay') return relayCommand(rest)
  if (sub === 'push') return pushCommand(rest)
  if (sub === 'monitoring') return monitoringCommand(rest)
  if (sub === 'traffic') return trafficCommand(rest)
  if (sub === 'sync') return syncCommand(rest)
  throw new Error(`unknown network command: ${sub} (try \`clara network --help\`)`)
}

async function showStatus(args: readonly string[]): Promise<number> {
  const parsed = parseControlArgs(args, { booleans: ['json'] })
  requireNoPositionals(parsed, 'network status')
  const { client } = requireHubClient()
  const status = await client.hub.status()
  if (parsed.flags.has('json')) {
    printJson(status)
    return 0
  }
  console.log(`Connections: ${status.agent.stopped ? 'offline' : 'online'}`)
  console.log(
    `Local: ${status.local.active ? status.local.url : 'off'} (${status.local.effective ? 'effective' : 'ineffective'})`
  )
  console.log(
    `Relay: ${status.relay.configured ? `${status.relay.status}${status.relay.url ? ` ${status.relay.url}` : ''}` : 'not configured'}`
  )
  console.log(
    `Push: ${status.push.effective ? 'on' : 'off'} (${status.push.subscriptions} subscription(s))`
  )
  console.log(`Monitoring: ${status.controls.monitoring.enabled ? 'on' : 'off'}`)
  console.log(
    `Sync: ${status.controls.sync.enabled ? 'on' : 'off'} every ${status.controls.sync.intervalMs / 1000}s`
  )
  return 0
}

async function setOnline(online: boolean, args: readonly string[]): Promise<number> {
  const parsed = parseControlArgs(args, {
    booleans: online ? ['json'] : ['yes', 'json'],
  })
  requireNoPositionals(parsed, online ? 'network online' : 'network offline')
  if (!online) {
    await confirmDestructive(
      parsed.flags.has('yes'),
      'Take every external hub connection offline? The hub and panel stay running.'
    )
  }
  const { client } = requireHubClient()
  const result = await client.controls.setStopped({ stopped: !online })
  if (parsed.flags.has('json')) printJson(result)
  else console.log(`External connections are ${online ? 'online' : 'offline'}.`)
  return 0
}

async function configCommand(args: readonly string[]): Promise<number> {
  const [first, ...tail] = args
  const sub = first?.startsWith('-') ? 'show' : (first ?? 'show')
  const rest = first?.startsWith('-') ? args : tail
  if (sub === 'show') {
    const parsed = parseControlArgs(rest, { booleans: ['json'] })
    requireNoPositionals(parsed, 'network config')
    const { client } = requireHubClient()
    const result = await client.config.get()
    if (parsed.flags.has('json')) printJson(result)
    else printConfig(result.config)
    return 0
  }
  if (sub !== 'set') throw new Error(`unknown network config command: ${sub}`)
  const parsed = parseControlArgs(rest, {
    booleans: ['clear-bind-host', 'clear-web-url', 'clear-vapid-subject', 'json'],
    values: ['local-access', 'bind-host', 'web-url', 'vapid-subject'],
  })
  requireNoPositionals(parsed, 'network config set')
  const update = configUpdate(parsed)
  const { client } = requireHubClient()
  const result = await client.config.update(update)
  if (parsed.flags.has('json')) printJson(result)
  else {
    console.log('Hub configuration saved.')
    printConfig(result.config)
  }
  return 0
}

function configUpdate(args: ControlArgs): ConfigUpdate {
  const update: ConfigUpdate = {}
  const access = option(args, 'local-access')
  if (access !== undefined) {
    if (!['loopback', 'docker', 'lan', 'custom'].includes(access)) {
      throw new Error('--local-access must be loopback, docker, lan, or custom')
    }
    update.localAccess = access as ConfigUpdate['localAccess']
  }
  if (option(args, 'bind-host') !== undefined && args.flags.has('clear-bind-host')) {
    throw new Error('--bind-host and --clear-bind-host are mutually exclusive')
  }
  if (option(args, 'bind-host') !== undefined) update.localBindHost = option(args, 'bind-host')
  if (args.flags.has('clear-bind-host')) update.localBindHost = null
  if (option(args, 'web-url') !== undefined && args.flags.has('clear-web-url')) {
    throw new Error('--web-url and --clear-web-url are mutually exclusive')
  }
  if (option(args, 'web-url') !== undefined) update.pairingBaseUrl = option(args, 'web-url')
  if (args.flags.has('clear-web-url')) update.pairingBaseUrl = null
  if (option(args, 'vapid-subject') !== undefined && args.flags.has('clear-vapid-subject')) {
    throw new Error('--vapid-subject and --clear-vapid-subject are mutually exclusive')
  }
  if (option(args, 'vapid-subject') !== undefined)
    update.vapidSubject = option(args, 'vapid-subject')
  if (args.flags.has('clear-vapid-subject')) update.vapidSubject = null
  if (Object.keys(update).length === 0) {
    throw new Error('network config set needs at least one field to change')
  }
  return update
}

function printConfig(config: {
  localAccess?: { value: string; source: string }
  localBindHost?: { value: string; source: string }
  pairingBaseUrl: { value: string; source: string }
  vapidSubject: { value: string; source: string }
}): void {
  console.log(
    `Direct access: ${config.localAccess?.value ?? 'loopback'} (${config.localAccess?.source ?? 'default'})`
  )
  console.log(
    `Bind host: ${config.localBindHost?.value || 'default'} (${config.localBindHost?.source ?? 'default'})`
  )
  console.log(`Web URL: ${config.pairingBaseUrl.value} (${config.pairingBaseUrl.source})`)
  console.log(`VAPID contact: ${config.vapidSubject.value} (${config.vapidSubject.source})`)
}

async function relayCommand(args: readonly string[]): Promise<number> {
  const [first, ...tail] = args
  const sub = first?.startsWith('-') ? 'show' : (first ?? 'show')
  const rest = first?.startsWith('-') ? args : tail
  if (sub === 'show') return showRelay(rest)
  if (sub === 'set') return setRelay(rest)
  if (sub === 'clear') return clearRelay(rest)
  if (sub === 'room') {
    const [action, ...roomArgs] = rest
    if (action !== 'regenerate') throw new Error('usage: clara network relay room regenerate --yes')
    const parsed = parseControlArgs(roomArgs, { booleans: ['yes', 'json'] })
    requireNoPositionals(parsed, 'network relay room regenerate')
    await confirmDestructive(
      parsed.flags.has('yes'),
      'Regenerate the relay room? Every paired device will need to pair again.'
    )
    const { client } = requireHubClient()
    const result = await client.relay.regenerateRoom()
    if (parsed.flags.has('json')) printJson(result)
    else console.log('Relay room regenerated. Pair every device again.')
    return 0
  }
  if (sub === 'cloudflare') return cloudflareCommand(rest)
  throw new Error(`unknown network relay command: ${sub}`)
}

async function showRelay(args: readonly string[]): Promise<number> {
  const parsed = parseControlArgs(args, { booleans: ['json'] })
  requireNoPositionals(parsed, 'network relay')
  const { client } = requireHubClient()
  const status = await client.hub.status()
  if (parsed.flags.has('json')) printJson(status.relay)
  else printRelay(status.relay)
  return 0
}

function printRelay(relay: {
  configured: boolean
  url?: string
  room?: string
  status: string
  effective: boolean
  agentTokenConfigured: boolean
  urlSource?: string
  roomSource?: string
  agentTokenSource?: string
}): void {
  if (!relay.configured) {
    console.log('Relay: not configured')
    return
  }
  console.log(`Relay: ${relay.status}${relay.effective ? '' : ' (ineffective)'}`)
  console.log(`URL: ${relay.url ?? '-'} (${relay.urlSource ?? 'unknown'})`)
  console.log(`Room: ${relay.room ?? '-'} (${relay.roomSource ?? 'unknown'})`)
  console.log(
    `Hub token: ${relay.agentTokenConfigured ? 'configured' : 'missing'} (${relay.agentTokenSource ?? 'unknown'})`
  )
}

async function readOptionalToken(args: ControlArgs): Promise<string | undefined> {
  if (!args.flags.has('token-stdin')) return undefined
  const token = await readStdin()
  if (!token) throw new Error('--token-stdin received an empty token')
  return token
}

async function setRelay(args: readonly string[]): Promise<number> {
  const parsed = parseControlArgs(args, {
    booleans: ['token-stdin', 'json'],
    values: ['url'],
  })
  requireNoPositionals(parsed, 'network relay set')
  const url = option(parsed, 'url')
  const agentToken = await readOptionalToken(parsed)
  if (url === undefined && agentToken === undefined) {
    throw new Error('network relay set needs --url or --token-stdin')
  }
  const { client } = requireHubClient()
  const result = await client.relay.update({
    ...(url !== undefined ? { url } : {}),
    ...(agentToken !== undefined ? { agentToken } : {}),
  })
  if (parsed.flags.has('json')) printJson(result)
  else console.log('Relay saved. Devices may need to pair again if the room or hub token changed.')
  return 0
}

async function clearRelay(args: readonly string[]): Promise<number> {
  const parsed = parseControlArgs(args, { booleans: ['yes', 'json'] })
  requireNoPositionals(parsed, 'network relay clear')
  await confirmDestructive(parsed.flags.has('yes'), 'Clear panel-managed relay values?')
  const { client } = requireHubClient()
  const result = await client.relay.clear()
  if (parsed.flags.has('json')) printJson(result)
  else console.log('Panel relay values cleared.')
  return 0
}

async function requireCloudflare(client: HubApiClient['client']): Promise<void> {
  const status = await client.hub.status()
  if (!status.relay.cloudflare?.available) {
    throw new Error('This hub build does not include Cloudflare relay deployment.')
  }
}

async function cloudflareCommand(args: readonly string[]): Promise<number> {
  const [first, ...tail] = args
  const sub = first?.startsWith('-') ? 'show' : (first ?? 'show')
  const rest = first?.startsWith('-') ? args : tail
  if (sub === 'accounts') {
    const parsed = parseControlArgs(rest, { booleans: ['token-stdin', 'json'] })
    requireNoPositionals(parsed, 'network relay cloudflare accounts')
    const token = await readOptionalToken(parsed)
    const { client } = requireHubClient()
    await requireCloudflare(client)
    const result = await client.cloudflare.accounts(token !== undefined ? { token } : {})
    if (parsed.flags.has('json')) printJson(result)
    else for (const account of result.accounts) console.log(`${account.id}\t${account.name}`)
    return 0
  }
  if (sub === 'zones') {
    const parsed = parseControlArgs(rest, {
      booleans: ['token-stdin', 'json'],
      values: ['account'],
    })
    requireNoPositionals(parsed, 'network relay cloudflare zones')
    const accountId = option(parsed, 'account')
    if (!accountId) throw new Error('--account is required')
    const token = await readOptionalToken(parsed)
    const { client } = requireHubClient()
    await requireCloudflare(client)
    const result = await client.cloudflare.zones({
      accountId,
      ...(token !== undefined ? { token } : {}),
    })
    if (parsed.flags.has('json')) printJson(result)
    else for (const zone of result.zones) console.log(`${zone.id}\t${zone.name}`)
    return 0
  }
  if (sub === 'deploy') return deployCloudflare(rest)
  if (sub === 'forget') {
    const parsed = parseControlArgs(rest, { booleans: ['yes', 'json'] })
    requireNoPositionals(parsed, 'network relay cloudflare forget')
    await confirmDestructive(parsed.flags.has('yes'), 'Forget the stored Cloudflare API token?')
    const { client } = requireHubClient()
    await requireCloudflare(client)
    const result = await client.cloudflare.forget()
    if (parsed.flags.has('json')) printJson(result)
    else console.log('Cloudflare API token forgotten.')
    return 0
  }
  if (sub !== 'show') throw new Error(`unknown Cloudflare command: ${sub}`)
  const parsed = parseControlArgs(rest, { booleans: ['json'] })
  requireNoPositionals(parsed, 'network relay cloudflare')
  const { client } = requireHubClient()
  const status = await client.hub.status()
  const cloudflare = status.relay.cloudflare
  if (!cloudflare?.available) {
    throw new Error('This hub build does not include Cloudflare relay deployment.')
  }
  if (parsed.flags.has('json')) printJson(cloudflare)
  else {
    console.log(
      `Cloudflare deployment: ${cloudflare.managed ? (cloudflare.hostname ?? 'managed') : 'not deployed'}`
    )
    console.log(`Token: ${cloudflare.tokenStored ? 'stored' : 'not stored'}`)
    console.log(`Connected: ${cloudflare.connected ? 'yes' : 'no'}`)
    if (cloudflare.error) console.log(`Error: ${cloudflare.error}`)
  }
  return 0
}

async function deployCloudflare(args: readonly string[]): Promise<number> {
  const parsed = parseControlArgs(args, {
    booleans: [
      'token-stdin',
      'remember-token',
      'no-remember-token',
      'replace',
      'preview-urls',
      'disable-workers-dev',
      'json',
    ],
    values: ['account', 'script', 'custom-hostname', 'zone'],
  })
  requireNoPositionals(parsed, 'network relay cloudflare deploy')
  const accountId = option(parsed, 'account')
  if (!accountId) throw new Error('--account is required')
  if (parsed.flags.has('remember-token') && parsed.flags.has('no-remember-token')) {
    throw new Error('--remember-token and --no-remember-token are mutually exclusive')
  }
  const hostname = option(parsed, 'custom-hostname')
  const zoneId = option(parsed, 'zone')
  if ((zoneId || parsed.flags.has('disable-workers-dev')) && !hostname) {
    throw new Error('--zone and --disable-workers-dev require --custom-hostname')
  }
  const token = await readOptionalToken(parsed)
  const input: CloudflareDeployInput = {
    accountId,
    ...(token !== undefined ? { token } : {}),
    ...(option(parsed, 'script') ? { scriptName: option(parsed, 'script') } : {}),
    ...(parsed.flags.has('remember-token') ? { rememberToken: true } : {}),
    ...(parsed.flags.has('no-remember-token') ? { rememberToken: false } : {}),
    ...(parsed.flags.has('replace') ? { replaceExisting: true } : {}),
    ...(parsed.flags.has('preview-urls') ? { previewUrls: true } : {}),
    ...(hostname ? { customDomain: { hostname, ...(zoneId ? { zoneId } : {}) } } : {}),
    ...(parsed.flags.has('disable-workers-dev') ? { disableWorkersDev: true } : {}),
  }
  const { client } = requireHubClient()
  await requireCloudflare(client)
  const result = await client.cloudflare.deploy(input)
  if (parsed.flags.has('json')) printJson(result)
  else {
    console.log(`Relay deployed at ${result.deployment.hostname ?? 'Cloudflare'}.`)
    console.log('Existing devices must pair again to use it.')
    if (result.warning) console.log(`Warning: ${result.warning}`)
  }
  return 0
}

async function pushCommand(args: readonly string[]): Promise<number> {
  const [first, ...tail] = args
  const sub = first?.startsWith('-') ? 'show' : (first ?? 'show')
  const rest = first?.startsWith('-') ? args : tail
  if (sub === 'show') {
    const parsed = parseControlArgs(rest, { booleans: ['json'] })
    requireNoPositionals(parsed, 'network push')
    const { client } = requireHubClient()
    const status = await client.hub.status()
    if (parsed.flags.has('json')) printJson(status.push)
    else {
      console.log(
        `Push: ${status.push.effective ? 'on' : 'off'} (${status.push.subscriptions} subscription(s), ${status.push.failing} failing)`
      )
      console.log(`VAPID key: ${status.push.vapidConfigured ? 'configured' : 'missing'}`)
      console.log(
        `Storage: ${status.push.storageAvailable ? 'available' : (status.push.storageError ?? 'unavailable')}`
      )
    }
    return 0
  }
  if (sub === 'retry') {
    const parsed = parseControlArgs(rest, { booleans: ['json'] })
    requireNoPositionals(parsed, 'network push retry')
    const { client } = requireHubClient()
    const result = await client.push.reloadStorage()
    if (parsed.flags.has('json')) printJson(result)
    else
      console.log(
        result.storage.available
          ? 'Push storage reloaded.'
          : `Push storage unavailable: ${result.storage.error ?? 'unknown error'}`
      )
    return 0
  }
  if (sub === 'reset') {
    const parsed = parseControlArgs(rest, { booleans: ['yes', 'json'] })
    requireNoPositionals(parsed, 'network push reset')
    await confirmDestructive(parsed.flags.has('yes'), 'Delete every stored push subscription?')
    const { client } = requireHubClient()
    const result = await client.push.resetStorage()
    if (parsed.flags.has('json')) printJson(result)
    else console.log('Push subscriptions reset.')
    return 0
  }
  throw new Error(`unknown network push command: ${sub}`)
}

async function monitoringCommand(args: readonly string[]): Promise<number> {
  const parsed = parseControlArgs(args, { booleans: ['json'] })
  if (parsed.positionals.length > 1) throw new Error('usage: clara network monitoring [on|off]')
  const { client } = requireHubClient()
  if (parsed.positionals.length === 0) {
    const result = await client.controls.get()
    if (parsed.flags.has('json')) printJson({ monitoring: result.controls.monitoring })
    else console.log(`Traffic monitoring: ${result.controls.monitoring.enabled ? 'on' : 'off'}`)
    return 0
  }
  const enabled = parseOnOff(parsed.positionals[0], 'monitoring state')
  const result = await client.controls.setMonitoring({ enabled })
  if (parsed.flags.has('json')) printJson(result)
  else console.log(`Traffic monitoring ${enabled ? 'enabled' : 'disabled'}.`)
  return 0
}

async function trafficCommand(args: readonly string[]): Promise<number> {
  const parsed = parseControlArgs(args, { booleans: ['json'] })
  requireNoPositionals(parsed, 'network traffic')
  const { client } = requireHubClient()
  const status = await client.hub.status()
  if (parsed.flags.has('json')) {
    printJson({ monitoring: status.controls.monitoring, traffic: status.traffic })
    return 0
  }
  console.log(`Traffic monitoring: ${status.controls.monitoring.enabled ? 'on' : 'off'}`)
  console.log(`Bytes: ${status.traffic.totals.bytesIn + status.traffic.totals.bytesOut}`)
  const errors = Object.values(status.traffic.errors).reduce((sum, value) => sum + value, 0)
  console.log(`Requests: ${status.traffic.totals.requests}, errors: ${errors}`)
  return 0
}

async function syncCommand(args: readonly string[]): Promise<number> {
  const parsed = parseControlArgs(args, { booleans: ['json'], values: ['interval'] })
  if (parsed.positionals.length > 1)
    throw new Error('usage: clara network sync [on|off] [--interval <seconds>]')
  const { client } = requireHubClient()
  const current = await client.controls.get()
  if (parsed.positionals.length === 0 && option(parsed, 'interval') === undefined) {
    if (parsed.flags.has('json')) printJson({ sync: current.controls.sync })
    else
      console.log(
        `Client sync: ${current.controls.sync.enabled ? 'on' : 'off'} every ${current.controls.sync.intervalMs / 1000}s`
      )
    return 0
  }
  const enabled =
    parsed.positionals.length > 0
      ? parseOnOff(parsed.positionals[0], 'sync state')
      : current.controls.sync.enabled
  const seconds = intOption(parsed, 'interval')
  if (seconds !== undefined && (seconds < 5 || seconds > 900)) {
    throw new Error('--interval must be between 5 and 900 seconds')
  }
  const intervalMs = seconds !== undefined ? seconds * 1000 : current.controls.sync.intervalMs
  const result = await client.controls.setSync({ enabled, intervalMs })
  if (parsed.flags.has('json')) printJson(result)
  else console.log(`Client sync ${enabled ? 'enabled' : 'disabled'} every ${intervalMs / 1000}s.`)
  return 0
}
