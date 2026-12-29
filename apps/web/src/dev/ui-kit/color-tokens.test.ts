import { MARKDOWN_THEME_TOKEN_NAMES, THEME_TOKEN_NAMES } from '@clara/theme'
import { describe, expect, it } from 'vitest'
import { COLOR_TOKEN_GROUPS, MARKDOWN_COLOR_TOKENS } from './color-tokens'

describe('UI kit color token groups', () => {
  it('groups every core theme color token exactly once', () => {
    const grouped = COLOR_TOKEN_GROUPS.flatMap((group) => [...group.tokens])
    expect(grouped).toHaveLength(THEME_TOKEN_NAMES.length)
    expect(new Set(grouped).size).toBe(grouped.length)
    expect([...grouped].sort()).toEqual([...THEME_TOKEN_NAMES].sort())
  })

  it('keeps the optional markdown tokens in the palette view', () => {
    expect(MARKDOWN_COLOR_TOKENS).toEqual(MARKDOWN_THEME_TOKEN_NAMES)
  })
})
