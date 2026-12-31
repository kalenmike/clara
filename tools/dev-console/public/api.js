export class ApiError extends Error {
  constructor(message, { code = 'request_failed', status = 0, output } = {}) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.status = status
    this.output = output
  }
}

export async function apiRequest(path, { token = '', method = 'GET', body, auth = true } = {}) {
  const headers = { Accept: 'application/json' }
  if (auth) headers['x-clara-dev-token'] = token
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  let response
  try {
    response = await fetch(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError('The dev server could not be reached.', { code: 'network_error' })
  }
  const text = await response.text()
  let data = null
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = null
    }
  }
  if (!response.ok) {
    const detail = isRecord(data) && isRecord(data.error) ? data.error : {}
    throw new ApiError(hasText(detail.message) ? detail.message : `HTTP ${response.status}`, {
      code: hasText(detail.code) ? detail.code : `http_${response.status}`,
      status: response.status,
      output: typeof detail.output === 'string' ? detail.output : undefined,
    })
  }
  if (response.status === 204) return null
  if (data === null) {
    throw new ApiError('The dev server returned an unreadable response.', {
      code: 'invalid_response',
      status: response.status,
    })
  }
  return data
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function hasText(value) {
  return typeof value === 'string' && value.trim().length > 0
}
