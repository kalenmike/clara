import { describe, expect, it } from 'vitest'

const componentFiles = Object.keys(
  import.meta.glob('../../../../../packages/ui/src/components/*.tsx')
)
const patternFiles = Object.keys(import.meta.glob('../../../../../packages/ui/src/patterns/*.tsx'))
const blockFiles = Object.keys(import.meta.glob('../../../../../packages/ui/src/blocks/*.tsx'))

function fileNames(paths: string[]): string[] {
  return paths.map((path) => path.split('/').pop() ?? path)
}

describe.each([
  ['components', fileNames(componentFiles)],
  ['patterns', fileNames(patternFiles)],
  ['blocks', fileNames(blockFiles)],
])('UI kit %s demos', (_directory, files) => {
  const modules = files.filter((file) => !file.endsWith('.demo.tsx'))
  const demos = new Set(files.filter((file) => file.endsWith('.demo.tsx')))

  it('has a demo for every module', () => {
    const missing = modules
      .map((file) => file.replace(/\.tsx$/, '.demo.tsx'))
      .filter((demo) => !demos.has(demo))
    expect(missing).toEqual([])
  })

  it('has no orphan demos', () => {
    const moduleNames = new Set(modules.map((file) => file.replace(/\.tsx$/, '')))
    const orphans = [...demos]
      .map((file) => file.replace(/\.demo\.tsx$/, ''))
      .filter((name) => !moduleNames.has(name))
    expect(orphans).toEqual([])
  })
})
