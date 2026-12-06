import type { ClaraCaseRevision } from '@clara/api-contract'
import { Markdown } from '@/components/chat/markdown'
import { Badge } from '@clara/ui/components/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@clara/ui/components/card'
import { revisionBody, revisionKindLabel } from '@/features/cases/case-presentation'
import { formatDateTime } from '@/lib/format'

export function CaseRevisionTimeline({
  revisions,
  caseID,
  harnessID,
}: {
  revisions: readonly ClaraCaseRevision[]
  caseID: string
  harnessID?: string
}) {
  const ordered = [...revisions].sort((left, right) => right.createdAt - left.createdAt)

  return (
    <Card className="py-4">
      <CardHeader className="px-4">
        <CardTitle className="text-sm">Summary timeline</CardTitle>
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] text-muted-foreground">
          <span className="max-w-[14rem] truncate" title={`Case ${caseID}`}>
            Case {caseID}
          </span>
          {harnessID && (
            <span className="max-w-[14rem] truncate" title={`Harness ${harnessID}`}>
              Harness {harnessID}
            </span>
          )}
        </div>
      </CardHeader>
      <CardContent className="px-4">
        {ordered.length === 0 ? (
          <p className="text-xs text-muted-foreground">No summary revisions yet.</p>
        ) : (
          <ol className="space-y-4 border-l pl-4">
            {ordered.map((revision) => (
              <li key={revision.id} className="relative space-y-1.5">
                <span
                  aria-hidden="true"
                  className="absolute top-1.5 -left-[21px] size-2.5 rounded-full border-2 border-background bg-muted-foreground"
                />
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="outline" className="text-[10px]">
                    {revisionKindLabel(revision.kind)}
                  </Badge>
                  {revision.state && (
                    <Badge
                      variant={revision.state === 'applied' ? 'secondary' : 'destructive'}
                      className="text-[10px]"
                    >
                      {revision.state}
                    </Badge>
                  )}
                  <span className="text-[10px] text-muted-foreground">
                    {formatDateTime(revision.createdAt)}
                  </span>
                  {(revision.model || revision.provider) && (
                    <span className="truncate font-mono text-[10px] text-muted-foreground">
                      {[revision.provider, revision.model].filter(Boolean).join(' · ')}
                    </span>
                  )}
                </div>
                <Markdown className="text-xs leading-relaxed">{revisionBody(revision)}</Markdown>
                {revision.error && (
                  <p className="break-words text-[11px] text-destructive">{revision.error}</p>
                )}
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  )
}
