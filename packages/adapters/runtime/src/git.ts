import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import type {
  ClaraFileDiff,
  ClaraRepository,
  ClaraVcsBaseOutput,
  ClaraVcsDiffOutput,
  ClaraVcsFileStatus,
  ClaraVcsGetOutput,
  ClaraVcsRemote,
  ClaraVcsStatusOutput,
  ClaraVcsSummaryOutput,
  GitCommit,
} from '@clara/api-contract'
import { AdapterError } from './errors.ts'
import { CREATED_LOG_ARGS, resolveLocalBase, SWITCHES_LOG_ARGS } from './local-base.ts'

const run = promisify(execFile)
const TIMEOUT_MS = 10_000
const MAX_BUFFER = 8 * 1024 * 1024
const MAX_PATCH_CHARS = 2 * 1024 * 1024
const MAX_UNTRACKED_FILES = 50
const MAX_TEXT_CHANGES = 200
/** Renames, binary files, and the like. They carry no lines, so more of them fit. */
const MAX_TEXTLESS_CHANGES = 1000
const COMMIT_COUNT = 10
const GIT_LOG_FORMAT = '%H%x1f%an%x1f%ae%x1f%aI%x1f%s%x1f%b%x1e'
const FIELD_SEPARATOR = '\x1f'
const RECORD_SEPARATOR = '\x1e'
const HASH_PATTERN = /^[0-9a-f]{7,40}$/
const BASE_REF_PATTERN = /^[0-9a-f]{4,64}$/i

type GitResult = {
  ok: boolean
  stdout: string
  stderr: string
  spawnError?: string
}

async function git(directory: string, args: string[]): Promise<GitResult> {
  try {
    const { stdout, stderr } = await run('git', args, {
      cwd: directory,
      timeout: TIMEOUT_MS,
      maxBuffer: MAX_BUFFER,
    })
    return { ok: true, stdout, stderr }
  } catch (cause) {
    const failed = cause as { stdout?: unknown; stderr?: unknown; code?: unknown }
    return {
      ok: false,
      stdout: typeof failed.stdout === 'string' ? failed.stdout : '',
      stderr: typeof failed.stderr === 'string' ? failed.stderr : '',
      ...(typeof failed.code === 'string' ? { spawnError: failed.code } : {}),
    }
  }
}

export async function isGitRepository(directory: string): Promise<boolean> {
  const result = await git(directory, ['rev-parse', '--is-inside-work-tree'])
  if (result.spawnError) {
    throw new AdapterError(
      502,
      'vcs_unavailable',
      `Could not inspect the Git working tree (${result.spawnError})`
    )
  }
  return result.ok && result.stdout.trim() === 'true'
}

export async function vcsInfo(directory: string): Promise<ClaraVcsGetOutput> {
  if (!(await isGitRepository(directory))) {
    return { location: { directory }, data: { branch: {} } }
  }
  const [current, defaultBranch] = await Promise.all([
    git(directory, ['rev-parse', '--abbrev-ref', 'HEAD']),
    defaultBranchName(directory),
  ])
  const name = current.ok ? current.stdout.trim() : ''
  let detached: string | undefined
  let unbornBranch: string | undefined
  if (!name || name === 'HEAD') {
    const head = await git(directory, ['rev-parse', '--short=7', 'HEAD'])
    const hash = head.ok ? head.stdout.trim() : ''
    if (HASH_PATTERN.test(hash)) detached = hash.slice(0, 7)
    else {
      const symbolic = await git(directory, ['symbolic-ref', '--short', 'HEAD'])
      unbornBranch = symbolic.ok ? symbolic.stdout.trim() : ''
    }
  }
  const defaultName = defaultBranch ?? unbornBranch
  return {
    location: { directory },
    data: {
      provider: 'git',
      branch: {
        ...(name && name !== 'HEAD' ? { current: name } : {}),
        ...(defaultName ? { default: defaultName } : {}),
        ...(detached ? { detached } : {}),
      },
    },
  }
}

