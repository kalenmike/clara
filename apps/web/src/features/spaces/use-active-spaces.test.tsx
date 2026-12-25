import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraSpace } from '@clara/api-contract'
import { subscribeSettingChanged } from '@/lib/setting-events'
import { getActiveSpaces, pinOpenedSpace, setActiveSpaces } from './active-spaces-store'
import { useActiveSpaces } from './use-active-spaces'

const storage = new Map<string, string>()
const changed = vi.fn()
let unsubscribe: () => void

function read(ids: string[], activeSpaceID: string | null, ready = true) {
  const spaces = ids.map((id) => ({ id }) as ClaraSpace)
  let result: ReturnType<typeof useActiveSpaces> | undefined
  function Probe() {
    result = useActiveSpaces(spaces, activeSpaceID, ready)
    return null
  }
  renderToStaticMarkup(<Probe />)
  if (!result) throw new Error('useActiveSpaces did not render')
  return result
}

beforeEach(() => {
  storage.clear()
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    },
  })
  setActiveSpaces([])
  unsubscribe = subscribeSettingChanged(changed)
  changed.mockClear()
})

afterEach(() => {
  unsubscribe()
  vi.unstubAllGlobals()
})

describe('useActiveSpaces', () => {
  it('derives the shown list without rewriting the stored one', () => {
    setActiveSpaces(['a', 'not-loaded', 'b'])
    changed.mockClear()

    expect(read(['a', 'b', 'open'], 'open').spaceIDs).toEqual(['a', 'b', 'open'])
    expect(read(['a', 'b'], 'a').unloadedKey).toBe('not-loaded')
    expect(read([], null, false).unloadedKey).toBe('')
    expect(read([], null, false).spaceIDs).toEqual(['a', 'not-loaded', 'b'])
    expect(getActiveSpaces()).toEqual(['a', 'not-loaded', 'b'])
    expect(changed).not.toHaveBeenCalled()
  })

  it('announces a toggle and a move', () => {
    setActiveSpaces(['a', 'b'])
    changed.mockClear()

    read(['a', 'b', 'c'], 'a').toggle('c')
    expect(getActiveSpaces()).toEqual(['a', 'b', 'c'])
    read(['a', 'b', 'c'], 'a').move('c', 0)
    expect(getActiveSpaces()).toEqual(['c', 'a', 'b'])
    expect(changed.mock.calls).toEqual([['clara.activeSpaces'], ['clara.activeSpaces']])
  })

  it('moves rows by the shown order, including an open space that is not stored', () => {
    setActiveSpaces(['a', 'b'])

    read(['a', 'b', 'open'], 'open').move('open', 0)
    expect(getActiveSpaces()).toEqual(['open', 'a', 'b'])
  })
})

describe('pinOpenedSpace', () => {
  it('pins and announces a new space, keeping pins that are not loaded yet', () => {
    setActiveSpaces(['a', 'not-loaded'])
    changed.mockClear()

    pinOpenedSpace('b', new Set(['a', 'b']))
    expect(getActiveSpaces()).toEqual(['a', 'not-loaded', 'b'])
    expect(changed).toHaveBeenCalledOnce()
  })

  it('drops an unknown space before a live one when full', () => {
    setActiveSpaces(['a', 'b', 'gone', 'c', 'd'])

    pinOpenedSpace('e', new Set(['a', 'b', 'c', 'd', 'e']))
    expect(getActiveSpaces()).toEqual(['a', 'b', 'c', 'd', 'e'])
  })

  it('ignores pinned and unavailable spaces', () => {
    setActiveSpaces(['a'])
    changed.mockClear()

    pinOpenedSpace('a', new Set(['a']))
    pinOpenedSpace('archived', new Set(['a']))
    expect(getActiveSpaces()).toEqual(['a'])
    expect(changed).not.toHaveBeenCalled()
  })
})
