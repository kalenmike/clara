import {
  BellIcon,
  CloudIcon,
  CpuIcon,
  FolderSimpleIcon,
  KeyboardIcon,
  MicrophoneIcon,
  PaletteIcon,
  SlidersHorizontalIcon,
  WrenchIcon,
} from '@phosphor-icons/react'
import type { Icon as PhosphorIcon } from '@phosphor-icons/react'

export type SettingsTab =
  | 'appearance'
  | 'spaces'
  | 'preferences'
  | 'voice'
  | 'models'
  | 'notifications'
  | 'sync'
  | 'shortcuts'
  | 'advanced'

export type SettingsSection = { value: SettingsTab; label: string; icon: PhosphorIcon }

export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  { value: 'appearance', label: 'Appearance', icon: PaletteIcon },
  { value: 'spaces', label: 'Spaces', icon: FolderSimpleIcon },
  { value: 'preferences', label: 'Preferences', icon: SlidersHorizontalIcon },
  { value: 'voice', label: 'Voice', icon: MicrophoneIcon },
  { value: 'models', label: 'Models', icon: CpuIcon },
  { value: 'notifications', label: 'Notifications', icon: BellIcon },
  { value: 'sync', label: 'Sync', icon: CloudIcon },
  { value: 'shortcuts', label: 'Shortcuts', icon: KeyboardIcon },
  { value: 'advanced', label: 'Advanced', icon: WrenchIcon },
]
