import { afterEach, describe, expect, it, vi } from 'vitest'
import { createLeaderKeyController } from '@/features/shortcuts/leader-controller'
import type { LeaderNode } from '@/features/shortcuts/leader-tree'

function keydown(overrides: Partial<KeyboardEvent> = {}) {
  const event = {
    key: 'x',
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    isComposing: false,
    defaultPrevented: false,
    repeat: false,
    preventDefault: vi.fn(),
    ...overrides,
  }
  return event as unknown as KeyboardEvent & { preventDefault: ReturnType<typeof vi.fn> }
}

function setup(root?: readonly LeaderNode[], isPersistent?: () => boolean) {
  const onLevel = vi.fn()
  const onHide = vi.fn()
  const run = vi.fn()
  const controller = createLeaderKeyController({ onLevel, onHide, run, root, isPersistent })
  return { controller, onLevel, onHide, run }
}

const leader = (overrides: Partial<KeyboardEvent> = {}) =>
  keydown({ ctrlKey: true, shiftKey: true, ...overrides })

afterEach(() => {
  vi.useRealTimers()
})

describe('leader key controller', () => {
  it('arms the root level from anywhere and runs a leaf key', () => {
    const { controller, onLevel, onHide, run } = setup()
    const open = leader()

    controller.handleKeyDown(open)
    expect(open.preventDefault).toHaveBeenCalled()
    expect(onLevel).toHaveBeenLastCalledWith(
      expect.objectContaining({ path: [], items: expect.arrayContaining([expect.anything()]) })
    )

    const key = keydown({ key: 'n' })
    controller.handleKeyDown(key)
    expect(key.preventDefault).toHaveBeenCalled()
    expect(run).toHaveBeenCalledWith('new-thread')
    expect(onHide).toHaveBeenCalledTimes(1)
  })

  it('consumes unknown keys and leaves a disabled action untouched', () => {
    const { controller, onLevel, onHide, run } = setup()

    controller.handleKeyDown(leader())
    const unknown = keydown({ key: 'z' })
    controller.handleKeyDown(unknown)
    expect(unknown.preventDefault).toHaveBeenCalled()
    expect(onHide).toHaveBeenCalledTimes(1)
    expect(run).not.toHaveBeenCalled()
    expect(onLevel).toHaveBeenCalledTimes(1)

    controller.handleKeyDown(keydown({ key: 'n' }))
    expect(run).not.toHaveBeenCalled()
  })

  it('descends into a branch and swaps the level', () => {
    const tree: readonly LeaderNode[] = [
      {
        key: 'f',
        label: 'Files',
        children: [
          { key: 'g', label: 'Git', action: 'git' },
          { key: 't', label: 'Tree', action: 'files' },
        ],
      },
    ]
    const { controller, onLevel, run } = setup(tree)

    controller.handleKeyDown(leader())
    controller.handleKeyDown(keydown({ key: 'f' }))
    expect(onLevel).toHaveBeenLastCalledWith({
      path: ['f'],
      items: tree[0] && 'children' in tree[0] ? tree[0].children : [],
    })

    controller.handleKeyDown(keydown({ key: 'g' }))
    expect(run).toHaveBeenCalledWith('git')
  })

  it('expires the whole sequence after two seconds and resets on each level', () => {
    vi.useFakeTimers()
    const tree: readonly LeaderNode[] = [
      {
        key: 'f',
        label: 'Files',
        children: [{ key: 'g', label: 'Git', action: 'git' }],
      },
    ]
    const { controller, onHide, run } = setup(tree)

    controller.handleKeyDown(leader())
    vi.advanceTimersByTime(1500)
    controller.handleKeyDown(keydown({ key: 'f' }))
    vi.advanceTimersByTime(1500)
    expect(onHide).not.toHaveBeenCalled()

    vi.advanceTimersByTime(500)
    expect(onHide).toHaveBeenCalledTimes(1)
    controller.handleKeyDown(keydown({ key: 'g' }))
    expect(run).not.toHaveBeenCalled()
  })

  it('leaves modifiers alone, lets another chord run, and ignores repeats', () => {
    const { controller, onLevel, onHide, run } = setup()
    controller.handleKeyDown(leader())
    controller.handleKeyDown(keydown({ key: 'Shift', shiftKey: true }))
    expect(onHide).not.toHaveBeenCalled()

    controller.handleKeyDown(leader({ repeat: true }))
    expect(onLevel).toHaveBeenCalledTimes(1)

    const chord = keydown({ key: 't', ctrlKey: true })
    controller.handleKeyDown(chord)
    expect(chord.preventDefault).not.toHaveBeenCalled()
    expect(onHide).toHaveBeenCalledTimes(1)
    expect(run).not.toHaveBeenCalled()
  })

  it('ignores composing and already-handled events and cancels on request', () => {
    const { controller, onLevel, onHide } = setup()
    controller.handleKeyDown(leader({ isComposing: true }))
    controller.handleKeyDown(leader({ defaultPrevented: true }))
    expect(onLevel).not.toHaveBeenCalled()

    controller.handleKeyDown(leader())
    controller.cancel()
    expect(onHide).toHaveBeenCalledTimes(1)
    controller.cancel()
    expect(onHide).toHaveBeenCalledTimes(1)
  })
})

describe('persistent leader', () => {
  const tree: readonly LeaderNode[] = [
    { key: 'n', label: 'New thread', action: 'new-thread' },
    {
      key: 'f',
      label: 'Files',
      children: [{ key: 'g', label: 'Git', action: 'git' }],
    },
  ]
  const persistent = () => setup(tree, () => true)

  it('waits through time, blur, and unknown keys until a command runs', () => {
    vi.useFakeTimers()
    const { controller, onHide, run } = persistent()

    controller.handleKeyDown(leader())
    vi.advanceTimersByTime(60_000)
    controller.handleBlur()
    const unknown = keydown({ key: 'z' })
    controller.handleKeyDown(unknown)
    expect(unknown.preventDefault).toHaveBeenCalled()
    expect(onHide).not.toHaveBeenCalled()

    controller.handleKeyDown(keydown({ key: 'n' }))
    expect(run).toHaveBeenCalledWith('new-thread')
    expect(onHide).toHaveBeenCalledTimes(1)
  })

  it.each([{ keys: [] }, { keys: ['f'] }])('closes on Escape after $keys', ({ keys }) => {
    const { controller, onHide, run } = persistent()
    controller.handleKeyDown(leader())
    for (const key of keys) controller.handleKeyDown(keydown({ key }))

    const escape = keydown({ key: 'Escape' })
    controller.handleKeyDown(escape)
    expect(escape.preventDefault).toHaveBeenCalled()
    expect(onHide).toHaveBeenCalledTimes(1)
    expect(run).not.toHaveBeenCalled()
  })

  it('still yields to another chord', () => {
    const { controller, onHide } = persistent()
    controller.handleKeyDown(leader())
    const chord = keydown({ key: 't', ctrlKey: true })
    controller.handleKeyDown(chord)
    expect(chord.preventDefault).not.toHaveBeenCalled()
    expect(onHide).toHaveBeenCalledTimes(1)
  })

  it('resets on blur when it is not persistent', () => {
    const { controller, onHide } = setup(tree)
    controller.handleKeyDown(leader())
    controller.handleBlur()
    expect(onHide).toHaveBeenCalledTimes(1)
  })
})
