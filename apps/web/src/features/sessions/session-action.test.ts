import { QueryClient } from '@tanstack/react-query'
import type { ClaraSession } from '@clara/api-contract'
import type { ClaraClient } from '@clara/sdk'
import { queryKeys } from '@clara/sdk'
import { describe, expect, it, vi } from 'vitest'
import {
  SESSION_ACTION_CONCURRENCY,
  describeSessionActionOutcome,
  invalidateSessionAction,
  runSessionAction,
  type SessionActionResult,
} from './session-action'

function session(id: string, title = `Title ${id}`, metadata?: ClaraSession['metadata']) {
  return { id, title, metadata, time: { created: 1, updated: 1 } } as ClaraSession
}

function clientWith(input: {
  update?: (args: {
    sessionID: string
    archived?: boolean
    metadata?: ClaraSession['metadata']
  }) => Promise<unknown>
  remove?: (args: { sessionID: string }) => Promise<unknown>
}): ClaraClient {
  return { session: input } as unknown as ClaraClient
}

describe('runSessionAction', () => {
  it('snoozes each session with merged metadata', async () => {
    const update = vi.fn(async () => undefined)
    const sessions = [session('a', 'Alpha', { other: 1 }), session('b', 'Beta', { snoozed: false })]

    const result = await runSessionAction(clientWith({ update }), 'snooze', sessions)

    expect(result).toEqual({ completed: ['a', 'b'], failed: [] })
    expect(update).toHaveBeenNthCalledWith(1, {
      sessionID: 'a',
      metadata: { other: 1, snoozed: true },
    })
    expect(update).toHaveBeenNthCalledWith(2, { sessionID: 'b', metadata: { snoozed: true } })
  })

  it('archives each session', async () => {
    const update = vi.fn(async () => undefined)

    await runSessionAction(clientWith({ update }), 'archive', [session('a')])

    expect(update).toHaveBeenCalledWith({ sessionID: 'a', archived: true })
  })

  it('deletes each session through remove', async () => {
    const remove = vi.fn(async () => undefined)

    await runSessionAction(clientWith({ remove }), 'delete', [session('a'), session('b')])

    expect(remove).toHaveBeenCalledTimes(2)
    expect(remove).toHaveBeenNthCalledWith(1, { sessionID: 'a' })
    expect(remove).toHaveBeenNthCalledWith(2, { sessionID: 'b' })
  })

  it('collects failures and keeps going', async () => {
    const remove = vi.fn(async ({ sessionID }: { sessionID: string }) => {
      if (sessionID === 'b') throw new Error('offline')
    })

    const result = await runSessionAction(clientWith({ remove }), 'delete', [
      session('a'),
      session('b'),
      session('c'),
    ])

    expect(result.completed).toEqual(['a', 'c'])
    expect(result.failed.map((item) => item.session.id)).toEqual(['b'])
  })

  it('runs at most four writes at once', async () => {
    let active = 0
    let peak = 0
    const remove = vi.fn(async () => {
      active += 1
      peak = Math.max(peak, active)
      await new Promise((resolve) => setTimeout(resolve, 2))
      active -= 1
    })

    await runSessionAction(
      clientWith({ remove }),
      'delete',
      Array.from({ length: 9 }, (_, index) => session(`s-${index}`))
    )

    expect(SESSION_ACTION_CONCURRENCY).toBe(4)
    expect(peak).toBeLessThanOrEqual(4)
    expect(peak).toBeGreaterThan(1)
  })
})

describe('invalidateSessionAction', () => {
  it('invalidates the list and only completed session queries', async () => {
    const queryClient = new QueryClient()
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
    const result: SessionActionResult = {
      completed: ['a', 'b'],
      failed: [{ session: session('c'), error: new Error('failed') }],
    }

    await invalidateSessionAction(queryClient, result)

    const calls = invalidate.mock.calls.map(
      ([filters]) => filters as { queryKey: readonly unknown[] }
    )
    expect(calls).toContainEqual({ queryKey: ['sessions'] })
    expect(calls).toContainEqual({ queryKey: queryKeys.archivedSessionsRoot })
    expect(calls).toContainEqual({ queryKey: queryKeys.session('a') })
    expect(calls).toContainEqual({ queryKey: queryKeys.session('b') })
    expect(calls.some((filters) => filters.queryKey[1] === 'c')).toBe(false)
  })
})

describe('describeSessionActionOutcome', () => {
  const wording = { lowerSingular: 'brief', lowerPlural: 'briefs' }

  it('uses the action verb for success copy', () => {
    const result = { completed: ['a', 'b'], failed: [] }

    expect(describeSessionActionOutcome('snooze', result, wording)).toEqual({
      tone: 'success',
      title: 'Snoozed 2 briefs',
    })
    expect(describeSessionActionOutcome('archive', result, wording)).toEqual({
      tone: 'success',
      title: 'Archived 2 briefs',
    })
    expect(describeSessionActionOutcome('delete', result, wording)).toEqual({
      tone: 'success',
      title: 'Deleted 2 briefs',
    })
  })

  it('describes a partial failure with the action verb', () => {
    const copy = describeSessionActionOutcome(
      'archive',
      {
        completed: ['a'],
        failed: [{ session: session('b', 'Beta'), error: new Error('failed') }],
      },
      wording
    )

    expect(copy).toEqual({
      tone: 'error',
      title: 'Archived 1 brief and failed to archive 1 brief',
      description: 'Beta',
    })
  })

  it('never claims success when every write fails', () => {
    const copy = describeSessionActionOutcome(
      'snooze',
      {
        completed: [],
        failed: [
          { session: session('a', 'Alpha'), error: new Error('failed') },
          { session: session('b', 'Beta'), error: new Error('failed') },
        ],
      },
      wording
    )

    expect(copy?.tone).toBe('error')
    expect(copy?.title).toBe('Could not snooze 2 briefs')
    expect(copy?.title).not.toContain('Snoozed 0')
  })
})
