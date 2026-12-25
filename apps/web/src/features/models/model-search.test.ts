import { describe, expect, it } from 'vitest'
import {
  DEFAULT_MODEL_SEARCH_WEIGHTS,
  scoreModelSearch,
  type ModelSearchDocument,
  type ModelSearchField,
} from './model-search'

type RankedRow = {
  label: string
  document: ModelSearchDocument
}

/** Filter and order rows the way a caller would, without depending on the module. */
function ranked(query: string, rows: readonly RankedRow[]): string[] {
  return rows
    .flatMap((row) => {
      const score = scoreModelSearch(query, row.document)
      return score === null ? [] : [{ label: row.label, score }]
    })
    .sort((left, right) => right.score - left.score)
    .map((row) => row.label)
}

const claudeSonnet: ModelSearchDocument = {
  name: 'Claude Sonnet 4.5',
  modelID: 'claude-sonnet-4-5',
  providerID: 'anthropic',
  harnessLabel: 'Claude Code',
  harnessKind: 'claude',
  host: 'build-box',
}

const pickerRows: RankedRow[] = [
  {
    label: 'Claude Sonnet 4.5',
    document: {
      name: 'Claude Sonnet 4.5',
      modelID: 'claude-sonnet-4-5',
      providerID: 'anthropic',
    },
  },
  {
    label: 'Claude Opus 4.5',
    document: {
      name: 'Claude Opus 4.5',
      modelID: 'claude-opus-4-5',
      providerID: 'anthropic',
    },
  },
  {
    label: 'GPT-5',
    document: {
      name: 'GPT-5',
      modelID: 'gpt-5',
      providerID: 'openai',
    },
  },
  {
    label: 'Gemini 2.5 Pro',
    document: {
      name: 'Gemini 2.5 Pro',
      modelID: 'gemini-2.5-pro',
      providerID: 'google',
    },
  },
]

describe('scoreModelSearch', () => {
  it('matches everything with score 0 for empty and whitespace-only queries', () => {
    for (const query of ['', '   ', '\t\n', '---']) {
      expect(scoreModelSearch(query, claudeSonnet)).toBe(0)
    }
    expect(scoreModelSearch('', {})).toBe(0)
  })

  it('matches word prefixes but not interior substrings', () => {
    expect(scoreModelSearch('son', claudeSonnet)).not.toBeNull()
    expect(scoreModelSearch('net', claudeSonnet)).toBeNull()
    expect(scoreModelSearch('laude', claudeSonnet)).toBeNull()
    expect(scoreModelSearch('sn', { name: 'Sonnet' })).toBeNull()
  })

  it('does not match scattered letters within a field or across fields', () => {
    expect(scoreModelSearch('cs', claudeSonnet)).toBeNull()
    expect(scoreModelSearch('clsn', claudeSonnet)).toBeNull()
    expect(scoreModelSearch('cld', claudeSonnet)).toBeNull()
    expect(scoreModelSearch('cn', claudeSonnet)).toBeNull()
    expect(scoreModelSearch('cld snt', claudeSonnet)).toBeNull()

    expect(scoreModelSearch('c s', claudeSonnet)).not.toBeNull()

    const crossField: ModelSearchDocument = { name: 'Alpha', providerID: 'Beta' }
    expect(scoreModelSearch('ab', crossField)).toBeNull()
    expect(scoreModelSearch('a b', crossField)).not.toBeNull()
    expect(scoreModelSearch('al be', crossField)).not.toBeNull()
  })

  it('normalizes separators and letter/number boundaries in fields and queries', () => {
    expect(scoreModelSearch('claude son', claudeSonnet)).not.toBeNull()
    expect(scoreModelSearch('CLAUDE_SONNET', claudeSonnet)).not.toBeNull()
    expect(scoreModelSearch('4.5', claudeSonnet)).not.toBeNull()
    expect(scoreModelSearch('sonnet4', claudeSonnet)).not.toBeNull()
    expect(scoreModelSearch('build box', claudeSonnet)).not.toBeNull()
    expect(scoreModelSearch('box', claudeSonnet)).not.toBeNull()

    const gpt: ModelSearchDocument = { name: 'GPT-5', modelID: 'gpt-5', providerID: 'openai' }
    expect(scoreModelSearch('gpt5', gpt)).not.toBeNull()
    expect(scoreModelSearch('GPT-5', gpt)).not.toBeNull()
    expect(scoreModelSearch('gpt5', { modelID: 'gpt5' })).not.toBeNull()
    expect(scoreModelSearch('buildbox', claudeSonnet)).toBeNull()
  })

  it('searches display name, model id, provider, harness label/kind, and host', () => {
    const document: ModelSearchDocument = {
      name: 'Nimbus',
      modelID: 'stratus',
      providerID: 'cirrus',
      harnessLabel: 'Cumulus',
      harnessKind: 'fog',
      host: 'hailstorm',
    }

    for (const query of ['nim', 'str', 'cir', 'cum', 'fog', 'hail']) {
      expect(scoreModelSearch(query, document)).not.toBeNull()
    }
  })

  it('lets query words match different fields but requires every word to match', () => {
    expect(scoreModelSearch('sonnet anthropic', claudeSonnet)).not.toBeNull()
    expect(scoreModelSearch('sonnet build', claudeSonnet)).not.toBeNull()
    expect(scoreModelSearch('sonnet anthropic build', claudeSonnet)).not.toBeNull()
    expect(scoreModelSearch('sonnet missing', claudeSonnet)).toBeNull()
    expect(scoreModelSearch('missing sonnet', claudeSonnet)).toBeNull()
  })

  it('ignores empty, missing, and null fields', () => {
    expect(scoreModelSearch('sonnet', { name: 'Sonnet', modelID: null, host: '' })).not.toBeNull()
    expect(scoreModelSearch('sonnet', {})).toBeNull()
  })
})