export async function vcsBase(directory: string): Promise<ClaraVcsBaseOutput> {
  if (!(await isGitRepository(directory))) {
    return { location: { directory }, data: null }
  }
  const head = await git(directory, ['rev-parse', '--verify', 'HEAD'])
  if (!head.ok) return { location: { directory }, data: null }
  const local = await localBase(directory)
  const branch = local?.name ?? (await defaultBranchName(directory)) ?? 'main'
  const mergeBase = await git(directory, [
    'merge-base',
    'HEAD',
    local ? `refs/heads/${branch}` : branch,
  ])
  if (!mergeBase.ok || !mergeBase.stdout.trim()) {
    return { location: { directory }, data: null }
  }
  return {
    location: { directory },
    data: { name: branch, ref: mergeBase.stdout.trim(), source: local?.source ?? 'default' },
  }
}

/** The local branch this checkout's work started from. */
async function localBase(directory: string) {
  const [head, branches, defaultBranch, commonDir] = await Promise.all([
    git(directory, ['symbolic-ref', '--short', '-q', 'HEAD']),
    git(directory, ['for-each-ref', '--format=%(refname:short)', 'refs/heads']),
    defaultBranchName(directory),
    git(directory, ['rev-parse', '--git-common-dir']),
  ])
  const current = head.stdout.trim() || undefined
  const primary = `--git-dir=${commonDir.stdout.trim()}`
  const [created, switches, primarySwitches, primaryHead] = await Promise.all([
    current ? git(directory, [...CREATED_LOG_ARGS, `refs/heads/${current}`, '--']) : undefined,
    git(directory, [...SWITCHES_LOG_ARGS, 'HEAD', '--']),
    git(directory, [primary, ...SWITCHES_LOG_ARGS, 'HEAD', '--']),
    git(directory, [primary, 'symbolic-ref', '--short', '-q', 'HEAD']),
  ])
  return resolveLocalBase({
    current,
    defaultBranch,
    localBranches: branches.stdout.split(/\r?\n/).filter(Boolean),
    created: created?.stdout ?? '',
    switches: switches.stdout,
    primarySwitches: primarySwitches.stdout,
    primaryBranch: primaryHead.stdout.trim() || undefined,
  })
}

export async function vcsSummary(directory: string): Promise<ClaraVcsSummaryOutput> {
  if (!(await isGitRepository(directory))) {
    return { location: { directory }, data: null }
  }
  const [info, baseOutput, status, worktreeName] = await Promise.all([
    vcsInfo(directory),
    vcsBase(directory),
    git(directory, ['status', '--porcelain=v1', '--untracked-files=all', '-z']),
    linkedWorktreeName(directory),
  ])
  const base = baseOutput.data
  const changedFiles = status.ok ? statusEntryCount(status.stdout) : null
  const [ahead, behind, remote] = await Promise.all([
    base && HASH_PATTERN.test(base.ref) ? aheadCount(directory, base.ref) : null,
    base ? behindCount(directory, base.name) : null,
    primaryRemote(directory, info.data.branch.current),
  ])
  return {
    location: { directory },
    data: {
      provider: 'git',
      branch: info.data.branch,
      base,
      dirty: changedFiles === null ? null : changedFiles > 0,
      changedFiles,
      ahead,
      behind,
      worktreeName,
      remote,
    },
  }
}

async function linkedWorktreeName(directory: string): Promise<string | null> {
  const result = await git(directory, [
    'rev-parse',
    '--show-toplevel',
    '--git-dir',
    '--git-common-dir',
  ])
  if (!result.ok) return null
  const [toplevel, gitDir, commonDir] = result.stdout.split(/\r?\n/)
  if (!toplevel || !gitDir || !commonDir) return null
  if (resolve(directory, gitDir) === resolve(directory, commonDir)) return null
  return basename(toplevel)
}

