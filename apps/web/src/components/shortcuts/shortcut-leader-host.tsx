import { useTheme } from 'next-themes'
import { ShortcutHintsPanel } from '@/components/shortcuts/shortcut-hints-panel'
import { useLeaderCommands } from '@/features/shortcuts/use-leader-commands'
import { useLeaderKey } from '@/features/shortcuts/use-leader-key'

/**
 * App-wide leader keyboard host and the single hint panel it drives. Mounted
 * above the router so the leader works on every screen and inside any field.
 */
export function ShortcutLeaderHost() {
  const { resolvedTheme, setTheme } = useTheme()

  useLeaderCommands({
    theme: () => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark'),
  })
  useLeaderKey()

  return <ShortcutHintsPanel />
}
