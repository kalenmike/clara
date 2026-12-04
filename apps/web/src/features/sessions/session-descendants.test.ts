import { describe, expect, it } from 'vitest'
import type { ClaraSession } from '@clara/api-contract'
import { collectSessionDescendants, type ListSessionChildren } from './session-descendants'

function session(id: string, parentID?: string, fork?: ClaraSession['fork']): ClaraSession {
  return { id, parentID, fork } as ClaraSession
}

/** Serve a fixed set of pages for each parent and record the requests. */
function paged(byParent: Record<string, ClaraSession[][]>) {
  const calls: { parentID: string; cursor?: string }[] = []
  const list: ListSessionChildren = async (parentID, cursor) => {
    calls.push({ parentID, cursor })
    const pages = byParent[parentID] ?? []
    const index = cursor ? Number(cursor) : 0
    return {
      data: pages[index] ?? [],
      cursor: { previous: null, next: index + 1 < pages.length ? String(index + 1) : null },
    }
  }
  return { calls, list }
}

describe('collectSessionDescendants', () => {
  it('walks nested sub-agent runs breadth-first', async () => {
    const { list } = paged({
      root: [[session('child', 'root')]],
      child: [[session('grandchild', 'child')]],
      grandchild: [[]],
    })

    const result = await collectSessionDescendants(list, 'root')

    expect(result.map((item) => item.id)).toEqual(['child', 'grandchild'])
  })

  it('reads every page of a wide level', async () => {
    const { list, calls } = paged({
      root: [[session('a', 'root')], [session('b', 'root')]],
      a: [[]],
      b: [[]],
    })

    const result = await collectSessionDescendants(list, 'root')

    expect(result.map((item) => item.id)).toEqual(['a', 'b'])
    expect(calls.filter((call) => call.parentID === 'root')).toHaveLength(2)
  })

  it('skips forks and already visited sessions', async () => {
    const fork = session('fork', 'root', {
      sessionID: 'root',
      boundary: { type: 'through', messageID: 'm1' },
    })
    const { list } = paged({
      root: [[session('child', 'root'), fork]],
      child: [[session('child', 'root'), session('grandchild', 'child')]],
      grandchild: [[]],
    })

    const result = await collectSessionDescendants(list, 'root')

    expect(result.map((item) => item.id)).toEqual(['child', 'grandchild'])
  })

  it('returns no descendants for a leaf session', async () => {
    const { list } = paged({ root: [[]] })

    await expect(collectSessionDescendants(list, 'root')).resolves.toEqual([])
  })
})
