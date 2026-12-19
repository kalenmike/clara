import { createContext, useContext } from 'react'

/**
 * Host capabilities the panel cannot infer from the hub snapshot. The default
 * transport describes the connection carrying the panel: a remote client should
 * not hand out the hub's loopback address by default.
 */
export type PanelRuntime = {
  defaultTransport?: 'local' | 'relay'
}

export const DEFAULT_PANEL_RUNTIME: PanelRuntime = { defaultTransport: 'local' }

export const PanelRuntimeContext = createContext<PanelRuntime>(DEFAULT_PANEL_RUNTIME)

export function usePanelRuntime(): PanelRuntime {
  return useContext(PanelRuntimeContext)
}
