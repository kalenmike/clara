import { createInterface, type Interface } from 'node:readline/promises'
import {
  chatStore,
  superviseHarnessStream,
  type ClaraEvent,
  type ClaraProjectLocation,
  type ClaraRuntime,
  type ClaraThread,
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
  threadIDOf,
  write,
  writeError,
} from './render.ts'

type ThreadRuntime = {
  clara: ClaraRuntime
  thread: ClaraThread
  pending: PendingPermissions
  rl: Interface
  isBusy: () => boolean
  markBusy: (busy: boolean) => void
  shutdown: () => Promise<void>
}

export async function hydrate(clara: ClaraRuntime, threadID: string): Promise<void> {
  const page = await clara.client.message.list({ threadID, limit: 50 })
  chatStore.hydrate(threadID, page.data, page.cursor.previous ?? null)
}

export async function runThread(
  clara: ClaraRuntime,
  thread: ClaraThread,
  location: ClaraProjectLocation
): Promise<void> {
  const harnessID = thread.harnessID ?? location.harnessID
  const pending: PendingPermissions = new Map()
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  let busy = chatStore.getSnapshot(thread.id).status.type !== 'idle'
  let closing = false

  const stream = startStream(
    clara,
    harnessID,
    thread.id,
    pending,
    () => {
      busy = true
    },
    () => {
      busy = false
    }
  )
  void seedPendingPermissions(clara, harnessID, thread.id, pending)

  const shutdown = async (code = 0): Promise<void> => {
    if (closing) process.exit(code)
    closing = true
    if (busy) {
      try {
        await clara.threads.interrupt({ threadID: thread.id })
      } catch {
        // Best effort: the socket may already be gone.
      }
    }
    stream.stop()
    clara.close()
    rl.close()
    process.exit(code)
  }

  const runtime: ThreadRuntime = {
    clara,
    thread,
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

async function promptLoop(runtime: ThreadRuntime): Promise<void> {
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
      await runtime.clara.threads.prompt({ threadID: runtime.thread.id, text: line })
      write('sent> prompt queued')
      runtime.markBusy(true)
    } catch (cause) {
      writeError(`Could not send the prompt: ${errorMessage(cause)}`)
    }
  }
}

async function handleCommand(runtime: ThreadRuntime, line: string): Promise<void> {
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
  runtime: ThreadRuntime,
  decision: PermissionDecision,
  requestID: string
): Promise<void> {
  if (!requestID) {
    write(`Usage: ${commandFor(decision)} <request-id>`)
    return
  }
  try {
    await runtime.clara.client.permission.reply({
      threadID: runtime.thread.id,
      requestID,
      decision,
    })
    runtime.pending.delete(requestID)
    write(`permission ${requestID}: ${describeDecision(decision)}`)
  } catch (cause) {
    writeError(`Could not reply to permission ${requestID}: ${errorMessage(cause)}`)
  }
}

async function interrupt(runtime: ThreadRuntime): Promise<void> {
  try {
    const result = await runtime.clara.threads.interrupt({ threadID: runtime.thread.id })
    write(result.interrupted ? 'Interrupted.' : 'The thread is not busy.')
    runtime.markBusy(false)
  } catch (cause) {
    writeError(`Could not interrupt the thread: ${errorMessage(cause)}`)
  }
}

function startStream(
  clara: ClaraRuntime,
  harnessID: string,
  threadID: string,
  pending: PendingPermissions,
  onBusy: () => void,
  onIdle: () => void
): HarnessStreamHandle {
  const recover = async (): Promise<void> => {
    write('[stream] reconnected; refreshing transcript')
    chatStore.resetHistory(threadID)
    try {
      await hydrate(clara, threadID)
    } catch (cause) {
      writeError(`Could not refresh the transcript: ${errorMessage(cause)}`)
    }
    await seedPendingPermissions(clara, harnessID, threadID, pending)
  }

  return superviseHarnessStream({
    client: clara.client,
    harnessID,
    onEvent: (event) => handleEvent(event, threadID, pending, onBusy, onIdle),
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
  threadID: string,
  pending: PendingPermissions
): Promise<void> {
  try {
    const response = await clara.client.permission.request.list({ harnessID })
    for (const request of response.data) {
      if (request.threadID === threadID) pending.set(request.id, request)
    }
  } catch (cause) {
    writeError(`Could not list pending permissions: ${errorMessage(cause)}`)
  }
}

function handleEvent(
  event: ClaraEvent,
  threadID: string,
  pending: PendingPermissions,
  onBusy: () => void,
  onIdle: () => void
): void {
  chatStore.dispatch(event)

  if (event.type === 'permission.asked') {
    if (event.data.threadID !== threadID) return
    pending.set(event.data.id, event.data)
    announcePermission(event.data)
    return
  }
  if (event.type === 'permission.replied') {
    if (event.data.threadID !== threadID) return
    pending.delete(event.data.requestID)
    write(`permission ${event.data.requestID}: replied ${event.data.reply}`)
    return
  }

  if (threadIDOf(event) !== threadID) return
  if (isBusyEvent(event)) onBusy()
  if (isIdleEvent(event)) onIdle()
  for (const line of describeLiveEvent(event, threadID)) write(line)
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
