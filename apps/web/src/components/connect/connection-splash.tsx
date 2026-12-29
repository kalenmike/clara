import { ClaraMark } from '@/components/brand/clara-mark'
import { AppFooter } from '@/components/pwa/app-footer'
import { cn } from '@clara/ui/lib/utils'
import { SpinnerIcon } from '@phosphor-icons/react'

export function ConnectionSplash({ label, className }: { label: string; className?: string }) {
  return (
    <div
      className={cn(
        'h-full overflow-y-auto overscroll-none bg-background text-foreground',
        className
      )}
    >
      <div className="flex min-h-full flex-col">
        <div
          role="status"
          aria-live="polite"
          className="flex flex-1 flex-col items-center justify-center gap-4 px-6 py-10"
        >
          <ClaraMark className="size-14" />
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <SpinnerIcon className="size-4 animate-spin" />
            {label}
          </div>
        </div>
        <AppFooter />
      </div>
    </div>
  )
}
