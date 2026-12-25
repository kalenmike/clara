import { describe, expect, it } from 'vitest'
import {
  claraServiceSnapshotSchema,
  voiceCapabilitiesSchema,
  voiceSpeechEventSchema,
  voiceSpeechRequestSchema,
  voiceSpeechStopResponseSchema,
} from '../src/index.ts'

describe('voice API contracts', () => {
  it('validates speech capabilities', () => {
    const capabilities = {
      backend: {
        id: 'blab',
        name: 'Blab',
        description: 'Blab speaks text on the computer running the hub.',
        version: '0.1.0',
      },
      voices: [{ id: 'af_heart', name: 'Heart', language: 'en-US', gender: 'female' }],
      defaultVoice: 'af_heart',
      speed: { min: 0.5, max: 2, default: 1 },
      sampleRate: 24000,
      outputs: ['device', 'stream'],
      audioFormat: { encoding: 'f32le', sampleRate: 24000, channels: 1 },
    }
    expect(voiceCapabilitiesSchema.parse(capabilities)).toEqual(capabilities)
    expect(voiceCapabilitiesSchema.safeParse({ ...capabilities, outputs: ['other'] }).success).toBe(
      false
    )
    expect(
      voiceCapabilitiesSchema.safeParse({ ...capabilities, defaultVoice: undefined }).success
    ).toBe(false)
  })

  it('strictly validates speech requests', () => {
    expect(
      voiceSpeechRequestSchema.parse({
        utteranceId: 'u1',
        text: 'Hello world.',
        voice: 'af_heart',
        speed: 1.25,
        output: 'stream',
      })
    ).toMatchObject({ utteranceId: 'u1', output: 'stream' })
    expect(voiceSpeechRequestSchema.parse({ utteranceId: 'u1', text: 'Hello.' })).toEqual({
      utteranceId: 'u1',
      text: 'Hello.',
    })
    expect(
      voiceSpeechRequestSchema.safeParse({
        utteranceId: 'u1',
        text: 'Hello.',
        extra: true,
      }).success
    ).toBe(false)
    expect(
      voiceSpeechRequestSchema.safeParse({ utteranceId: 'u1', text: 'Hello.', output: 'file' })
        .success
    ).toBe(false)
    expect(voiceSpeechRequestSchema.safeParse({ utteranceId: 'u1', text: '' }).success).toBe(false)
  })

  it('validates every NDJSON event shape and the stop response', () => {
    const events = [
      {
        type: 'started',
        utteranceId: 'u1',
        output: 'stream',
        sampleRate: 24000,
        format: 'f32le',
        channels: 1,
      },
      {
        type: 'segment',
        utteranceId: 'u1',
        index: 1,
        text: 'Hello.',
        start: 0,
        duration: 0.2,
        sourceStart: 0,
        sourceEnd: 6,
        words: [
          {
            text: 'Hello.',
            start: 0,
            end: 0.2,
            startOffset: 0,
            endOffset: 6,
          },
        ],
      },
      {
        type: 'audio',
        utteranceId: 'u1',
        seq: 0,
        timestamp: 0,
        encoding: 'f32le',
        sampleRate: 24000,
        channels: 1,
        data: 'AAAA',
      },
      { type: 'ended', utteranceId: 'u1' },
      { type: 'cancelled', utteranceId: 'u1' },
      { type: 'error', utteranceId: 'u1', code: 'busy', message: 'Still speaking.' },
    ]
    for (const event of events) {
      expect(voiceSpeechEventSchema.parse(event)).toEqual(event)
    }
    expect(
      voiceSpeechEventSchema.safeParse({ type: 'audio', utteranceId: 'u1', seq: -1 }).success
    ).toBe(false)
    expect(voiceSpeechStopResponseSchema.parse({ stopped: true })).toEqual({ stopped: true })
  })

  it('accepts voice as a hub service snapshot name', () => {
    const snapshot = {
      name: 'voice',
      desired: false,
      observed: 'stopped',
      state: 'stopped',
      reachable: false,
      url: 'http://127.0.0.1:8880',
      port: 8880,
      pid: null,
      restarts: 0,
      managed: false,
    }
    expect(claraServiceSnapshotSchema.parse(snapshot)).toMatchObject({ name: 'voice' })
  })
})
