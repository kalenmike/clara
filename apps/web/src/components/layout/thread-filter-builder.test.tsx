import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  ClaraCaseSummary,
  ClaraProject,
  ClaraProjectLocation,
  ClaraSpaceDevice,
} from '@clara/api-contract'
import { ThreadFilterButton } from '@/components/layout/thread-filter-button'
import { ThreadFilterBuilder } from '@/components/layout/thread-filter-builder'
import { ThreadFilterDialog } from '@/components/layout/thread-filter-dialog'
import {
  createThreadFilterCondition,
  createThreadFilterGroup,
  type ThreadFilter,
  type ThreadFilterCondition,
  type ThreadFilterConditionOperator,
  type ThreadFilterField,
  type ThreadFilterGroup,
  type ThreadFilterMatch,
} from '@/features/threads/thread-filter'

const caseQueries = vi.hoisted(() => ({
  open: { data: undefined, isLoading: false, isError: false } as {
    data?: { data: ClaraCaseSummary[] }
    isLoading: boolean
    isError: boolean
  },
  closed: { data: undefined, isLoading: false, isError: false } as {
    data?: { data: ClaraCaseSummary[] }
    isLoading: boolean
    isError: boolean
  },
  calls: [] as Array<{ spaceID: string | null; view: string; enabled: boolean }>,
}))

vi.mock('@/features/cases/use-cases', () => ({
  useCases: (spaceID: string | null, view: 'open' | 'closed', enabled: boolean) => {
    caseQueries.calls.push({ spaceID, view, enabled })
    return view === 'open' ? caseQueries.open : caseQueries.closed
  },
}))

vi.mock('@clara/ui/components/dialog', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>
  return {
    Dialog: Box,
    DialogContent: Box,
    DialogDescription: Box,
    DialogFooter: Box,
    DialogHeader: Box,
    DialogTitle: Box,
  }
})

const project: ClaraProject = {
  id: 'project-1',
  spaceID: 'space-1',
  canonical: '/work/app',
  name: 'App',
  time: { created: 1, updated: 1 },
  locations: [],
}

const location: ClaraProjectLocation = {
  id: 'location-1',
  projectID: 'project-1',
  harnessID: 'harness-1',
  harnessKind: 'opencode',
  harnessLabel: 'OpenCode',
  hostID: 'host-1',
  online: true,
  directory: '/work/app',
  harnessProjectIDs: [],
  linked: true,
}

const device: ClaraSpaceDevice = {
  hostID: 'host-1',
  name: 'Laptop',
  type: 'local',
  online: true,
  harnesses: [{ harnessID: 'harness-1', kind: 'opencode', label: 'OpenCode', online: true }],
}

function makeCase(input: { id: string; name: string; closedAt?: number }): ClaraCaseSummary {
  return {
    id: input.id,
    spaceID: 'space-1',
    name: input.name,
    description: '',
    createdBy: { kind: 'human', id: 'owner', name: 'Owner' },
    createdAt: 1,
    updatedAt: 1,
    ...(input.closedAt === undefined ? {} : { closedAt: input.closedAt }),
    explicitThreadCount: 0,
    threadCount: 0,
    logCount: 0,
  }
}

const openCase = makeCase({ id: 'case-open', name: 'Open bug' })
const closedCase = makeCase({ id: 'case-closed', name: 'Closed bug', closedAt: 2 })

function condition(
  field: ThreadFilterField,
  operator: ThreadFilterConditionOperator,
  values: string[] = []
): ThreadFilterCondition {
  return createThreadFilterCondition({ field, operator, values })
}

function group(match: ThreadFilterMatch, children: ThreadFilterCondition[]): ThreadFilterGroup {
  return createThreadFilterGroup({ match, children })
}

function makeFilter(match: ThreadFilterMatch, groups: ThreadFilterGroup[]): ThreadFilter {
  return createThreadFilterGroup({ match, children: groups })
}

function renderBuilder(
  filter: ThreadFilter,
  overrides: { groupByProject?: boolean; cases?: ClaraCaseSummary[] } = {}
) {
  return renderToStaticMarkup(
    <ThreadFilterBuilder
      filter={filter}
      onChange={() => undefined}
      projects={[project]}
      locations={[location]}
      devices={[device]}
      cases={overrides.cases ?? [openCase, closedCase]}
      groupByProject={overrides.groupByProject ?? false}
      onGroupByProjectChange={() => undefined}
    />
  )
}

beforeEach(() => {
  caseQueries.open = { data: undefined, isLoading: false, isError: false }
  caseQueries.closed = { data: undefined, isLoading: false, isError: false }
  caseQueries.calls = []
})

