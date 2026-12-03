import type { SessionRevert } from '@opencode/client'
import { AdapterError } from './errors.ts'
import { OpenCodeGateway, toAdapterError } from './opencode.ts'

/** How long a retraction waits for an interrupted run to settle. */
const WAIT_TIMEOUT_MS = 15_000

export type RetractResult = { kind: 'cancelled' } | { kind: 'reverted'; revert: SessionRevert }

/**
 * Take back one user prompt.
 *
 * A prompt that is still in the inbox never reached the transcript, so it is
 * cancelled and the active run keeps going. Once the prompt is in history the
 * run that owns it is interrupted, settled, and the session is rolled back to
 * its boundary. Sending the edited prompt commits that rollback.
 */
export async function retractMessage(
  client: OpenCodeGateway,
  input: { sessionID: string; messageID: string; files?: boolean },
  signal: AbortSignal
): Promise<RetractResult> {
  const inbox = await client.client.session.inbox.list({ sessionID: input.sessionID }, { signal })
  const queued = inbox.some((item) => item.id === input.messageID)
  if (queued) {
    await client.client.session.inbox.cancel(
      { sessionID: input.sessionID, inboxID: input.messageID },
      { signal }
    )
  }

  // Cancelling a queued prompt does not prove it stayed out of history: it can
  // be delivered between the list and the cancel. The transcript is the source
  // of truth for whether there is anything to roll back.
  const exists = await messageExists(client, input.sessionID, input.messageID, signal)
  if (!exists) {
    if (queued) return { kind: 'cancelled' }
    throw new AdapterError(404, 'MessageNotFoundError', 'That message is no longer in the session')
  }

  // The target reached the transcript, so every other user prompt still waiting
  // belongs after the boundary. Cancel them before the run settles; otherwise
  // one can be promoted before the rollback is staged.
  for (const item of inbox) {
    if (item.type !== 'user') continue
    try {
      await client.client.session.inbox.cancel(
        { sessionID: input.sessionID, inboxID: item.id },
        { signal }
      )
    } catch (cause) {
      if (signal.aborted) throw cause
      if (toAdapterError(cause).status !== 404) throw cause
    }
  }

  if (await isActive(client, input.sessionID, signal)) {
    await client.client.session.interrupt({ sessionID: input.sessionID }, { signal })
    await waitForIdle(client, input.sessionID, signal)
  }

  const revert = await client.client.session.revert.stage(
    {
      sessionID: input.sessionID,
      messageID: input.messageID,
      // OpenCode restores files unless told otherwise; Clara defaults to a
      // conversation-only rollback.
      files: input.files === true,
    },
    { signal }
  )
  return { kind: 'reverted', revert }
}

async function messageExists(
  client: OpenCodeGateway,
  sessionID: string,
  messageID: string,
  signal: AbortSignal
): Promise<boolean> {
  try {
    await client.client.session.message.get({ sessionID, messageID }, { signal })
    return true
  } catch (cause) {
    if (signal.aborted) throw cause
    if (toAdapterError(cause).status === 404) return false
    throw cause
  }
}

async function isActive(
  client: OpenCodeGateway,
  sessionID: string,
  signal: AbortSignal
): Promise<boolean> {
  const active = await client.client.session.active({ signal })
  return active[sessionID] !== undefined
}

async function waitForIdle(
  client: OpenCodeGateway,
  sessionID: string,
  signal: AbortSignal
): Promise<void> {
  const timeout = AbortSignal.timeout(WAIT_TIMEOUT_MS)
  const waitSignal = AbortSignal.any([signal, timeout])
  try {
    await client.client.session.wait({ sessionID }, { signal: waitSignal })
  } catch (cause) {
    if (signal.aborted) throw cause
    if (timeout.aborted) {
      throw new AdapterError(
        409,
        'session_busy',
        'The run did not stop before the message could be retracted'
      )
    }
    throw cause
  }
}
