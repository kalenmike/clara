import { z } from 'zod'
import type { CaseRevisionKind } from './store.ts'

/**
 * The summarizer returns one strict JSON object per revision. The hub owns the
 * shape and never accepts prose: a response that fails validation is retried
 * once with the validation error, then stored as an invalid revision.
 */
export const caseIntentSchema = z.object({
  schemaVersion: z.literal(1),
  summary: z.string().min(1),
  intent: z.string().min(1),
  scope: z.array(z.string()),
  nonGoals: z.array(z.string()),
  confidence: z.number().min(0).max(1),
})

export const caseOutcomeSchema = z.object({
  schemaVersion: z.literal(1),
  summary: z.string().min(1),
  outcome: z.string().min(1),
  comparison: z.string(),
  completed: z.array(z.string()),
  incomplete: z.array(z.string()),
  status: z.enum(['completed', 'partial', 'failed']),
})

/**
 * A mid-work revision. The contract fixes the intent and outcome schemas; the
 * current-state revision only needs the executive summary and what is still
 * open, so it stays smaller than a close-out report.
 */
export const caseCurrentSchema = z.object({
  schemaVersion: z.literal(1),
  summary: z.string().min(1),
  completed: z.array(z.string()),
  incomplete: z.array(z.string()),
})

export type CaseSummaryPayload =
  | z.infer<typeof caseIntentSchema>
  | z.infer<typeof caseOutcomeSchema>
  | z.infer<typeof caseCurrentSchema>

export const CASE_JSON_SCHEMA: Record<CaseRevisionKind, string> = {
  intent:
    '{"schemaVersion":1,"summary":"string","intent":"string","scope":["string"],"nonGoals":["string"],"confidence":0.0}',
  current: '{"schemaVersion":1,"summary":"string","completed":["string"],"incomplete":["string"]}',
  outcome:
    '{"schemaVersion":1,"summary":"string","outcome":"string","comparison":"string","completed":["string"],"incomplete":["string"],"status":"completed | partial | failed"}',
}

export type SummaryParse =
  { ok: true; value: CaseSummaryPayload } | { ok: false; error: string; raw: string }

export function parseSummaryJson(kind: CaseRevisionKind, text: string): SummaryParse {
  const raw = text.trim()
  const candidate = extractJsonObject(raw)
  if (!candidate) {
    return { ok: false, error: 'The response did not contain a JSON object.', raw }
  }

  let value: unknown
  try {
    value = JSON.parse(candidate)
  } catch (cause) {
    return {
      ok: false,
      error: `The response is not valid JSON: ${errorMessage(cause)}`,
      raw,
    }
  }

  const schema =
    kind === 'intent'
      ? caseIntentSchema
      : kind === 'outcome'
        ? caseOutcomeSchema
        : caseCurrentSchema
  const parsed = schema.safeParse(value)
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues
        .map((issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`)
        .join('; '),
      raw,
    }
  }
  return { ok: true, value: parsed.data as CaseSummaryPayload }
}

/**
 * Models often wrap JSON in a Markdown fence or add a sentence around it. Strip
 * the fence when present, then take the first complete object. The brace scan
 * respects strings so a `}` inside the summary cannot cut the object short.
 */
function extractJsonObject(text: string): string | undefined {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text)
  const body = fenced?.[1]?.trim() ?? text
  const start = body.indexOf('{')
  if (start < 0) return undefined

  let depth = 0
  let inString = false
  let escaped = false
  for (let index = start; index < body.length; index += 1) {
    const char = body[index]
    if (inString) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') {
      inString = true
      continue
    }
    if (char === '{') depth += 1
    else if (char === '}') {
      depth -= 1
      if (depth === 0) return body.slice(start, index + 1)
    }
  }
  return undefined
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}
