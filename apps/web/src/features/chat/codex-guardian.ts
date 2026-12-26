import type { ClaraThreadMessage } from '@clara/api-contract'

export function isCodexGuardian(message: ClaraThreadMessage): boolean {
  return message.metadata?.codexGuardian === true
}

type Field = { label: string; value: string }

function jsonObject(text: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(text)
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return value as Record<string, unknown>
    }
  } catch {
    // An incomplete or unfamiliar payload can still be displayed as text.
  }
  return undefined
}

function humanize(text: string): string {
  return text.replace(/[_-]+/g, ' ').replace(/^./, (char) => char.toUpperCase())
}

export function guardianDecision(text: string): { rationale: string; fields: Field[] } | undefined {
  const payload = jsonObject(text.trim().replace(/^```(?:json)?\s*\n([\s\S]*?)\n```$/i, '$1'))
  if (!payload) return undefined
  const { rationale, risk_level, user_authorization, outcome, ...extra } = payload
  if (
    typeof rationale !== 'string' ||
    typeof risk_level !== 'string' ||
    typeof user_authorization !== 'string' ||
    typeof outcome !== 'string'
  ) {
    return undefined
  }
  return {
    rationale,
    fields: [
      { label: 'Risk level', value: humanize(risk_level) },
      { label: 'User authorization', value: humanize(user_authorization) },
      { label: 'Outcome', value: humanize(outcome) },
      ...jsonFields(extra),
    ],
  }
}

function jsonFields(payload: Record<string, unknown>): Field[] {
  return Object.entries(payload).map(([key, value]) => ({
    label: humanize(key),
    value: typeof value === 'string' ? value : JSON.stringify(value, null, 2),
  }))
}

const REQUEST_SECTION =
  /^>>> APPROVAL REQUEST START[ \t]*\r?\n([\s\S]*?)^>>> APPROVAL REQUEST END[ \t]*\r?$/gm
const PLANNED_ACTION = /^Planned action JSON:\s*$/m

export function guardianRequest(text: string): {
  summary: string
  fields: Field[]
  context: Field[]
} {
  const section = Array.from(text.matchAll(REQUEST_SECTION)).at(-1)
  const body = (section?.[1] ?? text).trim()
  const action = PLANNED_ACTION.exec(body)
  const actionText = action ? body.slice(action.index + action[0].length).trim() : body
  const payload = jsonObject(actionText)
  const fields = payload
    ? jsonFields(payload)
    : actionText
      ? [{ label: 'Request text', value: actionText }]
      : []
  const note = action ? body.slice(0, action.index).trim() : ''
  if (note) fields.unshift({ label: 'Request details', value: note })

  const summary =
    (typeof payload?.command === 'string' && payload.command.trim()) ||
    (typeof payload?.tool === 'string' && payload.tool) ||
    (typeof payload?.type === 'string' && humanize(payload.type)) ||
    'Approval request'

  return {
    summary,
    fields,
    context: section
      ? requestContext(text.slice(0, section.index), text.slice(section.index + section[0].length))
      : [],
  }
}

function requestContext(before: string, after: string): Field[] {
  const sections =
    /^>>> (RETAINED USER INSTRUCTIONS|TRANSCRIPT(?: DELTA)?|PARENT TURN PERMISSION CONTEXT) START\s*\n([\s\S]*?)^>>> \1 END\s*$/gm
  const context: Field[] = []
  function add(label: string, text: string) {
    const value = text.trim()
    if (value) context.push({ label, value })
  }
  let cursor = 0
  for (const match of before.matchAll(sections)) {
    add('Context', before.slice(cursor, match.index))
    add(humanize(match[1].toLowerCase()), match[2])
    cursor = match.index + match[0].length
  }
  add('Context', before.slice(cursor))
  const omission =
    /^\s*<guardian_context_omission>([\s\S]*?)<\/guardian_context_omission>\s*$/.exec(after)
  if (omission) add('Omitted context', omission[1])
  else add('Context notes', after)
  return context
}
