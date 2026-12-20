import { describe, expect, it } from 'vitest'
import { ApiRequestError } from '../src/api/context.ts'
import { upstreamError } from '../src/api/harness.ts'

function errorResponse(error: unknown, status: number): Response {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

describe('upstreamError', () => {
  it('preserves adapter error details', async () => {
    const error = await upstreamError(
      errorResponse(
        {
          code: 'LocationNotFoundError',
          message: 'The directory /repo/missing does not exist on the harness machine',
          details: { directory: '/repo/missing' },
        },
        404
      )
    )

    expect(error).toBeInstanceOf(ApiRequestError)
    expect(error).toMatchObject({
      status: 404,
      code: 'LocationNotFoundError',
      message: 'The directory /repo/missing does not exist on the harness machine',
      details: { directory: '/repo/missing' },
    })
  })

  it.each([401, 403])('preserves adapter error details on %s', async (status) => {
    const error = await upstreamError(
      errorResponse(
        {
          code: 'ForbiddenError',
          message: 'Forbidden',
          details: { directory: '/repo/missing' },
        },
        status
      )
    )

    expect(error).toMatchObject({
      status: 502,
      code: 'harness_auth',
      message: 'Forbidden',
      details: { directory: '/repo/missing' },
    })
  })

  it('omits details when the adapter error has none', async () => {
    const error = await upstreamError(
      errorResponse({ code: 'SessionNotFoundError', message: 'Session not found' }, 404)
    )

    expect(error).toMatchObject({
      status: 404,
      code: 'SessionNotFoundError',
      message: 'Session not found',
    })
    expect(error.details).toBeUndefined()
  })
})
