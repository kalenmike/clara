export type CaseLogInput = {
  category: string
  body: string
}

export type CaseLogPatch = {
  category?: string
  body?: string
}

export type CaseAgentBackend = {
  list: () => Promise<unknown>
  get: (caseID: string) => Promise<unknown>
  appendLog: (caseID: string, input: CaseLogInput) => Promise<unknown>
  updateLog: (caseID: string, logID: string, input: CaseLogPatch) => Promise<unknown>
}

/** Thread-scoped HTTP client for the hub's agent Case API. */
export class HttpCaseAgentBackend implements CaseAgentBackend {
  private readonly url: string
  private readonly token: string
  private readonly fetchImpl: typeof fetch

  constructor(url: string, token: string, fetchImpl: typeof fetch = fetch) {
    this.url = url.replace(/\/$/, '')
    this.token = token
    this.fetchImpl = fetchImpl
  }

  list(): Promise<unknown> {
    return this.request('/agent/v1/cases')
  }

  get(caseID: string): Promise<unknown> {
    return this.request(`/agent/v1/cases/${encodeURIComponent(caseID)}`)
  }

  appendLog(caseID: string, input: CaseLogInput): Promise<unknown> {
    return this.request(`/agent/v1/cases/${encodeURIComponent(caseID)}/logs`, {
      method: 'POST',
      body: input,
    })
  }

  updateLog(caseID: string, logID: string, input: CaseLogPatch): Promise<unknown> {
    return this.request(
      `/agent/v1/cases/${encodeURIComponent(caseID)}/logs/${encodeURIComponent(logID)}`,
      { method: 'PATCH', body: input }
    )
  }

  private async request(path: string, init: { method?: string; body?: unknown } = {}) {
    const response = await this.fetchImpl(`${this.url}${path}`, {
      method: init.method ?? 'GET',
      headers: {
        authorization: `Bearer ${this.token}`,
        ...(init.body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    })
    const text = await response.text()
    const parsed = text ? (JSON.parse(text) as unknown) : undefined
    if (!response.ok) {
      const message = errorMessage(parsed) ?? `Case request failed with ${response.status}`
      throw new Error(message)
    }
    return parsed
  }
}

function errorMessage(value: unknown): string | undefined {
  if (!value || typeof value !== 'object' || !('error' in value)) return undefined
  const error = (value as { error: unknown }).error
  if (!error || typeof error !== 'object' || !('message' in error)) return undefined
  return typeof error.message === 'string' ? error.message : undefined
}
