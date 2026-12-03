import { describe, expect, it } from 'vitest'
import { orderModelGroups } from './picker-order'

const models = [
  { providerID: 'zeta', modelID: 'z1' },
  { providerID: 'alpha', modelID: 'a1' },
  { providerID: 'zeta', modelID: 'z2' },
  { providerID: 'alpha', modelID: 'a2' },
  { providerID: 'beta', modelID: 'b1' },
]

describe('orderModelGroups', () => {
  it('sorts providers by ID and keeps catalog order without a selection', () => {
    expect(orderModelGroups(models, null).map((group) => group.provider)).toEqual([
      'alpha',
      'beta',
      'zeta',
    ])
    expect(
      orderModelGroups(models, null).map((group) => group.models.map((model) => model.modelID))
    ).toEqual([['a1', 'a2'], ['b1'], ['z1', 'z2']])
  })

  it('moves the selected provider and model to the top', () => {
    const groups = orderModelGroups(models, { providerID: 'zeta', modelID: 'z2' })

    expect(groups.map((group) => group.provider)).toEqual(['zeta', 'alpha', 'beta'])
    expect(groups[0]?.models.map((model) => model.modelID)).toEqual(['z2', 'z1'])
    expect(groups[1]?.models.map((model) => model.modelID)).toEqual(['a1', 'a2'])
  })

  it('leaves the list alone when the selected model is not visible', () => {
    const groups = orderModelGroups(models, { providerID: 'zeta', modelID: 'missing' })

    expect(groups.map((group) => group.provider)).toEqual(['alpha', 'beta', 'zeta'])
    expect(groups[2]?.models.map((model) => model.modelID)).toEqual(['z1', 'z2'])
  })

  it('leaves the list alone when the selected provider is gone', () => {
    const groups = orderModelGroups(models, { providerID: 'missing', modelID: 'z1' })

    expect(groups.map((group) => group.provider)).toEqual(['alpha', 'beta', 'zeta'])
  })

  it('pins the selected adapter when provider and model repeat', () => {
    const shared = [
      { harnessID: 'a', providerID: 'zeta', modelID: 'z1' },
      { harnessID: 'b', providerID: 'zeta', modelID: 'z1' },
    ]

    const groups = orderModelGroups(shared, {
      harnessID: 'b',
      providerID: 'zeta',
      modelID: 'z1',
    })

    expect(groups[0]?.models.map((model) => model.harnessID)).toEqual(['b', 'a'])
  })

  it('does not mutate the input order', () => {
    orderModelGroups(models, { providerID: 'zeta', modelID: 'z2' })

    expect(models.map((model) => `${model.providerID}/${model.modelID}`)).toEqual([
      'zeta/z1',
      'alpha/a1',
      'zeta/z2',
      'alpha/a2',
      'beta/b1',
    ])
  })
})
