import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraThread } from '@clara/api-contract'
import { useHarnessModes } from './use-harness-modes'

const query = (data: unknown) => ({
  data,
  isPending: false,
  isError: false,
  isFetching: false,
  refetch: vi.fn(),
})

vi.mock('@/features/catalog/use-catalog', () => ({ useAgents: () => query([]) }))
vi.mock('@/features/chat/use-chat', () => ({
  useThreadModes: () => query({ options: [] }),
}))
vi.mock('@/features/threads/use-threads', () => ({ useThreads: () => query({ data: [] }) }))

const codex = { capabilities: { threads: { mode: true }, catalog: { agents: false } } }

const thread = (harnessID: string) => ({ id: 't', harnessID, spaceID: 's' }) as ClaraThread
/** The nesting the Pi adapter reports. */
const pi = { capabilities: { threads: { mode: false }, catalog: { agents: false, models: true } } }

describe('useHarnessModes', () => {
  beforeEach(() => vi.clearAllMocks())

  it('has nothing to choose or retry on a Pi thread', () => {
    const result = useHarnessModes(thread('pi'), 'pi', pi)
    expect(result).toMatchObject({ status: 'ready', modes: [], primary: [], delegated: [] })
  })

  it('never offers Plan to a draft moving to Pi', () => {
    expect(useHarnessModes(thread('claude'), 'pi', pi).modes).toEqual([])
  })

  it('offers Plan and Act to a draft moving to a harness with agents', () => {
    const claude = { capabilities: { catalog: { agents: true } } }
    const result = useHarnessModes(thread('pi'), 'claude', claude)
    expect(result.modes.map((mode) => mode.id)).toEqual(['plan', 'act'])
  })

  it('offers modes when an adapter supports mode switching without listing agents', () => {
    expect(useHarnessModes(thread('pi'), 'codex', codex).modes.map(({ id }) => id)).toEqual([
      'plan',
      'act',
    ])
    expect(useHarnessModes(thread('codex'), 'codex', codex).status).toBe('ready')
  })

  it('keeps the empty notice when the capabilities are not known', () => {
    expect(useHarnessModes(thread('x'), 'x', undefined).status).toBe('empty')
    expect(useHarnessModes(thread('x'), 'x', { capabilities: {} }).status).toBe('empty')
  })
})
