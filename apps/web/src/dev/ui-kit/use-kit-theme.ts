import { useEffect, useState } from 'react'
import { useTheme } from 'next-themes'
import { applyColorTheme } from '@/features/theme/color-theme'
import { KIT_THEMES } from './themes'

const KIT_THEME_KEY = 'clara.uiKitTheme'
const KIT_RADIUS_KEY = 'clara.uiKitRadius'

export type KitRadius = 'sharp' | 'harness' | 'soft'

const KIT_RADII = [
  { id: 'sharp', label: 'Sharp' },
  { id: 'harness', label: 'Harness' },
  { id: 'soft', label: 'Soft' },
] as const satisfies readonly { id: KitRadius; label: string }[]

function isKitRadius(value: string): value is KitRadius {
  return KIT_RADII.some((radius) => radius.id === value)
}

function initialThemeId(): string {
  try {
    const stored = window.localStorage.getItem(KIT_THEME_KEY)
    if (stored && KIT_THEMES.some((theme) => theme.id === stored)) return stored
  } catch {
    // Storage can be unavailable; fall back to the bundled palette.
  }
  return KIT_THEMES[0]?.id ?? 'default'
}

function initialRadius(): KitRadius {
  try {
    const stored = window.localStorage.getItem(KIT_RADIUS_KEY)
    if (stored && isKitRadius(stored)) return stored
  } catch {
    // Storage can be unavailable; fall back to the default radius.
  }
  return 'harness'
}

export function useKitTheme() {
  const { resolvedTheme, setTheme } = useTheme()
  const [themeId, setThemeId] = useState(initialThemeId)
  const [radius, setRadius] = useState<KitRadius>(initialRadius)

  useEffect(() => {
    const theme = KIT_THEMES.find((item) => item.id === themeId) ?? KIT_THEMES[0]
    const mode = resolvedTheme === 'dark' ? 'dark' : resolvedTheme === 'light' ? 'light' : undefined
    if (theme) applyColorTheme(theme, mode)
    // The radius preview overrides any theme radius, including a custom pixel
    // value written inline by applyColorTheme.
    const root = document.documentElement
    root.style.removeProperty('--radius-base')
    root.dataset.radius = radius
  }, [themeId, resolvedTheme, radius])

  const chooseTheme = (next: string) => {
    if (!KIT_THEMES.some((theme) => theme.id === next)) return
    setThemeId(next)
    try {
      window.localStorage.setItem(KIT_THEME_KEY, next)
    } catch {
      // Without storage the choice lasts until reload.
    }
  }

  const chooseRadius = (next: string) => {
    if (!isKitRadius(next)) return
    setRadius(next)
    try {
      window.localStorage.setItem(KIT_RADIUS_KEY, next)
    } catch {
      // Without storage the choice lasts until reload.
    }
  }

  const dark = resolvedTheme === 'dark'

  return {
    themeId: KIT_THEMES.some((theme) => theme.id === themeId)
      ? themeId
      : (KIT_THEMES[0]?.id ?? 'default'),
    themes: KIT_THEMES,
    chooseTheme,
    radius,
    radii: KIT_RADII,
    chooseRadius,
    dark,
    toggleMode: () => setTheme(dark ? 'light' : 'dark'),
  }
}
