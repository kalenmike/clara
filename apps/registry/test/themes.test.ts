import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadThemes } from '../src/themes.ts'
import { THEMES_DIR } from './helpers.ts'

describe('theme loading', () => {
  it('loads and validates the official themes', () => {
    const themes = loadThemes(THEMES_DIR)
    expect(themes).toHaveLength(7)
    expect(themes.map((theme) => theme.id)).toEqual(
      expect.arrayContaining([
        'aurora',
        'catppuccin',
        'gruvbox',
        'nord',
        'rose-pine',
        'solarized',
        'tokyo-night',
      ])
    )
    const aurora = themes.find((theme) => theme.id === 'aurora')!
    expect(aurora.version).toBe('1.0.0')
    expect(aurora.name).toBe('Aurora')
  })

  it('returns no themes for a missing directory', () => {
    expect(loadThemes('/definitely/not/a/theme/directory')).toEqual([])
  })

  it('rejects an invalid token', () => {
    const dir = mkdtempSync(join(tmpdir(), 'clara-theme-'))
    try {
      writeFileSync(
        join(dir, 'bad.json'),
        JSON.stringify({
          schemaVersion: 1,
          name: 'Bad',
          light: {
            background: 'red',
            foreground: '#000',
            primary: '#000',
            'primary-foreground': '#fff',
          },
          dark: {
            background: '#000',
            foreground: '#fff',
            primary: '#fff',
            'primary-foreground': '#000',
          },
        })
      )
      expect(() => loadThemes(dir)).toThrow(/not supported|hex colour|colour function/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('rejects an invalid file name', () => {
    const dir = mkdtempSync(join(tmpdir(), 'clara-theme-'))
    try {
      writeFileSync(
        join(dir, 'Bad Name.json'),
        JSON.stringify({
          schemaVersion: 1,
          name: 'Bad',
          light: {
            background: '#fff',
            foreground: '#000',
            primary: '#000',
            'primary-foreground': '#fff',
          },
          dark: {
            background: '#000',
            foreground: '#fff',
            primary: '#fff',
            'primary-foreground': '#000',
          },
        })
      )
      expect(() => loadThemes(dir)).toThrow(/lowercase id/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
