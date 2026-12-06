import {
  BellIcon,
  PlugsConnectedIcon,
  GaugeIcon,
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
 * the rail mirrors the Clara Lab layout: primary views on top, settings below.
 */
export type PanelTab =
  | 'overview'
  | 'notifications'
  | 'harness'
  | 'threads'
  | 'connections'
  | 'clients'
  | 'store'
  | 'traffic'
  | 'activity'
  | 'settings'

export type PanelTabMeta = {
  id: PanelTab
  label: string
  icon: PhosphorIcon
  kicker: string
  title: string
  description: string
  /** Settings stays in the rail footer; every other tab sits in the main group. */
  primary: boolean
}

export const DEFAULT_PANEL_TAB: PanelTab = 'overview'

export const PANEL_TABS: PanelTabMeta[] = [
  {
    id: 'overview',
    label: 'Home',
    icon: SquaresFourIcon,
    kicker: 'Hub',
    title: 'Overview',
    description: 'Live state of the hub, its harness, and the connections paired clients use.',
    primary: true,
  },
  {
    id: 'notifications',
    label: 'Notifications',
    icon: BellIcon,
    kicker: 'Attention',
    title: 'Notifications',
    description:
      'Current issues the hub needs you to resolve, each linked to the view that fixes it.',
    primary: true,
  },
  {
    id: 'harness',
    label: 'Harness',
    icon: PlugsConnectedIcon,
    kicker: 'Harness',
    title: 'Harness',
    description:
      'Live adapter sessions, paired harnesses, and the harness server this hub proxies.',
    primary: true,
  },
  {
    id: 'clients',
    label: 'Clients',
    icon: UsersIcon,
    kicker: 'Connections',
    title: 'Clients',
    description: 'Live end-to-end encrypted browser sessions and the devices that own them.',
    primary: true,
  },
  {
    id: 'store',
    label: 'Store',
    icon: StorefrontIcon,
    kicker: 'Registry',
    title: 'Store',
    description: 'Verified registry packages and the current versions this hub is running.',
    primary: true,
  },
  {
    id: 'connections',
    label: 'Network',
    icon: RadioIcon,
    kicker: 'Transports',
    title: 'Connections',
    description:
      'Loopback, relay, push, orchestration, client sync, and adapters. Each switch saves immediately.',
    primary: true,
  },
  {
    id: 'traffic',
    label: 'Traffic',
    icon: GaugeIcon,
    kicker: 'Meter',
    title: 'Traffic',
    description: 'Bytes, requests, and errors through the hub over the last hour.',
    primary: true,
  },
  {
    id: 'activity',
    label: 'Activity',
    icon: ScrollIcon,
    kicker: 'Log',
    title: 'Activity',
    description: 'In-memory events and the files the hub service reads or writes.',
    primary: true,
  },
  {
    id: 'threads',
    label: 'Threads',
    icon: ListChecksIcon,
    kicker: 'Agents',
    title: 'Threads',
    description: 'Live and recently idle agent threads across every paired harness.',
    primary: true,
  },
  {
    id: 'settings',
    label: 'Settings',
    icon: GearIcon,
    kicker: 'Control',
    title: 'Settings',
    description: 'Hub details, effective configuration, and setup.',
    primary: false,
  },
]

export const PANEL_TAB_IDS: PanelTab[] = PANEL_TABS.map((tab) => tab.id)

const TAB_BY_ID = new Map(PANEL_TABS.map((tab) => [tab.id, tab]))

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
  return isPanelTab(id) ? id : DEFAULT_PANEL_TAB
}

export function isPanelTab(value: string): value is PanelTab {
  return PANEL_TAB_IDS.includes(value as PanelTab)
}
