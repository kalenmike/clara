export { PanelApp } from './App.tsx'

export { PanelThemeProvider } from './lib/theme-provider.tsx'
export { rememberLocalSetupPath } from './lib/onboarding.ts'
export { applyStoredPanelTheme } from './lib/theme.ts'

export {
  isPanelUnavailable,
  isPanelUnauthorized,
  PANEL_UNAVAILABLE_MESSAGE,
  panelErrorMessage,
} from './lib/panel-errors.ts'

export {
  configurePanelHubClient,
  createPanelHubClient,
  getPanelHubClient,
  PANEL_HUB_BASE_URL,
  PANEL_MUTATION_HEADER,
  PANEL_SESSION_HEADER,
} from './lib/hub-api.ts'
export type { PanelHubClientOptions } from './lib/hub-api.ts'

export {
  clearPanelLoginToken,
  getPanelLoginToken,
  PANEL_LOGIN_STORAGE_KEY,
  rememberLoginToken,
  rememberPanelUsername,
  setPanelLoginToken,
} from './lib/panel-login.ts'
export type { PanelLoginResponse, PanelLoginStorage } from './lib/panel-login.ts'

export { DEFAULT_PANEL_CAPABILITIES, usePanelCapabilities } from './lib/capabilities-context.ts'
export type { PanelCapabilities } from './lib/capabilities-context.ts'
export { PanelCapabilitiesProvider } from './lib/capabilities-provider.tsx'

export { PanelRuntimeProvider } from './lib/runtime-provider.tsx'
export { usePanelRuntime } from './lib/runtime-context.ts'
export type { PanelRuntime } from './lib/runtime-context.ts'
