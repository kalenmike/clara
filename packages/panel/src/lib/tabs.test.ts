import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PANEL_TAB,
  PANEL_TABS,
  PANEL_TAB_IDS,
  panelTabFromHash,
  panelTabMeta,
} from './tabs.ts'

describe('panelTabFromHash', () => {
  it('reads a known tab with or without the hash marker', () => {
    expect(panelTabFromHash('#logs')).toBe('logs')
    expect(panelTabFromHash('clients')).toBe('clients')
    expect(panelTabFromHash('#threads')).toBe('threads')
    expect(panelTabFromHash('#harness')).toBe('harness')
    expect(panelTabFromHash('#plugins')).toBe('plugins')
  })

  it('maps removed and renamed views onto their new home', () => {
    expect(panelTabFromHash('#notifications')).toBe('logs')
    expect(panelTabFromHash('#activity')).toBe('logs')
    expect(panelTabFromHash('#traffic')).toBe('connections')
    expect(panelTabFromHash('#hosts')).toBe('harness')
    expect(panelTabFromHash('#harness')).toBe('harness')
  })

  it('falls back to the overview for unknown or empty hashes', () => {
    expect(panelTabFromHash('')).toBe(DEFAULT_PANEL_TAB)
    expect(panelTabFromHash('#')).toBe(DEFAULT_PANEL_TAB)
    expect(panelTabFromHash('#nope')).toBe(DEFAULT_PANEL_TAB)
  })

  it('ignores trailing path or query segments', () => {
    expect(panelTabFromHash('#harness/extra')).toBe('harness')
    expect(panelTabFromHash('#settings?tab=sync')).toBe('settings')
  })

  it('trims surrounding whitespace', () => {
    expect(panelTabFromHash('# logs ')).toBe('logs')
  })
})

describe('panel tab metadata', () => {
  it('keeps every id unique and resolves each tab', () => {
    expect(new Set(PANEL_TAB_IDS).size).toBe(PANEL_TABS.length)
    for (const tab of PANEL_TABS) {
      expect(panelTabMeta(tab.id)).toBe(tab)
    }
  })

  it('keeps settings in the rail footer and the rest in the main group', () => {
    expect(PANEL_TABS.filter((tab) => !tab.primary).map((tab) => tab.id)).toEqual(['settings'])
  })

  it('keeps the grouped rail order stable', () => {
    expect(PANEL_TABS.filter((tab) => tab.primary).map((tab) => tab.id)).toEqual([
      'overview',
      'harness',
      'clients',
      'connections',
      'logs',
      'plugins',
      'store',
      'interfaces',
      'threads',
    ])
  })

  it('separates the rail after Clients and Logs', () => {
    const groups = PANEL_TABS.filter((tab) => tab.primary).map((tab) => tab.group)
    expect(groups).toEqual([
      'main',
      'main',
      'main',
      'network',
      'network',
      'workspace',
      'workspace',
      'workspace',
      'workspace',
    ])
  })

  it('presents the harness tab as Devices and keeps the interfaces workspace tab', () => {
    const devices = panelTabMeta('harness')
    expect(devices.label).toBe('Devices')
    expect(devices.title).toBe('Devices')
    expect(devices.kicker).toBe('Devices')
    expect(panelTabMeta('interfaces')).toMatchObject({
      label: 'Interfaces',
      title: 'Interfaces',
      group: 'workspace',
    })
  })

  it('gives every tab a label, title, and description', () => {
    for (const tab of PANEL_TABS) {
      expect(tab.label.length).toBeGreaterThan(0)
      expect(tab.title.length).toBeGreaterThan(0)
      expect(tab.description.length).toBeGreaterThan(0)
    }
  })
})
