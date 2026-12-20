import type { Context } from 'hono'

export type ValidationIssue = {
  code?: string
  message?: string
  path?: readonly unknown[]
  keys?: readonly unknown[]
}

export type ValidationFailure = {
  success: false
  error: readonly ValidationIssue[]
}

function validationField(issue: ValidationIssue | undefined): string | undefined {
  const path = issue?.path
    ?.map((segment) => {
      if (typeof segment === 'string' || typeof segment === 'number') return String(segment)
      if (segment && typeof segment === 'object' && 'key' in segment) {
        return String((segment as { key: unknown }).key)
      }
      return undefined
    })
    .filter((segment): segment is string => Boolean(segment))
    .join('.')
  const keys = issue?.keys
    ?.filter((key): key is string => typeof key === 'string' && key.length > 0)
    .join(', ')
  const field = path && keys ? `${path}.${keys}` : path
  return field || keys || undefined
}

/** Turn a validation failure into the API error shape the panel already reads. */
export function invalidBodyMessage(result: { error: readonly ValidationIssue[] }): string {
  const issue = result.error[0]
  const field = validationField(issue)
  if (field) return `Invalid or unknown field: ${field}`

  if (issue?.code === 'invalid_type' && issue.message?.toLowerCase().includes('expected object')) {
    return 'The request body must be a JSON object'
  }
  return issue?.message ?? 'The request body is invalid'
}

/** Turn a query validation failure into a readable API error message. */
function invalidQueryMessage(result: { error: readonly ValidationIssue[] }): string {
  const issue = result.error[0]
  const field = validationField(issue)
  const detail = issue?.message
  if (field && detail) return `Invalid query parameter "${field}": ${detail}`
  if (field) return `Invalid query parameter: ${field}`
  if (detail) return `Invalid query: ${detail}`
  return 'The query parameters are invalid'
}

/** Reusable `validator(..., hook)` callback that keeps 400 query errors in the API shape. */
export function invalidQueryHook(
  result: { success: true } | ValidationFailure,
  c: Context
): Response | undefined {
  if (result.success) return undefined
  return c.json(
    { error: { code: 'invalid_query', message: invalidQueryMessage(result) } },
    400 as const
  )
}

/** Reusable `validator(..., hook)` callback that keeps 400 errors in the API shape. */
export function invalidBodyHook(
  result: { success: true } | ValidationFailure,
  c: Context
): Response | undefined {
  if (result.success) return undefined
  return c.json(
    { error: { code: 'invalid_body', message: invalidBodyMessage(result) } },
    400 as const
  )
}
