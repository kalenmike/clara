import { basename, resolve } from 'node:path'
import type { ClaraRepository, ClaraVcsRemote, GitCommit } from '@clara/api-contract'
import {
  CREATED_LOG_ARGS,
  identityRemote,
  resolveLocalBase,
  sanitizeRemoteUrl,
  SWITCHES_LOG_ARGS,
  toRepository,
} from '@clara/adapter-runtime'
import type { OpenCodeAccess } from './opencode.ts'

const GIT_LOG_FORMAT = '%H%x1f%an%x1f%ae%x1f%aI%x1f%s%x1f%b%x1e'
const COMMIT_COUNT = 10
const SHELL_TIMEOUT_MS = 10_000
const SHELL_POLL_MS = 150
const SHELL_POLL_LIMIT = Math.ceil(SHELL_TIMEOUT_MS / SHELL_POLL_MS) + 2
const FIELD_SEPARATOR = '\x1f'
const RECORD_SEPARATOR = '\x1e'
const HASH_PATTERN = /^[0-9a-f]{7,40}$/
const BASE_REF_PATTERN = /^[0-9a-f]{4,64}$/i
const BRANCH_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/
const COUNT_PATTERN = /^\d+$/

export type GitLogInput = {
  directory: string
  base: string
}

export type GitAheadInput = {
  directory: string
  baseRef?: string | null
}

export type GitBehindInput = {
  directory: string
  baseName?: string | null
}

export type ResolveBaseCommitInput = {
  directory: string
  ref?: string | null
}

type ShellCommandInput = {
  directory: string
  command: string
  label: string
}

/** Run the fixed git history command through OpenCode's shell API. */
export async function loadGitLog(
  gateway: OpenCodeAccess,
  input: GitLogInput,
  signal: AbortSignal
): Promise<GitCommit[]> {
  const result = await runShell(
    gateway,
    {
      directory: input.directory,
      command: gitLogCommand(input),
      label: 'git log',
    },
    signal
  )
  if (result.exit !== 0) {
    if (/does not have any commits|no commits yet/i.test(result.output)) return []
    const message = result.output.trim().split('\n').at(-1)
    throw new Error(message || `git log exited with status ${result.exit}`)
  }
  return parseGitLog(result.output).slice(0, COMMIT_COUNT)
}

/**
 * Resolve a branch or symbolic ref to the merge-base commit hash. An incoming
 * commit hash is returned as-is without a shell call; unsafe refs are rejected
 * before they can reach a shell command.
 */
export async function resolveBaseCommit(
  gateway: OpenCodeAccess,
  input: ResolveBaseCommitInput,
  signal: AbortSignal
): Promise<string | null> {
  const ref = input.ref
  if (!ref) return null
  if (BASE_REF_PATTERN.test(ref)) return ref
  if (!isSafeBranchName(ref)) return null
  try {
    const result = await runShell(
      gateway,
      {
        directory: input.directory,
        command: gitMergeBaseCommand(ref),
        label: 'git merge-base',
      },
      signal
    )
    if (result.exit !== 0) return null
    const commit = result.output.trim()
    return BASE_REF_PATTERN.test(commit) ? commit : null
  } catch (cause) {
    if (signal.aborted) throw cause
    return null
  }
}

/** Count commits unique to HEAD since the base, or null when unavailable. */
export async function loadAheadCount(
  gateway: OpenCodeAccess,
  input: GitAheadInput,
  signal: AbortSignal
): Promise<number | null> {
  const ref = input.baseRef
  if (!ref || !BASE_REF_PATTERN.test(ref)) return null
  return loadCommitCount(gateway, input.directory, gitAheadCommand(ref), signal)
}

/** Count commits on the base branch not reachable from HEAD, or null when unavailable. */
export async function loadBehindCount(
  gateway: OpenCodeAccess,
  input: GitBehindInput,
  signal: AbortSignal
): Promise<number | null> {
  const name = input.baseName
  if (!name || !isSafeBranchName(name)) return null
  return loadCommitCount(gateway, input.directory, gitBehindCommand(name), signal)
}

async function loadCommitCount(
  gateway: OpenCodeAccess,
  directory: string,
  command: string,
  signal: AbortSignal
): Promise<number | null> {
  try {
    const result = await runShell(
      gateway,
      {
        directory,
        command,
        label: 'git rev-list',
      },
      signal
    )
    if (result.exit !== 0) return null
    return parseCommitCount(result.output)
  } catch (cause) {
    if (signal.aborted) throw cause
    return null
  }
}

