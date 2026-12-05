import { randomBytes } from 'node:crypto'
import {
  chatStore,
  encodePairingCode,
  parseClaraPairing,
  PROTOCOL_VERSION,
  type ClaraDeviceStore,
  type ClaraProjectLocation,
  type ClaraRuntime,
  type ClaraSession,
  type ClaraSpace,
  type PairingPayload,
} from '@clara/sdk'
import { connectClara, createFileDeviceStore } from '@clara/sdk/node'
import { HELP, parseArgs, type CliOptions } from './args.ts'
import { printTranscript, write, writeError } from './render.ts'
import { hydrate, runSession } from './session.ts'

async function main(): Promise<void> {
  let options: CliOptions
  try {
    options = parseArgs(process.argv.slice(2))
  } catch (cause) {
    writeError(errorMessage(cause))
    write(HELP)
    process.exit(1)
  }

  if (options.help) {
    write(HELP)
    return
  }
  if (options.selfCheck) {
    runSelfCheck()
    return
  }

  await runClient(options)
}

async function runClient(options: CliOptions): Promise<void> {
  const storage = options.store
    ? createFileDeviceStore({ path: options.store })
    : createFileDeviceStore()

  if (!options.pair && !(await loadStoredDevice(storage))) {
    writeError('No paired device was found. Pair this terminal client first:')
    writeError('  clara pair hub')
    writeError('  pnpm --filter @clara/example-minimal-tui start -- --pair "<code>"')
    process.exit(1)
  }

  let clara: ClaraRuntime
  try {
    clara = options.pair
      ? await connectClara({ pairing: options.pair, storage, relayWsUrl: options.ws })
      : await connectClara({ storage, relayWsUrl: options.ws })
  } catch (cause) {
    writeError(`Could not connect to the Clara hub: ${errorMessage(cause)}`)
    writeError('Generate a new pairing code with `clara pair hub` and pass it with --pair.')
    process.exit(1)
  }

  try {
    const spaces = await clara.spaces.list()
    if (spaces.length === 0) {
      fail('This hub has no Spaces yet. Create one from the hub panel, then run this again.')
    }
    const space = selectSpace(spaces, options)
    const location = selectLocation(space, options)
    const session = await resolveSession(clara, space, location, options)

    await hydrate(clara, session.id)

    const connection = clara.snapshot.config
    write('')
    write(
      `Connected to Clara hub ${clara.snapshot.hub?.server.version ?? ''} (${connection?.room ?? 'unknown'} room)`
    )
    write(`Space: ${space.name ?? space.id}`)
    write(`Project: ${location.directory}`)
    write(`Session: ${session.title ?? session.id}`)
    write('Type /help for commands, Ctrl+C to interrupt.')
    write('')
    printTranscript(chatStore.getSnapshot(session.id))
    write('')

    await runSession(clara, session, location)
  } catch (cause) {
    clara.close()
    fail(errorMessage(cause))
  }
}

function selectSpace(spaces: ClaraSpace[], options: CliOptions): ClaraSpace {
  if (options.space) {
    const match = spaces.find((space) => space.id === options.space)
    if (match) return match
    const available = spaces.map((space) => `  ${space.id}  ${space.name ?? ''}`).join('\n')
    fail(`No Space matches --space ${options.space}. Available Spaces:\n${available}`)
  }
  return (
    spaces.find((space) => space.projects.some((project) => project.locations.length > 0)) ??
    spaces[0]!
  )
}

function selectLocation(space: ClaraSpace, options: CliOptions): ClaraProjectLocation {
  const projects = options.project
    ? space.projects.filter((project) => project.id === options.project)
    : space.projects
  if (options.project && projects.length === 0) {
    fail(`No Project matches --project ${options.project} in Space ${space.name ?? space.id}.`)
  }
  for (const project of projects) {
    const location = project.locations[0]
    if (location) return location
  }
  fail(
    `No project location is available in Space ${space.name ?? space.id}. Add a project location from the hub panel.`
  )
}

async function resolveSession(
  clara: ClaraRuntime,
  space: ClaraSpace,
  location: ClaraProjectLocation,
  options: CliOptions
): Promise<ClaraSession> {
  if (options.session) return clara.sessions.get({ sessionID: options.session })

  if (!options.newSession) {
    const response = await clara.sessions.list({ space: space.id })
    const recent = [...response.data].sort((a, b) => b.time.updated - a.time.updated)[0]
    if (recent) return recent
  }

  return clara.sessions.create({
    location: { directory: location.directory },
    harnessID: location.harnessID,
  })
}

async function loadStoredDevice(storage: ClaraDeviceStore): Promise<boolean> {
  try {
    return (await storage.load()) !== null
  } catch {
    return false
  }
}

function runSelfCheck(): void {
  const payload: PairingPayload = {
    v: PROTOCOL_VERSION,
    wsUrl: 'ws://127.0.0.1:8788/ws',
    room: 'local',
    enrollId: 'self-check',
    enrollToken: randomBytes(32).toString('base64url'),
    fingerprint: 'self-check',
    expiresAt: Date.now() + 600_000,
  }
  const code = encodePairingCode(payload)
  const decoded = parseClaraPairing(code)

  const checks: Array<[boolean, string]> = [
    [code.length > 0, 'pairing code encoded'],
    [decoded !== null, 'pairing code decoded'],
    [decoded?.v === PROTOCOL_VERSION, `protocol version ${PROTOCOL_VERSION}`],
    [decoded?.wsUrl === payload.wsUrl, 'endpoint round-trips'],
    [decoded?.room === payload.room, 'room round-trips'],
    [decoded?.enrollToken === payload.enrollToken, 'enrollment token round-trips'],
    [decoded?.fingerprint === payload.fingerprint, 'fingerprint round-trips'],
    [decoded?.expiresAt === payload.expiresAt, 'expiry round-trips'],
    [typeof globalThis.WebSocket === 'function', 'global WebSocket available'],
  ]

  write(`Node ${process.version}`)
  for (const [ok, label] of checks) write(`${ok ? 'PASS' : 'FAIL'} ${label}`)

  const failed = checks.filter(([ok]) => !ok)
  if (failed.length > 0) process.exitCode = 1
  else write('Offline self-check passed.')
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

function fail(message: string): never {
  writeError(message)
  process.exit(1)
}

main().catch((cause: unknown) => {
  writeError(errorMessage(cause))
  process.exit(1)
})
