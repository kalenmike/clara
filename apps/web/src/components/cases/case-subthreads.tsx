import type { ClaraCaseDetail } from '@clara/api-contract'
import { Badge } from '@clara/ui/components/badge'
import { CaseSubthreadCard } from '@/components/cases/case-subthread-card'
import { caseSubthreads } from '@/features/cases/case-presentation'

export function CaseSubthreads({ detail }: { detail: ClaraCaseDetail }) {
  const threads = caseSubthreads(detail.threads)

  return (
    <section className="space-y-3" aria-label="Subthreads">
      <div className="flex items-center gap-2">
        <h2 className="text-sm font-semibold tracking-tight">Subthreads</h2>
        <Badge variant="secondary" className="text-[10px]">
          {threads.length}
        </Badge>
      </div>
      {threads.length === 0 ? (
        <p className="rounded-xl border border-dashed p-6 text-center text-xs text-muted-foreground">
          No linked subthreads.
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {threads.map((thread) => (
            <CaseSubthreadCard
              key={`${thread.harnessID}:${thread.threadID}`}
              thread={thread}
              spaceID={detail.case.spaceID}
            />
          ))}
        </div>
      )}
    </section>
  )
}
