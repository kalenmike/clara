import type { ClaraThread, ClaraThreadMessageAssistant } from '@clara/api-contract'
import type { HarnessManager } from '../harness/manager.ts'
import type { HarnessConnection } from '../harness/types.ts'
import type { CasesSettings, SettingsStore } from '../store/settings.ts'
import {
  assistantText,
  createThread,
  deleteThread,
  latestAssistantMessage,
  patchThreadArchived,
  promptSynthetic,
} from './harness.ts'
import { caseSummaryMetadata } from './hygiene.ts'
import { CASE_JSON_SCHEMA, parseSummaryJson, type CaseSummaryPayload } from './schemas.ts'
import type { CaseRecord, CaseRevisionInput, CaseRevisionKind } from './store.ts'
import type { CaseTranscript } from './transcript.ts'

const DEFAULT_TIMEOUT_MS = 180_000
const CLEANUP_TIMEOUT_MS = 15_000

/** The configured summarizer target cannot be used; summaries pause. */
export class SummaryTargetError extends Error {
  readonly code = 'summary_target_unavailable'

  constructor(message: string) {
    super(message)
    this.name = 'SummaryTargetError'
  }
}

export type SummaryTarget = {
  harnessID: string
  harnessKind: string
  directory: string
  provider: string
  model: string
  locationID?: string
}

export type SummaryRequest = {
  record: CaseRecord
  kind: CaseRevisionKind
  transcript: CaseTranscript
  primary: ClaraThread
  /** The original intent revision, included in an outcome prompt. */
  intent?: string
}

export type SummaryResult =
  | {
      ok: true
      revision: CaseRevisionInput
      model: string
      provider: string
    }
  | {
      ok: false
      error: string
      raw?: string
      model?: string
      provider?: string
    }

export type CaseSummarizerOptions = {
  harness: HarnessManager
  settings: SettingsStore
  log: (message: string, detail?: unknown) => void
  timeoutMs?: number
  /** Register the hidden thread before the adapter can announce it. */
  onHiddenCreateStart?: () => void
  onHiddenCreateEnd?: () => void
  onHiddenThread?: (harnessID: string, threadID: string) => void
  /** Wait for the hidden thread's answer through the shared harness event hub. */
  waitForOutput: (
    harnessID: string,
    threadID: string,
    previousID: string | undefined,
    signal: AbortSignal
  ) => Promise<ClaraThreadMessageAssistant | undefined>
}

/**
 * Runs one revision in a hidden harness thread. The hub never holds provider
 * credentials and never falls back: an unusable configured target becomes a
 * warning so the owner can fix it, because a fallback would spend tokens on a
 * target they did not choose.
 */
export class CaseSummarizer {
  private readonly harness: HarnessManager
  private readonly settings: SettingsStore
  private readonly log: (message: string, detail?: unknown) => void
  private readonly timeoutMs: number
  private readonly waitForOutput: CaseSummarizerOptions['waitForOutput']
  private readonly onHiddenCreateStart?: () => void
  private readonly onHiddenCreateEnd?: () => void
  private readonly onHiddenThread?: (harnessID: string, threadID: string) => void

  constructor(options: CaseSummarizerOptions) {
    this.harness = options.harness
    this.settings = options.settings
    this.log = options.log
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
    this.waitForOutput = options.waitForOutput
    this.onHiddenCreateStart = options.onHiddenCreateStart
    this.onHiddenCreateEnd = options.onHiddenCreateEnd
    this.onHiddenThread = options.onHiddenThread
  }

  /**
   * Resolve the target without needing a transcript. A target failure is the
   * only error that pauses every summary, so the service asks before spending
   * a harness read on a configured adapter it cannot use.
   */
  assertTarget(record: CaseRecord): void {
    const settings = this.settings.getCases()
    if (settings.target === 'thread') {
      this.threadConnection(record)
      return
    }
    this.resolveFixedTarget(record, settings)
  }

  resolveTarget(record: CaseRecord, primary: ClaraThread): SummaryTarget {
    const settings = this.settings.getCases()
    if (settings.target === 'thread') {
      const connection = this.threadConnection(record)
      const model = primary.model
      if (!model?.id || !model.providerID) {
        throw new SummaryTargetError(
          'The case thread has no model, so the summary target cannot be resolved.'
        )
      }
      const location = this.findLocation(record, connection.harnessId)
      return {
        harnessID: connection.harnessId,
        harnessKind: connection.kind,
        directory: primary.location.directory,
        provider: model.providerID,
        model: model.id,
        ...(location ? { locationID: location.id } : {}),
      }
    }

    return this.resolveFixedTarget(record, settings)
  }

