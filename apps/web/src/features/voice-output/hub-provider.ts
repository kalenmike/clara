import type { ClaraClient, VoiceSpeechEvent, VoiceSpeechRequest } from '@clara/sdk'
import {
  VoiceOutputError,
  toVoiceOutputError,
  type SpeechCapabilities,
  type SpeechOutputProvider,
  type SpeechSession,
  type SpeechSessionEvent,
  type SpeechStartOptions,
} from './provider'

function mapHubEvent(event: VoiceSpeechEvent): SpeechSessionEvent {
  switch (event.type) {
    case 'started':
      return {
        type: 'started',
        output: event.output,
        sampleRate: event.sampleRate,
        format: event.format,
        ...(event.channels !== undefined ? { channels: event.channels } : {}),
      }
    case 'segment':
      return {
        type: 'segment',
        index: event.index,
        text: event.text,
        start: event.start,
        duration: event.duration,
        sourceStart: event.sourceStart,
        sourceEnd: event.sourceEnd,
        words: event.words,
      }
    case 'audio':
      return {
        type: 'audio',
        seq: event.seq,
        timestamp: event.timestamp,
        encoding: event.encoding,
        sampleRate: event.sampleRate,
        channels: event.channels,
        data: event.data,
      }
    case 'ended':
      return { type: 'ended' }
    case 'cancelled':
      return { type: 'cancelled' }
    case 'error':
      return {
        type: 'error',
        error: toVoiceOutputError({ code: event.code, message: event.message }),
      }
  }
}

/**
 * One hub-backed speech session. The UI still appends and ends; this session
 * collects the text and submits the finalized utterance once on `end` through
 * the active Clara client. Stopping aborts the request stream and asks the hub
 * to stop the utterance so device-mode playback halts as well.
 */
function createHubSpeechSession(client: ClaraClient, options: SpeechStartOptions): SpeechSession {
  let text = ''
  let stopped = false
  let ended = false
  let stopPromise: Promise<void> | undefined
  let requestController: AbortController | undefined

  const stop = (): Promise<void> => {
    stopped = true
    requestController?.abort()
    requestController = undefined
    if (!stopPromise) {
      let request: Promise<unknown>
      try {
        request = client.voice.stop({ utteranceId: options.utteranceId })
      } catch {
        request = Promise.resolve()
      }
      stopPromise = Promise.resolve(request).then(
        () => undefined,
        () => undefined
      )
    }
    return stopPromise
  }

  const end = (): Promise<void> => {
    if (stopped || ended) return Promise.resolve()
    ended = true
    if (!text.trim()) {
      return Promise.reject(new VoiceOutputError('unknown', 'Voice output has no text to speak.'))
    }
    const controller = new AbortController()
    requestController = controller
    const input: VoiceSpeechRequest = {
      utteranceId: options.utteranceId,
      text,
      voice: options.voice,
      speed: options.speed,
      output: options.output,
    }
    return (async () => {
      try {
        for await (const event of client.voice.speech(input, {
          signal: controller.signal,
        })) {
          if (stopped || controller.signal.aborted) return
          if (event.utteranceId !== options.utteranceId) continue
          options.onEvent(mapHubEvent(event))
        }
      } catch (cause) {
        if (stopped || controller.signal.aborted) return
        throw toVoiceOutputError(cause)
      } finally {
        if (requestController === controller) requestController = undefined
      }
    })()
  }

  return {
    append: (chunk: string) => {
      if (!stopped && !ended) text += chunk
      return Promise.resolve()
    },
    end,
    stop,
  }
}

/** Build the hub-backed provider from the active connection's client. */
export function hubSpeechProvider(
  client: ClaraClient | null | undefined
): SpeechOutputProvider | undefined {
  if (!client) return undefined
  return {
    id: 'hub',
    supported: () => true,
    check: async (): Promise<SpeechCapabilities> => {
      try {
        return await client.voice.capabilities()
      } catch (cause) {
        throw toVoiceOutputError(cause)
      }
    },
    start: (options) => createHubSpeechSession(client, options),
  }
}
