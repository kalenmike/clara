import type {
  ClaraModelListOutput,
  ClaraPlanUsage,
  ClaraProviderListOutput,
  ClaraSkillListOutput,
} from '@clara/api-contract'
import type { AppServer } from './client.ts'
import type { CodexModel } from './protocol.ts'
import { PROVIDER } from './transcript.ts'

type CodexSkill = { path: string; name: string; description: string; enabled: boolean }
type RateWindow = {
  usedPercent: number
  windowDurationMins: number | null
  resetsAt: number | null
}
type RateLimits = {
  planType: string | null
  primary: RateWindow | null
  secondary: RateWindow | null
}

export class Catalog {
  private limits?: { at: number; value: Promise<ClaraPlanUsage | null> }

  private readonly rpc: AppServer

  constructor(rpc: AppServer) {
    this.rpc = rpc
  }

  async models(directory: string): Promise<ClaraModelListOutput> {
    const data: ClaraModelListOutput['data'] = []
    for await (const model of this.nativeModels(false)) {
      if (model.hidden) continue
      data.push({
        id: model.model,
        modelID: model.model,
        providerID: PROVIDER,
        name: model.displayName,
        capabilities: { tools: true, input: model.inputModalities, output: ['text'] },
        variants: model.supportedReasoningEfforts
          .filter(({ reasoningEffort }) => reasoningEffort && reasoningEffort !== 'default')
          .map(({ reasoningEffort }) => ({
            id: reasoningEffort,
          })),
        time: { released: 0 },
        cost: [],
        status: 'active',
        enabled: true,
        limit: { context: 0, output: 0 },
      })
    }
    return { location: { directory }, data }
  }

  async defaultEffort(modelID: string): Promise<string | undefined> {
    for await (const model of this.nativeModels(true)) {
      if (model.model !== modelID) continue
      const supported = model.supportedReasoningEfforts
        .map(({ reasoningEffort }) => reasoningEffort)
        .filter((effort) => effort && effort !== 'default')
      const preferred = model.defaultReasoningEffort
      if (preferred && supported.includes(preferred)) return preferred
      return supported.includes('medium') ? 'medium' : supported[0]
    }
  }

  private async *nativeModels(includeHidden: boolean): AsyncGenerator<CodexModel> {
    let cursor: string | null = null
    do {
      const page: { data: CodexModel[]; nextCursor: string | null } = await this.rpc.request(
        'model/list',
        { cursor, includeHidden }
      )
      yield* page.data
      cursor = page.nextCursor
    } while (cursor)
  }

  providers(directory: string): ClaraProviderListOutput {
    return {
      location: { directory },
      data: [{ id: PROVIDER, name: 'Codex', activation: 'enabled', package: PROVIDER }],
    }
  }

  async skills(directory: string): Promise<ClaraSkillListOutput> {
    const { data } = await this.rpc.request<{ data: { skills: CodexSkill[] }[] }>('skills/list', {
      cwds: [directory],
    })
    return {
      location: { directory },
      data: data.flatMap(({ skills }) =>
        skills
          .filter(({ enabled }) => enabled)
          .map(({ path, name, description }) => ({
            id: path,
            path,
            name,
            description,
            content: '',
          }))
      ),
    }
  }

  usage(): Promise<ClaraPlanUsage | null> {
    if (!this.limits || Date.now() - this.limits.at >= 60_000) {
      const value = this.rpc
        .request<{ rateLimits: RateLimits }>('account/rateLimits/read')
        .then(({ rateLimits }): ClaraPlanUsage | null => {
          const windows = (['primary', 'secondary'] as const).flatMap((id) => {
            const window = rateLimits[id]
            if (!window) return []
            return [
              {
                id,
                label: window.windowDurationMins ? `${window.windowDurationMins / 60} h` : id,
                usedPercent: Math.min(100, Math.max(0, window.usedPercent)),
                ...(window.resetsAt !== null ? { resetsAt: window.resetsAt * 1000 } : {}),
              },
            ]
          })
          return windows.length
            ? { providerID: PROVIDER, plan: rateLimits.planType ?? 'Codex', windows }
            : null
        })
        .catch(() => null)
      this.limits = { at: Date.now(), value }
    }
    return this.limits.value
  }
}
