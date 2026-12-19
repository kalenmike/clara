import { useMemo, type ReactNode } from 'react'
import { DEFAULT_PANEL_RUNTIME, PanelRuntimeContext, type PanelRuntime } from './runtime-context.ts'

export function PanelRuntimeProvider({
  defaultTransport,
  children,
}: {
  defaultTransport?: 'local' | 'relay'
  children: ReactNode
}) {
  const value = useMemo<PanelRuntime>(
    () => ({
      defaultTransport: defaultTransport ?? DEFAULT_PANEL_RUNTIME.defaultTransport,
    }),
    [defaultTransport]
  )

  return <PanelRuntimeContext.Provider value={value}>{children}</PanelRuntimeContext.Provider>
}