  private threadConnection(record: CaseRecord): HarnessConnection {
    if (!record.harnessID) {
      throw new SummaryTargetError(
        'The case thread has no adapter, so the summary target cannot be resolved.'
      )
    }
    const connection = this.harness.connection(record.harnessID)
    if (!connection) {
      throw new SummaryTargetError('The case thread adapter is no longer paired.')
    }
    if (!connection.online) {
      throw new SummaryTargetError(`The case thread adapter (${connection.label}) is offline.`)
    }
    return connection
  }

  async run(request: SummaryRequest, signal: AbortSignal): Promise<SummaryResult> {
    const target = this.resolveTarget(request.record, request.primary)
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(this.timeoutMs)])
    let thread: ClaraThread | undefined

    try {
      this.onHiddenCreateStart?.()
      try {
        thread = await createThread(
          this.harness,
          target.harnessID,
          {
            title: `Clara case summary: ${request.record.title ?? request.record.id}`,
            // Plan is the harness's read-only mode where available (Claude and
            // OpenCode enforce it). Pi does not enforce permissions, so the
            // prompt guard below remains the only tool restriction there.
            mode: 'plan',
            model: { id: target.model, providerID: target.provider },
            location: { directory: target.directory },
            permissions: [{ action: '*', resource: '*', effect: 'deny' }],
            metadata: caseSummaryMetadata(request.record.id, request.kind),
          },
          deadline
        )
      } catch (cause) {
        this.onHiddenCreateEnd?.()
        throw cause
      }
      if (!thread) {
        this.onHiddenCreateEnd?.()
        throw new Error('The summarizer did not create a hidden thread.')
      }
      this.onHiddenThread?.(target.harnessID, thread.id)
      this.onHiddenCreateEnd?.()
      this.harness.metadata.ensureThread(
        target.harnessID,
        thread.id,
        request.record.spaceID,
        request.record.projectID,
        target.locationID
      )
      this.harness.metadata.setAutomation(target.harnessID, thread.id, true, {
        caseID: request.record.id,
        revisionKind: request.kind,
      })
      this.harness.metadata.setTitle(
        target.harnessID,
        thread.id,
        thread.title ?? 'Clara case summary'
      )

      const first = await this.ask(target, thread.id, buildPrompt(request), deadline)
      let parsed = parseSummaryJson(request.kind, first)
      if (!parsed.ok) {
        const retry = await this.ask(
          target,
          thread.id,
          retryPrompt(request.kind, parsed.error),
          deadline,
          true
        )
        parsed = parseSummaryJson(request.kind, retry)
      }

      if (!parsed.ok) {
        return {
          ok: false,
          error: parsed.error,
          raw: parsed.raw,
          model: target.model,
          provider: target.provider,
        }
      }

      return {
        ok: true,
        revision: revisionFromPayload(parsed.value, request.kind, request.record.id),
        model: target.model,
        provider: target.provider,
      }
    } catch (cause) {
      if (cause instanceof SummaryTargetError) throw cause
      return {
        ok: false,
        error: errorMessage(cause),
        model: target.model,
        provider: target.provider,
      }
    } finally {
      if (thread) await this.cleanup(target.harnessID, thread.id)
    }
  }

  private async ask(
    target: SummaryTarget,
    threadID: string,
    text: string,
    signal: AbortSignal,
    expectNew = false
  ): Promise<string> {
    const before = expectNew
      ? await latestAssistantMessage(this.harness, target.harnessID, threadID, signal)
      : undefined
    await promptSynthetic(this.harness, target.harnessID, threadID, text, signal)
    const answer = await this.waitForOutput(target.harnessID, threadID, before?.id, signal)
    if (!answer) {
      throw new Error('The summarizer did not answer before the timeout.')
    }
    return assistantText(answer)
  }

  private async cleanup(harnessID: string, threadID: string): Promise<void> {
    const signal = AbortSignal.timeout(CLEANUP_TIMEOUT_MS)
    try {
      await deleteThread(this.harness, harnessID, threadID, signal)
      return
    } catch (cause) {
      this.log('could not delete a hidden case summary thread; archiving it', cause)
    }
    try {
      await patchThreadArchived(this.harness, harnessID, threadID, true, signal)
    } catch (cause) {
      this.log('could not archive a hidden case summary thread', cause)
    }
  }

  private resolveFixedTarget(record: CaseRecord, settings: CasesSettings): SummaryTarget {
    const adapterID = settings.adapterId.trim()
    if (!adapterID) {
      throw new SummaryTargetError('No summarizer adapter is configured.')
    }
    const connection = this.harness
      .list()
      .find((item) => item.adapterId === adapterID || item.harnessId === adapterID)
    if (!connection) {
      throw new SummaryTargetError('The configured summarizer adapter is not paired.')
    }
    if (!connection.online) {
      throw new SummaryTargetError(
        `The configured summarizer adapter (${connection.label}) is offline.`
      )
    }
    if (!settings.provider.trim() || !settings.model.trim()) {
      throw new SummaryTargetError('The configured summarizer provider and model are missing.')
    }
    const location = this.findLocation(record, connection.harnessId)
    if (!location) {
      throw new SummaryTargetError(
        'The configured summarizer adapter has no Location in this Case space. Link a project directory for it first.'
      )
    }
    return {
      harnessID: connection.harnessId,
      harnessKind: connection.kind,
      directory: location.directory,
      provider: settings.provider.trim(),
      model: settings.model.trim(),
      locationID: location.id,
    }
  }

  /** Prefer the Case project, then the Case space, then any linked location. */
  private findLocation(
    record: CaseRecord,
    harnessID: string
  ): { id: string; directory: string } | undefined {
    const spaces = this.harness.spaces
    if (record.projectID) {
      const location = spaces
        .locations(record.projectID)
        .find((item) => item.harnessID === harnessID)
      if (location) return { id: location.id, directory: location.directory }
    }
    if (record.spaceID) {
      for (const link of spaces.linksForSpace(record.spaceID)) {
        if (link.harness_id !== harnessID || !link.location_id) continue
        const location = spaces.location(link.location_id)
        if (location) return { id: location.id, directory: location.directory }
      }
    }
    for (const space of spaces.list()) {
      for (const project of spaces.projects(space.space.id)) {
        const location = spaces
          .locations(project.project.id)
          .find((item) => item.harnessID === harnessID)
        if (location) return { id: location.id, directory: location.directory }
      }
    }
    return undefined
  }
}