const LOCAL_BASE_MARKERS = {
  current: '__CLARA_BASE_CURRENT__',
  branches: '__CLARA_BASE_BRANCHES__',
  created: '__CLARA_BASE_CREATED__',
  switches: '__CLARA_BASE_SWITCHES__',
  primarySwitches: '__CLARA_BASE_PRIMARY__',
  primaryBranch: '__CLARA_BASE_PRIMARY_BRANCH__',
  end: '__CLARA_BASE_DONE__',
} as const

/** Find the local branch the checkout's work started from, or null when unknown. */
export async function loadLocalBase(
  gateway: OpenCodeAccess,
  input: { directory: string; defaultBranch: string | undefined },
  signal: AbortSignal
): Promise<{ name: string; source: 'reflog' | 'default' } | null> {
  try {
    const result = await runShell(
      gateway,
      { directory: input.directory, command: gitLocalBaseCommand(), label: 'git local base' },
      signal
    )
    if (result.exit !== 0) return null
    return parseLocalBase(result.output, input.defaultBranch) ?? null
  } catch (cause) {
    if (signal.aborted) throw cause
    return null
  }
}

/** A fixed command: branch names stay inside Git and never enter the shell text. */
export function gitLocalBaseCommand(): string {
  const quoted = (args: readonly string[]) => args.map((arg) => `'${arg}'`).join(' ')
  const switches = quoted(SWITCHES_LOG_ARGS)
  return [
    `echo ${LOCAL_BASE_MARKERS.current}`,
    'git symbolic-ref --short -q HEAD 2>/dev/null || true',
    `echo ${LOCAL_BASE_MARKERS.branches}`,
    "git for-each-ref '--format=%(refname:short)' refs/heads 2>/dev/null || true",
    `echo ${LOCAL_BASE_MARKERS.created}`,
    `git ${quoted(CREATED_LOG_ARGS)} "$(git symbolic-ref -q HEAD)" -- 2>/dev/null || true`,
    `echo ${LOCAL_BASE_MARKERS.switches}`,
    `git ${switches} HEAD -- 2>/dev/null || true`,
    `echo ${LOCAL_BASE_MARKERS.primarySwitches}`,
    `git --git-dir="$(git rev-parse --git-common-dir)" ${switches} HEAD -- 2>/dev/null || true`,
    `echo ${LOCAL_BASE_MARKERS.primaryBranch}`,
    'git --git-dir="$(git rev-parse --git-common-dir)" symbolic-ref --short -q HEAD 2>/dev/null || true',
    `echo ${LOCAL_BASE_MARKERS.end}`,
  ].join('; ')
}

