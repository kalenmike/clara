import {
  ArchiveBoxIcon,
  PulseIcon,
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
    key: 'activity',
    to: '/activity/cases',
    label: 'Activity',
    icon: PulseIcon,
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
    key: 'history',
    to: '/history',
    label: 'History',
    icon: ArchiveBoxIcon,
    active: (pathname) => pathWithin(pathname, '/history'),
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

export function visibleSidebarNavItems(desktop: boolean): SidebarNavItem[] {
  return SIDEBAR_NAV_ITEMS.filter((item) => !item.desktopOnly || desktop)
}

export function isSidebarNavItemActive(item: SidebarNavItem, pathname: string): boolean {
  return item.active(pathname)
}
