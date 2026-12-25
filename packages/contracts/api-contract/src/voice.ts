import { z } from 'zod'

/** Identity of the speech backend the hub exposes. */
export const voiceBackendInfoSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    description: z.string(),
    version: z.string().optional(),
  })
  .meta({ id: 'VoiceBackendInfo' })

export type VoiceBackendInfo = z.infer<typeof voiceBackendInfoSchema>

export const voiceVoiceSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    language: z.string().optional(),
    gender: z.string().optional(),
  })
  .meta({ id: 'VoiceVoice' })

export type VoiceVoice = z.infer<typeof voiceVoiceSchema>

export const voiceSpeedSchema = z
  .object({
    min: z.number().finite().positive(),
    max: z.number().finite().positive(),
    default: z.number().finite().positive(),
  })
  .meta({ id: 'VoiceSpeed' })

export type VoiceSpeed = z.infer<typeof voiceSpeedSchema>

export const voiceAudioFormatSchema = z
  .object({
    encoding: z.string().min(1),
    sampleRate: z.number().int().positive(),
    channels: z.number().int().positive(),
  })
  .meta({ id: 'VoiceAudioFormat' })

export type VoiceAudioFormat = z.infer<typeof voiceAudioFormatSchema>

export const voiceSpeechOutputSchema = z.enum(['device', 'stream'])

export type VoiceSpeechOutput = z.infer<typeof voiceSpeechOutputSchema>

/** Normalized speech backend capabilities exposed by `GET /v1/voice/capabilities`. */
export const voiceCapabilitiesSchema = z
  .object({
    backend: voiceBackendInfoSchema,
    voices: z.array(voiceVoiceSchema).min(1),
    defaultVoice: z.string().min(1),
    speed: voiceSpeedSchema,
    sampleRate: z.number().int().positive(),
    outputs: z.array(voiceSpeechOutputSchema),
    audioFormat: voiceAudioFormatSchema.optional(),
  })
  .meta({ id: 'VoiceCapabilities' })

export type VoiceCapabilities = z.infer<typeof voiceCapabilitiesSchema>

/**
 * One finalized utterance submitted to `POST /v1/voice/speech`. Clients name
 * only a voice, speed, and output; the hub owns the backend endpoint, token,
 * and protocol. Unknown fields are rejected.
 */
export const voiceSpeechRequestSchema = z
  .strictObject({
    utteranceId: z.string().trim().min(1).max(256),
    text: z.string().min(1).max(200_000),
    voice: z.string().trim().min(1).max(128).optional(),
    speed: z.number().finite().positive().max(10).optional(),
    output: voiceSpeechOutputSchema.optional(),
  })
  .meta({ id: 'VoiceSpeechRequest' })

export type VoiceSpeechRequest = z.infer<typeof voiceSpeechRequestSchema>

export const voiceSpeechWordSchema = z
  .object({
    text: z.string(),
    start: z.number().finite().nonnegative(),
    end: z.number().finite().nonnegative(),
    startOffset: z.number().finite().nonnegative(),
    endOffset: z.number().finite().nonnegative(),
  })
  .meta({ id: 'VoiceSpeechWord' })

export type VoiceSpeechWord = z.infer<typeof voiceSpeechWordSchema>

export const voiceSpeechStartedEventSchema = z
  .object({
    type: z.literal('started'),
    utteranceId: z.string().min(1),
    output: voiceSpeechOutputSchema,
    sampleRate: z.number().int().positive(),
    format: z.string().min(1),
    channels: z.number().int().positive().optional(),
  })
  .meta({ id: 'VoiceSpeechStartedEvent' })

export type VoiceSpeechStartedEvent = z.infer<typeof voiceSpeechStartedEventSchema>

export const voiceSpeechSegmentEventSchema = z
  .object({
    type: z.literal('segment'),
    utteranceId: z.string().min(1),
    index: z.number().int().nonnegative(),
    text: z.string(),
    start: z.number().finite().nonnegative(),
    duration: z.number().finite().nonnegative(),
    sourceStart: z.number().finite().nonnegative(),
    sourceEnd: z.number().finite().nonnegative(),
    words: z.array(voiceSpeechWordSchema),
  })
  .meta({ id: 'VoiceSpeechSegmentEvent' })

export type VoiceSpeechSegmentEvent = z.infer<typeof voiceSpeechSegmentEventSchema>

/** One synthesized audio chunk from a Blab binary frame (`output: "stream"`). */
export const voiceSpeechAudioEventSchema = z
  .object({
    type: z.literal('audio'),
    utteranceId: z.string().min(1),
    seq: z.number().int().nonnegative(),
    timestamp: z.number().finite().nonnegative(),
    encoding: z.string().min(1),
    sampleRate: z.number().int().positive(),
    channels: z.number().int().positive(),
    data: z.string(),
  })
  .meta({ id: 'VoiceSpeechAudioEvent' })

export type VoiceSpeechAudioEvent = z.infer<typeof voiceSpeechAudioEventSchema>

export const voiceSpeechEndedEventSchema = z
  .object({
    type: z.literal('ended'),
    utteranceId: z.string().min(1),
  })
  .meta({ id: 'VoiceSpeechEndedEvent' })

export type VoiceSpeechEndedEvent = z.infer<typeof voiceSpeechEndedEventSchema>

export const voiceSpeechCancelledEventSchema = z
  .object({
    type: z.literal('cancelled'),
    utteranceId: z.string().min(1),
  })
  .meta({ id: 'VoiceSpeechCancelledEvent' })

export type VoiceSpeechCancelledEvent = z.infer<typeof voiceSpeechCancelledEventSchema>

export const voiceSpeechErrorEventSchema = z
  .object({
    type: z.literal('error'),
    utteranceId: z.string().min(1),
    code: z.string().min(1),
    message: z.string(),
  })
  .meta({ id: 'VoiceSpeechErrorEvent' })

export type VoiceSpeechErrorEvent = z.infer<typeof voiceSpeechErrorEventSchema>

/** One newline-delimited JSON object in the `POST /v1/voice/speech` stream. */
export const voiceSpeechEventSchema = z
  .discriminatedUnion('type', [
    voiceSpeechStartedEventSchema,
    voiceSpeechSegmentEventSchema,
    voiceSpeechAudioEventSchema,
    voiceSpeechEndedEventSchema,
    voiceSpeechCancelledEventSchema,
    voiceSpeechErrorEventSchema,
  ])
  .meta({ id: 'VoiceSpeechEvent' })

export type VoiceSpeechEvent = z.infer<typeof voiceSpeechEventSchema>

export const voiceSpeechStopResponseSchema = z
  .object({
    stopped: z.boolean(),
  })
  .meta({ id: 'VoiceSpeechStopResponse' })

export type VoiceSpeechStopResponse = z.infer<typeof voiceSpeechStopResponseSchema>
