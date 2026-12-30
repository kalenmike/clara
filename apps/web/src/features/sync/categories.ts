export const SYNC_CATEGORIES = [
  'theme',
  'preferences',
  'models',
  'notifications',
  'spaces',
] as const

export type SyncCategory = (typeof SYNC_CATEGORIES)[number]

export type SyncCategoryInfo = {
  id: SyncCategory
  label: string
  description: string
}

export const SYNC_CATEGORY_INFO: SyncCategoryInfo[] = [
  {
    id: 'theme',
    label: 'Theme',
    description: 'Light or dark mode and the color palette.',
  },
  {
    id: 'preferences',
    label: 'Preferences',
    description:
      'Default mode, last used modes, verbosity, cost display, Attention dimming, shortcut hints, and Vim navigation keys.',
  },
  {
    id: 'models',
    label: 'Models',
    description: 'Which providers and models appear in the composer.',
  },
  {
    id: 'notifications',
    label: 'Notifications',
    description:
      'Alert sounds, volume, and the desk idle window. Browser permission and push subscriptions stay on this device.',
  },
  {
    id: 'spaces',
    label: 'Spaces',
    description: 'Pinned Spaces, their order, and the active Space.',
  },
]
