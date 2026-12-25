import { describe, expect, it } from 'vitest'
import { normalizeBlabCapabilities } from '../src/voice/capabilities.ts'
import { blabCapabilitiesUrl, blabSpeechWsUrl, resolveBlabEndpoint } from '../src/voice/config.ts'
import {
  blabAppendFrame,
  blabEndFrame,
  blabStartFrame,
  blabStopFrame,
  decodeBlabAudioFrame,
  normalizeBlabEvent,
  VoiceProtocolError,
} from '../src/voice/protocol.ts'

function capabilityJson(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: 'blab',
    version: '0.1.0',
    apiVersion: 1,
    voices: [{ id: 'af_heart', name: 'Heart', language: 'en-US', gender: 'female' }],
    defaultVoice: 'af_heart',
    speed: { min: 0.5, max: 2, default: 1 },
    sampleRate: 24000,
    outputs: ['device', 'stream'],
    audioFormat: { encoding: 'f32le', sampleRate: 24000, channels: 1 },
    ...overrides,
  }
}

function expectCode(operation: () => unknown, code: string): void {
  let caught: unknown
  try {
    operation()
  } catch (cause) {
    caught = cause
  }
  expect(caught).toMatchObject({ code })
}

describe('Blab endpoint resolution', () => {
  it('reads config under BLAB_CONFIG_DIR and maps wildcard hosts', () => {
    const endpoint = resolveBlabEndpoint({ BLAB_CONFIG_DIR: '/tmp/blab-env' }, (path) => {
      expect(path).toBe('/tmp/blab-env/config.json')
      return JSON.stringify({ host: '0.0.0.0', port: 9001, token: 'file-token' })
    })
    expect(endpoint).toEqual({
      url: 'http://127.0.0.1:9001',
      token: 'file-token',
      configPath: '/tmp/blab-env/config.json',
    })
  })

  it('falls back to CLARA_VOICE_CONFIG_DIR, XDG, then home', () => {
    let seen = ''
    const claraConfig = resolveBlabEndpoint(
      { CLARA_VOICE_CONFIG_DIR: '/tmp/clara-voice' },
      (path) => {
        seen = path
        return JSON.stringify({ host: '::', token: 'clara-token' })
      }
    )
    expect(seen).toBe('/tmp/clara-voice/config.json')
    expect(claraConfig.url).toBe('http://127.0.0.1:8880')
    expect(claraConfig.token).toBe('clara-token')

    const xdg = resolveBlabEndpoint(
      { XDG_CONFIG_HOME: '/tmp/xdg', BLAB_CONFIG_DIR: '' },
      (path) => {
        expect(path).toBe('/tmp/xdg/blab/config.json')
        return JSON.stringify({ token: 'xdg-token' })
      }
    )
    expect(xdg.token).toBe('xdg-token')

    const home = resolveBlabEndpoint({ HOME: '/home/tester' }, (path) => {
      expect(path).toBe('/home/tester/.config/blab/config.json')
      return JSON.stringify({ host: '::1', port: 8899, token: 'home-token' })
    })
    expect(home.url).toBe('http://[::1]:8899')
  })

  it('lets BLAB_URL and BLAB_TOKEN override the file', () => {
    const endpoint = resolveBlabEndpoint(
      {
        BLAB_CONFIG_DIR: '/tmp/blab-env',
        BLAB_URL: ' http://127.0.0.1:7777/ ',
        BLAB_TOKEN: ' env-token ',
      },
      () => JSON.stringify({ host: '0.0.0.0', port: 9001, token: 'file-token' })
    )
    expect(endpoint.url).toBe('http://127.0.0.1:7777')
    expect(endpoint.token).toBe('env-token')

    const noFile = resolveBlabEndpoint(
      {
        BLAB_CONFIG_DIR: '/tmp/missing',
        BLAB_URL: 'http://127.0.0.1:8880',
        BLAB_TOKEN: 'env-token',
      },
      () => undefined
    )
    expect(noFile.url).toBe('http://127.0.0.1:8880')
  })

  it('honors the voice service port and Blab env overrides', () => {
    const file = JSON.stringify({ host: '127.0.0.1', port: 9001, token: 'file-token' })
    expect(
      resolveBlabEndpoint({ CLARA_VOICE_PORT: '8990', BLAB_CONFIG_DIR: '/tmp/x' }, () => file).url
    ).toBe('http://127.0.0.1:8990')
    expect(
      resolveBlabEndpoint(
        { BLAB_PORT: '8991', BLAB_HOST: '0.0.0.0', BLAB_CONFIG_DIR: '/tmp/x' },
        () => file
      ).url
    ).toBe('http://127.0.0.1:8991')
    expect(() =>
      resolveBlabEndpoint({ CLARA_VOICE_PORT: 'nope', BLAB_CONFIG_DIR: '/tmp/x' }, () => file)
    ).toThrow()
  })

  it('rejects missing tokens, bad addresses, and invalid header tokens', () => {
    expect(() => resolveBlabEndpoint({ BLAB_CONFIG_DIR: '/tmp/x' }, () => undefined)).toThrowError(
      /Blab is not set up/
    )
    expect(() =>
      resolveBlabEndpoint({ BLAB_URL: 'ftp://127.0.0.1', BLAB_TOKEN: 'token' }, () => undefined)
    ).toThrowError(/address is not valid/)
    expect(() =>
      resolveBlabEndpoint(
        { BLAB_URL: 'http://user:pass@127.0.0.1:8880', BLAB_TOKEN: 'token' },
        () => undefined
      )
    ).toThrowError(/address is not valid/)
    expect(() => resolveBlabEndpoint({ BLAB_TOKEN: 'bad\ntoken' }, () => undefined)).toThrowError(
      /token is not valid/
    )
  })

  it('builds capability and WebSocket URLs', () => {
    expect(blabCapabilitiesUrl('http://127.0.0.1:8880/')).toBe(
      'http://127.0.0.1:8880/v1/capabilities'
    )
    expect(blabSpeechWsUrl('http://127.0.0.1:8880')).toBe('ws://127.0.0.1:8880/v1/speech')
    expect(blabSpeechWsUrl('https://blab.example')).toBe('wss://blab.example/v1/speech')
  })
})

