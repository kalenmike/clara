import { randomUUID } from 'node:crypto'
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
