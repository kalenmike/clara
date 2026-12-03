import {
  Activity,
  FlaskConical,
  LayoutDashboard,
  Settings,
  type LucideIcon,
} from 'lucide-react'
import { SETTINGS_PATH } from '@/lib/routes'

/** Destinations pinned to the bottom of the project sidebar. */
export type SidebarNavItem = {
  key: string
  to: string
  label: string
  icon: LucideIcon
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
    to: '/activity',
    label: 'Activity',
    icon: Activity,
    active: (pathname) => pathWithin(pathname, '/activity'),
  },
  {
    key: 'panel',
    to: '/hub',
    label: 'Panel',
    icon: LayoutDashboard,
    active: (pathname) => pathWithin(pathname, '/hub'),
  },
  {
    key: 'lab',
    to: '/lab',
    label: 'Lab',
    icon: FlaskConical,
    active: (pathname) => pathWithin(pathname, '/lab'),
    desktopOnly: true,
  },
  {
    key: 'settings',
    to: SETTINGS_PATH,
    label: 'Settings',
    icon: Settings,
    active: (pathname) => pathWithin(pathname, SETTINGS_PATH),
  },
]

export function visibleSidebarNavItems(desktop: boolean): SidebarNavItem[] {
  return SIDEBAR_NAV_ITEMS.filter((item) => !item.desktopOnly || desktop)
}

export function isSidebarNavItemActive(item: SidebarNavItem, pathname: string): boolean {
  return item.active(pathname)
}
