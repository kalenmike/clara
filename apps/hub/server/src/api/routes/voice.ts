import type { Hono } from 'hono'
import { describeRoute, resolver, validator } from 'hono-openapi'
import { z } from 'zod'
import {
  voiceCapabilitiesSchema,
  voiceSpeechEventSchema,
  voiceSpeechRequestSchema,
  voiceSpeechStopResponseSchema,
} from '@clara/api-contract'
import { isVoiceServiceError } from '../../voice/errors.ts'
import { ApiRequestError, type ApiDependencies, type ApiVariables } from '../context.ts'
import { invalidBodyHook } from '../validation.ts'
import { jsonResponse, ndjsonResponse, responses } from '../schemas.ts'

const VOICE_TAG = 'voice'
const utteranceParamSchema = z.object({
  utteranceId: z.string().trim().min(1).max(256),
})

export function registerVoiceRoutes(
  app: Hono<{ Variables: ApiVariables }>,
  deps: ApiDependencies
): void {
  function service() {
    const current = deps.voice?.()
    if (!current) {
      throw new ApiRequestError(
        503,
        'voice_unavailable',
        'Voice output is unavailable on this hub.'
      )
    }
    return current
  }

  app.get(
    '/v1/voice/capabilities',
    describeRoute({
      tags: [VOICE_TAG],
      operationId: 'getVoiceCapabilities',
      summary: 'Read the local speech backend capabilities',
      responses: responses(jsonResponse(resolver(voiceCapabilitiesSchema), 'Speech capabilities')),
    }),
    async (c) => c.json(await mapVoice(() => service().capabilities()))
  )

  app.post(
    '/v1/voice/speech',
    describeRoute({
      tags: [VOICE_TAG],
      operationId: 'streamVoiceSpeech',
      summary: 'Speak one finalized utterance and stream JSON events',
      description:
        'Streams newline-delimited JSON speech events. Request abort sends Blab `stop` and closes the speech socket; for `output: "stream"`, synthesized audio chunks arrive as `audio` events.',
      responses: responses(
        ndjsonResponse(resolver(voiceSpeechEventSchema), 'NDJSON speech event stream')
      ),
    }),
    validator('json', voiceSpeechRequestSchema, invalidBodyHook),
    async (c) => {
      const request = c.req.valid('json')
      return mapVoice(() => service().speech(request, c.req.raw.signal))
    }
  )

  app.post(
    '/v1/voice/speech/:utteranceId/stop',
    describeRoute({
      tags: [VOICE_TAG],
      operationId: 'stopVoiceSpeech',
      summary: 'Ask the local speech backend to stop one utterance',
      responses: responses(jsonResponse(resolver(voiceSpeechStopResponseSchema), 'Stop result')),
    }),
    validator('param', utteranceParamSchema),
    (c) => {
      const { utteranceId } = c.req.valid('param')
      try {
        return c.json({ stopped: service().stop(utteranceId) })
      } catch (cause) {
        throw mapVoiceError(cause)
      }
    }
  )
}

async function mapVoice<T>(operation: () => Promise<T> | T): Promise<T> {
  try {
    return await operation()
  } catch (cause) {
    throw mapVoiceError(cause)
  }
}

function mapVoiceError(cause: unknown): unknown {
  if (isVoiceServiceError(cause)) {
    return new ApiRequestError(cause.status, cause.code, cause.message)
  }
  return cause
}
