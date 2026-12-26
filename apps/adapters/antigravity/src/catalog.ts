import { existsSync, mkdirSync } from 'node:fs'
import type {
  ClaraAgentListOutput,
  ClaraCommandListOutput,
  ClaraModelListOutput,
  ClaraPlanUsage,
  ClaraProviderListOutput,
  ClaraReferenceListOutput,
  ClaraSkillListOutput,
} from '@clara/api-contract'
import { AdapterError } from '@clara/adapter-runtime'
import { ACP_NOT_FOUND, AcpError, type AcpClient } from './acp/client.ts'
import { closeSession, type AcpControl } from './acp/control.ts'
import type { AcpCommand, AcpSessionState } from './acp/types.ts'
import { runAgy } from './discover.ts'
import { PROVIDER_ID, toModels } from './models.ts'
import { findSkills } from './skills.ts'
import type { ThreadStore } from './store.ts'
import { toPlanUsage } from './usage.ts'

const CATALOG_MS = 30_000
const USAGE_MS = 60_000

type Catalog = { state: AcpSessionState; commands: AcpCommand[] }

/** Models and commands depend on the directory and only a session reports them. */
export class CatalogService {
  private readonly binary: string
  private readonly control: AcpControl
  private readonly store: ThreadStore
  private readonly cache = new Map<string, { at: number; value: Promise<Catalog> }>()
  private usage?: { at: number; value: Promise<ClaraPlanUsage | null> }

  constructor(binary: string, control: AcpControl, store: ThreadStore) {
    this.binary = binary
    this.control = control
    this.store = store
  }

  agents(directory: string): ClaraAgentListOutput {
    return { location: { directory }, data: [] }
  }

  references(directory: string): ClaraReferenceListOutput {
    return { location: { directory }, data: [] }
  }

  async models(directory: string): Promise<ClaraModelListOutput> {
    const { state } = await this.load(this.resolve(directory))
    return { location: { directory }, data: toModels(state) }
  }

  providers(directory: string): ClaraProviderListOutput {
    return {
      location: { directory },
      data: [
        { id: PROVIDER_ID, name: 'Antigravity', activation: 'enabled', package: 'antigravity' },
      ],
    }
  }

  async commands(directory: string): Promise<ClaraCommandListOutput> {
    const target = this.resolve(directory)
    const { commands } = await this.load(target)
    const skills = new Set(findSkills(target, commands).map((skill) => skill.id))
    return {
      location: { directory },
      data: commands
        .filter((command) => !skills.has(command.name))
        .map(({ name, description }) => ({ name, ...(description ? { description } : {}) })),
    }
  }

  async skills(directory: string): Promise<ClaraSkillListOutput> {
    const target = this.resolve(directory)
    const { commands } = await this.load(target)
    return { location: { directory }, data: findSkills(target, commands) }
  }

  /** Plan limits. An account or sign-in without readable limits reports null. */
  planUsage(): Promise<ClaraPlanUsage | null> {
    if (!this.usage || Date.now() - this.usage.at > USAGE_MS) {
      const value = runAgy(this.binary, ['usage', '--json'])
        .then((output) => toPlanUsage(JSON.parse(output)))
        .catch(() => null)
      this.usage = { at: Date.now(), value }
    }
    return this.usage.value
  }

  /**
   * When a request omits `directory`, use the adapter's empty control directory
   * rather than `process.cwd()`, because `agy acp` permanently keeps its process
   * directory as a workspace on any created session.
   */
  private resolve(directory: string): string {
    if (directory) return directory
    mkdirSync(this.control.directory, { recursive: true, mode: 0o700 })
    return this.control.directory
  }

  private load(directory: string): Promise<Catalog> {
    if (!existsSync(directory)) {
      throw new AdapterError(
        404,
        'LocationNotFoundError',
        `The directory ${directory} does not exist on the harness machine`,
        { directory }
      )
    }
    const cached = this.cache.get(directory)
    if (cached && Date.now() - cached.at < CATALOG_MS) return cached.value
    const value = this.control.run((client) => this.read(client, directory))
    this.cache.set(directory, { at: Date.now(), value })
    value.catch(() => this.cache.delete(directory))
    return value
  }

  /**
   * Antigravity keeps every session on disk, even an empty one, so each
   * directory reuses a single session.
   */
  private async read(client: AcpClient, cwd: string): Promise<Catalog> {
    const known = this.store.catalogSession(cwd)
    if (known) {
      try {
        const { state } = await client.loadSession(known, cwd)
        return await finish(client, state)
      } catch (cause) {
        if (!(cause instanceof AcpError) || cause.code !== ACP_NOT_FOUND) throw cause
      }
    }
    return this.control.runIn(cwd, async (creator) => {
      const state = await creator.newSession(cwd)
      this.store.setCatalogSession(cwd, state.sessionId)
      return finish(creator, state)
    })
  }
}

async function finish(client: AcpClient, state: AcpSessionState): Promise<Catalog> {
  const commands = await client.sessionCommands(state.sessionId)
  await closeSession(client, state.sessionId)
  return { state, commands }
}
