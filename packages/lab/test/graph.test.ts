import { describe, expect, it } from 'vitest'
import { buildReviewLayout, classifyNode } from '../src/lib/graph'
import { buildPipelineTree } from '../src/lib/pipelines'
import { findCompiledNode } from '../src/lib/tree'
import type { CompiledNode, PackageEntryInfo, TargetInfo } from '../src/types'

function compiled(
  partial: Partial<CompiledNode> & Pick<CompiledNode, 'path' | 'kind' | 'name'>
): CompiledNode {
  return {
    title: partial.name,
    packageId: 'pkg',
    ...partial,
  }
}

const packages: PackageEntryInfo[] = [
  {
    id: 'pkg',
    name: 'Package',
    version: 1,
    dir: '/pkg',
    entry: { pipeline: 'feature' },
    defaults: { model: 'deepseek', provider: 'opencode' },
    pipelines: [
      { id: 'feature', name: 'Feature development' },
      { id: 'bug', name: 'Bug fix' },
    ],
    routers: [{ id: 'classifier' }],
    agents: [],
    scripts: [],
    wrappers: [],
  },
]

describe('review graph layout', () => {
  it('lays out a pipeline top-down with sequence, route, and input edges', () => {
    const first = compiled({
      path: 'feature/1-brief',
      kind: 'agent',
      name: 'brief',
      title: 'Brief',
      model: 'deepseek',
      provider: 'opencode',
      declared: ['model', 'provider'],
    })
    const second = compiled({
      path: 'feature/2-implement',
      kind: 'agent',
      name: 'implement',
      title: 'Implement',
      model: 'deepseek',
      provider: 'opencode',
      inputs: { brief: first.path },
      declared: ['model', 'provider'],
    })
    const target = compiled({
      path: 'feature/route-bug/1-bug',
      kind: 'pipeline',
      name: 'bug',
      title: 'Bug fix',
    })
    const router = compiled({
      path: 'feature/3-route',
      kind: 'router',
      name: 'route',
      title: 'Route',
      model: 'deepseek',
      provider: 'opencode',
      declared: ['model', 'provider'],
      routes: [{ when: 'bug', run: 'bug', target }],
    })
    const root = compiled({
      path: 'feature',
      kind: 'pipeline',
      name: 'feature',
      title: 'Feature development',
      model: 'deepseek',
      provider: 'opencode',
      declared: ['default_model', 'default_provider'],
      children: [first, second, router],
    })

    const layout = buildReviewLayout(root, packages)
    expect(layout.nodes).toHaveLength(5)
    expect(layout.nodeByPath.get(first.path)?.layer).toBe(1)
    expect(layout.nodeByPath.get(second.path)?.layer).toBe(2)
    expect(layout.nodeByPath.get(router.path)?.layer).toBe(3)
    expect(layout.nodeByPath.get(target.path)?.layer).toBe(4)

    const input = layout.edges.find((edge) => edge.kind === 'input')
    expect(input).toMatchObject({ from: first.path, to: second.path, label: 'brief' })
    expect(layout.edges.some((edge) => edge.kind === 'route' && edge.label === 'bug')).toBe(true)
    expect(layout.height).toBeGreaterThan(layout.width)
  })

  it('shows only the route and recovery branches a run executed', () => {
    const recovery = compiled({
      path: 'feature/1-run/on_failure/1-fix',
      kind: 'agent',
      name: 'fix',
      title: 'Fix',
      recoveryFor: 'feature/1-run',
    })
    const run = compiled({
      path: 'feature/1-run',
      kind: 'agent',
      name: 'run',
      title: 'Run',
      onFailure: { maxCycles: 1, retry: false, children: [recovery] },
    })
    const chosenChild = compiled({
      path: 'feature/route-bug/1-fix',
      kind: 'agent',
      name: 'fix',
      title: 'Fix bug',
    })
    const chosen = compiled({
      path: 'feature/route-bug',
      kind: 'pipeline',
      name: 'bug',
      title: 'Bug fix',
      children: [chosenChild],
    })
    const other = compiled({
      path: 'feature/route-research',
      kind: 'pipeline',
      name: 'research',
      title: 'Research',
    })
    const router = compiled({
      path: 'feature/2-route',
      kind: 'router',
      name: 'route',
      title: 'Route',
      routes: [
        { when: 'bug', run: 'bug', target: chosen },
        { when: 'research', run: 'research', target: other },
      ],
    })
    const root = compiled({
      path: 'feature',
      kind: 'pipeline',
      name: 'feature',
      title: 'Feature development',
      children: [run, router],
    })

    const full = buildReviewLayout(root)
    expect(full.nodes).toHaveLength(7)
    expect(full.edges.filter((edge) => edge.kind === 'route')).toHaveLength(2)
    expect(full.edges.filter((edge) => edge.kind === 'failure')).toHaveLength(1)

    const pending = buildReviewLayout(root, [], {
      executedPaths: new Set([root.path, run.path, router.path]),
    })
    expect(pending.nodes.map((node) => node.path).sort()).toEqual(
      [root.path, run.path, router.path].sort()
    )
    expect(pending.edges.filter((edge) => edge.kind === 'route')).toHaveLength(0)
    expect(pending.edges.filter((edge) => edge.kind === 'failure')).toHaveLength(0)

    const decided = buildReviewLayout(root, [], {
      executedPaths: new Set([root.path, run.path, router.path, chosenChild.path, recovery.path]),
    })
    expect(decided.nodeByPath.has(chosen.path)).toBe(true)
    expect(decided.nodeByPath.has(chosenChild.path)).toBe(true)
    expect(decided.nodeByPath.has(recovery.path)).toBe(true)
    expect(decided.nodeByPath.has(other.path)).toBe(false)
    expect(decided.edges.filter((edge) => edge.kind === 'route')).toMatchObject([
      { from: router.path, to: chosen.path, label: 'bug' },
    ])
    expect(decided.edges.filter((edge) => edge.kind === 'failure')).toHaveLength(1)
  })

  it('classifies wrappers and recovers model origins', () => {
    const wrapper = compiled({
      path: 'wrapper',
      kind: 'group',
      name: 'wrapper:worktree',
      title: 'Worktree',
    })
    expect(classifyNode(wrapper)).toBe('wrapper')
    expect(
      classifyNode(
        compiled({
          path: 'wrapper/work/body',
          kind: 'pipeline',
          name: 'wrapped',
          title: 'Wrapped pipeline',
          slot: true,
        })
      )
    ).toBe('slot')

    const child = compiled({
      path: 'feature/1-brief',
      kind: 'agent',
      name: 'brief',
      title: 'Brief',
      model: 'deepseek',
      provider: 'opencode',
      declared: [],
    })
    const root = compiled({
      path: 'feature',
      kind: 'pipeline',
      name: 'feature',
      title: 'Feature development',
      model: 'deepseek',
      provider: 'opencode',
      declared: ['default_model', 'default_provider'],
      children: [child],
    })
    const layout = buildReviewLayout(root, packages)
    expect(layout.nodeByPath.get(child.path)?.model.inherited).toBe(true)
    expect(layout.nodeByPath.get(child.path)?.model.origin).toBe('from Feature development')

    const missing = compiled({
      path: 'feature/2-implement',
      kind: 'agent',
      name: 'implement',
      title: 'Implement',
      declared: [],
    })
    const missingRoot = compiled({
      path: 'feature',
      kind: 'pipeline',
      name: 'feature',
      title: 'Feature development',
      children: [missing],
    })
    const missingLayout = buildReviewLayout(missingRoot, [])
    expect(missingLayout.nodeByPath.get(missing.path)?.model.missing).toBe('both')
    expect(missingLayout.nodeByPath.get(missing.path)?.model.required).toBe(true)
  })
})

