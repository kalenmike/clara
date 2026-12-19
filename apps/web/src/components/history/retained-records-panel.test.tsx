import type { ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { ClaraThreadMessage } from '@clara/api-contract'
import { RetainedRecordsList } from '@/components/history/retained-records-panel'

function records(): ClaraThreadMessage[] {
  return [
    { id: 'm1', type: 'user', text: 'hello', time: { created: 1 } },
    {
      id: 'm2',
      type: 'assistant',
      time: { created: 2, completed: 2 },
      agent: 'build',
      model: { id: 'model', providerID: 'provider' },
      content: [{ type: 'text', text: 'old reply' }],
      finish: 'stop',
      superseded: true,
    },
    { id: 'm3', type: 'user', text: 'after', time: { created: 3 } },
  ]
}

function render(options: Partial<ComponentProps<typeof RetainedRecordsList>> = {}): string {
  return renderToStaticMarkup(
    <RetainedRecordsList
      records={records()}
      loading={false}
      refreshing={false}
      onRefresh={() => {}}
      {...options}
    />
  )
}

describe('RetainedRecordsList', () => {
  it('renders superseded records as read-only and clearly distinct from current records', () => {
    const html = render()

    expect(html).toContain('Read-only')
    expect(html).toContain('3 records')
    expect(html).toContain('1 superseded')
    expect(html).toContain('Superseded')
    expect(html).toContain('Current')
    expect(html).toContain('old reply')
    expect(html).toContain('Kept in the hub log; not part of the current transcript.')
    expect(html.match(/data-superseded="true"/g)).toHaveLength(1)
    expect(html.indexOf('old reply')).toBeLessThan(html.indexOf('after'))
  })

  it('does not present a pending capture as an ordinary empty record list', () => {
    const html = render({
      records: [],
      history: { source: 'log', status: 'pending' },
    })

    expect(html).toContain('Importing saved history')
    expect(html).not.toContain('No retained records yet')
  })

  it('offers load more when another retained page exists', () => {
    const html = render({ hasMore: true, onLoadMore: () => {} })

    expect(html).toContain('Load more records')
  })

  it('shows an error with retry when the first page fails', () => {
    const html = render({ records: [], error: 'The hub could not read the log.' })

    expect(html).toContain('Could not load retained records')
    expect(html).toContain('The hub could not read the log.')
    expect(html).toContain('Retry')
  })
})
