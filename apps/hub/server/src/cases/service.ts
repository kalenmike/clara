import type {
  ClaraCaseActor,
  ClaraCaseCreateBody,
  ClaraCaseDetail,
  ClaraCaseLog,
  ClaraCaseLogCreateBody,
  ClaraCaseLogUpdateBody,
  ClaraCaseSourceThread,
  ClaraCaseSummary,
  ClaraCaseThread,
  ClaraCaseThreadRef,
  ClaraCaseUpdateBody,
  ClaraCaseView,
  ClaraThread,
} from '@clara/api-contract'
import { parseClaraThread, parseClaraThreads } from '../api/dto.ts'
import { query } from '../api/harness.ts'
import type { HarnessManager } from '../harness/manager.ts'
import type { StoredThreadInfo } from '../harness/metadata.ts'
import type { ClaraDatabase } from '../store/database.ts'
import { CaseAgentTokenStore, type CaseAgentTokenRecord } from './agent-tokens.ts'
import { CaseStore, type CaseLogRecord, type CaseRecord } from './store.ts'

const REQUEST_TIMEOUT_MS = 5_000
const CHILD_PAGE_SIZE = 100

export const HUMAN_OWNER_ACTOR: ClaraCaseActor = { kind: 'human', id: 'owner', name: 'Owner' }

export class CaseOperationError extends Error {
  readonly status: number
  readonly code: string
  readonly details?: unknown

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message)
    this.name = 'CaseOperationError'
    this.status = status
    this.code = code
    if (details !== undefined) this.details = details
  }
}

export type CaseServiceOptions = {
  db: ClaraDatabase
  harness: HarnessManager
  log?: (message: string, detail?: unknown) => void
}

export type CaseListOptions = {
  spaceID?: string
  view?: ClaraCaseView
  thread?: ClaraCaseThreadRef
  limit?: number
}

/** Authenticated agent identity and the thread whose membership limits its access. */
export type CaseAgentPrincipal = {
  tokenID: string
  actor: ClaraCaseActor
  harnessID: string
  adapterThreadID: string
  publicThreadID?: string
  sourceThread?: ClaraCaseSourceThread
}

type ResolvedThread = {
  harnessID: string
  adapterThreadID: string
  publicThreadID: string
  info: StoredThreadInfo
}

type MembershipNode = {
  key: string
  harnessID: string
  adapterThreadID: string
  publicThreadID: string
  info?: StoredThreadInfo
  live?: ClaraThread
  fallbackSpaceID?: string
  explicit: boolean
  inheritedFrom?: ClaraCaseThreadRef
  inheritedDepth?: number
  order: number
}

type Membership = {
  threads: ClaraCaseThread[]
  explicitThreadCount: number
}

/**
 * Hub-owned Cases. Cases are explicit Space-scoped collections of threads plus
 * attributed log entries. Thread membership is computed on every read from the
 * explicit links and the current harness parent graph, so late subthreads join
 * automatically without persisted derived rows.
 */
export class CaseService {
  private readonly harness: HarnessManager
  private readonly store: CaseStore
  private readonly agentTokens: CaseAgentTokenStore
  private readonly log: (message: string, detail?: unknown) => void

  constructor(options: CaseServiceOptions) {
    this.harness = options.harness
    this.store = new CaseStore(options.db)
    this.agentTokens = new CaseAgentTokenStore(options.db)
    this.log = options.log ?? (() => undefined)
  }

  async list(options: CaseListOptions = {}): Promise<ClaraCaseSummary[]> {
    const records = this.store.list({
      ...(options.spaceID !== undefined ? { spaceID: options.spaceID } : {}),
      ...(options.view !== undefined ? { view: options.view } : {}),
      ...(options.limit !== undefined ? { limit: options.limit } : {}),
    })
    return Promise.all(
      records.map(async (record) => {
        const membership = await this.membershipFor(record)
        if (
          options.thread &&
          !membership.threads.some(
            (thread) =>
              thread.harnessID === options.thread?.harnessID &&
              thread.threadID === options.thread.threadID
          )
        ) {
          return undefined
        }
        return this.summaryForMembership(record, membership)
      })
    ).then((items) => items.filter((item): item is ClaraCaseSummary => item !== undefined))
  }

