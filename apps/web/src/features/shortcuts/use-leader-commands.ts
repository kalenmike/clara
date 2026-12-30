import { useEffect, useRef } from 'react'
import type { LeaderAction } from '@/features/shortcuts/leader-tree'
import { registerLeaderCommandSource } from '@/features/shortcuts/leader-commands'

export type LeaderCommands = Partial<Record<LeaderAction, () => void>>

/** Registers the active screen's leader commands for as long as it is mounted. */
export function useLeaderCommands(commands: LeaderCommands) {
  const commandsRef = useRef(commands)
  commandsRef.current = commands

  useEffect(
    () =>
      registerLeaderCommandSource({
        run: (action) => {
          const command = commandsRef.current[action]
          if (!command) return false
          command()
          return true
        },
      }),
    []
  )
}
