import { randomUUID } from 'node:crypto'
import type { ClaraEvent } from '@clara/api-contract'
import type { HarnessEventHub } from '../harness/events.ts'
import type { HarnessMetadataStore } from '../harness/metadata.ts'

/**
 * Tell every client to refresh one thread after a hub-owned change that no
 * harness reports, such as an unread mark or an ended snooze.
 */
export function publishThreadMetadata(
  events: Pick<HarnessEventHub, 'publish'> | undefined,
  metadata: HarnessMetadataStore,
  harnessID: string,
  harnessThreadID: string
): void {
  events?.publish({
    harnessID,
    event: {
      id: `evt_${randomUUID()}`,
      created: Date.now(),
      type: 'thread.metadata.updated',
      data: {
        threadID: harnessThreadID,
        metadata: metadata.thread(harnessID, harnessThreadID).metadata,
      },
    },
  })
}

/** Tell every connected client that a hub-owned delete removed this thread. */
export function publishThreadDeleted(
  events: Pick<HarnessEventHub, 'publishPublic'> | undefined,
  publicID: string
): void {
  if (!events || typeof events.publishPublic !== 'function') return
  const event: ClaraEvent = {
    id: `hub_${randomUUID()}`,
    created: Date.now(),
    type: 'thread.deleted',
    data: { threadID: publicID },
  }
  events.publishPublic(event)
}
