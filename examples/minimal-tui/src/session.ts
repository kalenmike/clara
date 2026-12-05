import { createInterface, type Interface } from 'node:readline/promises'
import {
  chatStore,
  superviseHarnessStream,
  type ClaraEvent,
  type ClaraProjectLocation,
  type ClaraRuntime,
  type ClaraSession,
  type HarnessStreamHandle,
} from '@clara/sdk'
import { HELP } from './args.ts'
import {
  announcePermission,
  formatPending,
  parsePermissionCommand,
  type PendingPermissions,
  type PermissionDecision,
} from './permissions.ts'
import {
  describeLiveEvent,
  isBusyEvent,
  isIdleEvent,
  sessionIDOf,
  write,
  writeError,
} from './render.ts'

type SessionRuntime = {
  clara: ClaraRuntime
  session: ClaraSession
  pending: PendingPermissions
  rl: Interface
  isBusy: () => boolean
  markBusy: (busy: boolean) => void
  shutdown: () => Promise<void>
}

export async function hydrate(clara: ClaraRuntime, sessionID: string): Promise<void> {
  const page = await clara.client.message.list({ sessionID, limit: 50 })
  chatStore.hydrate(sessionID, page.data, page.cursor.previous ?? null)
}

export async function runSession(
  clara: ClaraRuntime,
  session: ClaraSession,
  location: ClaraProjectLocation
): Promise<void> {
  const harnessID = session.harnessID ?? location.harnessID
  const pending: PendingPermissions = new Map()
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  let busy = chatStore.getSnapshot(session.id).status.type !== 'idle'
  let closing = false

  const stream = startStream(
    clara,
    harnessID,
    session.id,
    pending,
    () => {
      busy = true
    },
    () => {
      busy = false
    }
  )
  void seedPendingPermissions(clara, harnessID, session.id, pending)

  const shutdown = async (code = 0): Promise<void> => {
    if (closing) process.exit(code)
    closing = true
    if (busy) {
      try {
        await clara.sessions.interrupt({ sessionID: session.id })
      } catch {
        // Best effort: the socket may already be gone.
      }
    }
    stream.stop()
    clara.close()
    rl.close()
    process.exit(code)
  }

  const runtime: SessionRuntime = {
    clara,
    session,
    pending,
    rl,
    isBusy: () => busy,
    markBusy: (value) => {
      busy = value
    },
    shutdown: () => shutdown(0),
  }

  const onSignal = (): void => {
    if (closing) process.exit(0)
    void shutdown(0)
  }
  process.on('SIGINT', onSignal)
  process.on('SIGTERM', onSignal)
  rl.on('SIGINT', onSignal)

  await promptLoop(runtime)
  await runtime.shutdown()
}

async function promptLoop(runtime: SessionRuntime): Promise<void> {
  while (true) {
    let line: string
    try {
      line = (await runtime.rl.question('clara> ')).trim()
    } catch {
      return
    }
    if (!line) continue
    if (line.startsWith('/')) {
      await handleCommand(runtime, line)
      continue
    }
    try {
      await runtime.clara.sessions.prompt({ sessionID: runtime.session.id, text: line })
      write('sent> prompt queued')
      runtime.markBusy(true)
    } catch (cause) {
      writeError(`Could not send the prompt: ${errorMessage(cause)}`)
    }
  }
}

async function handleCommand(runtime: SessionRuntime, line: string): Promise<void> {
  const permission = parsePermissionCommand(line)
  if (permission) {
    await replyPermission(runtime, permission.decision, permission.requestID)
    return
  }
  switch (line) {
    case '/help':
      write(HELP)
      return
    case '/exit':
    case '/quit':
      await runtime.shutdown()
      return
    case '/interrupt':
      await interrupt(runtime)
      return
    case '/pending':
      for (const pendingLine of formatPending(runtime.pending)) write(pendingLine)
      return
    default:
      write(`Unknown command: ${line}`)
      write('Type /help for the command list.')
  }
}

async function replyPermission(
  runtime: SessionRuntime,
  decision: PermissionDecision,
  requestID: string
): Promise<void> {
  if (!requestID) {
    write(`Usage: ${commandFor(decision)} <request-id>`)
    return
  }
  try {
    await runtime.clara.client.permission.reply({
      sessionID: runtime.session.id,
      requestID,
      decision,
    })
    runtime.pending.delete(requestID)
    write(`permission ${requestID}: ${describeDecision(decision)}`)
  } catch (cause) {
    writeError(`Could not reply to permission ${requestID}: ${errorMessage(cause)}`)
  }
}

async function interrupt(runtime: SessionRuntime): Promise<void> {
  try {
    const result = await runtime.clara.sessions.interrupt({ sessionID: runtime.session.id })
    write(result.interrupted ? 'Interrupted.' : 'The session is not busy.')
    runtime.markBusy(false)
  } catch (cause) {
    writeError(`Could not interrupt the session: ${errorMessage(cause)}`)
  }
}

function startStream(
  clara: ClaraRuntime,
  harnessID: string,
  sessionID: string,
  pending: PendingPermissions,
  onBusy: () => void,
  onIdle: () => void
): HarnessStreamHandle {
  const recover = async (): Promise<void> => {
    write('[stream] reconnected; refreshing transcript')
    chatStore.resetHistory(sessionID)
    try {
      await hydrate(clara, sessionID)
    } catch (cause) {
      writeError(`Could not refresh the transcript: ${errorMessage(cause)}`)
    }
    await seedPendingPermissions(clara, harnessID, sessionID, pending)
  }

  return superviseHarnessStream({
    client: clara.client,
    harnessID,
    onEvent: (event) => handleEvent(event, sessionID, pending, onBusy, onIdle),
    onState: (state) => {
      if (state === 'reconnecting') write('[stream] reconnecting…')
      else if (state === 'live') write('[stream] live')
    },
    onError: (message) => writeError(`[stream] ${message}`),
    onRecovered: () => {
      void recover()
    },
  })
}

async function seedPendingPermissions(
  clara: ClaraRuntime,
  harnessID: string,
  sessionID: string,
  pending: PendingPermissions
): Promise<void> {
  try {
    const response = await clara.client.permission.request.list({ harnessID })
    for (const request of response.data) {
      if (request.sessionID === sessionID) pending.set(request.id, request)
    }
  } catch (cause) {
    writeError(`Could not list pending permissions: ${errorMessage(cause)}`)
  }
}

function handleEvent(
  event: ClaraEvent,
  sessionID: string,
  pending: PendingPermissions,
  onBusy: () => void,
  onIdle: () => void
): void {
  chatStore.dispatch(event)

  if (event.type === 'permission.asked') {
    if (event.data.sessionID !== sessionID) return
    pending.set(event.data.id, event.data)
    announcePermission(event.data)
    return
  }
  if (event.type === 'permission.replied') {
    if (event.data.sessionID !== sessionID) return
    pending.delete(event.data.requestID)
    write(`permission ${event.data.requestID}: replied ${event.data.reply}`)
    return
  }

  if (sessionIDOf(event) !== sessionID) return
  if (isBusyEvent(event)) onBusy()
  if (isIdleEvent(event)) onIdle()
  for (const line of describeLiveEvent(event, sessionID)) write(line)
}

function commandFor(decision: PermissionDecision): string {
  if (decision === 'once') return '/allow'
  if (decision === 'always') return '/always'
  return '/reject'
}

function describeDecision(decision: PermissionDecision): string {
  if (decision === 'once') return 'allowed once'
  if (decision === 'always') return 'always allowed'
  return 'rejected'
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}
