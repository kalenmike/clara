import { z } from 'zod'
import type { VoiceCapabilities, VoiceSpeechOutput, VoiceVoice } from '@clara/api-contract'
import { blabCapabilitiesUrl, type VoiceEndpoint } from './config.ts'
import { VoiceServiceError } from './errors.ts'

const CAPABILITIES_TIMEOUT_MS = 5_000

const rawVoiceSchema = z.object({
  id: z.string().trim().min(1),
  name: z.string().trim().min(1),
  language: z.string().optional().nullable(),
  gender: z.string().optional().nullable(),
})

const rawSpeedSchema = z
  .object({
    min: z.number().finite().positive(),
    max: z.number().finite().positive(),
    default: z.number().finite().positive(),
  })
  .refine((speed) => speed.max >= speed.min, 'speed.max must be at least speed.min')
  .refine(
    (speed) => speed.default >= speed.min && speed.default <= speed.max,
    'speed.default must be inside [speed.min, speed.max]'
  )

const rawAudioFormatSchema = z.object({
  encoding: z.string().trim().min(1),
  sampleRate: z.number().int().positive(),
  channels: z.number().int().positive(),
})

const rawCapabilitiesSchema = z
  .object({
    name: z.string().trim().min(1).optional(),
    version: z.string().trim().min(1).optional(),
    apiVersion: z.number().optional(),
    voices: z.array(rawVoiceSchema).min(1),
    defaultVoice: z.string().trim().min(1),
    speed: rawSpeedSchema,
    sampleRate: z.number().int().positive(),
    outputs: z.array(z.string().trim().min(1)).min(1),
    audioFormat: rawAudioFormatSchema.optional().nullable(),
  })
  .superRefine((raw, context) => {
    const ids = new Set<string>()
    for (const voice of raw.voices) {
      if (ids.has(voice.id)) {
        context.addIssue({
          code: 'custom',
          path: ['voices'],
          message: `duplicate voice id: ${voice.id}`,
        })
      }
      ids.add(voice.id)
    }
    if (!ids.has(raw.defaultVoice)) {
      context.addIssue({
        code: 'custom',
        path: ['defaultVoice'],
        message: 'defaultVoice must name one of the advertised voices',
      })
    }
  })

const KNOWN_OUTPUTS: readonly VoiceSpeechOutput[] = ['device', 'stream']

/** Normalize Blab's HTTP capabilities into the hub's client DTO. */
export function normalizeBlabCapabilities(raw: unknown): VoiceCapabilities {
  const parsed = rawCapabilitiesSchema.safeParse(raw)
  if (!parsed.success) throw invalidCapabilities()
  const data = parsed.data
  const voices: VoiceVoice[] = data.voices.map((voice) => {
    const language = trimmed(voice.language)
    const gender = trimmed(voice.gender)
    return {
      id: voice.id,
      name: voice.name,
      ...(language ? { language } : {}),
      ...(gender ? { gender } : {}),
    }
  })
  const outputs = KNOWN_OUTPUTS.filter((output) => data.outputs.includes(output))
  const audioFormat = data.audioFormat
    ? {
        encoding: data.audioFormat.encoding,
        sampleRate: data.audioFormat.sampleRate,
        channels: data.audioFormat.channels,
      }
    : undefined
  return {
    backend: {
      id: 'blab',
      name: 'Blab',
      description: 'Blab speaks text on the computer running the hub.',
      ...(data.version ? { version: data.version } : {}),
    },
    voices,
    defaultVoice: data.defaultVoice,
    speed: {
      min: data.speed.min,
      max: data.speed.max,
      default: data.speed.default,
    },
    sampleRate: data.sampleRate,
    outputs,
    ...(audioFormat ? { audioFormat } : {}),
  }
}

export async function fetchVoiceCapabilities(
  endpoint: VoiceEndpoint,
  fetchImpl: typeof globalThis.fetch = fetch
): Promise<VoiceCapabilities> {
  let response: Response
  try {
    response = await fetchImpl(blabCapabilitiesUrl(endpoint.url), {
      method: 'GET',
      headers: {
        authorization: `Bearer ${endpoint.token}`,
        accept: 'application/json',
      },
      signal: AbortSignal.timeout(CAPABILITIES_TIMEOUT_MS),
    })
  } catch {
    throw unavailable()
  }

  if (response.status === 401 || response.status === 403) {
    throw new VoiceServiceError(
      502,
      'voice_unauthorized',
      'Blab refused the request. Check its token configuration.'
    )
  }
  if (!response.ok) {
    throw new VoiceServiceError(
      503,
      'voice_not_ready',
      response.status >= 500
        ? 'Blab is not ready. Start Blab and try again.'
        : `Blab answered with HTTP ${response.status} while reading its capabilities.`
    )
  }

  let body: unknown
  try {
    body = await response.json()
  } catch {
    throw invalidCapabilities()
  }
  return normalizeBlabCapabilities(body)
}

function unavailable(): VoiceServiceError {
  return new VoiceServiceError(
    503,
    'voice_unavailable',
    'Blab is not running or did not answer on the hub machine. Start Blab and try again.'
  )
}

function invalidCapabilities(): VoiceServiceError {
  return new VoiceServiceError(
    503,
    'voice_not_ready',
    'Blab sent a capabilities answer Clara cannot read.'
  )
}

function trimmed(value: string | null | undefined): string | undefined {
  const next = value?.trim()
  return next ? next : undefined
}
