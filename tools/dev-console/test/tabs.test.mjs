import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { TAB_ORDER, resolveTab, stepTab } from '../public/tabs.js'

const html = readFileSync(fileURLToPath(new URL('../public/index.html', import.meta.url)), 'utf8')

describe('console tabs', () => {
  it('resolves known hashes and falls back to the overview', () => {
    expect(resolveTab('')).toBe('overview')
    expect(resolveTab('#services')).toBe('services')
    expect(resolveTab('#storage')).toBe('storage')
    expect(resolveTab('#releases')).toBe('releases')
    expect(resolveTab('#actions')).toBe('actions')
    expect(resolveTab('#main')).toBe('overview')
    expect(resolveTab('#unknown')).toBe('overview')
  })

  it('moves with arrow keys, Home, and End with wrapping', () => {
    expect(stepTab('overview', 'ArrowRight')).toBe('services')
    expect(stepTab('services', 'ArrowRight')).toBe('storage')
    expect(stepTab('storage', 'ArrowRight')).toBe('releases')
    expect(stepTab('actions', 'ArrowRight')).toBe('overview')
    expect(stepTab('overview', 'ArrowLeft')).toBe('actions')
    expect(stepTab('services', 'Home')).toBe('overview')
    expect(stepTab('services', 'End')).toBe('actions')
    expect(stepTab('services', 'Enter')).toBeNull()
  })

  it('wires every tab to its panel and keeps the job dock outside the tabs', () => {
    const tabPositions = TAB_ORDER.map((name) => html.indexOf(`id="tab-${name}"`))
    expect(tabPositions.every((position) => position > 0)).toBe(true)
    expect([...tabPositions].sort((a, b) => a - b)).toEqual(tabPositions)

    for (const name of TAB_ORDER) {
      expect(html).toContain(`aria-controls="panel-${name}"`)
      expect(html).toContain(`id="panel-${name}"`)
      expect(html).toContain(`aria-labelledby="tab-${name}"`)
    }

    const mainEnd = html.indexOf('</main>')
    const activity = html.indexOf('id="activity"')
    expect(mainEnd).toBeGreaterThan(0)
    expect(activity).toBeGreaterThan(mainEnd)

    const section = (id, nextMarker) => {
      const start = html.indexOf(`id="${id}"`)
      const end = html.indexOf(nextMarker, start)
      expect(start).toBeGreaterThan(0)
      return html.slice(start, end)
    }
    const overview = section('panel-overview', 'id="panel-services"')
    expect(overview).toContain('id="overview"')
    expect(overview).toContain('id="versions"')
    const services = section('panel-services', 'id="panel-storage"')
    expect(services).toContain('id="services"')
    const storage = section('panel-storage', 'id="panel-releases"')
    expect(storage).toContain('id="storage"')
    const releases = section('panel-releases', 'id="panel-actions"')
    expect(releases).toContain('id="releases"')
    expect(releases).toContain('id="production-actions"')
    const actions = section('panel-actions', '</main>')
    expect(actions).toContain('id="actions"')
  })
})
