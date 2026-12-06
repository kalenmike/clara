export function parseDirty(value: string | undefined | null): boolean | undefined

export function buildIdentity(options: {
  env?: NodeJS.ProcessEnv
  packageVersion: string
  commit: string | undefined
  dirty?: boolean
}): {
  version: string
  commit: string
  dirty: boolean
  env: {
    CLARA_VERSION: string
    CLARA_COMMIT: string
    CLARA_DIRTY: string
  }
}

export function readHealthVersion(directory: string): string | undefined

export function bundleContainsVersion(directory: string, version: string | undefined): boolean
