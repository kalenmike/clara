import type { ComponentType } from 'react'

export type KitEntry = {
  id: string
  name: string
  path: string
  demoPath: string
  exports: string[]
  Demo: ComponentType | null
}

export type KitGroup = {
  id: 'primitives' | 'patterns'
  label: string
  entries: KitEntry[]
}

type ModuleMap = Record<string, Record<string, unknown>>
type DemoMap = Record<string, { default?: ComponentType }>

const componentModules = import.meta.glob('../../../../../packages/ui/src/components/*.tsx', {
  eager: true,
}) as unknown as ModuleMap
const componentDemos = import.meta.glob('../../../../../packages/ui/src/components/*.demo.tsx', {
  eager: true,
}) as unknown as DemoMap
const patternModules = import.meta.glob('../../../../../packages/ui/src/patterns/*.tsx', {
  eager: true,
}) as unknown as ModuleMap
const patternDemos = import.meta.glob('../../../../../packages/ui/src/patterns/*.demo.tsx', {
  eager: true,
}) as unknown as DemoMap

function moduleId(path: string): string {
  return (path.split('/').pop() ?? path).replace(/\.tsx$/, '')
}

function titleFor(id: string): string {
  return id
    .split('-')
    .map((part) => (part ? `${part[0].toUpperCase()}${part.slice(1)}` : part))
    .join(' ')
}

function toGroup(id: KitGroup['id'], label: string, modules: ModuleMap, demos: DemoMap): KitGroup {
  const entries = Object.entries(modules)
    .filter(([path]) => !path.endsWith('.demo.tsx'))
    .map(([path, module]): KitEntry => {
      const entryId = moduleId(path)
      const demoPath = path.replace(/\.tsx$/, '.demo.tsx')
      const demo = demos[demoPath]?.default
      return {
        id: entryId,
        name: titleFor(entryId),
        path,
        demoPath,
        exports: Object.keys(module)
          .filter((name) => name !== 'default')
          .sort(),
        Demo: typeof demo === 'function' ? demo : null,
      }
    })
    .sort((left, right) => left.id.localeCompare(right.id))

  return { id, label, entries }
}

export const UI_KIT_GROUPS: KitGroup[] = [
  toGroup('primitives', 'Primitives', componentModules, componentDemos),
  toGroup('patterns', 'Patterns', patternModules, patternDemos),
]

export function displayPath(path: string): string {
  const marker = '/packages/ui/src/'
  const index = path.indexOf(marker)
  return index >= 0 ? `packages/ui/src/${path.slice(index + marker.length)}` : path
}
