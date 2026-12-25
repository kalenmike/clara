import { useEffect } from 'react'
import { useClaraConnection } from '@clara/sdk-react'
import { useVoiceSettings } from '@/features/voice/use-voice-settings'
import { isDesktop } from '@/lib/runtime'
import { useWakeSettings } from './use-wake-settings'
import { wakeController } from './wake-controller'

/**
 * Keeps the desktop wake listener aligned with the open window, voice input,
 * connection, and saved wake preferences. Mounted once at the app root so it
 * runs while the window is unfocused or minimized.
 */
export function WakeCoordinator() {
  const { status } = useClaraConnection()
  const { settings: voiceSettings, provider } = useVoiceSettings()
  const { settings: wakeSettings } = useWakeSettings()
  const voiceReady = voiceSettings.enabled && provider !== undefined && provider.supported()
  const connected = status === 'connected'

  useEffect(() => wakeController.attach(), [])

  useEffect(() => {
    wakeController.sync({ desktop: isDesktop, voiceReady, connected })
  }, [connected, voiceReady, wakeSettings])

  return null
}
