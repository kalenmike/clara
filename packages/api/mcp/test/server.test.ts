import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { describe, expect, it } from 'vitest'
import { createClaraApiServer } from '../src/server.ts'
import type { ClaraApiReadBackend, ThreadListQuery } from '../src/types.ts'

function backend() {
  const calls: ThreadListQuery[] = []
  const gitLogCalls: Array<{ directory: string; base: string }> = []
  const value: ClaraApiReadBackend = {
    info: async () => ({ api: { version: 'v1' } }),
    openapi: async () => ({ openapi: '3.1.0' }),
    harnessInfo: async () => ({ version: '9.9.9' }),
    spaces: async () => [{ id: 's1' }],
    threads: async (input) => {
      if (input) calls.push(input)
      return { data: [{ id: 's1' }], cursor: {} }
    },
    activeThreads: async () => ({}),
    thread: async () => ({ id: 's1' }),
    messages: async () => ({ data: [], cursor: {} }),
    permissions: async () => ({ data: [] }),
    forms: async () => [],
    inbox: async () => [],
    agents: async () => ({ data: [] }),
    models: async () => ({ data: [] }),
    providers: async () => ({ data: [] }),
    commands: async () => ({ data: [] }),
    skills: async () => ({ data: [] }),
    references: async () => ({ data: [] }),
    location: async () => ({ directory: '/demo' }),
    files: async () => ({ data: [] }),
    vcs: async () => ({ data: null }),
    vcsBase: async () => ({ data: null }),
    vcsStatus: async () => ({ data: [] }),
    vcsDiff: async () => ({ data: [] }),
    gitLog: async (input) => {
      gitLogCalls.push(input)
      return []
    },
  }
  return { value, calls, gitLogCalls }
}

describe('Clara API MCP server', () => {
  it('exposes read-only tools and maps thread filters', async () => {
    const fake = backend()
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
    const server = createClaraApiServer(fake.value)
    await server.connect(serverTransport)
    const client = new Client({ name: 'test', version: '1.0.0' })
    await client.connect(clientTransport)

    const tools = await client.listTools()
    const names = tools.tools.map((tool) => tool.name)
    expect(names).toContain('clara_spaces_list')
    expect(names).toContain('clara_threads_list')
    expect(names).toContain('clara_messages_list')
    expect(names).toContain('clara_git_log')
    expect(names).not.toContain('clara_prompt')
    expect(names).not.toContain('clara_delete_thread')

    const spaces = await client.callTool({ name: 'clara_spaces_list', arguments: {} })
    expect(spaces.isError).toBeFalsy()
    expect(spaces.structuredContent).toEqual({ items: [{ id: 's1' }] })

    const threads = await client.callTool({
      name: 'clara_threads_list',
      arguments: { project: 'p1', parent_id: 'parent-1', archived: false },
    })
    expect(threads.isError).toBeFalsy()
    expect(fake.calls[0]).toEqual({ project: 'p1', parentID: 'parent-1', archived: false })

    const gitLog = await client.callTool({
      name: 'clara_git_log',
      arguments: { directory: '/repo', base: 'abc1234' },
    })
    expect(gitLog.isError).toBeFalsy()
    expect(fake.gitLogCalls[0]).toEqual({ directory: '/repo', base: 'abc1234' })

    await client.close()
    await server.close()
  })
})
