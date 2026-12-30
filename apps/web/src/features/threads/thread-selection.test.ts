import { describe, expect, it } from 'vitest'
import type { SelectionState } from './thread-selection'

const ordered = ['attention-2', 'attention-1', 'working-1', 'drafts-1', 'snoozed-1', 'archived-1']

function selection(ids: string[], anchorID: string | null): SelectionState {
  return { anchorID, selectedIDs: new Set(ids) }
}

async function selectionModule() {
  return import('./thread-selection')
}

describe('selectRange', () => {
  it('selects the inclusive forward range in rendered order', async () => {
    const { selectRange } = await selectionModule()

    const result = selectRange(ordered, 'attention-1', 'snoozed-1')

    expect(result.anchorID).toBe('attention-1')
    expect(result.selectedIDs).toEqual(
      new Set(['attention-1', 'working-1', 'drafts-1', 'snoozed-1'])
    )
  })

  it('selects the same inclusive range in reverse', async () => {
    const { selectRange } = await selectionModule()

    const result = selectRange(ordered, 'snoozed-1', 'attention-1')

    expect(result.anchorID).toBe('snoozed-1')
    expect(result.selectedIDs).toEqual(
      new Set(['attention-1', 'working-1', 'drafts-1', 'snoozed-1'])
    )
  })

  it('selects only the anchor when the target is the anchor', async () => {
    const { selectRange } = await selectionModule()

    const result = selectRange(ordered, 'working-1', 'working-1')

    expect(result.anchorID).toBe('working-1')
    expect(result.selectedIDs).toEqual(new Set(['working-1']))
  })

  it('starts a new anchor at the target when no anchor exists', async () => {
    const { selectRange } = await selectionModule()

    const result = selectRange(ordered, null, 'drafts-1')

    expect(result.anchorID).toBe('drafts-1')
    expect(result.selectedIDs).toEqual(new Set(['drafts-1']))
  })

  it('starts a new anchor at the target when the anchor is no longer rendered', async () => {
    const { selectRange } = await selectionModule()

    const result = selectRange(ordered, 'missing-anchor', 'archived-1')

    expect(result.anchorID).toBe('archived-1')
    expect(result.selectedIDs).toEqual(new Set(['archived-1']))
  })

  it('selects only the target when the target is not rendered', async () => {
    const { selectRange } = await selectionModule()

    const result = selectRange(ordered, 'attention-2', 'missing-target')

    expect(result.anchorID).toBe('missing-target')
    expect(result.selectedIDs).toEqual(new Set(['missing-target']))
  })

  it('follows caller-provided section order across mailbox sections', async () => {
    const { selectRange } = await selectionModule()

    const result = selectRange(ordered, 'working-1', 'archived-1')

    expect(result.anchorID).toBe('working-1')
    expect(result.selectedIDs).toEqual(
      new Set(['working-1', 'drafts-1', 'snoozed-1', 'archived-1'])
    )
  })
})

describe('pruneSelection', () => {
  it('returns the same reference when every selected ID and the anchor remain available', async () => {
    const { pruneSelection } = await selectionModule()
    const current = selection(['attention-1', 'working-1'], 'working-1')

    expect(pruneSelection(current, new Set(['attention-1', 'working-1', 'attention-3']))).toBe(
      current
    )
  })

  it('drops selected IDs that are no longer available and keeps an available anchor', async () => {
    const { pruneSelection } = await selectionModule()
    const current = selection(['attention-1', 'working-1', 'attention-3'], 'working-1')

    const result = pruneSelection(current, new Set(['working-1', 'attention-3']))

    expect(result.anchorID).toBe('working-1')
    expect(result.selectedIDs).toEqual(new Set(['working-1', 'attention-3']))
  })

  it('drops the anchor when its row disappears while other selected rows survive', async () => {
    const { pruneSelection } = await selectionModule()
    const current = selection(['attention-1', 'working-1'], 'attention-1')

    const result = pruneSelection(current, new Set(['working-1']))

    expect(result.anchorID).toBeNull()
    expect(result.selectedIDs).toEqual(new Set(['working-1']))
  })

  it('returns an empty selection when nothing remains', async () => {
    const { pruneSelection } = await selectionModule()
    const current = selection(['attention-1', 'working-1'], 'attention-1')

    const result = pruneSelection(current, new Set())

    expect(result.anchorID).toBeNull()
    expect(result.selectedIDs.size).toBe(0)
  })
})

describe('mergeSelectionAfterDelete', () => {
  it('removes successful rows and clears their anchor', async () => {
    const { mergeSelectionAfterDelete } = await selectionModule()
    const current = selection(['attention-1', 'working-1'], 'attention-1')

    const result = mergeSelectionAfterDelete(
      current,
      new Set(['attention-1', 'working-1']),
      new Set(),
      null
    )

    expect(result.anchorID).toBeNull()
    expect(result.selectedIDs.size).toBe(0)
  })

  it('keeps failed rows selected and anchors the first failure', async () => {
    const { mergeSelectionAfterDelete } = await selectionModule()
    const current = selection(['attention-1', 'working-1'], 'attention-1')

    const result = mergeSelectionAfterDelete(
      current,
      new Set(['attention-1']),
      new Set(['working-1']),
      'working-1'
    )

    expect(result.anchorID).toBe('working-1')
    expect(result.selectedIDs).toEqual(new Set(['working-1']))
  })

  it('adds failures to a newer selection without removing unrelated rows', async () => {
    const { mergeSelectionAfterDelete } = await selectionModule()
    const current = selection(['drafts-1'], 'drafts-1')

    const result = mergeSelectionAfterDelete(
      current,
      new Set(['attention-1']),
      new Set(['working-1']),
      'working-1'
    )

    expect(result.anchorID).toBe('drafts-1')
    expect(result.selectedIDs).toEqual(new Set(['drafts-1', 'working-1']))
  })

  it('anchors the first failure when the previous anchor was already cleared', async () => {
    const { mergeSelectionAfterDelete } = await selectionModule()
    const current = selection([], null)

    const result = mergeSelectionAfterDelete(
      current,
      new Set(),
      new Set(['working-1']),
      'working-1'
    )

    expect(result.anchorID).toBe('working-1')
    expect(result.selectedIDs).toEqual(new Set(['working-1']))
  })
})
