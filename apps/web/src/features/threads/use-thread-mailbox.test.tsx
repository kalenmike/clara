import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ClaraThread } from '@clara/api-contract'
import type { ThreadMailboxSignals } from '@clara/shared-types'
import { useThreadMailboxSignals } from './use-thread-mailbox'

const SIGNALS: ThreadMailboxSignals = {
  last: 'assistant',
  awaitingInput: true,
  lastError: false,
  planReply: false,
}

function thread(id: string, signals?: ThreadMailboxSignals): ClaraThread {
  return {
    id,
    time: { created: 1, updated: 2 },
    ...(signals ? { signals } : {}),
  } as ClaraThread
}

type Mailbox = ReturnType<typeof useThreadMailboxSignals>

function read(threads: ClaraThread[]): Mailbox {
  let result: Mailbox | undefined
  function Probe() {
    result = useThreadMailboxSignals(threads)
    return null
  }
  renderToStaticMarkup(<Probe />)
  if (!result) throw new Error('hook did not render')
  return result
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('useThreadMailboxSignals', () => {
  it('returns inline thread signals without fetching messages or forms', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')

    const result = read([thread('with-signals', SIGNALS), thread('without-signals')])

    expect(result.signals.get('with-signals')).toEqual(SIGNALS)
    expect(result.signals.has('without-signals')).toBe(false)
    expect(result.pending).toBe(false)
    expect(result.pendingIDs).toBeInstanceOf(Set)
    expect(result.pendingIDs.size).toBe(0)
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})
