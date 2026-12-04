import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
import type { ClaraAgent, ClaraSession } from '@clara/api-contract'
import type { ClaraClient } from '@clara/sdk'
import { isSubagentRun } from './session-attention'

const AGENTS = [
  { id: 'build', mode: 'primary' },
  { id: 'explore', mode: 'subagent' },
] as ClaraAgent[]

function session(input: Partial<ClaraSession> = {}): ClaraSession {
  return {
    id: 'child',
    harnessID: 'h1',
    parentID: 'parent',
    agent: 'explore',
    ...input,
  } as ClaraSession
}

function client(onList?: () => void): ClaraClient {
  return {
    agent: {
      list: async () => {
        onList?.()
        return { data: AGENTS }
      },
    },
  } as unknown as ClaraClient
}

function queryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } })
}

describe('isSubagentRun', () => {
  it('finds a delegated child run from the harness catalog', async () => {
    await expect(isSubagentRun(client(), queryClient(), session())).resolves.toBe(true)
  })

  it('keeps top-level runs, forks, and primary children', async () => {
    const calls = { count: 0 }
    const catalog = client(() => {
      calls.count += 1
    })
    const cache = queryClient()

    await expect(isSubagentRun(catalog, cache, session({ parentID: undefined }))).resolves.toBe(
      false
    )
    await expect(
      isSubagentRun(
        catalog,
        cache,
        session({ fork: { sessionID: 'parent', boundary: { type: 'before', messageID: 'm1' } } })
      )
    ).resolves.toBe(false)
    await expect(isSubagentRun(catalog, cache, session({ agent: 'build' }))).resolves.toBe(false)
    expect(calls.count).toBe(1)
  })

  it('fails open when the catalog cannot be read', async () => {
    const broken = {
      agent: {
        list: async () => {
          throw new Error('offline')
        },
      },
    } as unknown as ClaraClient

    await expect(isSubagentRun(broken, queryClient(), session())).resolves.toBe(false)
  })
})
