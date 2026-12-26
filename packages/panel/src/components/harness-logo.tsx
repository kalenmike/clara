import { CpuIcon, TerminalWindowIcon } from '@phosphor-icons/react'

const OPENCODE_LIGHT = new URL('../assets/opencode-light.svg', import.meta.url).href
const OPENCODE_DARK = new URL('../assets/opencode-dark.svg', import.meta.url).href

const HARNESS_ICON_PATHS: Record<string, string> = {
  claude: new URL('../assets/claude-code.svg', import.meta.url).href,
  pi: new URL('../assets/pi.svg', import.meta.url).href,
  antigravity: new URL('../assets/antigravity.svg', import.meta.url).href,
}

const ICON_CLASS = 'shrink-0 object-contain'

/**
 * A stable mark for one harness adapter. It uses the same assets as the web
 * client and falls back to a neutral icon for an adapter this panel does not
 * recognize.
 */
export function HarnessLogo({
  kind,
  className = 'size-4',
}: {
  kind: string | undefined
  className?: string
}) {
  const classes = `${ICON_CLASS} ${className}`

  if (kind === 'codex') {
    return <TerminalWindowIcon aria-hidden="true" className={classes} />
  }

  if (kind === 'opencode') {
    return (
      <>
        <img
          src={OPENCODE_LIGHT}
          alt=""
          aria-hidden="true"
          draggable={false}
          className={`${classes} dark:hidden`}
        />
        <img
          src={OPENCODE_DARK}
          alt=""
          aria-hidden="true"
          draggable={false}
          className={`${classes} hidden dark:block`}
        />
      </>
    )
  }

  const source = kind ? HARNESS_ICON_PATHS[kind] : undefined
  if (!source) return <CpuIcon aria-hidden="true" className={classes} />

  return <img src={source} alt="" aria-hidden="true" draggable={false} className={classes} />
}
