import { useState } from 'react'
import { Button } from '@clara/ui/components/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import { parseConventionalHeader, splitCommitBody, type GitCommit } from '@/features/git/use-git'
import { formatCommitDate } from '@/lib/format'
import { cn } from '@clara/ui/lib/utils'
import { ListItem, Text } from '@clara/ui/components/typography'
import { CaretRightIcon } from '@phosphor-icons/react'

const TYPE_COLOR: Record<string, string> = {
  feat: 'text-emerald-600 dark:text-emerald-400',
  fix: 'text-rose-600 dark:text-rose-400',
  docs: 'text-sky-600 dark:text-sky-400',
  refactor: 'text-violet-600 dark:text-violet-400',
  perf: 'text-orange-600 dark:text-orange-400',
  test: 'text-amber-600 dark:text-amber-400',
  build: 'text-cyan-600 dark:text-cyan-400',
  ci: 'text-cyan-600 dark:text-cyan-400',
  chore: 'text-slate-500 dark:text-slate-400',
  style: 'text-pink-600 dark:text-pink-400',
  revert: 'text-red-600 dark:text-red-400',
}

const SCOPE_COLOR = 'text-blue-600 dark:text-blue-400'

export function GitCommitRow({ commit }: { commit: GitCommit }) {
  const [open, setOpen] = useState(false)
  const header = parseConventionalHeader(commit.subject)
  const { message, coAuthors } = splitCommitBody(commit.body)

  return (
    <ListItem>
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="flex h-auto w-full items-baseline justify-start gap-1.5 rounded-control py-1 text-left font-normal outline-none transition-colors hover:state-hover aria-expanded:bg-none! focus-visible:ring-1 focus-visible:ring-ring max-md:py-2.5"
            data-navigation-disclosure=""
            data-navigation-item=""
          >
            <CaretRightIcon
              className={cn(
                'size-3 shrink-0 self-center text-muted-foreground transition-transform',
                open && 'rotate-90'
              )}
            />
            <Text
              as="span"
              variant="micro"
              font="mono"
              tone="muted"
              className="shrink-0"
              title={commit.hash}
            >
              {commit.hash.slice(0, 7)}
            </Text>
            <span className="min-w-0 flex-1 truncate" title={commit.subject}>
              {header ? <ConventionalSubject header={header} /> : commit.subject}
            </span>
          </Button>
        </CollapsibleTrigger>

        <CollapsibleContent>
          <div className="space-y-1.5 py-1.5 pl-4.5">
            <Detail label="Date" value={formatCommitDate(commit.authoredAt)} />
            <Detail label="Author" value={formatPerson(commit.authorName, commit.authorEmail)} />
            {coAuthors.length > 0 && (
              <div className="flex gap-1.5">
                <Text as="span" variant="inherit" tone="muted" className="w-14 shrink-0">
                  Co-authors
                </Text>
                <div className="min-w-0 space-y-0.5">
                  {coAuthors.map((author) => (
                    <Text
                      key={`${author.name}-${author.email}`}
                      variant="inherit"
                      className="break-words"
                    >
                      {formatPerson(author.name, author.email)}
                    </Text>
                  ))}
                </div>
              </div>
            )}
            {message && (
              <div className="space-y-0.5">
                <Text as="span" variant="inherit" tone="muted">
                  Message
                </Text>
                <Text
                  variant="inherit"
                  className="max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-popover bg-muted/50 p-1.5 leading-relaxed"
                >
                  {message}
                </Text>
              </div>
            )}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </ListItem>
  )
}

function ConventionalSubject({
  header,
}: {
  header: NonNullable<ReturnType<typeof parseConventionalHeader>>
}) {
  return (
    <>
      <Text
        as="span"
        variant="inherit"
        font="mono"
        weight="medium"
        className={TYPE_COLOR[header.type] ?? 'text-muted-foreground'}
      >
        {header.type}
      </Text>
      {header.scope && (
        <Text as="span" variant="inherit" font="mono" className="text-muted-foreground/70">
          (<span className={SCOPE_COLOR}>{header.scope}</span>)
        </Text>
      )}
      {header.breaking && (
        <Text
          as="span"
          variant="inherit"
          font="mono"
          weight="semibold"
          className="text-rose-600 dark:text-rose-400"
        >
          !
        </Text>
      )}
      <Text as="span" variant="inherit" tone="muted">
        :{' '}
      </Text>
      <span>{header.description}</span>
    </>
  )
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-1.5">
      <Text as="span" variant="inherit" tone="muted" className="w-14 shrink-0">
        {label}
      </Text>
      <Text as="span" variant="inherit" className="min-w-0 break-words">
        {value}
      </Text>
    </div>
  )
}

function formatPerson(name: string, email: string): string {
  if (name && email) return `${name} <${email}>`
  return name || email || 'unknown'
}