async function primaryRemote(
  directory: string,
  branch: string | undefined
): Promise<ClaraVcsRemote | null> {
  const listed = await git(directory, ['remote'])
  if (!listed.ok) return null
  const names = listed.stdout
    .split(/\r?\n/)
    .map((name) => name.trim())
    .filter(Boolean)
  if (names.length === 0) return null

  let name: string | undefined
  if (branch) {
    const tracking = await git(directory, ['config', '--get', `branch.${branch}.remote`])
    const trackingName = tracking.ok ? tracking.stdout.trim() : ''
    if (trackingName && trackingName !== '.' && names.includes(trackingName)) {
      name = trackingName
    }
  }
  name ??= names.includes('origin') ? 'origin' : names[0]

  const [fetchResult, pushResult] = await Promise.all([
    git(directory, ['remote', 'get-url', name]),
    git(directory, ['remote', 'get-url', '--push', name]),
  ])
  if (!fetchResult.ok) return null
  const fetch = sanitizeRemoteUrl(fetchResult.stdout)
  if (!fetch) return null
  const push = pushResult.ok ? sanitizeRemoteUrl(pushResult.stdout) : ''
  return { name, fetch, push: push || fetch }
}

/**
 * What identifies this folder's repository on any machine: its `origin`, or
 * the only remote, plus the folder's path inside the repository. Unlike
 * `primaryRemote` it ignores the checked-out branch, so it stays stable.
 */
export async function repositoryInfo(directory: string): Promise<ClaraRepository | undefined> {
  const [listed, prefix] = await Promise.all([
    git(directory, ['remote']),
    git(directory, ['rev-parse', '--show-prefix']),
  ])
  if (!listed.ok || !prefix.ok) return undefined
  const name = identityRemote(listed.stdout.split(/\r?\n/).map((line) => line.trim()))
  if (!name) return undefined
  const url = await git(directory, ['remote', 'get-url', name])
  return url.ok ? toRepository(url.stdout, prefix.stdout) : undefined
}

/** `origin`, else the only remote. Several without an `origin` are ambiguous. */
export function identityRemote(names: readonly string[]): string | undefined {
  const remotes = names.filter(Boolean)
  if (remotes.includes('origin')) return 'origin'
  return remotes.length === 1 ? remotes[0] : undefined
}

export function toRepository(url: string, prefix: string): ClaraRepository | undefined {
  const remote = sanitizeRemoteUrl(url)
  if (!remote) return undefined
  const subpath = prefix.trim().replace(/\/+$/, '')
  return { remote, ...(subpath ? { subpath } : {}) }
}

export function sanitizeRemoteUrl(value: string): string {
  const trimmed = value.trim()
  if (!trimmed) return ''
  try {
    const url = new URL(trimmed)
    if (url.protocol === 'http:' || url.protocol === 'https:') {
      url.username = ''
      url.password = ''
      return url.href
    }
  } catch {
    // SCP-style remotes such as git@github.com:owner/repository.git are not URLs.
  }
  return trimmed
}

function statusEntryCount(value: string): number {
  const tokens = value.split('\0')
  let count = 0
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]
    if (!token) continue
    count += 1
    const code = token.slice(0, 2)
    if (code.includes('R') || code.includes('C')) index += 1
  }
  return count
}

async function aheadCount(directory: string, ref: string): Promise<number | null> {
  return revListCount(directory, `${ref}..HEAD`)
}

async function behindCount(directory: string, baseBranch: string): Promise<number | null> {
  if (!baseBranch) return null
  return revListCount(directory, `HEAD..${baseBranch}`)
}

async function revListCount(directory: string, range: string): Promise<number | null> {
  const result = await git(directory, ['rev-list', '--count', range])
  if (!result.ok) return null
  const value = result.stdout.trim()
  if (!/^\d+$/.test(value)) return null
  const count = Number(value)
  return Number.isSafeInteger(count) ? count : null
}

export async function vcsStatus(directory: string): Promise<ClaraVcsStatusOutput> {
  if (!(await isGitRepository(directory))) {
    return { location: { directory }, data: [] }
  }
  const status = await git(directory, ['status', '--porcelain=v1', '--untracked-files=all', '-z'])
  const tracked = await numstat(directory)
  const files = new Map<string, ClaraVcsFileStatus>()
  const tokens = status.stdout.split('\0')

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]
    if (!token) continue
    const code = token.slice(0, 2)
    const file = token.slice(3)
    if (!file) continue
    if (code.includes('R') || code.includes('C')) index += 1
    const entryType = code.includes('?') ? 'added' : code.includes('D') ? 'deleted' : 'modified'
    const counts = tracked.get(file)
    files.set(file, {
      file,
      additions:
        counts?.additions ?? (entryType === 'added' ? countLines(join(directory, file)) : 0),
      deletions: counts?.deletions ?? 0,
      status: entryType,
    })
  }

  return {
    location: { directory },
    data: [...files.values()].sort((a, b) => a.file.localeCompare(b.file)),
  }
}

