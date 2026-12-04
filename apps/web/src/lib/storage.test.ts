import { describe, expect, it } from 'vitest'
import {
  clampComposerHeight,
  composerHeightMax,
  composerHeightMin,
  COMPOSER_HEIGHT_MAX,
  COMPOSER_HEIGHT_MIN,
  COMPOSER_HEIGHT_MIN_COMPACT,
  nextComposerHeightOnToggle,
  normalizeActiveProjectIDs,
} from './storage'

const DESKTOP_WIDTH = 1200
const COMPACT_WIDTH = 500

describe('active project normalization', () => {
  it('drops empty and repeated IDs', () => {
    expect(normalizeActiveProjectIDs(['a', '', 'a', 'b', 3, null])).toEqual(['a', 'b'])
  })

  it('keeps at most five projects', () => {
    expect(normalizeActiveProjectIDs(['a', 'b', 'c', 'd', 'e', 'f'])).toEqual([
      'a',
      'b',
      'c',
      'd',
      'e',
    ])
  })

  it('treats a missing or malformed value as empty', () => {
    expect(normalizeActiveProjectIDs(undefined)).toEqual([])
    expect(normalizeActiveProjectIDs('a')).toEqual([])
    expect(normalizeActiveProjectIDs({ id: 'a' })).toEqual([])
  })
})

describe('composer height clamping', () => {
  it('starts at the three-line minimum', () => {
    expect(composerHeightMin(DESKTOP_WIDTH)).toBe(COMPOSER_HEIGHT_MIN)
  })

  it('keeps a height between the minimum and the viewport cap', () => {
    expect(clampComposerHeight(COMPOSER_HEIGHT_MIN, 900, DESKTOP_WIDTH)).toBe(COMPOSER_HEIGHT_MIN)
  })

  it('clamps below the minimum', () => {
    expect(clampComposerHeight(20, 900, DESKTOP_WIDTH)).toBe(COMPOSER_HEIGHT_MIN)
  })

  it('uses the taller compact minimum below the desktop breakpoint', () => {
    expect(composerHeightMin(COMPACT_WIDTH)).toBe(COMPOSER_HEIGHT_MIN_COMPACT)
    expect(clampComposerHeight(20, 900, COMPACT_WIDTH)).toBe(COMPOSER_HEIGHT_MIN_COMPACT)
  })

  it('caps at the hard maximum on a tall viewport', () => {
    expect(composerHeightMax(2000, DESKTOP_WIDTH)).toBe(COMPOSER_HEIGHT_MAX)
    expect(clampComposerHeight(1000, 2000, DESKTOP_WIDTH)).toBe(COMPOSER_HEIGHT_MAX)
  })

  it('leaves thread room on a short viewport', () => {
    expect(composerHeightMax(500, DESKTOP_WIDTH)).toBe(300)
    expect(clampComposerHeight(500, 500, DESKTOP_WIDTH)).toBe(300)
  })

  it('never goes below the minimum on a tiny viewport', () => {
    expect(composerHeightMax(280, DESKTOP_WIDTH)).toBe(COMPOSER_HEIGHT_MIN)
    expect(clampComposerHeight(COMPOSER_HEIGHT_MIN, 280, DESKTOP_WIDTH)).toBe(COMPOSER_HEIGHT_MIN)
    expect(composerHeightMax(280, COMPACT_WIDTH)).toBe(COMPOSER_HEIGHT_MIN_COMPACT)
    expect(clampComposerHeight(COMPOSER_HEIGHT_MIN, 280, COMPACT_WIDTH)).toBe(
      COMPOSER_HEIGHT_MIN_COMPACT
    )
  })

  it('rounds fractional heights', () => {
    expect(clampComposerHeight(320.6, 900, DESKTOP_WIDTH)).toBe(321)
  })
})

describe('composer height double-click toggle', () => {
  it('collapses a taller dock to the minimum', () => {
    expect(nextComposerHeightOnToggle(320, COMPOSER_HEIGHT_MIN, 400)).toBe(COMPOSER_HEIGHT_MIN)
  })

  it('restores the last custom height from the minimum', () => {
    expect(nextComposerHeightOnToggle(COMPOSER_HEIGHT_MIN, COMPOSER_HEIGHT_MIN, 400)).toBe(400)
  })

  it('stays at the minimum when there is no custom height', () => {
    expect(nextComposerHeightOnToggle(COMPOSER_HEIGHT_MIN, COMPOSER_HEIGHT_MIN, null)).toBeNull()
  })

  it('ignores a custom height at or below the minimum', () => {
    expect(
      nextComposerHeightOnToggle(COMPOSER_HEIGHT_MIN, COMPOSER_HEIGHT_MIN, COMPOSER_HEIGHT_MIN)
    ).toBeNull()
  })
})