  async create(input: ClaraCaseCreateBody, actor: ClaraCaseActor): Promise<ClaraCaseDetail> {
    if (!this.harness.spaces.get(input.spaceID)) {
      throw new CaseOperationError(404, 'space_not_found', 'That Space no longer exists.')
    }
    const refs = await this.resolveRefsForCase(input.spaceID, input.threads ?? [])
    const record = this.store.create({
      spaceID: input.spaceID,
      name: input.name.trim(),
      description: input.description ?? '',
      createdBy: actor,
      threads: refs,
    })
    return this.detailFor(record)
  }

  async get(caseID: string): Promise<ClaraCaseDetail | undefined> {
    const record = this.store.get(caseID)
    if (!record) return undefined
    return this.detailFor(record)
  }

  async update(caseID: string, input: ClaraCaseUpdateBody): Promise<ClaraCaseDetail | undefined> {
    const record = this.store.get(caseID)
    if (!record) return undefined
    this.assertWritable(record)
    const name = input.name === undefined ? undefined : input.name.trim()
    if (name !== undefined && name.length === 0) {
      throw new CaseOperationError(400, 'invalid_body', 'A Case name cannot be empty.')
    }
    const updated = this.store.update(caseID, {
      ...(name !== undefined ? { name } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
    })
    return updated ? this.detailFor(updated) : undefined
  }

  async archive(caseID: string): Promise<ClaraCaseDetail | undefined> {
    const record = this.store.get(caseID)
    if (!record) return undefined
    const updated = this.store.setArchived(caseID, record.archivedAt ?? Date.now())
    return updated ? this.detailFor(updated) : undefined
  }

  async unarchive(caseID: string): Promise<ClaraCaseDetail | undefined> {
    const record = this.store.get(caseID)
    if (!record) return undefined
    const updated = this.store.setArchived(caseID, null)
    return updated ? this.detailFor(updated) : undefined
  }

  async remove(caseID: string): Promise<boolean> {
    return this.store.remove(caseID)
  }

  async addThreads(
    caseID: string,
    threads: readonly ClaraCaseThreadRef[]
  ): Promise<ClaraCaseDetail | undefined> {
    const record = this.store.get(caseID)
    if (!record) return undefined
    this.assertWritable(record)
    const refs = await this.resolveRefsForCase(record.spaceID, threads)
    this.store.addThreadLinks(caseID, refs)
    const updated = this.store.get(caseID)
    return updated ? this.detailFor(updated) : undefined
  }

  async removeThread(
    caseID: string,
    harnessID: string,
    threadID: string
  ): Promise<ClaraCaseDetail | undefined> {
    const record = this.store.get(caseID)
    if (!record) return undefined
    this.assertWritable(record)
    let adapterThreadID = threadID
    try {
      adapterThreadID = this.resolveExistingThreadRef({ harnessID, threadID }).adapterThreadID
    } catch (cause) {
      if (!(cause instanceof CaseOperationError)) throw cause
    }
    let removed = this.store.removeThreadLink(caseID, harnessID, adapterThreadID)
    if (!removed && adapterThreadID !== threadID) {
      removed = this.store.removeThreadLink(caseID, harnessID, threadID)
    }
    if (!removed) {
      throw new CaseOperationError(
        404,
        'thread_not_linked',
        'That thread is not explicitly linked to this Case.'
      )
    }
    const updated = this.store.get(caseID)
    return updated ? this.detailFor(updated) : undefined
  }

  async addLog(
    caseID: string,
    input: ClaraCaseLogCreateBody,
    actor: ClaraCaseActor,
    sourceThread?: ClaraCaseSourceThread
  ): Promise<ClaraCaseDetail | undefined> {
    const record = this.store.get(caseID)
    if (!record) return undefined
    this.assertWritable(record)
    const category = input.category.trim()
    const body = input.body.trim()
    if (!category || !body) {
      throw new CaseOperationError(400, 'invalid_body', 'A log needs a category and body.')
    }
    this.store.createLog({
      caseID,
      category,
      body,
      createdBy: actor,
      ...(sourceThread ? { sourceThread } : {}),
    })
    const updated = this.store.get(caseID)
    return updated ? this.detailFor(updated) : undefined
  }

  async updateLog(
    caseID: string,
    logID: string,
    input: ClaraCaseLogUpdateBody
  ): Promise<ClaraCaseDetail | undefined> {
    const record = this.store.get(caseID)
    if (!record) return undefined
    this.assertWritable(record)
    const category = input.category === undefined ? undefined : input.category.trim()
    const body = input.body === undefined ? undefined : input.body.trim()
    if (category !== undefined && category.length === 0) {
      throw new CaseOperationError(400, 'invalid_body', 'A log category cannot be empty.')
    }
    if (body !== undefined && body.length === 0) {
      throw new CaseOperationError(400, 'invalid_body', 'A log body cannot be empty.')
    }
    const updated = this.store.updateLog(caseID, logID, {
      ...(category !== undefined ? { category } : {}),
      ...(body !== undefined ? { body } : {}),
    })
    if (!updated) {
      throw new CaseOperationError(404, 'log_not_found', 'That Case log no longer exists.')
    }
    const refreshed = this.store.get(caseID)
    return refreshed ? this.detailFor(refreshed) : undefined
  }

  async deleteLog(caseID: string, logID: string): Promise<ClaraCaseDetail | undefined> {
    const record = this.store.get(caseID)
    if (!record) return undefined
    this.assertWritable(record)
    if (!this.store.deleteLog(caseID, logID)) {
      throw new CaseOperationError(404, 'log_not_found', 'That Case log no longer exists.')
    }
    const refreshed = this.store.get(caseID)
    return refreshed ? this.detailFor(refreshed) : undefined
  }

  /** Mint a thread-scoped agent credential. The plaintext token is returned once. */
  createAgentToken(ref: ClaraCaseThreadRef, name: string): { token: string; id: string } {
    const identity = this.resolveExistingThreadRef(ref)
    const result = this.agentTokens.create({
      harnessID: identity.harnessID,
      threadID: identity.adapterThreadID,
      name: name.trim(),
    })
    return { token: result.token, id: result.record.id }
  }

  revokeAgentToken(id: string): boolean {
    return this.agentTokens.revoke(id)
  }

  authenticateAgent(token: string): CaseAgentPrincipal | undefined {
    const record = this.agentTokens.resolve(token)
    if (!record) return undefined
    const principal = this.principalFor(record)
    return principal
  }

  async agentCases(principal: CaseAgentPrincipal): Promise<ClaraCaseSummary[]> {
    if (!principal.publicThreadID) return []
    const records = this.store.list({ view: 'open' })
    const result: ClaraCaseSummary[] = []
    for (const record of records) {
      const detail = await this.detailFor(record)
      if (includesAgentThread(detail, principal)) result.push(detail.case)
    }
    return result
  }

  async agentCase(
    caseID: string,
    principal: CaseAgentPrincipal
  ): Promise<ClaraCaseDetail | undefined> {
    const record = this.store.get(caseID)
    if (!record || record.archivedAt !== undefined) return undefined
    const detail = await this.detailFor(record)
    return includesAgentThread(detail, principal) ? detail : undefined
  }

  async agentAddLog(
    caseID: string,
    input: ClaraCaseLogCreateBody,
    principal: CaseAgentPrincipal
  ): Promise<ClaraCaseDetail | undefined> {
    const visible = await this.agentCase(caseID, principal)
    if (!visible) return undefined
    return this.addLog(caseID, input, principal.actor, principal.sourceThread)
  }

  async agentUpdateLog(
    caseID: string,
    logID: string,
    input: ClaraCaseLogUpdateBody,
    principal: CaseAgentPrincipal
  ): Promise<ClaraCaseDetail | undefined> {
    const visible = await this.agentCase(caseID, principal)
    if (!visible) return undefined
    const entry = visible.logs.find((item) => item.id === logID)
    if (!entry) {
      throw new CaseOperationError(404, 'log_not_found', 'That Case log no longer exists.')
    }
    if (entry.createdBy.kind !== 'agent' || entry.createdBy.id !== principal.actor.id) {
      throw new CaseOperationError(
        403,
        'log_forbidden',
        'Agents can only edit log entries they created.'
      )
    }
    return this.updateLog(caseID, logID, input)
  }

  /** Deleting a thread only removes explicit links; Cases and logs stay intact. */
  removeThreadLinks(harnessID: string, adapterThreadID: string): number {
    return this.store.removeLinksForThread(harnessID, adapterThreadID)
  }

  private principalFor(record: CaseAgentTokenRecord): CaseAgentPrincipal {
    const publicThreadID = this.harness.metadata.publicIdForThread(
      record.harnessID,
      record.threadID
    )
    const info = publicThreadID
      ? this.harness.metadata.threadInfoForPublicId(publicThreadID)
      : undefined
    const sourceThread: ClaraCaseSourceThread | undefined = publicThreadID
      ? {
          harnessID: record.harnessID,
          threadID: publicThreadID,
          ...(info?.title?.trim() ? { title: info.title.trim() } : {}),
          ...(info?.archivedAt !== undefined ? { archived: true } : {}),
        }
      : undefined
    return {
      tokenID: record.id,
      actor: { kind: 'agent', id: `agent:${record.id}`, name: record.name },
      harnessID: record.harnessID,
      adapterThreadID: record.threadID,
      ...(publicThreadID ? { publicThreadID } : {}),
      ...(sourceThread ? { sourceThread } : {}),
    }
  }

  private assertWritable(record: CaseRecord): void {
    if (record.archivedAt !== undefined) {
      throw new CaseOperationError(
        409,
        'case_archived',
        'Archived Cases are read-only until they are unarchived.'
      )
    }
  }

  private async resolveRefsForCase(
    spaceID: string,
    refs: readonly ClaraCaseThreadRef[]
  ): Promise<Array<{ harnessID: string; threadID: string }>> {
    const resolved: Array<{ harnessID: string; threadID: string }> = []
    const seen = new Set<string>()
    for (const ref of refs) {
      const identity = this.resolveExistingThreadRef(ref)
      const threadSpaceID = this.threadSpaceID(identity.info)
      if (!threadSpaceID || threadSpaceID !== spaceID) {
        throw new CaseOperationError(
          400,
          'thread_space_mismatch',
          'Every linked thread must belong to the Case Space.',
          {
            harnessID: ref.harnessID,
            threadID: ref.threadID,
            spaceID,
            ...(threadSpaceID ? { threadSpaceID } : {}),
          }
        )
      }
      const key = `${identity.harnessID}\u0000${identity.adapterThreadID}`
      if (seen.has(key)) continue
      seen.add(key)
      resolved.push({ harnessID: identity.harnessID, threadID: identity.adapterThreadID })
    }
    return resolved
  }

  private resolveExistingThreadRef(ref: ClaraCaseThreadRef): ResolvedThread {
    const metadata = this.harness.metadata
    const byPublic = metadata.threadForPublicId(ref.threadID)
    let publicThreadID: string
    if (byPublic) {
      if (byPublic.harnessID !== ref.harnessID) {
        throw new CaseOperationError(
          409,
          'thread_harness_mismatch',
          'That thread belongs to a different harness.',
          { harnessID: ref.harnessID, threadHarnessID: byPublic.harnessID }
        )
      }
      publicThreadID = ref.threadID
    } else {
      const mapped = metadata.publicIdForThread(ref.harnessID, ref.threadID)
      if (!mapped) {
        throw new CaseOperationError(
          404,
          'thread_unknown',
          'That thread is not known to this hub.',
          {
            harnessID: ref.harnessID,
            threadID: ref.threadID,
          }
        )
      }
      publicThreadID = mapped
    }
    const info = metadata.threadInfoForPublicId(publicThreadID)
    if (!info) {
      throw new CaseOperationError(404, 'thread_unknown', 'That thread is not known to this hub.', {
        harnessID: ref.harnessID,
        threadID: ref.threadID,
      })
    }
    if (info.harnessID !== ref.harnessID) {
      throw new CaseOperationError(
        409,
        'thread_harness_mismatch',
        'That thread belongs to a different harness.',
        { harnessID: ref.harnessID, threadHarnessID: info.harnessID }
      )
    }
    return {
      harnessID: info.harnessID,
      adapterThreadID: info.threadID,
      publicThreadID,
      info,
    }
  }

  private threadSpaceID(info: StoredThreadInfo): string | undefined {
    if (info.spaceID) return info.spaceID
    if (info.projectID) {
      const project = this.harness.spaces.projectState(info.projectID)
      if (project) return project.spaceID
    }
    if (info.locationID) {
      const location = this.harness.spaces.location(info.locationID)
      if (location) return this.harness.spaces.projectState(location.projectID)?.spaceID
    }
    return undefined
  }

  private async detailFor(record: CaseRecord): Promise<ClaraCaseDetail> {
    const membership = await this.membershipFor(record)
    const summary = await this.summaryForMembership(record, membership)
    return {
      case: summary,
      threads: membership.threads,
      logs: this.store.listLogs(record.id).map(toClaraLog),
    }
  }

  private async summaryForMembership(
    record: CaseRecord,
    membership: Membership
  ): Promise<ClaraCaseSummary> {
    return {
      id: record.id,
      spaceID: record.spaceID,
      name: record.name,
      description: record.description,
      createdBy: record.createdBy,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      ...(record.archivedAt !== undefined ? { archivedAt: record.archivedAt } : {}),
      explicitThreadCount: membership.explicitThreadCount,
      threadCount: membership.threads.length,
      logCount: this.store.countLogs(record.id),
    }
  }

  private async membershipFor(record: CaseRecord): Promise<Membership> {
    const links = this.store.listThreadLinks(record.id)
    const nodes = new Map<string, MembershipNode>()
    const explicitRoots: MembershipNode[] = []
    let order = 0

    for (const link of links) {
      const publicThreadID = this.harness.metadata.publicIdForThread(link.harnessID, link.threadID)
      if (!publicThreadID) continue
      const info = this.harness.metadata.threadInfoForPublicId(publicThreadID)
      if (!info) continue
      const key = threadKey(link.harnessID, link.threadID)
      const existing = nodes.get(key)
      if (existing) {
        existing.explicit = true
        if (!explicitRoots.includes(existing)) explicitRoots.push(existing)
        continue
      }
      const node: MembershipNode = {
        key,
        harnessID: link.harnessID,
        adapterThreadID: link.threadID,
        publicThreadID,
        info,
        fallbackSpaceID: record.spaceID,
        explicit: true,
        order: order++,
      }
      nodes.set(key, node)
      explicitRoots.push(node)
    }

    for (const root of explicitRoots) {
      await this.hydrateLive(root)
      await this.walkDescendants(root, root, root, 1, new Set([root.key]), nodes, () => order++)
    }

    const ordered = [...nodes.values()].sort((left, right) => left.order - right.order)
    const threads = ordered.map((node) => this.toClaraThread(node, record.spaceID))
    return {
      threads,
      explicitThreadCount: ordered.filter((node) => node.explicit).length,
    }
  }

  private async hydrateLive(node: MembershipNode): Promise<void> {
    if (node.live) return
    const live = await this.fetchThread(node.harnessID, node.adapterThreadID)
    if (live) node.live = live
  }

  private async walkDescendants(
    root: MembershipNode,
    parent: MembershipNode,
    ancestor: MembershipNode,
    depth: number,
    visited: Set<string>,
    nodes: Map<string, MembershipNode>,
    nextOrder: () => number
  ): Promise<void> {
    const children = await this.fetchChildren(parent.harnessID, parent.adapterThreadID)
    for (const child of children) {
      if (child.fork) continue
      const key = threadKey(parent.harnessID, child.id)
      if (visited.has(key)) continue
      visited.add(key)

      let node = nodes.get(key)
      if (!node) {
        const publicThreadID =
          this.harness.metadata.publicIdForThread(parent.harnessID, child.id) ??
          this.harness.metadata.ensureThread(parent.harnessID, child.id)
        const info = this.harness.metadata.threadInfoForPublicId(publicThreadID)
        node = {
          key,
          harnessID: parent.harnessID,
          adapterThreadID: child.id,
          publicThreadID,
          ...(info ? { info } : {}),
          live: child,
          fallbackSpaceID: ancestor.fallbackSpaceID ?? parent.fallbackSpaceID,
          explicit: false,
          order: nextOrder(),
        }
        nodes.set(key, node)
      }

      if (root.key !== node.key) {
        const ref: ClaraCaseThreadRef = {
          harnessID: root.harnessID,
          threadID: root.publicThreadID,
        }
        if (node.inheritedDepth === undefined || depth < node.inheritedDepth) {
          node.inheritedFrom = ref
          node.inheritedDepth = depth
        }
      }

      if (node.explicit) continue
      await this.walkDescendants(root, node, ancestor, depth + 1, visited, nodes, nextOrder)
    }
  }

  private async fetchThread(
    harnessID: string,
    adapterThreadID: string
  ): Promise<ClaraThread | undefined> {
    if (!this.isOnline(harnessID)) return undefined
    try {
      const response = await this.harness.requestFor(
        harnessID,
        {
          method: 'GET',
          path: `/threads/${encodeURIComponent(adapterThreadID)}`,
        },
        AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      )
      if (!response.ok) return undefined
      return parseClaraThread(await readJson(response))
    } catch (cause) {
      this.log(`could not read Case thread ${adapterThreadID}`, cause)
      return undefined
    }
  }

  private async fetchChildren(harnessID: string, parentThreadID: string): Promise<ClaraThread[]> {
    if (!this.isOnline(harnessID)) return []
    const children: ClaraThread[] = []
    let cursor: string | undefined
    for (let page = 0; page < 20; page += 1) {
      try {
        const response = await this.harness.requestFor(
          harnessID,
          {
            method: 'GET',
            path: '/threads',
            search: query({
              parentID: parentThreadID,
              order: 'desc',
              limit: CHILD_PAGE_SIZE,
              ...(cursor ? { cursor } : {}),
            }),
          },
          AbortSignal.timeout(REQUEST_TIMEOUT_MS)
        )
        if (!response.ok) break
        const parsed = parseClaraThreads(await readJson(response))
        children.push(...parsed.data)
        const next = parsed.cursor.next ?? undefined
        if (!next || next === cursor || parsed.data.length === 0) break
        cursor = next
      } catch (cause) {
        this.log(`could not read Case subthreads for ${parentThreadID}`, cause)
        break
      }
    }
    return children
  }

  private isOnline(harnessID: string): boolean {
    try {
      return this.harness.connection(harnessID)?.online === true
    } catch {
      return false
    }
  }

  private toClaraThread(node: MembershipNode, caseSpaceID: string): ClaraCaseThread {
    const info = node.info
    const live = node.live
    const spaceID = info?.spaceID ?? live?.spaceID ?? node.fallbackSpaceID ?? caseSpaceID
    const projectID = info?.projectID ?? live?.projectID
    const title = info?.title?.trim() || live?.title?.trim() || 'Untitled thread'
    const archived = info?.archivedAt !== undefined || live?.time.archived != null
    const updatedAt = live?.time.updated ?? info?.updatedAt
    return {
      harnessID: node.harnessID,
      threadID: node.publicThreadID,
      spaceID,
      ...(projectID ? { projectID } : {}),
      title,
      ...(live?.agent ? { agent: live.agent } : {}),
      archived,
      ...(updatedAt !== undefined ? { updatedAt } : {}),
      explicit: node.explicit,
      ...(node.inheritedFrom ? { inheritedFrom: node.inheritedFrom } : {}),
    }
  }
}

function includesAgentThread(detail: ClaraCaseDetail, principal: CaseAgentPrincipal): boolean {
  if (!principal.publicThreadID) return false
  return detail.threads.some(
    (thread) =>
      thread.harnessID === principal.harnessID && thread.threadID === principal.publicThreadID
  )
}

function toClaraLog(record: CaseLogRecord): ClaraCaseLog {
  return {
    id: record.id,
    caseID: record.caseID,
    body: record.body,
    category: record.category,
    createdBy: record.createdBy,
    ...(record.sourceThread ? { sourceThread: record.sourceThread } : {}),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  }
}

function threadKey(harnessID: string, threadID: string): string {
  return `${harnessID}\u0000${threadID}`
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text()
  if (!text) return undefined
  return JSON.parse(text) as unknown
}
