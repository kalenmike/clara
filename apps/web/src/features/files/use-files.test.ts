import { describe, expect, it } from 'vitest'
import { relativeFilePath } from './use-files.ts'

describe('relativeFilePath', () => {
  it('keeps a path that is already relative', () => {
    expect(relativeFilePath('/repo', 'src/app.ts')).toBe('src/app.ts')
  })

  it('strips an absolute workspace prefix', () => {
    expect(relativeFilePath('/repo', '/repo/src/app.ts')).toBe('src/app.ts')
  })

  it('normalizes Windows separators', () => {
    expect(relativeFilePath('C:\\repo', 'C:\\repo\\src\\app.ts')).toBe('src/app.ts')
  })
})
