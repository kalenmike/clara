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
} from '@clara/api-contract'
import type { HarnessEventHub } from '../harness/events.ts'
import type { HarnessManager } from '../harness/manager.ts'
import type { StoredThreadInfo } from '../harness/metadata.ts'
import type { ClaraDatabase } from '../store/database.ts'
import { CaseAgentTokenStore, type CaseAgentTokenRecord } from './agent-tokens.ts'
import { CaseStore, type CaseLogRecord, type CaseRecord } from './store.ts'
import { CaseThreadTree } from './thread-tree.ts'
import { isHarnessThreadDeletionPending } from '../threads/pending-deletion.ts'

/** How long an unrecognized agent waits for its thread to be found. */
const AGENT_LOOKUP_TIMEOUT_MS = 5_000
const AGENT_LOOKUP_INTERVAL_MS = 30_000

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
  /** Minimum time between background subthread refreshes of one linked thread. */
  refreshIntervalMs?: number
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
 * explicit links and the subthreads the hub has recorded. Reads never wait on a
 * harness; they start a background refresh so late subthreads join shortly after.
 */
export class CaseService {
  private readonly harness: HarnessManager
  private readonly store: CaseStore
  private readonly agentTokens: CaseAgentTokenStore
  private readonly tree: CaseThreadTree
  private readonly agentLookups = new Map<string, number>()
  private unsubscribe?: () => void

  constructor(options: CaseServiceOptions) {
    this.harness = options.harness
    this.store = new CaseStore(options.db)
    this.agentTokens = new CaseAgentTokenStore(options.db)
    this.tree = new CaseThreadTree({
      harness: options.harness,
      log: options.log ?? (() => undefined),
      ...(options.refreshIntervalMs !== undefined ? { intervalMs: options.refreshIntervalMs } : {}),
    })
  }

  start(events: Pick<HarnessEventHub, 'subscribe'>): void {
    this.unsubscribe ??= events.subscribe(({ harnessID, event }) => {
      if (
        'threadID' in event.data &&
        typeof event.data.threadID === 'string' &&
        isHarnessThreadDeletionPending(this.harness.metadata, harnessID, event.data.threadID)
      ) {
        return
      }
      switch (event.type) {
        case 'thread.created':
          if (event.data.parentID && this.isInCaseTree(harnessID, event.data.parentID)) {
            this.tree.request(harnessID, event.data.parentID, true)
          }
          return
        case 'thread.archived':
        case 'thread.unarchived':
          this.tree.setArchived(harnessID, event.data.threadID, event.type === 'thread.archived')
          return
        case 'thread.deleted':
          this.tree.forget(harnessID, event.data.threadID)
      }
    })
  }

  stop(): void {
    this.unsubscribe?.()
    this.unsubscribe = undefined
  }

