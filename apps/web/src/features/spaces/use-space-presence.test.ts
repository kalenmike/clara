import { describe, expect, it } from 'vitest'
import type { ClaraThreadsHarnessStatus } from '@clara/api-contract'
import {
  combineSpacePresence,
  type SpacePresenceAnswer,
  type PresenceQueryResult,
} from './use-space-presence'

function harness(
  harnessID: string,
  options: { ok?: boolean; online?: boolean } = {}
): ClaraThreadsHarnessStatus {
  return {
    harnessID,
    label: harnessID,
    kind: 'opencode',
    online: options.online ?? true,
    ok: options.ok ?? true,
  }
}

function answer(
  hasThreads: boolean,
  harnesses: ReadonlyArray<ClaraThreadsHarnessStatus> = []
): SpacePresenceAnswer {
  return { hasThreads, harnesses }
}

function result(
  data: SpacePresenceAnswer | undefined,
  options: { isError?: boolean; isPending?: boolean } = {}
): PresenceQueryResult {
  return { data, isError: options.isError ?? false, isPending: options.isPending ?? false }
}

describe('combineSpacePresence', () => {
  it('maps each project to its thread answer', () => {
    const presence = combineSpacePresence(['a', 'b'], [result(answer(true)), result(answer(false))])

    expect(presence.hasThreads).toEqual(
      new Map([
        ['a', true],
        ['b', false],
      ])
    )
    expect(presence.incomplete.size).toBe(0)
    expect(presence.pending).toBe(false)
    expect(presence.failed).toBe(false)
  })

  it('treats a partial answer as incomplete instead of failed or empty', () => {
    const presence = combineSpacePresence(
      ['a'],
      [result(answer(false, [harness('alpha'), harness('beta', { ok: false, online: false })]))]
    )

    expect(presence.hasThreads.get('a')).toBe(false)
    expect(presence.incomplete.has('a')).toBe(true)
    expect(presence.failed).toBe(false)
    expect(presence.pending).toBe(false)
  })

  it('keeps one answered lookup from failing the whole group', () => {
    const presence = combineSpacePresence(
      ['a', 'b'],
      [result(answer(true)), result(undefined, { isError: true })]
    )

    expect(presence.hasThreads).toEqual(new Map([['a', true]]))
    expect(presence.incomplete.size).toBe(0)
    expect(presence.failed).toBe(false)
  })

  it('reports failure only when no lookup answered at all', () => {
    const presence = combineSpacePresence(
      ['a', 'b'],
      [result(undefined, { isError: true }), result(undefined, { isError: true })]
    )

    expect(presence.hasThreads.size).toBe(0)
    expect(presence.failed).toBe(true)
  })

  it('keeps pending lookups out of the answered map', () => {
    const presence = combineSpacePresence(['a'], [result(undefined, { isPending: true })])

    expect(presence.hasThreads.size).toBe(0)
    expect(presence.pending).toBe(true)
    expect(presence.failed).toBe(false)
  })
})