function buildPrompt(request: SummaryRequest): string {
  return [
    'You maintain a durable Case record for one Clara thread and its subthreads.',
    'Read the transcript below and write the requested structured summary.',
    'Do not use tools. Do not ask questions. Reply with exactly one JSON object and no prose.',
    '',
    'JSON schema:',
    CASE_JSON_SCHEMA[request.kind],
    '',
    'Transcript:',
    request.transcript.text,
  ].join('\n')
}

function retryPrompt(kind: CaseRevisionKind, error: string): string {
  return [
    `Your previous response was invalid: ${error}`,
    'Reply again with exactly one JSON object and no prose, matching this schema:',
    CASE_JSON_SCHEMA[kind],
  ].join('\n')
}

function revisionFromPayload(
  payload: CaseSummaryPayload,
  kind: CaseRevisionKind,
  caseID: string
): CaseRevisionInput {
  if (kind === 'intent' && 'intent' in payload) {
    return {
      caseID,
      kind,
      schemaVersion: payload.schemaVersion,
      summary: payload.summary,
      intent: payload.intent,
      scope: payload.scope,
      nonGoals: payload.nonGoals,
    }
  }
  if (kind === 'outcome' && 'outcome' in payload) {
    return {
      caseID,
      kind,
      schemaVersion: payload.schemaVersion,
      summary: payload.summary,
      outcome: payload.outcome,
      comparison: payload.comparison,
      completed: payload.completed,
      incomplete: payload.incomplete,
    }
  }
  return {
    caseID,
    kind,
    schemaVersion: payload.schemaVersion,
    summary: payload.summary,
    completed: 'completed' in payload ? payload.completed : [],
    incomplete: 'incomplete' in payload ? payload.incomplete : [],
  }
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}
