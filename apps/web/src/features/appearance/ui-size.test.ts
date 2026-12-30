import { beforeEach, describe, expect, it, vi } from 'vitest'

const storage = new Map<string, string>()
const dataset: Record<string, string> = {}
let storageListener: ((event: StorageEvent) => void) | null = null

async function load() {
  vi.resetModules()
  return import('@clara/ui/lib/ui-size')
}

beforeEach(() => {
  storage.clear()
  for (const key of Object.keys(dataset)) delete dataset[key]
  storageListener = null
  vi.stubGlobal('document', { documentElement: { dataset } })
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    },
    addEventListener: (type: string, listener: (event: StorageEvent) => void) => {
      if (type === 'storage') storageListener = listener
    },
    removeEventListener: () => {},
  })
})

describe('ui size', () => {
  it('starts at the default size and applies it to the document root', async () => {
    const { initUiSize, readUiSize } = await load()

    expect(readUiSize()).toBe('default')
    initUiSize()
    expect(dataset.uiSize).toBe('default')
  })

  it('restores a saved size and ignores an unknown stored value', async () => {
    storage.set('clara.uiSize', 'large')
    const first = await load()
    expect(first.readUiSize()).toBe('large')
    first.initUiSize()
    expect(dataset.uiSize).toBe('large')

    storage.set('clara.uiSize', 'gigantic')
    const second = await load()
    expect(second.readUiSize()).toBe('default')
  })

  it('maps the five slider positions and clamps both ends', async () => {
    const { uiSizeAt, uiSizeIndex } = await load()

    expect([-2, 0, 1, 2, 3, 4, 9].map(uiSizeAt)).toEqual([
      'extra-small',
      'extra-small',
      'small',
      'default',
      'large',
      'extra-large',
      'extra-large',
    ])
    expect(uiSizeIndex('extra-small')).toBe(0)
    expect(uiSizeIndex('default')).toBe(2)
    expect(uiSizeIndex('extra-large')).toBe(4)
  })

  it('saves a valid size, applies it, and tells current-tab subscribers', async () => {
    const { readUiSize, saveUiSize, subscribeUiSize } = await load()
    const listener = vi.fn()
    const unsubscribe = subscribeUiSize(listener)

    saveUiSize('extra-large')

    expect(storage.get('clara.uiSize')).toBe('extra-large')
    expect(dataset.uiSize).toBe('extra-large')
    expect(readUiSize()).toBe('extra-large')
    expect(listener).toHaveBeenCalledTimes(1)
    unsubscribe()

    saveUiSize('small')
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('applies another tab choice from a storage event', async () => {
    const { readUiSize, subscribeUiSize } = await load()
    const listener = vi.fn()
    const unsubscribe = subscribeUiSize(listener)

    storage.set('clara.uiSize', 'small')
    storageListener?.({ key: 'clara.uiSize' } as StorageEvent)

    expect(readUiSize()).toBe('small')
    expect(dataset.uiSize).toBe('small')
    expect(listener).toHaveBeenCalledTimes(1)

    storage.set('clara.uiSize', 'bogus')
    storageListener?.({ key: 'clara.uiSize' } as StorageEvent)
    expect(readUiSize()).toBe('default')
    expect(dataset.uiSize).toBe('default')
    expect(listener).toHaveBeenCalledTimes(2)
    unsubscribe()
  })
})