export function parseLocalBase(output: string, defaultBranch: string | undefined) {
  const text = output.replaceAll('\r\n', '\n')
  const section = (start: string, end: string) =>
    (text.split(`${start}\n`)[1] ?? '').split(end)[0]!.trim()
  const markers = LOCAL_BASE_MARKERS
  return resolveLocalBase({
    current: section(markers.current, markers.branches) || undefined,
    defaultBranch: defaultBranch?.replace(/^origin\//, ''),
    localBranches: section(markers.branches, markers.created).split('\n').filter(Boolean),
    created: section(markers.created, markers.switches),
    switches: section(markers.switches, markers.primarySwitches),
    primarySwitches: section(markers.primarySwitches, markers.primaryBranch),
    primaryBranch: section(markers.primaryBranch, markers.end) || undefined,
  })
}

export type GitSummaryInput = {
  directory: string
}

export type GitSummaryDetails = {
  detached?: string
  unbornBranch?: string
  worktreeName: string | null
  remote: ClaraVcsRemote | null
}

const SUMMARY_MARKERS = {
  ref: '__CLARA_VCS_REF__',
  head: '__CLARA_VCS_HEAD__',
  symbolic: '__CLARA_VCS_SYMBOLIC__',
  top: '__CLARA_VCS_TOP__',
  gitDir: '__CLARA_VCS_GITDIR__',
  commonDir: '__CLARA_VCS_COMMON__',
  upstream: '__CLARA_VCS_UPSTREAM__',
  remotes: '__CLARA_VCS_REMOTES__',
  end: '__CLARA_VCS_DONE__',
} as const

type SummarySection = Exclude<keyof typeof SUMMARY_MARKERS, 'end'>

/** Read detached, worktree, and primary-remote details through one shell call. */
export async function loadGitSummaryDetails(
  gateway: OpenCodeAccess,
  input: GitSummaryInput,
  signal: AbortSignal
): Promise<GitSummaryDetails> {
  try {
    const result = await runShell(
      gateway,
      {
        directory: input.directory,
        command: gitSummaryDetailsCommand(),
        label: 'git summary details',
      },
      signal
    )
    if (result.exit !== 0) return { worktreeName: null, remote: null }
    return parseGitSummaryDetails(result.output, input.directory)
  } catch (cause) {
    if (signal.aborted) throw cause
    return { worktreeName: null, remote: null }
  }
}

const REPOSITORY_PREFIX_MARKER = '__CLARA_REPO_PREFIX__'

/** The remote and subpath that identify this folder's repository, if any. */
export async function loadRepository(
  gateway: OpenCodeAccess,
  directory: string,
  signal: AbortSignal
): Promise<ClaraRepository | undefined> {
  try {
    const result = await runShell(
      gateway,
      { directory, command: repositoryCommand(), label: 'git repository identity' },
      signal
    )
    return result.exit === 0 ? parseRepository(result.output) : undefined
  } catch (cause) {
    if (signal.aborted) throw cause
    return undefined
  }
}

function repositoryCommand(): string {
  return `git remote -v 2>/dev/null || true; echo "${REPOSITORY_PREFIX_MARKER}$(git rev-parse --show-prefix 2>/dev/null)"`
}

export function parseRepository(output: string): ClaraRepository | undefined {
  const remotes = new Map<string, string>()
  let prefix = ''
  for (const line of output.split(/\r?\n/)) {
    if (line.startsWith(REPOSITORY_PREFIX_MARKER)) {
      prefix = line.slice(REPOSITORY_PREFIX_MARKER.length)
      continue
    }
    const match = /^(\S+)\t(.*) \(fetch\)/.exec(line)
    if (match?.[1] && match[2] && !remotes.has(match[1])) remotes.set(match[1], match[2])
  }
  const name = identityRemote([...remotes.keys()])
  return name ? toRepository(remotes.get(name) ?? '', prefix) : undefined
}

export function gitSummaryDetailsCommand(): string {
  return [
    `echo ${SUMMARY_MARKERS.ref}`,
    'git rev-parse --abbrev-ref HEAD 2>/dev/null || true',
    `echo ${SUMMARY_MARKERS.head}`,
    'git rev-parse --short=7 HEAD 2>/dev/null || true',
    `echo ${SUMMARY_MARKERS.symbolic}`,
    'git symbolic-ref --short HEAD 2>/dev/null || true',
    `echo ${SUMMARY_MARKERS.top}`,
    'git rev-parse --show-toplevel 2>/dev/null || true',
    `echo ${SUMMARY_MARKERS.gitDir}`,
    'git rev-parse --git-dir 2>/dev/null || true',
    `echo ${SUMMARY_MARKERS.commonDir}`,
    'git rev-parse --git-common-dir 2>/dev/null || true',
    `echo ${SUMMARY_MARKERS.upstream}`,
    "git rev-parse --abbrev-ref --symbolic-full-name '@{upstream}' 2>/dev/null || true",
    `echo ${SUMMARY_MARKERS.remotes}`,
    'git remote -v 2>/dev/null || true',
    `echo ${SUMMARY_MARKERS.end}`,
  ].join('; ')
}

const SUMMARY_MARKER_KEYS = Object.keys(SUMMARY_MARKERS) as (keyof typeof SUMMARY_MARKERS)[]

export function parseGitSummaryDetails(output: string, directory: string): GitSummaryDetails {
  const sections: Record<SummarySection, string[]> = {
    ref: [],
    head: [],
    symbolic: [],
    top: [],
    gitDir: [],
    commonDir: [],
    upstream: [],
    remotes: [],
  }
  let current: SummarySection | null = null
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim()
    const marker = SUMMARY_MARKER_KEYS.find((key) => SUMMARY_MARKERS[key] === line)
    if (marker) {
      current = marker === 'end' ? null : marker
      continue
    }
    if (current && line) sections[current].push(line)
  }

  const first = (section: SummarySection) => sections[section][0] ?? ''
  const ref = first('ref')
  const head = first('head')
  const symbolic = first('symbolic')
  const detached = ref === 'HEAD' && HASH_PATTERN.test(head) ? head.slice(0, 7) : undefined
  const unbornBranch = !detached && (!ref || ref === 'HEAD') && symbolic ? symbolic : undefined

  const top = first('top')
  const gitDir = first('gitDir')
  const commonDir = first('commonDir')
  const worktreeName =
    top && gitDir && commonDir && resolve(directory, gitDir) !== resolve(directory, commonDir)
      ? basename(top)
      : null

  const remotes = new Map<string, { fetch?: string; push?: string }>()
  for (const line of sections.remotes) {
    const match = /^(\S+)\t(.*) \((fetch|push)\)$/.exec(line)
    if (!match) continue
    const [, name, url, kind] = match
    if (!name || url === undefined) continue
    const entry = remotes.get(name) ?? {}
    if (kind === 'fetch') entry.fetch ??= url
    else entry.push ??= url
    remotes.set(name, entry)
  }

  const upstream = first('upstream')
  const names = [...remotes.keys()]
  const tracking = names
    .filter((name) => upstream === name || upstream.startsWith(`${name}/`))
    .sort((left, right) => right.length - left.length)[0]
  const primary = tracking ?? (remotes.has('origin') ? 'origin' : names[0])
  const remoteEntry = primary ? remotes.get(primary) : undefined
  const fetch = sanitizeRemoteUrl(remoteEntry?.fetch ?? '')
  const push = sanitizeRemoteUrl(remoteEntry?.push ?? '') || fetch
  const remote: ClaraVcsRemote | null = primary && fetch ? { name: primary, fetch, push } : null

  return {
    ...(detached ? { detached } : {}),
    ...(unbornBranch ? { unbornBranch } : {}),
    worktreeName,
    remote,
  }
}

