import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraHarnessConnection, ClaraModel } from '@clara/api-contract'
import { ModelBrowser } from '@/components/chat/model-browser'
import { modelFavoriteFor, modelFavoriteKeys } from '@/features/models/model-favorites'

const state = vi.hoisted(() => ({
  options: {
    options: [] as Array<{ harness: ClaraHarnessConnection; model: ClaraModel }>,
    pending: false,
    failed: false,
    refetch: () => {},
  },
  favorites: {
    favorites: [] as Array<{
      harnessKind: string
      providerID: string
      modelID: string
    }>,
    favoriteKeys: new Set<string>(),
    pending: false,
    failed: false,
    hasData: true,
    refetch: () => {},
    toggleFavorite: undefined as
      | ((favorite: { harnessKind: string; providerID: string; modelID: string }) => void)
      | undefined,
  },
}))

vi.mock('@/features/models/use-harness-models', () => ({
  useHarnessModelOptions: () => state.options,
}))

vi.mock('@/features/models/use-model-favorites', () => ({
  useModelFavorites: () => state.favorites,
}))

function harness(overrides: Partial<ClaraHarnessConnection> = {}): ClaraHarnessConnection {
  return {
    harnessID: 'harness-opencode',
    kind: 'opencode',
    label: 'OpenCode',
    online: true,
    capabilities: {},
    ...overrides,
  }
}

function model(overrides: Partial<ClaraModel> = {}): ClaraModel {
  return {
    id: 'anthropic/claude-sonnet-4-5',
    modelID: 'claude-sonnet-4-5',
    providerID: 'anthropic',
    name: 'Claude Sonnet 4.5',
    capabilities: { tools: true, input: ['text'], output: ['text'] },
    variants: [],
    time: { released: 0 },
    cost: [],
    status: 'active',
    enabled: true,
    limit: { context: 200_000, output: 64_000 },
    ...overrides,
  }
}

const opencode = harness()
const claude = harness({ harnessID: 'harness-claude', kind: 'claude', label: 'Claude Code' })
const sonnet = model()
const gpt = model({
  id: 'openai/gpt-5',
  providerID: 'openai',
  modelID: 'gpt-5',
  name: 'GPT-5',
})
const gptFavorite = modelFavoriteFor(opencode, gpt)

beforeEach(() => {
  state.options = {
    options: [
      { harness: opencode, model: sonnet },
      { harness: opencode, model: gpt },
      { harness: claude, model: sonnet },
    ],
    pending: false,
    failed: false,
    refetch: () => {},
  }
  state.favorites = {
    favorites: [gptFavorite],
    favoriteKeys: modelFavoriteKeys([gptFavorite]),
    pending: false,
    failed: false,
    hasData: true,
    refetch: () => {},
    toggleFavorite: () => {},
  }
})

function render(overrides: Partial<React.ComponentProps<typeof ModelBrowser>> = {}) {
  return renderToStaticMarkup(
    <ModelBrowser harnesses={[opencode, claude]} onSelect={() => {}} {...overrides} />
  )
}

describe('ModelBrowser favorites', () => {
  it('shows the shared Favorites tab alongside harness tabs', () => {
    const html = render()
    expect(html).toContain('aria-label="Favorites"')
    expect(html).toContain('aria-label="All harnesses"')
    expect(html).toContain('aria-label="OpenCode"')
  })

  it('keeps the Favorites tab for a single locked harness', () => {
    const html = render({
      harnesses: [{ ...claude, online: false }],
      locked: true,
      started: true,
    })
    expect(html).toContain('aria-label="Favorites"')
    expect(html).toContain('Offline')
  })

  it('adds an accessible star control to ordinary rows and keeps favorited ones visible', () => {
    const html = render()
    expect(html).toContain('aria-label="Remove GPT-5 from favorites"')
    expect(html).toContain('aria-pressed="true"')
    expect(html).toContain('aria-label="Add Claude Sonnet 4.5 to favorites"')
    expect(html).toContain('opacity-100')
    expect(html).toContain('opacity-0')
  })

  it('hides the star control until favorites have loaded', () => {
    state.favorites = {
      ...state.favorites,
      hasData: false,
      pending: true,
      favoriteKeys: new Set<string>(),
      toggleFavorite: undefined,
    }
    const html = render()
    expect(html).not.toContain('to favorites')
  })

  it('renders ordinary rows for each harness copy with the shared star state', () => {
    const html = render()
    // Both harnesses expose Claude Sonnet, and the initial harness view keeps
    // each connection's copy.
    expect(html.match(/aria-label="Add Claude Sonnet 4\.5 to favorites"/g)).toHaveLength(2)
    expect(html).toContain('aria-label="Remove GPT-5 from favorites"')
  })
})
