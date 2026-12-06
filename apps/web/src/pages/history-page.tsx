import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router'
import {
  ArrowLeftIcon,
  ArchiveBoxIcon,
  ArrowsClockwiseIcon,
  CircleNotchIcon,
  DownloadSimpleIcon,
} from '@phosphor-icons/react'
import type { ClaraThread, ClaraThreadMessage } from '@clara/api-contract'
import { queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'
import { Badge } from '@clara/ui/components/badge'
import { Button } from '@clara/ui/components/button'
import { Card, CardContent } from '@clara/ui/components/card'
import { Skeleton } from '@clara/ui/components/skeleton'
import { FullWindowShell } from '@/components/layout/full-window-shell'
import { PageShell } from '@/components/layout/page-shell'
import { formatRelativeTime } from '@/lib/format'
import { errorMessage } from '@/lib/errors'
import { ConnectedProviders } from '@/providers/connected-providers'

export function HistoryPage() {
  return (
    <FullWindowShell>
      <ConnectedProviders>
        <div className="min-h-0 flex-1">
          <HistoryList />
        </div>
      </ConnectedProviders>
    </FullWindowShell>
  )
}

function HistoryList() {
  const { client } = useClaraConnection()
  const query = useQuery({
    queryKey: queryKeys.historyRoot,
    queryFn: () => client!.history.list(),
    enabled: Boolean(client),
  })
  const threads = query.data?.data ?? []

  return (
    <PageShell
      title="Retained history"
      eyebrow={
        <>
          <ArchiveBoxIcon className="size-3.5" />
          <span>Hub</span>
        </>
      }
      description="Thread transcripts stored on this hub. Open one to review a saved copy; it is read-only and never a live harness session."
      actions={
        <Button
          variant="outline"
          size="sm"
          onClick={() => void query.refetch()}
          disabled={query.isFetching}
        >
          {query.isFetching ? (
            <CircleNotchIcon className="size-3.5 animate-spin" />
          ) : (
            <ArrowsClockwiseIcon className="size-3.5" />
          )}
          Refresh
        </Button>
      }
    >
      {query.isLoading && threads.length === 0 ? (
        <div className="space-y-2">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      ) : query.isError && threads.length === 0 ? (
        <Card>
          <CardContent className="p-4 text-sm text-muted-foreground">
            {errorMessage(query.error)}
          </CardContent>
        </Card>
      ) : threads.length === 0 ? (
        <Card>
          <CardContent className="space-y-2 p-6 text-sm text-muted-foreground">
            <p>No retained history yet.</p>
            <p>
              Turn on <strong>Retained history</strong> in the hub panel's Network view to capture
              thread transcripts here.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {threads.map((thread) => (
            <Link
              key={thread.id}
              to={`/history/${encodeURIComponent(thread.id)}`}
              className="block"
            >
              <Card className="transition-colors hover:bg-accent/40">
                <CardContent className="flex items-center gap-4 p-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium">
                        {thread.title ?? 'Untitled thread'}
                      </span>
                      <HistoryBadge thread={thread} />
                    </div>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      {thread.harnessID ?? 'Harness'} · {thread.location?.directory ?? 'Unknown'} ·{' '}
                      {formatRelativeTime(thread.time.updated)}
                    </p>
                  </div>
                  <div className="shrink-0 text-right text-xs text-muted-foreground">
                    <div>{thread.history?.messageCount ?? 0} messages</div>
                    <div>{thread.history?.status ?? 'retained'}</div>
                  </div>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </PageShell>
  )
}

export function HistoryThreadPage() {
  return (
    <FullWindowShell>
      <ConnectedProviders>
        <div className="min-h-0 flex-1">
          <HistoryThread />
        </div>
      </ConnectedProviders>
    </FullWindowShell>
  )
}

function HistoryThread() {
  const { threadID } = useParams<{ threadID: string }>()
  const { client } = useClaraConnection()
  const threadQuery = useQuery({
    queryKey: queryKeys.history(threadID ?? ''),
    queryFn: () => client!.history.get({ threadID: threadID! }),
    enabled: Boolean(client && threadID),
  })
  const messagesQuery = useQuery({
    queryKey: queryKeys.historyMessages(threadID ?? ''),
    queryFn: () => client!.history.messages({ threadID: threadID!, order: 'asc', limit: 100 }),
    enabled: Boolean(client && threadID),
  })
  const thread = threadQuery.data
  const messages = messagesQuery.data?.data ?? []
  const source = (messagesQuery.data as { source?: string } | undefined)?.source
  const exportID = thread?.history?.exportID

  const download = async () => {
    if (!client || !threadID || !exportID) return
    const blob = await client.history.downloadThread({ exportID, threadID })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `clara-thread-${threadID}.jsonl.gz`
    anchor.click()
    URL.revokeObjectURL(url)
  }

  if (!threadID) {
    return (
      <PageShell title="Retained history" description="Choose a retained thread to review.">
        <Card>
          <CardContent className="p-4 text-sm text-muted-foreground">
            <Link to="/history" className="underline">
              Back to retained history
            </Link>
          </CardContent>
        </Card>
      </PageShell>
    )
  }

  return (
    <PageShell
      title={thread?.title ?? 'Retained thread'}
      eyebrow={
        <Link to="/history" className="flex items-center gap-1 hover:text-foreground">
          <ArrowLeftIcon className="size-3.5" />
          <span>Retained history</span>
        </Link>
      }
      description={
        thread
          ? `${thread.harnessID ?? 'harness'} · ${formatRelativeTime(thread.time.updated)} · read-only saved copy`
          : 'A saved transcript from this hub.'
      }
      actions={
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void threadQuery.refetch()}>
            <ArrowsClockwiseIcon className="size-3.5" />
            Refresh
          </Button>
          <Button size="sm" onClick={() => void download()} disabled={!exportID}>
            <DownloadSimpleIcon className="size-3.5" />
            Download JSONL
          </Button>
        </div>
      }
    >
      {threadQuery.isError ? (
        <Card>
          <CardContent className="p-4 text-sm text-muted-foreground">
            {errorMessage(threadQuery.error)}
          </CardContent>
        </Card>
      ) : threadQuery.isLoading ? (
        <Skeleton className="h-24 w-full" />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <Badge variant="outline">
              {thread?.history?.truncated ? 'Partial capture' : 'Complete capture'}
            </Badge>
            {source === 'export' ? <Badge variant="secondary">Saved export</Badge> : null}
            {thread?.history?.exportedAt ? (
              <span>Exported {formatRelativeTime(thread.history.exportedAt)}</span>
            ) : null}
            <span>{thread?.history?.messageCount ?? messages.length} messages</span>
          </div>

          {messagesQuery.isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : messagesQuery.isError ? (
            <Card>
              <CardContent className="p-4 text-sm text-muted-foreground">
                {errorMessage(messagesQuery.error)}
              </CardContent>
            </Card>
          ) : messages.length === 0 ? (
            <Card>
              <CardContent className="p-4 text-sm text-muted-foreground">
                This saved copy has no messages.
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {messages.map((message) => {
                const text = messageText(message)
                if (!text.trim()) return null
                return (
                  <Card key={message.id}>
                    <CardContent className="space-y-1.5 p-4">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-xs font-medium">{roleLabel(message)}</span>
                        <time className="text-[11px] text-muted-foreground">
                          {new Date(message.time.created).toLocaleString()}
                        </time>
                      </div>
                      <p className="whitespace-pre-wrap break-words text-sm">{text}</p>
                    </CardContent>
                  </Card>
                )
              })}
            </div>
          )}
        </>
      )}
    </PageShell>
  )
}

function HistoryBadge({ thread }: { thread: ClaraThread }) {
  if (thread.history?.exportedAt) return <Badge variant="secondary">Exported</Badge>
  if (thread.history?.truncated || thread.history?.status === 'partial') {
    return <Badge variant="outline">Partial</Badge>
  }
  return <Badge variant="outline">Retained</Badge>
}

function roleLabel(message: ClaraThreadMessage): string {
  if (message.type === 'user') return 'You'
  if (message.type === 'assistant') return 'Agent'
  if (message.type === 'system') return 'System'
  if (message.type === 'synthetic') return 'Clara'
  return 'Thread'
}

function messageText(message: ClaraThreadMessage): string {
  if (message.type === 'user' || message.type === 'system' || message.type === 'synthetic') {
    return message.text
  }
  if (message.type !== 'assistant') return ''
  return message.content
    .map((part) => {
      if (part.type === 'text' || part.type === 'reasoning') return part.text
      if (part.type === 'tool') return `[${part.name}]`
      return ''
    })
    .filter(Boolean)
    .join('\n')
}
