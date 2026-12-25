import { isDesktop } from '@/lib/runtime'
import { browserProvider } from './browser-provider'
import { desktopProvider } from './desktop-provider'
import type { VoiceProvider } from './provider'

export function voiceProvider(id: string, desktop: boolean = isDesktop): VoiceProvider | undefined {
  if (id === browserProvider.id) return desktop ? undefined : browserProvider
  return desktop ? desktopProvider(id) : undefined
}
