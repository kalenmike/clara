export type ProbeExpectation = {
  /** Health body field that names the service. Defaults to `service`. */
  field?: 'service' | 'name'
  value: string
  /** When true, a `status` field must equal `ok`. */
  statusOk?: boolean
}

export type ProbeResult = {
  ok: boolean
  status?: number
  body?: Record<string, unknown>
  error?: string
}

/** Ask a service whether it is the process we expected on this port. */
export async function probe(
  url: string,
  serviceIdOrExpectation: string | ProbeExpectation,
  timeoutMs = 1_200
): Promise<ProbeResult> {
  const expected: Required<Pick<ProbeExpectation, 'field' | 'value'>> & {
    statusOk?: boolean
  } =
    typeof serviceIdOrExpectation === 'string'
      ? { field: 'service', value: serviceIdOrExpectation }
      : {
          field: serviceIdOrExpectation.field ?? 'service',
          value: serviceIdOrExpectation.value,
          ...(serviceIdOrExpectation.statusOk ? { statusOk: true } : {}),
        }
  try {
    const response = await fetch(url, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!response.ok)
      return { ok: false, status: response.status, error: `HTTP ${response.status}` }
    const body = (await response.json()) as Record<string, unknown>
    if (body[expected.field] !== expected.value)
      return { ok: false, status: response.status, body, error: 'foreign' }
    if (expected.statusOk && body.status !== 'ok') {
      return { ok: false, status: response.status, body, error: 'not-ready' }
    }
    return { ok: true, status: response.status, body }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export async function waitFor(
  check: () => Promise<boolean> | boolean,
  timeoutMs: number,
  pollMs = 250
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await check()) return true
    await sleep(pollMs)
  }
  return false
}
