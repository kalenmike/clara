import type { HarnessEvent } from '../harness/events.ts'

/** The shared harness event stream, narrowed to the Case service's needs. */
export type CaseEventSource = {
  subscribe(listener: (frame: HarnessEvent) => void): () => void
}
