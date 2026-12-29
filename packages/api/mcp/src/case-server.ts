import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { CaseAgentBackend } from './case-backend.ts'

const text = (value: unknown) => {
  const body = typeof value === 'string' ? value : JSON.stringify(value, null, 2)
  const structuredContent =
    value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined
  return {
    content: [{ type: 'text' as const, text: body }],
    ...(structuredContent ? { structuredContent } : {}),
  }
}

async function call(operation: () => Promise<unknown>) {
  try {
    return text(await operation())
  } catch (error) {
    return {
      isError: true,
      content: [
        {
          type: 'text' as const,
          text: error instanceof Error ? error.message : String(error),
        },
      ],
    }
  }
}

const CASE_SERVER_INSTRUCTIONS = `You can read and contribute to Clara Cases linked to this thread.

Use clara_cases_list to find open Cases that include this thread, then clara_case_get before writing so you understand the existing notes. Append an entry only when the user asks you to record something or when the conversation produces a deliberate summary, decision, update, question, or next step that belongs in the Case. Never log every turn.

Entries are attributed to you automatically. You can edit only entries you created. You cannot create, link, archive, or delete Cases or change human entries.`

export function createClaraCaseServer(backend: CaseAgentBackend, version = '0.1.0'): McpServer {
  const server = new McpServer(
    { name: 'clara-case', version },
    { instructions: CASE_SERVER_INSTRUCTIONS }
  )

  server.registerTool(
    'clara_cases_list',
    {
      description: 'List open Cases that include the thread behind this credential.',
      inputSchema: {},
    },
    () => call(() => backend.list())
  )

  server.registerTool(
    'clara_case_get',
    {
      description: 'Read one open Case, its included threads, and its log entries.',
      inputSchema: {
        case_id: z.string().min(1).describe('The Case ID returned by clara_cases_list'),
      },
    },
    ({ case_id }) => call(() => backend.get(case_id))
  )

  server.registerTool(
    'clara_case_log_append',
    {
      description:
        'Append an attributed note to an open Case. Use only for deliberate information worth keeping, not routine narration.',
      inputSchema: {
        case_id: z.string().min(1).describe('The Case to update'),
        category: z
          .string()
          .trim()
          .min(1)
          .max(60)
          .describe('For example Summary, Update, Decision'),
        body: z.string().trim().min(1).max(50_000).describe('The note to record'),
      },
    },
    (args) =>
      call(() => backend.appendLog(args.case_id, { category: args.category, body: args.body }))
  )

  server.registerTool(
    'clara_case_log_update',
    {
      description: 'Edit a log entry that this agent created. Human entries cannot be changed.',
      inputSchema: {
        case_id: z.string().min(1),
        log_id: z.string().min(1),
        category: z.string().trim().min(1).max(60).optional(),
        body: z.string().trim().min(1).max(50_000).optional(),
      },
    },
    ({ case_id, log_id, ...patch }) => {
      if (patch.category === undefined && patch.body === undefined) {
        return {
          isError: true,
          content: [{ type: 'text' as const, text: 'Provide a category or body to update.' }],
        }
      }
      return call(() => backend.updateLog(case_id, log_id, patch))
    }
  )

  return server
}
