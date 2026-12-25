import { useEffect, useRef, useSyncExternalStore } from 'react'
import { useClaraConnection } from '@clara/sdk-react'
import type { SpeechBackendInfo, SpeechCapabilities, VoiceOutputError } from './provider'
import {
  bindVoiceOutputClient,
  checkVoiceOutput,
  ensureVoiceOutputChecked,
  getVoiceOutputSnapshot,
  loadVoiceOutputBackends,
  resolveVoiceOutput,
  resolveVoiceSelection,
  speakVoiceOutput,
  stopAllVoiceOutput,
  stopVoiceOutput,
  subscribeVoiceOutput,
  voiceOutputAvailable,
  voiceOutputPlaybackError,
  type SpeakVoiceOutputOptions,
  type VoiceOutputSnapshot,
  type VoicePlaybackResolution,
  type VoiceSelectionResolution,
} from './voice-output-controller'
import { useVoiceOutputSettings } from './use-voice-output-settings'
import type { VoiceOutputSettings } from './voice-output-settings'

export type UseVoiceOutputResult = {
  settings: VoiceOutputSettings
  updateSettings: (patch: Partial<VoiceOutputSettings>) => void
  backends: SpeechBackendInfo[]
  backendsLoaded: boolean
  backendsLoading: boolean
  backendsError?: VoiceOutputError
  checking: boolean
  capabilities?: SpeechCapabilities
  checkError?: VoiceOutputError
  available: boolean
  resolution?: VoiceSelectionResolution
  playback?: VoicePlaybackResolution
  playbackError?: VoiceOutputError
  active?: VoiceOutputSnapshot['active']
  previewActive: boolean
  speakingMessageID?: string
  speak: (text: string, options?: SpeakVoiceOutputOptions) => void
  stop: () => void
  stopAll: () => void
  check: (backendId?: string) => Promise<SpeechCapabilities>
  ensureChecked: (backendId?: string) => Promise<SpeechCapabilities>
  loadBackends: (force?: boolean) => Promise<SpeechBackendInfo[]>
}

export function useVoiceOutput(): UseVoiceOutputResult {
  const { client, generation } = useClaraConnection()
  const { settings, update } = useVoiceOutputSettings()
  const snapshot = useSyncExternalStore(
    subscribeVoiceOutput,
    getVoiceOutputSnapshot,
    getVoiceOutputSnapshot
  )

  useEffect(() => {
    bindVoiceOutputClient(client, generation)
  }, [client, generation])

  const capabilities = snapshot.capabilities
  const checkError = snapshot.checkError
  const checking = snapshot.checking
  const available = voiceOutputAvailable(settings, snapshot)
  const resolution =
    capabilities !== undefined
      ? resolveVoiceSelection(capabilities, settings.selected[settings.backend])
      : undefined
  const playback =
    capabilities !== undefined ? resolveVoiceOutput(settings.output, capabilities) : undefined
  const playbackError =
    capabilities !== undefined ? voiceOutputPlaybackError(settings.output, capabilities) : undefined
  const active = snapshot.active
  const previewActive = active?.kind === 'preview'
  const speakingMessageID = active?.kind === 'message' ? active.messageId : undefined

  useEffect(() => {
    if (!client || !settings.enabled) return
    void ensureVoiceOutputChecked().catch(() => {})
  }, [client, generation, settings.enabled])

  const previousOutput = useRef(settings.output)
  useEffect(() => {
    if (previousOutput.current === settings.output) return
    previousOutput.current = settings.output
    stopAllVoiceOutput()
  }, [settings.output])

  useEffect(() => {
    if (!settings.enabled) stopAllVoiceOutput()
  }, [settings.enabled])

  return {
    settings,
    updateSettings: update,
    backends: snapshot.backends,
    backendsLoaded: snapshot.backendsLoaded,
    backendsLoading: snapshot.backendsLoading,
    ...(snapshot.backendsError ? { backendsError: snapshot.backendsError } : {}),
    checking,
    ...(capabilities ? { capabilities } : {}),
    ...(checkError ? { checkError } : {}),
    available,
    ...(resolution ? { resolution } : {}),
    ...(playback ? { playback } : {}),
    ...(playbackError ? { playbackError } : {}),
    ...(active ? { active } : {}),
    previewActive,
    ...(speakingMessageID ? { speakingMessageID } : {}),
    speak: speakVoiceOutput,
    stop: stopVoiceOutput,
    stopAll: stopAllVoiceOutput,
    check: checkVoiceOutput,
    ensureChecked: ensureVoiceOutputChecked,
    loadBackends: loadVoiceOutputBackends,
  }
}