describe('Blab capabilities normalization', () => {
  it('normalizes voices, speed, outputs, and audio format', () => {
    expect(normalizeBlabCapabilities(capabilityJson())).toEqual({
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
    })
  })

  it('omits empty optional voice fields and filters unknown outputs', () => {
    const normalized = normalizeBlabCapabilities(
      capabilityJson({
        voices: [{ id: 'v', name: 'Voice', language: '  ', gender: null }],
        defaultVoice: 'v',
        outputs: ['device', 'future-output'],
        audioFormat: null,
      })
    )
    expect(normalized.voices[0]).toEqual({ id: 'v', name: 'Voice' })
    expect(normalized.outputs).toEqual(['device'])
    expect(normalized.audioFormat).toBeUndefined()
  })

  it('rejects malformed capabilities', () => {
    expect(() => normalizeBlabCapabilities({ voices: [] })).toThrowError(/cannot read/)
    expect(() =>
      normalizeBlabCapabilities(
        capabilityJson({
          voices: [{ id: 'v', name: 'Voice' }],
          defaultVoice: 'missing',
        })
      )
    ).toThrowError(/cannot read/)
    expect(() =>
      normalizeBlabCapabilities(
        capabilityJson({
          voices: [
            { id: 'v', name: 'One' },
            { id: 'v', name: 'Two' },
          ],
          defaultVoice: 'v',
        })
      )
    ).toThrowError(/cannot read/)
    expect(() =>
      normalizeBlabCapabilities(capabilityJson({ speed: { min: 2, max: 1, default: 1 } }))
    ).toThrowError(/cannot read/)
  })
})