describe('ThreadFilterButton', () => {
  it('renders the ghost icon button with a dot only when active', () => {
    const inactive = renderToStaticMarkup(<ThreadFilterButton active={false} onClick={() => {}} />)
    expect(inactive).toContain('aria-label="Filter threads"')
    expect(inactive).toContain('title="Filter threads"')
    expect(inactive).not.toContain('rounded-full bg-primary')

    const active = renderToStaticMarkup(<ThreadFilterButton active onClick={() => {}} />)
    expect(active).toContain('rounded-full bg-primary')
  })

  it('forwards disabled state', () => {
    const disabled = renderToStaticMarkup(
      <ThreadFilterButton active={false} disabled onClick={() => {}} />
    )
    expect(disabled).toMatch(/<button[^>]*disabled=""/)
  })
})

describe('ThreadFilterBuilder', () => {
  it('hides the root relationship selector with one group and shows it with two', () => {
    const one = renderBuilder(
      makeFilter('all', [group('all', [condition('project', 'in', ['project-1'])])])
    )
    expect(one).toContain('Group 1')
    expect(one).not.toContain('Show threads that match')
    expect(one).not.toContain('aria-label="Match groups"')

    const two = renderBuilder(
      makeFilter('any', [
        group('all', [condition('project', 'in', ['project-1'])]),
        group('any', [condition('harness', 'in', ['opencode'])]),
      ])
    )
    expect(two).toContain('Show threads that match')
    expect(two).toContain('of these groups')
    expect(two).toContain('aria-label="Match groups"')
    expect(two).toContain('Group 1')
    expect(two).toContain('Group 2')
  })

  it('lets each group choose its own AND/OR match', () => {
    const html = renderBuilder(
      makeFilter('all', [
        group('all', [condition('project', 'in', ['project-1'])]),
        group('any', [condition('harness', 'in', ['opencode'])]),
      ])
    )
    expect(html).toContain('aria-label="Match conditions in group 1"')
    expect(html).toContain('aria-label="Match conditions in group 2"')
    expect(html).toContain('Conditions in this group combine with AND')
    expect(html).toContain('Conditions in this group combine with OR')
    expect(html).toContain('>Match all<')
    expect(html).toContain('>Match any<')
  })

  it('shows readable field and operator labels', () => {
    const html = renderBuilder(
      makeFilter('all', [
        group('all', [
          condition('project', 'in'),
          condition('harness', 'not-in', ['opencode']),
          condition('device', 'in', ['local:Laptop']),
          condition('case', 'in', ['case-1']),
          condition('case', 'not-in', ['case-2']),
          condition('case', 'has'),
          condition('case', 'none'),
        ]),
      ])
    )
    expect(html).toContain('>Project<')
    expect(html).toContain('>Harness<')
    expect(html).toContain('>Device<')
    expect(html).toContain('>Case<')
    expect(html).toContain('is one of')
    expect(html).toContain('is not one of')
    expect(html).toContain('is any of')
    expect(html).toContain('is none of')
    expect(html).toContain('has a Case')
    expect(html).toContain('has no Case')
    expect(html).toContain('Select values')
    expect(html).toContain('1 selected')
  })

  it('shows the value picker for membership operators and hides it for Case has/none', () => {
    const hasHtml = renderBuilder(makeFilter('all', [group('all', [condition('case', 'has')])]))
    expect(hasHtml).toContain('has a Case')
    expect(hasHtml).not.toContain('Select values')
    expect(hasHtml).not.toContain('Values for condition 1 in group 1')

    const noneHtml = renderBuilder(makeFilter('all', [group('all', [condition('case', 'none')])]))
    expect(noneHtml).toContain('has no Case')
    expect(noneHtml).not.toContain('Select values')

    const inHtml = renderBuilder(
      makeFilter('all', [group('all', [condition('case', 'in', ['case-open'])])])
    )
    expect(inHtml).toContain('Values for condition 1 in group 1')
    expect(inHtml).toContain('1 selected')
  })

  it('renders Add condition per group and Add group, plus the grouped display switch', () => {
    const html = renderBuilder(
      makeFilter('all', [
        group('all', [condition('project', 'in', ['project-1'])]),
        group('any', [condition('harness', 'in', ['opencode'])]),
      ]),
      { groupByProject: true }
    )
    expect(html.match(/Add condition/g)).toHaveLength(2)
    expect(html).toContain('Add group')
    expect(html).toContain('Group by project')
    expect(html).toContain('aria-checked="true"')
  })

  it('shows an empty state when all groups are removed', () => {
    const html = renderBuilder(makeFilter('all', []))
    expect(html).toContain('No groups yet')
    expect(html).toContain('Add group')
    expect(html).not.toContain('Show threads that match')
  })
})

