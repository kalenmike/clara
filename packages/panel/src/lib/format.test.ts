import { describe, expect, it } from 'vitest'
import { formatBytes, formatMegabytes, formatPercent } from './format.ts'

describe('formatBytes', () => {
  it('floors byte-scale values to whole bytes', () => {
    expect(formatBytes(317.284631)).toBe('317 B')
    expect(formatBytes(0.9)).toBe('0 B')
    expect(formatBytes(1_023.99)).toBe('1023 B')
  })

  it('keeps whole byte values unchanged', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(512)).toBe('512 B')
  })

  it('scales up at the kilobyte boundary', () => {
    expect(formatBytes(1_024)).toBe('1.0 KB')
    expect(formatBytes(10_240)).toBe('10 KB')
  })

  it('reports missing or invalid values as a dash', () => {
    expect(formatBytes(undefined)).toBe('—')
    expect(formatBytes(-1)).toBe('—')
    expect(formatBytes(Number.NaN)).toBe('—')
  })
})

describe('formatMegabytes', () => {
  it('always reports network transfer in megabytes', () => {
    expect(formatMegabytes(0)).toBe('0.0 MB')
    expect(formatMegabytes(1_048_576)).toBe('1.0 MB')
    expect(formatMegabytes(10.5 * 1_048_576)).toBe('10.5 MB')
  })

  it('drops decimals for large totals', () => {
    expect(formatMegabytes(150 * 1_048_576)).toBe('150 MB')
  })

  it('reports missing or invalid values as a dash', () => {
    expect(formatMegabytes(undefined)).toBe('—')
    expect(formatMegabytes(-1)).toBe('—')
    expect(formatMegabytes(Number.NaN)).toBe('—')
  })
})

describe('formatPercent', () => {
  it('formats whole and fractional percentages', () => {
    expect(formatPercent(0)).toBe('0%')
    expect(formatPercent(25.4)).toBe('25%')
    expect(formatPercent(25.4, 1)).toBe('25.4%')
    expect(formatPercent(100)).toBe('100%')
  })

  it('reports missing or invalid values as a dash', () => {
    expect(formatPercent(undefined)).toBe('—')
    expect(formatPercent(-1)).toBe('—')
    expect(formatPercent(Number.NaN)).toBe('—')
  })
})