export async function vcsDiff(
  directory: string,
  input: { mode: 'working' | 'branch' | 'committed'; base?: string; context?: number }
): Promise<ClaraVcsDiffOutput> {
  if (!(await isGitRepository(directory))) {
    return { location: { directory }, data: [] }
  }
  const context = Math.min(Math.max(input.context ?? 3, 0), 20)
  const base = input.base ?? (await defaultBranchName(directory)) ?? 'HEAD'
  const args = [
    '-c',
    'core.quotepath=false',
    'diff',
    '--no-color',
    '--no-ext-diff',
    `--unified=${context}`,
  ]

  if (input.mode === 'committed') args.push(`${base}..HEAD`)
  else if (input.mode === 'branch') args.push(base)
  else {
    const head = await git(directory, ['rev-parse', '--verify', 'HEAD'])
    if (head.ok) args.push('HEAD')
  }

  const diff = await git(directory, args)
  const entries = parsePatch(diff.stdout)
  if (input.mode !== 'committed') {
    for (const untracked of await untrackedPatches(directory)) entries.push(untracked)
  }
  return {
    location: { directory },
    data: limitChanges(mergePatches(entries)),
  }
}

export async function gitLog(directory: string, input: { base: string }): Promise<GitCommit[]> {
  if (!BASE_REF_PATTERN.test(input.base)) {
    throw new AdapterError(400, 'invalid_request', 'A base commit hash is required')
  }
  const args = [
    'log',
    `${input.base}..HEAD`,
    '-n',
    String(COMMIT_COUNT),
    `--format=${GIT_LOG_FORMAT}`,
  ]
  const result = await git(directory, args)
  if (!result.ok) {
    if (/does not have any commits|no commits yet|unknown revision/i.test(result.stderr)) return []
    return []
  }
  return parseGitLog(result.stdout).slice(0, COMMIT_COUNT)
}