function renderDialog(
  overrides: {
    filter?: ThreadFilter | null
    groupByProject?: boolean
    open?: boolean
    spaceID?: string | null
  } = {}
) {
  return renderToStaticMarkup(
    <ThreadFilterDialog
      open={overrides.open ?? true}
      onOpenChange={() => undefined}
      spaceID={overrides.spaceID === undefined ? 'space-1' : overrides.spaceID}
      filter={overrides.filter === undefined ? null : overrides.filter}
      groupByProject={overrides.groupByProject ?? false}
      projects={[project]}
      locations={[location]}
      devices={[device]}
      onApply={() => undefined}
      onGroupByProjectChange={() => undefined}
    />
  )
}

function applyButtonHtml(html: string): string {
  const match = /<button[^>]*>Apply filter<\/button>/.exec(html)
  expect(match).not.toBeNull()
  return match?.[0] ?? ''
}

function applyIsDisabled(html: string): boolean {
  return /\sdisabled(?:=""|(?=\s|>))/.test(applyButtonHtml(html))
}

describe('ThreadFilterDialog', () => {
  it('fetches open and closed Cases while open, and shows both views in the builder', () => {
    caseQueries.open = { data: { data: [openCase] }, isLoading: false, isError: false }
    caseQueries.closed = { data: { data: [closedCase] }, isLoading: false, isError: false }
    const html = renderDialog()
    expect(caseQueries.calls).toEqual([
      { spaceID: 'space-1', view: 'open', enabled: true },
      { spaceID: 'space-1', view: 'closed', enabled: true },
    ])
    expect(html).toContain('Thread filter')
    expect(html).toContain('Combine groups and conditions')
    expect(html).toContain('Clear filter')
    expect(html).toContain('Cancel')
  })

  it('does not fetch Cases while closed', () => {
    renderDialog({ open: false })
    expect(caseQueries.calls).toEqual([
      { spaceID: 'space-1', view: 'open', enabled: false },
      { spaceID: 'space-1', view: 'closed', enabled: false },
    ])
  })

  it('shows loading and error status for Cases without hiding the builder', () => {
    caseQueries.open = { isLoading: true, isError: false }
    caseQueries.closed = { isLoading: true, isError: false }
    const loading = renderDialog()
    expect(loading).toContain('Loading Cases')
    expect(loading).toContain('Add condition')
    expect(loading).toContain('Project')

    caseQueries.open = { isLoading: false, isError: true }
    caseQueries.closed = { data: { data: [] }, isLoading: false, isError: false }
    const failed = renderDialog()
    expect(failed).toContain('Could not load Cases')
    expect(failed).toContain('Add condition')
    expect(failed).toContain('Group by project')
  })

  it('starts a blank draft with one condition and disables Apply until values are chosen', () => {
    const html = renderDialog({ filter: null })
    expect(html).toContain('Group 1')
    expect(html).toContain('Select values')
    expect(html).toContain('Choose at least one value')
    expect(applyIsDisabled(html)).toBe(true)
  })

  it('disables Apply when a membership condition has no values', () => {
    const html = renderDialog({
      filter: makeFilter('all', [group('all', [condition('project', 'in')])]),
    })
    expect(applyIsDisabled(html)).toBe(true)
    expect(html).toContain('Choose at least one value')
  })

  it('disables Apply when a group is empty', () => {
    const html = renderDialog({
      filter: makeFilter('all', [group('all', []), group('any', [condition('case', 'has')])]),
    })
    expect(applyIsDisabled(html)).toBe(true)
    expect(html).toContain('Add a condition to every group')
  })

  it('enables Apply for a valid draft and initializes the display switch from props', () => {
    const html = renderDialog({
      filter: makeFilter('all', [group('all', [condition('project', 'in', ['project-1'])])]),
      groupByProject: true,
    })
    expect(applyIsDisabled(html)).toBe(false)
    expect(html).toContain('aria-checked="true"')
  })

  it('enables Apply for a has Case condition without values', () => {
    const html = renderDialog({
      filter: makeFilter('any', [
        group('any', [condition('case', 'has')]),
        group('all', [condition('device', 'not-in', ['local:Laptop'])]),
      ]),
    })
    expect(applyIsDisabled(html)).toBe(false)
    expect(html).toContain('Show threads that match')
  })
})
