import { Fragment, useLayoutEffect, useState, useSyncExternalStore } from 'react'
import { Kbd, List, ListItem, Text } from '@clara/ui/components/typography'
import { leaderShortcutLabel } from '@/features/shortcuts/catalog'
import { readLeaderSnapshot, subscribeLeaderSnapshot } from '@/features/shortcuts/leader-store'
import type { LeaderSnapshot } from '@/features/shortcuts/leader-store'
import { useShortcutHints } from '@/features/shortcuts/use-shortcut-hints'

const BASE_OFFSET = 16
const COMPOSER_GAP = 12
/** Leave the panel room to fit when the composer is tall or the viewport is short. */
const VIEWPORT_RESERVE = 280

function useHintBottomOffset(visible: boolean): number {
  const [offset, setOffset] = useState(BASE_OFFSET)

  useLayoutEffect(() => {
    if (!visible) return

    const measure = () => {
      const composer = document.querySelector<HTMLElement>('[data-composer-panel]')
      if (!composer || composer.dataset.composerMode === 'maximized') {
        setOffset(BASE_OFFSET)
        return
      }
      const rect = composer.getBoundingClientRect()
      const aboveComposer = Math.round(window.innerHeight - rect.top + COMPOSER_GAP)
      const limit = Math.max(BASE_OFFSET, Math.round(window.innerHeight - VIEWPORT_RESERVE))
      setOffset(Math.max(BASE_OFFSET, Math.min(aboveComposer, limit)))
    }

    measure()
    window.addEventListener('resize', measure)

    const composer = document.querySelector<HTMLElement>('[data-composer-panel]')
    const observer =
      composer && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : undefined
    if (composer) observer?.observe(composer)

    return () => {
      window.removeEventListener('resize', measure)
      observer?.disconnect()
    }
  }, [visible])

  return offset
}

export function ShortcutHintsView({
  snapshot,
  bottomOffset = BASE_OFFSET,
}: {
  snapshot: Extract<LeaderSnapshot, { active: true }>
  bottomOffset?: number
}) {
  return (
    <div
      data-shortcut-hints
      className="pointer-events-none fixed inset-x-0 z-[45] flex justify-center px-4"
      style={{ bottom: `calc(env(safe-area-inset-bottom) + ${bottomOffset}px)` }}
    >
      <aside
        role="region"
        aria-label="Shortcut hints"
        className="clara-shortcut-hints-enter pointer-events-none w-max max-w-[min(44rem,calc(100vw-2rem))] rounded-popover border bg-popover/95 px-4 py-3 text-popover-foreground shadow-lg backdrop-blur"
      >
        <div className="mb-2 flex items-center gap-1.5">
          <Kbd>{leaderShortcutLabel()}</Kbd>
          {snapshot.path.map((key, index) => (
            <Fragment key={`${key}-${index}`}>
              <Text as="span" variant="caption" tone="muted" aria-hidden="true">
                ›
              </Text>
              <Kbd>{key}</Kbd>
            </Fragment>
          ))}
          <span className="ml-auto flex items-center gap-1.5 pl-4">
            <Kbd>Esc</Kbd>
            <Text as="span" variant="caption" tone="muted">
              Close
            </Text>
          </span>
        </div>
        <List plain className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-3">
          {snapshot.items.map((item) => (
            <ListItem
              key={item.key}
              className="grid grid-cols-[1.5rem_minmax(0,1fr)] items-center gap-2"
            >
              <Kbd className="text-center text-foreground">{item.key}</Kbd>
              <Text as="span" variant="caption" tone="muted">
                {item.label}
              </Text>
            </ListItem>
          ))}
        </List>
      </aside>
    </div>
  )
}

/** Non-interactive bottom-center hint panel; follows the current leader level. */
export function ShortcutHintsPanel() {
  const snapshot = useSyncExternalStore(
    subscribeLeaderSnapshot,
    readLeaderSnapshot,
    readLeaderSnapshot
  )
  const { enabled } = useShortcutHints()
  const visible = enabled && snapshot.active
  const bottomOffset = useHintBottomOffset(visible)

  if (!visible) return null
  return <ShortcutHintsView snapshot={snapshot} bottomOffset={bottomOffset} />
}
