#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { HttpCaseAgentBackend } from './case-backend.ts'
import { caseApiURL, caseToken } from './case-config.ts'
import { createClaraCaseServer } from './case-server.ts'

async function main(): Promise<void> {
  const token = caseToken()
  if (!token) {
    console.error(
      '[clara-case-mcp] no Case agent token found. Set CLARA_CASE_TOKEN or CLARA_CASE_TOKEN_FILE.'
    )
    process.exit(1)
  }
  const url = caseApiURL()
  const server = createClaraCaseServer(new HttpCaseAgentBackend(url, token))
  const transport = new StdioServerTransport()
  await server.connect(transport)
  console.error(`[clara-case-mcp] connected to ${url}`)

  const shutdown = async () => {
    await server.close()
    process.exit(0)
  }
  process.once('SIGINT', () => void shutdown())
  process.once('SIGTERM', () => void shutdown())
}

void main().catch((error) => {
  console.error(`[clara-case-mcp] ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
})
