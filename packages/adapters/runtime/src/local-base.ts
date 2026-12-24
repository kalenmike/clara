/**
 * Work out which local branch a checkout's work started from. Clara compares
 * work with that branch, never its remote copy, so commits that are merged
 * locally but not pushed count as merged.
 */

/** What Git recorded about a checkout, gathered by each adapter in its own way. */
export type LocalBaseFacts = {
  current?: string
  /** The repository's default branch name, without a remote prefix. */
  defaultBranch?: string
  /** Short names of every local branch. */
  localBranches: readonly string[]
  /** `git log -g` lines that record how the current branch was created. */
  created: string
  /** `git log -g` lines for branch switches in this checkout. */
  switches: string
  /** The same for the primary checkout, whose HEAD new worktrees start from. */
  primarySwitches: string
  /** The branch the primary checkout has out now. */
  primaryBranch?: string
}

const REFLOG_FORMAT = '%H%x09%gd%x09%gs'
const REFLOG_OPTIONS = [
  'log',
  '-g',
  '-n',
  '1000',
  '--no-color',
  '--no-show-signature',
  '--date=unix',
  `--format=${REFLOG_FORMAT}`,
]

/** Arguments that list a branch's creation entry. */
export const CREATED_LOG_ARGS: readonly string[] = [
  ...REFLOG_OPTIONS,
  '--grep-reflog=^branch: Created from',
]

/** Arguments that list the branch switches of a checkout. */
export const SWITCHES_LOG_ARGS: readonly string[] = [
  ...REFLOG_OPTIONS,
  '--grep-reflog=^checkout: moving from',
]

type ReflogEntry = { hash: string; time: number; subject: string }
type Switch = { hash: string; time: number; from: string; to: string }

export function resolveLocalBase(
  facts: LocalBaseFacts
): { name: string; source: 'reflog' | 'default' } | undefined {
  const local = new Set(facts.localBranches)
  const started = startingBranch(facts, local)
  if (started) return { name: started, source: 'reflog' }

  const fallback = [facts.defaultBranch, 'main', 'master'].find((name) => name && local.has(name))
  return fallback ? { name: fallback, source: 'default' } : undefined
}

function startingBranch(facts: LocalBaseFacts, local: ReadonlySet<string>): string | undefined {
  const { current } = facts
  // The default branch is a base, not work that started from another branch.
  if (!current || current === facts.defaultBranch) return undefined
  const created = parseReflog(facts.created).at(-1)
  if (!created) return undefined

  const usable = (name: string | undefined) =>
    name && name !== current && local.has(name) ? name : undefined

  const source = created.subject.replace(/^branch: Created from /, '')
  const named = localName(source, local)
  // A checkout of its own remote copy says nothing about where the work began.
  if (named === current) return undefined
  if (usable(named)) return named

  // `git switch -c` records only HEAD. The switch beside it names the branch.
  const own = parseSwitches(facts.switches).findLast(
    (entry) => entry.to === current && entry.hash === created.hash
  )
  if (own) return usable(own.from)

  // A worktree starts from whatever the primary checkout had out at that time.
  const primary = parseSwitches(facts.primarySwitches)
  const before = primary.find((entry) => entry.time <= created.time)
  // Without any switch it has had the same branch out all along.
  return usable(before?.to ?? primary.at(-1)?.from ?? facts.primaryBranch)
}

/** `origin/topic` and full refs name the local branch of the same name. */
function localName(source: string, local: ReadonlySet<string>): string {
  if (local.has(source)) return source
  const short = source.replace(/^refs\/(?:heads|remotes)\//, '')
  return local.has(short) ? short : short.replace(/^[^/]+\//, '')
}

/** Entries stay newest first, as Git prints them. */
function parseReflog(value: string): ReflogEntry[] {
  return value.split(/\r?\n/).flatMap((line) => {
    const match = /^([0-9a-f]{7,64})\t.*@\{(\d+)\}\t(.*)$/.exec(line.trim())
    return match ? [{ hash: match[1]!, time: Number(match[2]), subject: match[3]! }] : []
  })
}

function parseSwitches(value: string): Switch[] {
  return parseReflog(value).flatMap(({ hash, time, subject }) => {
    const match = /^checkout: moving from (\S+) to (\S+)$/.exec(subject)
    return match ? [{ hash, time, from: match[1]!, to: match[2]! }] : []
  })
}
