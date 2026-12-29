import {
  BriefcaseIcon,
  TerminalWindowIcon,
  FlaskIcon,
  SquaresFourIcon,
  GearIcon,
} from '@phosphor-icons/react'
import type { Icon as PhosphorIcon } from '@phosphor-icons/react'
import { SETTINGS_PATH } from '@/lib/routes'

/** Destinations pinned to the bottom of the project sidebar. */
export type SidebarNavItem = {
  key: string
  to: string
  label: string
  icon: PhosphorIcon
  /** Matched against `location.pathname` to mark the current section. */
  active: (pathname: string) => boolean
  /** Routed only where the surface exists (Clara Lab needs the desktop shell). */
  desktopOnly?: boolean
}

const pathWithin = (pathname: string, root: string) =>
  pathname === root || pathname.startsWith(`${root}/`)

export const SIDEBAR_NAV_ITEMS: readonly SidebarNavItem[] = [
  {
    key: 'cases',
    to: '/activity/cases',
    label: 'Cases',
    icon: BriefcaseIcon,
    active: (pathname) => pathWithin(pathname, '/activity'),
  },
  {
    key: 'running',
    to: '/running',
    label: 'Running',
    icon: TerminalWindowIcon,
    active: (pathname) => pathWithin(pathname, '/running'),
  },
  {
    key: 'panel',
    to: '/hub',
    label: 'Panel',
    icon: SquaresFourIcon,
    active: (pathname) => pathWithin(pathname, '/hub'),
  },
  {
    key: 'lab',
    to: '/lab',
    label: 'Lab',
    icon: FlaskIcon,
    active: (pathname) => pathWithin(pathname, '/lab'),
    desktopOnly: true,
  },
  {
    key: 'settings',
    to: SETTINGS_PATH,
    label: 'Settings',
    icon: GearIcon,
    active: (pathname) => pathWithin(pathname, SETTINGS_PATH),
  },
]

/**
 * Bottom-bar destinations. Lab is routed only where the desktop surface exists
 * and the hub reports the engine service reachable.
 */
export function visibleSidebarNavItems(
  desktop: boolean,
  engineReachable: boolean
): SidebarNavItem[] {
  return SIDEBAR_NAV_ITEMS.filter((item) => !item.desktopOnly || (desktop && engineReachable))
}

export function isSidebarNavItemActive(item: SidebarNavItem, pathname: string): boolean {
  return item.active(pathname)
}
