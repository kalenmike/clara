import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { describe, expect, it } from 'vitest'
import { HttpCaseAgentBackend, type CaseAgentBackend } from '../src/case-backend.ts'
import { createClaraCaseServer } from '../src/case-server.ts'

function backend() {
  const calls: Array<{ method: string; args: unknown[] }> = []
  const value: CaseAgentBackend = {
    list: async () => {
      calls.push({ method: 'list', args: [] })
      return { data: [] }
    },
    get: async (caseID) => {
      calls.push({ method: 'get', args: [caseID] })
      return { case: { id: caseID } }
    },
    appendLog: async (caseID, input) => {
      calls.push({ method: 'appendLog', args: [caseID, input] })
      return { case: { id: caseID } }
    },
    updateLog: async (caseID, logID, input) => {
      calls.push({ method: 'updateLog', args: [caseID, logID, input] })
      return { case: { id: caseID } }
    },
  }
  return { value, calls }
}

async function connect(value: CaseAgentBackend) {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const server = createClaraCaseServer(value)
  await server.connect(serverTransport)
  const client = new Client({ name: 'test', version: '1.0.0' })
  await client.connect(clientTransport)
  return { client, server }
}

describe('Clara Case MCP server', () => {
  it('exposes only scoped read and log-authoring tools', async () => {
    const fake = backend()
    const { client, server } = await connect(fake.value)
    try {
      const names = (await client.listTools()).tools.map((tool) => tool.name).sort()
      expect(names).toEqual([
        'clara_case_get',
        'clara_case_log_append',
        'clara_case_log_update',
        'clara_cases_list',
      ])

      await client.callTool({
        name: 'clara_case_log_append',
        arguments: { case_id: 'case-1', category: 'Decision', body: 'Use the smaller design.' },
      })
      expect(fake.calls[0]).toEqual({
        method: 'appendLog',
        args: ['case-1', { category: 'Decision', body: 'Use the smaller design.' }],
      })

      const empty = await client.callTool({
        name: 'clara_case_log_update',
        arguments: { case_id: 'case-1', log_id: 'log-1' },
      })
      expect(empty.isError).toBe(true)
      expect(fake.calls).toHaveLength(1)
    } finally {
      await client.close()
      await server.close()
    }
  })

  it('calls only the agent Case endpoints with the bearer token', async () => {
    const requests: Array<{ url: string; init?: RequestInit }> = []
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      requests.push({ url: String(url), ...(init ? { init } : {}) })
      return new Response(JSON.stringify({ data: [] }), { status: 200 })
    }) as typeof fetch
    const client = new HttpCaseAgentBackend('http://127.0.0.1:8788/', 'secret', fetchImpl)
    await client.list()
    await client.appendLog('case/1', { category: 'Update', body: 'Done' })
    expect(requests.map((request) => request.url)).toEqual([
      'http://127.0.0.1:8788/agent/v1/cases',
      'http://127.0.0.1:8788/agent/v1/cases/case%2F1/logs',
    ])
    expect(requests[1]?.init?.method).toBe('POST')
    expect((requests[1]?.init?.headers as Record<string, string>).authorization).toBe(
      'Bearer secret'
    )
  })
})
