export const VERSION_CHANNELS: Readonly<{
  core: 'apps/cli/package.json'
  desktop: 'apps/desktop/package.json'
}>

export function devVersion(packageVersion: string, commit: string | undefined): string

export function buildVersion(options: {
  env?: NodeJS.ProcessEnv
  packageVersion: string
  commit: string | undefined
}): string

export function channelVersion(root: string, channel: 'core' | 'desktop'): string

export function checkoutVersion(cwd?: string, manifest?: string): string
