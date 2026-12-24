import { createCommandHost, OnboardingError, type OnboardingHost } from '@clara/sdk-onboarding'

type Invoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>

/** Reach the hub on this computer through the desktop shell's fixed commands. */
export function createDesktopHost(): OnboardingHost {
  return createCommandHost((action, input) => {
    const invoke = (window as unknown as { __TAURI__?: { core?: { invoke?: Invoke } } }).__TAURI__
      ?.core?.invoke
    if (!invoke) {
      throw new OnboardingError('unavailable', 'Clara Desktop could not look for a hub.')
    }
    return invoke(`onboarding_${action}`, input ? { input } : undefined)
  })
}

const INSTALLER_URL = 'https://registry.kalenmichael.com/install'

/** The desktop app is already here, so both commands install only the hub. */
export function hubInstallCommand(userAgent = navigator.userAgent): string {
  return /Windows/i.test(userAgent)
    ? `$env:CLARA_NO_DESKTOP = '1'; irm ${INSTALLER_URL}.ps1 | iex`
    : `curl -fsSL ${INSTALLER_URL} | sh -s -- --no-desktop`
}