describe('Blab protocol normalization', () => {
  const defaults = {
    output: 'device' as const,
    sampleRate: 24000,
    format: 'f32le',
    channels: 1,
  }

  it('normalizes events to camelCase client events', () => {
    expect(
      normalizeBlabEvent(
        'u1',
        JSON.stringify({
          type: 'started',
          utteranceId: 'u1',
          output: 'stream',
          sampleRate: 24000,
          format: 'f32le',
        }),
        defaults
      )
    ).toEqual({
      type: 'started',
      utteranceId: 'u1',
      output: 'stream',
      sampleRate: 24000,
      format: 'f32le',
      channels: 1,
    })
    expect(
      normalizeBlabEvent(
        'u1',
        JSON.stringify({
          type: 'segment',
          utteranceId: 'u1',
          index: 0,
          text: 'Hello.',
          start: 0,
          duration: 0.4,
          sourceStart: 0,
          sourceEnd: 6,
          words: [{ text: 'Hello.', start: 0, end: 0.4, startOffset: 0, endOffset: 6 }],
        }),
        defaults
      )
    ).toMatchObject({ type: 'segment', index: 0, text: 'Hello.' })
    expect(normalizeBlabEvent('u1', '{"type":"ended"}', defaults)).toEqual({
      type: 'ended',
      utteranceId: 'u1',
    })
    expect(normalizeBlabEvent('u1', '{"type":"cancelled","utteranceId":"u1"}', defaults)).toEqual({
      type: 'cancelled',
      utteranceId: 'u1',
    })
    expect(
      normalizeBlabEvent(
        'u1',
        '{"type":"error","code":"busy","message":"Still speaking."}',
        defaults
      )
    ).toEqual({
      type: 'error',
      utteranceId: 'u1',
      code: 'busy',
      message: 'Still speaking.',
    })
    expect(normalizeBlabEvent('u1', '{"type":"future","x":1}', defaults)).toBeUndefined()
  })

  it('rejects malformed events', () => {
    expect(() => normalizeBlabEvent('u1', 'not json', defaults)).toThrow(VoiceProtocolError)
    expect(() => normalizeBlabEvent('u1', '{"utteranceId":"u1"}', defaults)).toThrow(
      VoiceProtocolError
    )
    expect(() =>
      normalizeBlabEvent('u1', '{"type":"segment","utteranceId":"u1"}', defaults)
    ).toThrow(VoiceProtocolError)
  })

  it('builds the protocol frames', () => {
    expect(JSON.parse(blabStartFrame('u1', 'af_heart', 1, 'stream'))).toEqual({
      type: 'start',
      utteranceId: 'u1',
      voice: 'af_heart',
      speed: 1,
      output: 'stream',
    })
    expect(JSON.parse(blabAppendFrame('u1', 'Hello'))).toEqual({
      type: 'append',
      utteranceId: 'u1',
      text: 'Hello',
    })
    expect(JSON.parse(blabEndFrame('u1'))).toEqual({ type: 'end', utteranceId: 'u1' })
    expect(JSON.parse(blabStopFrame('u1'))).toEqual({ type: 'stop', utteranceId: 'u1' })
  })

  it('decodes reserved binary audio frames and rejects malformed ones', () => {
    const payload = Buffer.alloc(8)
    payload.writeFloatLE(0.25, 0)
    payload.writeFloatLE(-0.5, 4)
    const header = Buffer.from(
      JSON.stringify({
        utteranceId: 'u1',
        seq: 2,
        encoding: 'f32le',
        sampleRate: 24000,
        channels: 1,
        timestamp: 0.4,
      })
    )
    const frame = Buffer.concat([uint32(header.length), header, payload])
    expect(decodeBlabAudioFrame(frame, 'u1')).toEqual({
      type: 'audio',
      utteranceId: 'u1',
      seq: 2,
      timestamp: 0.4,
      encoding: 'f32le',
      sampleRate: 24000,
      channels: 1,
      data: payload.toString('base64'),
    })

    expectCode(() => decodeBlabAudioFrame(Buffer.alloc(2), 'u1'), 'invalid-audio-frame')
    expectCode(
      () => decodeBlabAudioFrame(Buffer.concat([uint32(100), Buffer.from('{}')]), 'u1'),
      'invalid-audio-frame'
    )
    const wrongUtterance = Buffer.concat([uint32(header.length), header, payload])
    expectCode(() => decodeBlabAudioFrame(wrongUtterance, 'other'), 'invalid-audio-frame')
  })
})

function uint32(value: number): Buffer {
  const buffer = Buffer.alloc(4)
  buffer.writeUInt32BE(value, 0)
  return buffer
}
