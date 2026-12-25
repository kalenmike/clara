import { useEffect, useRef, useSyncExternalStore } from 'react'
import { isDesktop } from '@/lib/runtime'
import type { SpeechBackendInfo, SpeechCapabilities, VoiceOutputError } from './provider'
import {
  checkVoiceOutput,
  ensureVoiceOutputChecked,
  getVoiceOutputSnapshot,
  loadVoiceOutputBackends,
  resolveVoiceSelection,
  speakVoiceOutput,
  stopAllVoiceOutput,
  stopVoiceOutput,
  subscribeVoiceOutput,
  voiceOutputAvailable,
  type SpeakVoiceOutputOptions,
  type VoiceOutputSnapshot,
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
  const { settings, update } = useVoiceOutputSettings()
  const snapshot = useSyncExternalStore(
    subscribeVoiceOutput,
    getVoiceOutputSnapshot,
    getVoiceOutputSnapshot
  )
  const currentBackend = snapshot.checkedBackend === settings.backend
  const capabilities = currentBackend ? snapshot.capabilities : undefined
  const checkError = currentBackend ? snapshot.checkError : undefined
  const checking = currentBackend && snapshot.checking
  const available = voiceOutputAvailable(settings, snapshot, isDesktop)
  const resolution =
    capabilities !== undefined
      ? resolveVoiceSelection(capabilities, settings.selected[settings.backend])
      : undefined
  const active = snapshot.active
  const previewActive = active?.kind === 'preview'
  const speakingMessageID = active?.kind === 'message' ? active.messageId : undefined

  useEffect(() => {
    if (!isDesktop || !settings.enabled) return
    void ensureVoiceOutputChecked(settings.backend).catch(() => {})
  }, [settings.backend, settings.enabled])

  const previousBackend = useRef(settings.backend)
  useEffect(() => {
    if (previousBackend.current === settings.backend) return
    previousBackend.current = settings.backend
    stopAllVoiceOutput()
  }, [settings.backend])

  useEffect(() => {
    if (!isDesktop || !settings.enabled) stopAllVoiceOutput()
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