describe('scoreModelSearch ranking', () => {
  it('ranks display name above model id, provider, and harness metadata', () => {
    expect(DEFAULT_MODEL_SEARCH_WEIGHTS.name).toBeGreaterThan(DEFAULT_MODEL_SEARCH_WEIGHTS.modelID)
    expect(DEFAULT_MODEL_SEARCH_WEIGHTS.modelID).toBeGreaterThan(
      DEFAULT_MODEL_SEARCH_WEIGHTS.providerID
    )
    expect(DEFAULT_MODEL_SEARCH_WEIGHTS.providerID).toBeGreaterThan(
      DEFAULT_MODEL_SEARCH_WEIGHTS.harnessLabel
    )
    expect(DEFAULT_MODEL_SEARCH_WEIGHTS.harnessLabel).toBeGreaterThan(
      DEFAULT_MODEL_SEARCH_WEIGHTS.harnessKind
    )
    expect(DEFAULT_MODEL_SEARCH_WEIGHTS.harnessKind).toBeGreaterThan(
      DEFAULT_MODEL_SEARCH_WEIGHTS.host
    )

    const fields: Array<{ field: ModelSearchField; label: string }> = [
      { field: 'name', label: 'display name' },
      { field: 'modelID', label: 'model id' },
      { field: 'providerID', label: 'provider' },
      { field: 'harnessLabel', label: 'harness label' },
      { field: 'harnessKind', label: 'harness kind' },
      { field: 'host', label: 'host' },
    ]
    const rows = fields.map(({ field, label }) => {
      const document: ModelSearchDocument = { [field]: 'Acme' }
      return { label, document }
    })

    expect(ranked('acme', rows)).toEqual([
      'display name',
      'model id',
      'provider',
      'harness label',
      'harness kind',
      'host',
    ])
  })

  it('prefers exact words and earlier words within a field', () => {
    const exact = scoreModelSearch('son', { name: 'Son' })
    const prefix = scoreModelSearch('son', { name: 'Sonnet' })
    expect(exact).not.toBeNull()
    expect(prefix).not.toBeNull()
    expect(exact!).toBeGreaterThan(prefix!)

    const first = scoreModelSearch('claude', { name: 'Claude Sonnet' })
    const later = scoreModelSearch('claude', { name: 'Sonnet Claude' })
    expect(first).not.toBeNull()
    expect(later).not.toBeNull()
    expect(first!).toBeGreaterThan(later!)
  })

  it('prefers rows that match more words in higher-priority fields', () => {
    const allInName = scoreModelSearch('claude son', {
      name: 'Claude Sonnet',
      providerID: 'acme',
    })
    const splitAcrossFields = scoreModelSearch('claude son', {
      name: 'Claude',
      providerID: 'sonnet',
    })
    expect(allInName).not.toBeNull()
    expect(splitAcrossFields).not.toBeNull()
    expect(allInName!).toBeGreaterThan(splitAcrossFields!)
  })

  it('supports custom field weight overrides', () => {
    const nameDoc: ModelSearchDocument = { name: 'Acme' }
    const hostDoc: ModelSearchDocument = { host: 'Acme' }

    expect(scoreModelSearch('acme', nameDoc)!).toBeGreaterThan(scoreModelSearch('acme', hostDoc)!)
    expect(scoreModelSearch('acme', hostDoc, { host: 900 })!).toBeGreaterThan(
      scoreModelSearch('acme', nameDoc)!
    )
  })
})

describe('scoreModelSearch ordering', () => {
  it('returns equal scores for equally good matches without sorting rows itself', () => {
    const first: ModelSearchDocument = { name: 'Sonnet', providerID: 'anthropic' }
    const second: ModelSearchDocument = { name: 'Sonnet', providerID: 'anthropic' }

    expect(scoreModelSearch('son', first)).toBe(scoreModelSearch('son', second))
  })

  it('narrows the picker from the first character and preserves field ranking', () => {
    expect(ranked('c', pickerRows)).toEqual(['Claude Sonnet 4.5', 'Claude Opus 4.5'])
    expect(ranked('cl', pickerRows)).toEqual(['Claude Sonnet 4.5', 'Claude Opus 4.5'])
    expect(ranked('so', pickerRows)).toEqual(['Claude Sonnet 4.5'])
    expect(ranked('son', pickerRows)).toEqual(['Claude Sonnet 4.5'])
    expect(ranked('net', pickerRows)).toEqual([])
    expect(ranked('cs', pickerRows)).toEqual([])
    expect(ranked('clsn', pickerRows)).toEqual([])
    expect(ranked('gpt5', pickerRows)).toEqual(['GPT-5'])
    expect(ranked('anth son', pickerRows)).toEqual(['Claude Sonnet 4.5'])
    expect(ranked('o', pickerRows)).toEqual(['Claude Opus 4.5', 'GPT-5'])
  })
})
