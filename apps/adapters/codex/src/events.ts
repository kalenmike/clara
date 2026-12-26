import { randomUUID } from 'node:crypto'
import { streamSSE } from 'hono/streaming'
import type { Context } from 'hono'
import type { ClaraEvent } from '@clara/api-contract'

export class Events {
  private readonly listeners = new Set<(event: ClaraEvent) => void>()

  emit<T extends ClaraEvent['type']>(
    type: T,
    data: Extract<ClaraEvent, { type: T }>['data']
  ): void {
    const event = { id: randomUUID(), created: Date.now(), type, data } as ClaraEvent
    for (const listener of this.listeners) listener(event)
  }

  stream(context: Context): Response {
    return streamSSE(context, async (stream) => {
      const send = (event: ClaraEvent) => {
        void stream.writeSSE({ data: JSON.stringify(event) })
      }
      let stop: () => void = () => {}
      const done = new Promise<void>((resolve) => {
        stop = resolve
      })
      this.listeners.add(send)
      const keepalive = setInterval(() => {
        void stream.write(':\n\n')
      }, 15_000)
      keepalive.unref()
      stream.onAbort(stop)
      context.req.raw.signal.addEventListener('abort', stop, { once: true })
      try {
        await stream.write(':\n\n')
        if (!context.req.raw.signal.aborted) await done
      } finally {
        context.req.raw.signal.removeEventListener('abort', stop)
        clearInterval(keepalive)
        this.listeners.delete(send)
      }
    })
  }
}
