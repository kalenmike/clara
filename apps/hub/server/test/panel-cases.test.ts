import { describe, expect, it } from 'vitest'
import type { HarnessConnection } from '../src/harness/types.ts'
import { createPanelCaseControl, type PanelCaseHarness } from '../src/panel/controls.ts'
import { DEFAULT_CASES_SETTINGS, type CasesSettings } from '../src/store/settings.ts'

const providerList = {
  location: { directory: '/repo' },
  data: [
    { id: 'opencode', name: 'OpenCode Zen', activation: 'enabled', package: 'opencode' },
    { id: 'ollama', name: 'Ollama', activation: 'enabled', package: 'ollama' },
  ],
}

function model(options: {
  id: string
  modelID: string
  providerID: string
  name: string
  enabled?: boolean
}) {
  return {
    id: options.id,
    modelID: options.modelID,
    providerID: options.providerID,
    name: options.name,
    capabilities: { tools: true, input: ['text'], output: ['text'] },
    variants: [],
    time: { released: 0 },
    cost: [],
    status: 'active',
    enabled: options.enabled ?? true,
    limit: { context: 1, output: 1 },
  }
}

const modelList = {
  location: { directory: '/repo' },
  data: [
    model({
      id: 'opencode/gpt-5',
      modelID: 'gpt-5',
      providerID: 'opencode',
      name: 'GPT-5',
    }),
    model({
      id: 'ollama/gemma4:26b',
      modelID: 'gemma4:26b',
      providerID: 'ollama',
      name: 'Gemma 4 26B',
    }),
    model({
      id: 'opencode/retired',
      modelID: 'retired',
      providerID: 'opencode',
      name: 'Retired',
      enabled: false,
    }),
  ],
}

function connection(overrides: Partial<HarnessConnection> = {}): HarnessConnection {
  const now = Date.now()
  return {
    id: 'harness-1',
    harnessId: 'harness-a',
    adapterId: 'adapter-1',
    kind: 'opencode',
    label: 'Build box',
    transport: 'local',
    online: true,
    capabilities: {},
    credentialConfigured: true,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

function fakeSettings(initial: CasesSettings = DEFAULT_CASES_SETTINGS) {
  let state = { ...initial }
  const updates: Array<Partial<CasesSettings>> = []
  return {
    updates,
    getCases: () => state,
    updateCases: (patch: Partial<CasesSettings>) => {
      updates.push(patch)
      state = { ...state, ...patch }
      return state
    },
  }
}

type FakeHarness = PanelCaseHarness & { calls: string[] }

function fakeHarness(
  options: {
    connection?: HarnessConnection
    providerStatus?: number
    modelStatus?: number
    providerBody?: unknown
    modelBody?: unknown
  } = {}
): FakeHarness {
  const calls: string[] = []
  const entry = options.connection ?? connection()
  return {
    calls,
    listAll: () => [entry],
    requestFor: async (harnessId, input) => {
      calls.push(`${harnessId}:${input.path}`)
      const status =
        input.path === '/providers' ? (options.providerStatus ?? 200) : (options.modelStatus ?? 200)
      const body =
        input.path === '/providers'
          ? (options.providerBody ?? providerList)
          : (options.modelBody ?? modelList)
      return new Response(JSON.stringify(body), { status })
    },
  }
}

describe('panel case control', () => {
  it('maps settings and persists an edit', async () => {
    const settings = fakeSettings({ ...DEFAULT_CASES_SETTINGS, enabled: true })
    let updates = 0
    const control = createPanelCaseControl({
      settings,
      warning: () => 'The configured adapter is offline',
      onUpdate: () => {
        updates += 1
      },
    })

    expect(control.read()).toMatchObject({
      enabled: true,
      target: 'thread',
      adapterId: '',
      userTurnThreshold: 3,
      assistantMessageInterval: 10,
      warning: 'The configured adapter is offline',
    })

    const updated = await control.update({
      target: 'fixed',
      adapterId: 'adapter-1',
      provider: 'opencode',
      model: 'gpt-5',
    })

    expect(settings.updates).toEqual([
      { target: 'fixed', adapterId: 'adapter-1', provider: 'opencode', model: 'gpt-5' },
    ])
    expect(updates).toBe(1)
    expect(updated).toMatchObject({
      target: 'fixed',
      adapterId: 'adapter-1',
      provider: 'opencode',
      model: 'gpt-5',
    })
  })

  it('loads the adapter catalog on demand and keeps local models', async () => {
    const harness = fakeHarness()
    const control = createPanelCaseControl({ settings: fakeSettings(), harness })

    const catalog = await control.catalog('adapter-1')

    expect(harness.calls).toEqual(['harness-a:/providers', 'harness-a:/models'])
    expect(catalog.adapterId).toBe('adapter-1')
    expect(catalog.providers.find((provider) => provider.id === 'opencode')?.models).toEqual([
      { id: 'gpt-5', name: 'GPT-5', providerID: 'opencode', enabled: true },
      { id: 'retired', name: 'Retired', providerID: 'opencode', enabled: false },
    ])
    expect(catalog.providers.find((provider) => provider.id === 'ollama')).toEqual({
      id: 'ollama',
      name: 'Ollama',
      models: [{ id: 'gemma4:26b', name: 'Gemma 4 26B', providerID: 'ollama', enabled: true }],
    })
  })

  it('resolves the saved adapter by credential, harness, or panel id', async () => {
    for (const adapterId of ['adapter-1', 'harness-a', 'harness-1']) {
      const control = createPanelCaseControl({ settings: fakeSettings(), harness: fakeHarness() })
      await expect(control.catalog(adapterId)).resolves.toMatchObject({ adapterId })
    }
  })

  it('rejects an unpaired, offline, or failing adapter', async () => {
    const missing = createPanelCaseControl({ settings: fakeSettings(), harness: fakeHarness() })
    await expect(missing.catalog('missing')).rejects.toMatchObject({
      status: 404,
      code: 'adapter_not_found',
    })

    const offline = createPanelCaseControl({
      settings: fakeSettings(),
      harness: fakeHarness({ connection: connection({ online: false }) }),
    })
    await expect(offline.catalog('adapter-1')).rejects.toMatchObject({
      status: 503,
      code: 'adapter_offline',
    })

    const failing = createPanelCaseControl({
      settings: fakeSettings(),
      harness: fakeHarness({ modelStatus: 500 }),
    })
    await expect(failing.catalog('adapter-1')).rejects.toMatchObject({
      status: 502,
      code: 'catalog_failed',
    })
  })

  it('reports a malformed catalog from the adapter', async () => {
    const control = createPanelCaseControl({
      settings: fakeSettings(),
      harness: fakeHarness({ modelBody: { data: [] } }),
    })

    await expect(control.catalog('adapter-1')).rejects.toMatchObject({
      status: 502,
      code: 'catalog_invalid',
    })
  })
})
