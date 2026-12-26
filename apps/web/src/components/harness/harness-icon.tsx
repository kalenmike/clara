import { CpuIcon, TerminalWindowIcon } from '@phosphor-icons/react'
import { isHarnessKind, type HarnessKind } from '@clara/shared-types'
import { cn } from '@clara/ui/lib/utils'

const HARNESS_ICON_PATHS: Record<Exclude<HarnessKind, 'opencode' | 'codex'>, string> = {
  claude: '/assets/claude-code.svg',
  pi: '/assets/pi.svg',
  antigravity: '/assets/antigravity.svg',
}

const ICON_CLASS = 'size-3.5 shrink-0 object-contain'

/**
 * A stable mark for one harness kind. It stays the same in the harness picker
 * and beside every model that belongs to that harness.
 */
export function HarnessIcon({ kind, className }: { kind: string | undefined; className?: string }) {
  if (!isHarnessKind(kind)) {
    return <CpuIcon aria-hidden="true" className={cn('size-3.5', className)} />
  }

  if (kind === 'codex') {
    return <TerminalWindowIcon aria-hidden="true" className={cn(ICON_CLASS, className)} />
  }

  if (kind === 'opencode') {
    return (
      <>
        <img
          src="/assets/opencode-light.svg"
          alt=""
          aria-hidden="true"
          draggable={false}
          className={cn(ICON_CLASS, 'dark:hidden', className)}
        />
        <img
          src="/assets/opencode-dark.svg"
          alt=""
          aria-hidden="true"
          draggable={false}
          className={cn(ICON_CLASS, 'hidden dark:block', className)}
        />
      </>
    )
  }

  return (
    <img
      src={HARNESS_ICON_PATHS[kind]}
      alt=""
      aria-hidden="true"
      draggable={false}
      className={cn(ICON_CLASS, className)}
    />
  )
}
