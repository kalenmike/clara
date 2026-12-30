import {
  DesktopIcon,
  PlugsConnectedIcon,
  PuzzlePieceIcon,
  SquaresFourIcon,
  ListChecksIcon,
  RadioIcon,
  ScrollIcon,
  GearIcon,
  StorefrontIcon,
  UsersIcon,
} from '@phosphor-icons/react'
import type { Icon as PhosphorIcon } from '@phosphor-icons/react'

/**
 * The panel is a workbench, not a long report. Each tab owns one concern and
 * the rail groups related views the way the Clara Lab layout does.
 */
export type PanelTab =
  | 'overview'
  | 'devices'
  | 'threads'
  | 'connections'
  | 'clients'
  | 'store'
  | 'interfaces'
  | 'logs'
  | 'plugins'
  | 'settings'

/** Primary rail groups. A hairline separates one group from the next. */
type PanelTabGroup = 'main' | 'network' | 'workspace'

export type PanelTabMeta = {
  id: PanelTab
  label: string
  icon: PhosphorIcon
  title: string
  /** Settings stays in the rail footer; every other tab sits in the main group. */
  primary: boolean
  group?: PanelTabGroup
}

export const DEFAULT_PANEL_TAB: PanelTab = 'overview'

export const PANEL_TABS: PanelTabMeta[] = [
  {
    id: 'overview',
    label: 'Home',
    icon: SquaresFourIcon,
    title: 'Overview',
    primary: true,
    group: 'main',
  },
  {
    id: 'devices',
    label: 'Devices',
    icon: PlugsConnectedIcon,
    title: 'Devices',
    primary: true,
    group: 'main',
  },
  {
    id: 'clients',
    label: 'Clients',
    icon: UsersIcon,
    title: 'Clients',
    primary: true,
    group: 'main',
  },
  {
    id: 'connections',
    label: 'Network',
    icon: RadioIcon,
    title: 'Network',
    primary: true,
    group: 'network',
  },
  {
    id: 'logs',
    label: 'Logs',
    icon: ScrollIcon,
    title: 'Logs',
    primary: true,
    group: 'network',
  },
  {
    id: 'plugins',
    label: 'Plugins',
    icon: PuzzlePieceIcon,
    title: 'Plugins',
    primary: true,
    group: 'workspace',
  },
  {
    id: 'store',
    label: 'Store',
    icon: StorefrontIcon,
    title: 'Store',
    primary: true,
    group: 'workspace',
  },
  {
    id: 'interfaces',
    label: 'Interfaces',
    icon: DesktopIcon,
    title: 'Interfaces',
    primary: true,
    group: 'workspace',
  },
  {
    id: 'threads',
    label: 'Threads',
    icon: ListChecksIcon,
    title: 'Threads',
    primary: true,
    group: 'workspace',
  },
  {
    id: 'settings',
    label: 'Settings',
    icon: GearIcon,
    title: 'Settings',
    primary: false,
  },
]

export const PANEL_TAB_IDS: PanelTab[] = PANEL_TABS.map((tab) => tab.id)

const TAB_BY_ID = new Map(PANEL_TABS.map((tab) => [tab.id, tab]))

/**
 * Old hash links from removed or renamed views. Activity and Notifications now
 * live in Logs, Traffic lives in Network, and the Harness and Hosts views became
 * Devices; `#harness` and `#hosts` both still open it.
 */
const TAB_ALIASES: Record<string, PanelTab> = {
  notifications: 'logs',
  activity: 'logs',
  traffic: 'connections',
  harness: 'devices',
  hosts: 'devices',
}

export function panelTabMeta(tab: PanelTab): PanelTabMeta {
  return TAB_BY_ID.get(tab) ?? TAB_BY_ID.get(DEFAULT_PANEL_TAB)!
}

/**
 * A hash link is the source of truth so a panel view can be bookmarked or sent
 * to another admin. Unknown or empty hashes fall back to Overview.
 */
export function panelTabFromHash(hash: string): PanelTab {
  const value = hash.startsWith('#') ? hash.slice(1) : hash
  const id = value.split(/[/?]/)[0]?.trim()
  if (!id) return DEFAULT_PANEL_TAB
  if (isPanelTab(id)) return id
  return TAB_ALIASES[id] ?? DEFAULT_PANEL_TAB
}

export function isPanelTab(value: string): value is PanelTab {
  return PANEL_TAB_IDS.includes(value as PanelTab)
}