async function defaultBranchName(directory: string): Promise<string | undefined> {
  const remote = await git(directory, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'])
  if (remote.ok && remote.stdout.trim()) return remote.stdout.trim().replace(/^origin\//, '')
  const config = await git(directory, ['config', '--get', 'init.defaultBranch'])
  if (config.ok && config.stdout.trim()) return config.stdout.trim()
  for (const candidate of ['main', 'master']) {
    const exists = await git(directory, ['rev-parse', '--verify', candidate])
    if (exists.ok) return candidate
  }
  return undefined
}

async function numstat(
  directory: string
): Promise<Map<string, { additions: number; deletions: number }>> {
  const result = await git(directory, ['diff', '--numstat', 'HEAD'])
  const map = new Map<string, { additions: number; deletions: number }>()
  if (!result.ok) return map
  for (const line of result.stdout.split('\n')) {
    const [added, deleted, ...pathParts] = line.split('\t')
    const file = pathParts.join('\t')
    if (!file) continue
    map.set(file, {
      additions: Number.isFinite(Number(added)) ? Number(added) : 0,
      deletions: Number.isFinite(Number(deleted)) ? Number(deleted) : 0,
    })
  }
  return map
}

function parsePatch(value: string): ClaraFileDiff[] {
  const patches: ClaraFileDiff[] = []
  const chunks = value.split(/\n(?=diff --git )/)
  for (const chunk of chunks) {
    if (!chunk.startsWith('diff --git ')) continue
    const hunks = chunk.indexOf('\n@@ ')
    const header = (hunks < 0 ? chunk : chunk.slice(0, hunks)).split('\n')
    const file = patchPath(header)
    if (!file) continue
    const status = header.some((line) => line.startsWith('new file mode'))
      ? 'added'
      : header.some((line) => line.startsWith('deleted file mode'))
        ? 'deleted'
        : 'modified'
    let additions = 0
    let deletions = 0
    for (const line of hunks < 0 ? [] : chunk.slice(hunks + 1).split('\n')) {
      if (line.startsWith('+')) additions += 1
      if (line.startsWith('-')) deletions += 1
    }
    patches.push({ file, patch: chunk.slice(0, MAX_PATCH_CHARS), additions, deletions, status })
  }
  return patches
}

/** Binary, empty, renamed, and mode-only changes have no `---` or `+++` line. */
function patchPath(header: readonly string[]): string | undefined {
  const after = (prefix: string) =>
    header
      .find((line) => line.startsWith(prefix))
      ?.slice(prefix.length)
      // Git ends a path that contains spaces with a tab here.
      .replace(/\t$/, '')
  const renamed = after('rename to ')
  if (renamed) return unquoteGitPath(renamed)
  const plus = after('+++ ')
  const raw = plus && plus !== '/dev/null' ? plus : (after('--- ') ?? sharedPath(header[0] ?? ''))
  if (!raw || raw === '/dev/null') return undefined
  return unquoteGitPath(raw).replace(/^[ab]\//, '')
}

/** Without a rename, `diff --git a/x b/x` names one path twice. */
function sharedPath(line: string): string {
  const names = line.slice('diff --git '.length)
  return names.slice((names.length + 1) / 2)
}

function unquoteGitPath(value: string): string {
  if (!value.startsWith('"') || !value.endsWith('"')) return value
  return value
    .slice(1, -1)
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\')
    .replace(/\\t/g, '\t')
    .replace(/\\n/g, '\n')
}

async function untrackedPatches(directory: string): Promise<ClaraFileDiff[]> {
  const result = await git(directory, ['ls-files', '--others', '--exclude-standard', '-z'])
  if (!result.ok) return []
  const patches: ClaraFileDiff[] = []
  const files = result.stdout.split('\0').filter(Boolean).slice(0, MAX_UNTRACKED_FILES)
  for (const file of files) {
    const content = readTextFile(join(directory, file))
    if (content === undefined) {
      // A trailing slash is a nested repository, not a file.
      if (file.endsWith('/')) continue
      patches.push({
        file,
        patch: `diff --git a/${file} b/${file}\nnew file mode 100644`,
        additions: 0,
        deletions: 0,
        status: 'added',
      })
      continue
    }
    const lines = content.split('\n')
    if (lines.at(-1) === '') lines.pop()
    const body = lines.map((line) => `+${line}`).join('\n')
    patches.push({
      file,
      patch: [
        `diff --git a/${file} b/${file}`,
        'new file mode 100644',
        '--- /dev/null',
        `+++ b/${file}`,
        `@@ -0,0 +1,${lines.length} @@`,
        body,
      ].join('\n'),
      additions: lines.length,
      deletions: 0,
      status: 'added',
    })
  }
  return patches
}

function readTextFile(path: string): string | undefined {
  try {
    const content = readFileSync(path, 'utf8')
    if (content.includes('\0') || content.length > 256 * 1024) return undefined
    return content
  } catch {
    return undefined
  }
}

function countLines(path: string): number {
  const content = readTextFile(path)
  if (content === undefined) return 0
  return content.split('\n').filter((line) => line.length > 0).length
}

/** Limit each kind apart, so a large move cannot push edited files out. */
function limitChanges(entries: readonly ClaraFileDiff[]): ClaraFileDiff[] {
  let text = 0
  let textless = 0
  return entries.filter((entry) =>
    entry.additions + entry.deletions > 0
      ? ++text <= MAX_TEXT_CHANGES
      : ++textless <= MAX_TEXTLESS_CHANGES
  )
}

function mergePatches(entries: ClaraFileDiff[]): ClaraFileDiff[] {
  const byFile = new Map<string, ClaraFileDiff>()
  for (const entry of entries) byFile.set(entry.file, entry)
  return [...byFile.values()].sort((a, b) => a.file.localeCompare(b.file))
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