  async list(options: CaseListOptions = {}): Promise<ClaraCaseSummary[]> {
    const records = this.store.list({
      ...(options.spaceID !== undefined ? { spaceID: options.spaceID } : {}),
      ...(options.view !== undefined ? { view: options.view } : {}),
      ...(options.limit !== undefined ? { limit: options.limit } : {}),
    })
    const { thread } = options
    return records.flatMap((record) => {
      const membership = this.membershipFor(record)
      const included =
        !thread ||
        membership.threads.some(
          (item) => item.harnessID === thread.harnessID && item.threadID === thread.threadID
        )
      return included ? [this.summaryForMembership(record, membership)] : []
    })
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

  async close(caseID: string): Promise<ClaraCaseDetail | undefined> {
    const record = this.store.get(caseID)
    if (!record) return undefined
    const updated = this.store.setClosed(caseID, record.closedAt ?? Date.now())
    return updated ? this.detailFor(updated) : undefined
  }

  async reopen(caseID: string): Promise<ClaraCaseDetail | undefined> {
    const record = this.store.get(caseID)
    if (!record) return undefined
    const updated = this.store.setClosed(caseID, null)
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
    const read = () =>
      this.store
        .list({ view: 'open' })
        .map((record) => this.detailFor(record))
        .filter((detail) => includesAgentThread(detail, principal))
        .map((detail) => detail.case)
    const known = read()
    if (known.length > 0) return known
    return (await this.lookUpAgentThread(principal)) ? read() : []
  }

  async agentCase(
    caseID: string,
    principal: CaseAgentPrincipal
  ): Promise<ClaraCaseDetail | undefined> {
    const read = () => {
      const record = this.store.get(caseID)
      if (!record || record.closedAt !== undefined) return undefined
      const detail = this.detailFor(record)
      return includesAgentThread(detail, principal) ? detail : undefined
    }
    return read() ?? ((await this.lookUpAgentThread(principal)) ? read() : undefined)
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
    this.tree.forget(harnessID, adapterThreadID)
    return this.store.removeLinksForThread(harnessID, adapterThreadID)
  }

  /**
   * A new subagent can ask for its Cases before the hub has recorded its
   * parent, so check the harness before denying access. Returns whether a check
   * ran; threads that stay unknown are checked again only after an interval.
   */
  private async lookUpAgentThread(principal: CaseAgentPrincipal): Promise<boolean> {
    const { harnessID, adapterThreadID } = principal
    if (this.harness.metadata.parentThreadId(harnessID, adapterThreadID)) return false
    const now = Date.now()
    for (const [key, at] of this.agentLookups) {
      if (now - at >= AGENT_LOOKUP_INTERVAL_MS) this.agentLookups.delete(key)
    }
    const key = threadKey(harnessID, adapterThreadID)
    if (this.agentLookups.has(key)) return false
    this.agentLookups.set(key, now)

    let timer: NodeJS.Timeout | undefined
    await Promise.race([
      Promise.all(
        this.store
          .openLinkedThreadIds(harnessID)
          .map((threadID) => this.tree.refresh(harnessID, threadID))
      ),
      new Promise((resolve) => {
        timer = setTimeout(resolve, AGENT_LOOKUP_TIMEOUT_MS)
      }),
    ])
    clearTimeout(timer)
    return true
  }

  private isInCaseTree(harnessID: string, threadID: string): boolean {
    const visited = new Set<string>()
    let current: string | undefined = threadID
    while (current && !visited.has(current)) {
      if (this.store.isThreadLinked(harnessID, current)) return true
      visited.add(current)
      current = this.harness.metadata.parentThreadId(harnessID, current)
    }
    return false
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
    if (record.closedAt !== undefined) {
      throw new CaseOperationError(
        409,
        'case_closed',
        'Closed Cases are read-only until they are reopened.'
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

  private detailFor(record: CaseRecord): ClaraCaseDetail {
    const membership = this.membershipFor(record)
    const summary = this.summaryForMembership(record, membership)
    return {
      case: summary,
      threads: membership.threads,
      logs: this.store.listLogs(record.id).map(toClaraLog),
    }
  }

  private summaryForMembership(record: CaseRecord, membership: Membership): ClaraCaseSummary {
    return {
      id: record.id,
      spaceID: record.spaceID,
      name: record.name,
      description: record.description,
      createdBy: record.createdBy,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      ...(record.closedAt !== undefined ? { closedAt: record.closedAt } : {}),
      explicitThreadCount: membership.explicitThreadCount,
      threadCount: membership.threads.length,
      logCount: this.store.countLogs(record.id),
    }
  }

  private membershipFor(record: CaseRecord): Membership {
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
        explicit: true,
        order: order++,
      }
      nodes.set(key, node)
      explicitRoots.push(node)
    }

    for (const root of explicitRoots) {
      this.tree.request(root.harnessID, root.adapterThreadID)
      this.walkDescendants(root, root, 1, new Set([root.key]), nodes, () => order++)
    }

    const ordered = [...nodes.values()].sort((left, right) => left.order - right.order)
    const threads = ordered.map((node) => this.toClaraThread(node, record.spaceID))
    return {
      threads,
      explicitThreadCount: ordered.filter((node) => node.explicit).length,
    }
  }

  private walkDescendants(
    root: MembershipNode,
    parent: MembershipNode,
    depth: number,
    visited: Set<string>,
    nodes: Map<string, MembershipNode>,
    nextOrder: () => number
  ): void {
    const { harnessID } = parent
    const children = this.harness.metadata
      .childThreadIds(harnessID, parent.adapterThreadID)
      .map((threadID) => ({
        threadID,
        updatedAt: this.tree.live(harnessID, threadID)?.time.updated,
      }))
      .sort((left, right) => (right.updatedAt ?? 0) - (left.updatedAt ?? 0))
    for (const { threadID } of children) {
      const key = threadKey(harnessID, threadID)
      if (visited.has(key)) continue
      visited.add(key)

      let node = nodes.get(key)
      if (!node) {
        const publicThreadID = this.harness.metadata.publicIdForThread(harnessID, threadID)
        if (!publicThreadID) continue
        const info = this.harness.metadata.threadInfoForPublicId(publicThreadID)
        node = {
          key,
          harnessID,
          adapterThreadID: threadID,
          publicThreadID,
          ...(info ? { info } : {}),
          explicit: false,
          order: nextOrder(),
        }
        nodes.set(key, node)
      }

      if (node.inheritedDepth === undefined || depth < node.inheritedDepth) {
        node.inheritedFrom = { harnessID: root.harnessID, threadID: root.publicThreadID }
        node.inheritedDepth = depth
      }

      if (node.explicit) continue
      this.walkDescendants(root, node, depth + 1, visited, nodes, nextOrder)
    }
  }

  private toClaraThread(node: MembershipNode, caseSpaceID: string): ClaraCaseThread {
    const info = node.info
    const live = this.tree.live(node.harnessID, node.adapterThreadID)
    const spaceID = info?.spaceID ?? live?.spaceID ?? caseSpaceID
    const projectID = info?.projectID ?? live?.projectID
    const title = info?.title?.trim() || live?.title?.trim() || 'Untitled thread'
    const archived = info?.archivedAt !== undefined || live?.time.archived != null
    const updatedAt = Math.max(live?.time.updated ?? 0, info?.updatedAt ?? 0) || undefined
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