describe('compiled tree lookup', () => {
  it('finds nodes in the recovery branch', () => {
    const recovery = compiled({
      path: 'feature/1-run/on_failure/1-fix',
      kind: 'agent',
      name: 'fix',
      recoveryFor: 'feature/1-run',
    })
    const leaf = compiled({
      path: 'feature/1-run',
      kind: 'agent',
      name: 'run',
      onFailure: { maxCycles: 1, retry: false, children: [recovery] },
    })
    const root = compiled({
      path: 'feature',
      kind: 'pipeline',
      name: 'feature',
      children: [leaf],
    })

    expect(findCompiledNode(root, recovery.path)).toBe(recovery)
    expect(findCompiledNode(root, 'feature/missing')).toBeUndefined()
  })
})

describe('pipeline tree', () => {
  it('groups namespaces, packages, entries, and pipelines', () => {
    const targets: TargetInfo[] = [
      {
        ref: '',
        label: 'Workspace entry',
        packageId: 'pkg',
        packageName: 'Package',
        kind: 'entry',
        entryKind: 'pipeline',
      },
      {
        ref: 'std:software',
        label: 'std:software entry',
        packageId: 'software',
        packageName: 'Software',
        kind: 'entry',
        namespace: 'std',
        alias: 'software',
        entryKind: 'router',
      },
      {
        ref: 'std:software/feature',
        label: 'Feature',
        packageId: 'software',
        packageName: 'Software',
        kind: 'pipeline',
        namespace: 'std',
        alias: 'software',
      },
      {
        ref: 'std:session/worktree',
        label: 'Worktree session',
        packageId: 'session',
        packageName: 'Session',
        kind: 'wrapper',
        wrapperId: 'worktree',
        namespace: 'std',
        alias: 'session',
      },
    ]
    const tree = buildPipelineTree(
      [
        {
          id: 'pkg',
          name: 'Package',
          version: 1,
          dir: '/pkg',
          entry: { router: 'classifier' },
          pipelines: [],
          routers: [],
          agents: [],
          scripts: [],
          wrappers: [],
        },
        {
          id: 'software',
          name: 'Software',
          version: 1,
          dir: '/software',
          namespace: 'std',
          alias: 'software',
          entry: { router: 'classifier' },
          pipelines: [{ id: 'feature', name: 'Feature development' }],
          routers: [],
          agents: [],
          scripts: [],
          wrappers: [],
        },
        {
          id: 'session',
          name: 'Session',
          version: 1,
          dir: '/session',
          namespace: 'std',
          alias: 'session',
          entry: {},
          pipelines: [],
          routers: [],
          agents: [],
          scripts: [],
          wrappers: [
            {
              id: 'worktree',
              name: 'Worktree session',
              before: 1,
              after: 2,
              cleanup: 1,
            },
          ],
        },
      ],
      targets
    )
    expect(tree.map((item) => item.id)).toEqual(['root', 'std'])
    expect(tree[0]?.packages[0]?.entry?.ref).toBe('')
    const software = tree[1]?.packages.find((pkg) => pkg.id === 'software')
    expect(software?.entry?.ref).toBe('std:software')
    expect(software?.pipelines[0]?.ref).toBe('std:software/feature')
    const session = tree[1]?.packages.find((pkg) => pkg.id === 'session')
    expect(session?.disabled).toBe(false)
    expect(session?.wrappers[0]?.ref).toBe('std:session/worktree')
  })
})
