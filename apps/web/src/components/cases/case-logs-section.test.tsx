import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { ClaraCaseLog } from '@clara/api-contract'
import { CaseLogsSection } from '@/components/cases/case-logs-section'

function log(overrides: Partial<ClaraCaseLog> = {}): ClaraCaseLog {
  return {
    id: 'log-1',
    caseID: 'case-1',
    body: 'Shortlisted two options.',
    category: 'Summary',
    createdBy: { kind: 'human', id: 'owner', name: 'Owner' },
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  }
}

function render({
  logs,
  readOnly = false,
  spaceID = 'space-1',
}: {
  logs: readonly ClaraCaseLog[]
  readOnly?: boolean
  spaceID?: string
}) {
  return renderToStaticMarkup(
    <MemoryRouter>
      <CaseLogsSection
        logs={logs}
        spaceID={spaceID}
        readOnly={readOnly}
        onAdd={() => undefined}
        onUpdate={() => undefined}
        onDelete={() => undefined}
      />
    </MemoryRouter>
  )
}

describe('CaseLogsSection', () => {
  const humanLog = log()
  const agentLog = log({
    id: 'log-2',
    category: 'Update',
    body: 'Agent summary.',
    createdBy: { kind: 'agent', id: 'agent-1', name: 'Build agent' },
    sourceThread: { harnessID: 'harness-1', threadID: 'thread-1', title: 'Research' },
  })

  it('lets humans manage human entries while agent entries stay read-only with a source link', () => {
    const html = render({ logs: [humanLog, agentLog] })

    expect(html).toContain('Add log')
    expect(html).toContain('Human · Owner')
    expect(html).toContain('Agent · Build agent')
    expect(html).toContain('Shortlisted two options.')
    expect(html).toContain('Edit')
    expect(html).toContain('Delete')
    expect(html).toContain('href="/s/space-1/t/thread-1"')
    expect(html).toContain('From Research')
  })

  it('omits source-thread links when the route cannot form one', () => {
    const html = render({ logs: [agentLog], spaceID: '' })

    expect(html).toContain('From Research')
    expect(html).not.toContain('href="/s/')
  })

  it('hides add, edit, and delete controls for an archived Case', () => {
    const html = render({ logs: [humanLog, agentLog], readOnly: true })

    expect(html).toContain('Archived Cases are read-only.')
    expect(html).toContain('Human · Owner')
    expect(html).toContain('Agent · Build agent')
    expect(html).not.toContain('Add log')
    expect(html).not.toContain('>Edit<')
    expect(html).not.toContain('>Delete<')
  })
})
