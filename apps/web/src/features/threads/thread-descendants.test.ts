import { describe, expect, it } from 'vitest'
import type { ClaraThread } from '@clara/api-contract'
import { collectThreadDescendants, type ListThreadChildren } from './thread-descendants'

function thread(id: string, parentID?: string, fork?: ClaraThread['fork']): ClaraThread {
  return { id, parentID, fork } as ClaraThread
}

/** Serve a fixed set of pages for each parent and record the requests. */
function paged(byParent: Record<string, ClaraThread[][]>) {
  const calls: { parentID: string; cursor?: string }[] = []
  const list: ListThreadChildren<ClaraThread> = async (parentID, cursor) => {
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

describe('collectThreadDescendants', () => {
  it('walks nested sub-agent runs breadth-first', async () => {
    const { list } = paged({
      root: [[thread('child', 'root')]],
      child: [[thread('grandchild', 'child')]],
      grandchild: [[]],
    })

    const result = await collectThreadDescendants(list, 'root')

    expect(result.map((item) => item.id)).toEqual(['child', 'grandchild'])
  })

  it('reads every page of a wide level', async () => {
    const { list, calls } = paged({
      root: [[thread('a', 'root')], [thread('b', 'root')]],
      a: [[]],
      b: [[]],
    })

    const result = await collectThreadDescendants(list, 'root')

    expect(result.map((item) => item.id)).toEqual(['a', 'b'])
    expect(calls.filter((call) => call.parentID === 'root')).toHaveLength(2)
  })

  it('skips forks and already visited threads', async () => {
    const fork = thread('fork', 'root', {
      threadID: 'root',
      boundary: { type: 'through', messageID: 'm1' },
    })
    const { list } = paged({
      root: [[thread('child', 'root'), fork]],
      child: [[thread('child', 'root'), thread('grandchild', 'child')]],
      grandchild: [[]],
    })

    const result = await collectThreadDescendants(list, 'root')

    expect(result.map((item) => item.id)).toEqual(['child', 'grandchild'])
  })

  it('returns no descendants for a leaf thread', async () => {
    const { list } = paged({ root: [[]] })

    await expect(collectThreadDescendants(list, 'root')).resolves.toEqual([])
  })
})