async function runShell(
  gateway: OpenCodeAccess,
  input: ShellCommandInput,
  signal: AbortSignal
): Promise<{ exit: number | undefined; output: string }> {
  const location = { directory: input.directory }
  const created = await gateway.client.shell.create(
    {
      location,
      command: input.command,
      cwd: input.directory,
      timeout: SHELL_TIMEOUT_MS,
    },
    { signal }
  )

  try {
    let status = created.data
    for (let attempt = 0; status.status === 'running' && attempt < SHELL_POLL_LIMIT; attempt += 1) {
      if (signal.aborted) throw new Error(`The ${input.label} request was cancelled`)
      await sleep(SHELL_POLL_MS)
      status = (await gateway.client.shell.get({ id: status.id, location }, { signal })).data
    }
    if (status.status === 'running') throw new Error(`${input.label} did not finish in time`)

    const output = (await gateway.client.shell.output({ id: status.id, location }, { signal })).data
    return { exit: status.exit, output: output.output }
  } finally {
    await gateway.client.shell
      .remove({ id: created.data.id, location }, { signal: AbortSignal.timeout(2_000) })
      .catch(() => undefined)
  }
}

export function gitLogCommand(input: { base: string }): string {
  if (!BASE_REF_PATTERN.test(input.base)) throw new Error('The base reference is not a commit hash')
  return `git log ${input.base}..HEAD -n ${COMMIT_COUNT} --format=${GIT_LOG_FORMAT}`
}

export function gitAheadCommand(ref: string): string {
  if (!BASE_REF_PATTERN.test(ref)) throw new Error('The base reference is not a commit hash')
  return `git rev-list --count ${ref}..HEAD`
}

export function gitBehindCommand(baseName: string): string {
  if (!isSafeBranchName(baseName)) throw new Error('The base branch name is not safe')
  return `git rev-list --count HEAD..${baseName}`
}

export function gitMergeBaseCommand(ref: string): string {
  if (!isSafeBranchName(ref)) throw new Error('The base reference is not safe')
  return `git merge-base HEAD ${ref}`
}

function isSafeBranchName(value: string): boolean {
  if (!BRANCH_NAME_PATTERN.test(value)) return false
  if (value.includes('..') || value.includes('//')) return false
  if (value.endsWith('/') || value.endsWith('.')) return false
  return !value.split('/').some((part) => !part || part.startsWith('.') || part.endsWith('.lock'))
}

export function parseCommitCount(value: string): number | null {
  const trimmed = value.trim()
  if (!COUNT_PATTERN.test(trimmed)) return null
  const count = Number.parseInt(trimmed, 10)
  return Number.isSafeInteger(count) ? count : null
}

export function parseGitLog(value: string): GitCommit[] {
  const commits: GitCommit[] = []
  for (const raw of value.split(RECORD_SEPARATOR)) {
    const record = raw.replace(/^\r?\n/, '').trimEnd()
    if (!record.trim()) continue
    const [hash, authorName, authorEmail, authoredAt, subject, ...body] =
      record.split(FIELD_SEPARATOR)
    if (!hash || !HASH_PATTERN.test(hash)) continue
    commits.push({
      hash,
      authorName: authorName?.trim() ?? '',
      authorEmail: authorEmail?.trim() ?? '',
      authoredAt: authoredAt?.trim() ?? '',
      subject: subject?.trim() ?? '',
      body: body.join(FIELD_SEPARATOR).trim(),
    })
  }
  return commits
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
