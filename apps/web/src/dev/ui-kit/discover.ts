import type { ComponentType } from 'react'

export type KitDemoState = {
  label: string
  render: ComponentType
}

export type KitEntry = {
  id: string
  name: string
  path: string
  demoPath: string
  exports: string[]
  Demo: ComponentType | null
  states: readonly KitDemoState[]
}

type ModuleMap = Record<string, Record<string, unknown>>
type DemoComponent = ComponentType & { states?: unknown }
type DemoMap = Record<string, { default?: DemoComponent }>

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
const blockModules = import.meta.glob('../../../../../packages/ui/src/blocks/*.tsx', {
  eager: true,
}) as unknown as ModuleMap
const blockDemos = import.meta.glob('../../../../../packages/ui/src/blocks/*.demo.tsx', {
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

function isDemoState(value: unknown): value is { label: string; render: ComponentType } {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as { label?: unknown; render?: unknown }
  return (
    typeof candidate.label === 'string' &&
    candidate.label.length > 0 &&
    typeof candidate.render === 'function'
  )
}

export function parseDemoStates(demo: unknown): readonly KitDemoState[] {
  if (typeof demo !== 'function') return []
  const states = (demo as DemoComponent).states
  if (!Array.isArray(states)) return []
  return states.filter(isDemoState).map(({ label, render }) => ({ label, render }))
}

function toEntries(modules: ModuleMap, demos: DemoMap): KitEntry[] {
  return Object.entries(modules)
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
        states: parseDemoStates(demo),
      }
    })
}

export const UI_KIT_ENTRIES: KitEntry[] = [
  ...toEntries(componentModules, componentDemos),
  ...toEntries(patternModules, patternDemos),
  ...toEntries(blockModules, blockDemos),
].sort((left, right) => left.id.localeCompare(right.id))

export function displayPath(path: string): string {
  const marker = '/packages/ui/src/'
  const index = path.indexOf(marker)
  return index >= 0 ? `packages/ui/src/${path.slice(index + marker.length)}` : path
}
