import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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

  it('gives Catppuccin a distinct colour for each Markdown heading', () => {
    const theme = JSON.parse(readFileSync(join(THEMES_DIR, 'catppuccin.json'), 'utf8')) as {
      version: string
      light: Record<string, string>
      dark: Record<string, string>
    }

    expect(theme.version).toBe('1.1.1')
    expect(theme.dark.border).toBe('#45475a')
    for (const variant of ['light', 'dark'] as const) {
      const headings = Array.from(
        { length: 6 },
        (_, index) => theme[variant][`markdown-heading-${index + 1}`]
      )
      expect(headings.every(Boolean)).toBe(true)
      expect(new Set(headings).size).toBe(6)
      expect(theme[variant]['markdown-heading']).toBe(headings[0])
    }
  })

  it('gives every official theme a visible border on its popover surfaces', () => {
    for (const file of readdirSync(THEMES_DIR).filter((name) => name.endsWith('.json'))) {
      const theme = JSON.parse(readFileSync(join(THEMES_DIR, file), 'utf8')) as {
        light: Record<string, string>
        dark: Record<string, string>
      }
      for (const variant of ['light', 'dark'] as const) {
        expect(theme[variant].border, `${file} ${variant}`).not.toBe(theme[variant].popover)
      }
    }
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
