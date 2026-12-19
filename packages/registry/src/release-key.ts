/**
 * The release public key baked into a compiled build.
 *
 * Bun's `--define process.env.CLARA_RELEASE_PUBLIC_KEY=...` only replaces a
 * static `process.env.CLARA_RELEASE_PUBLIC_KEY` reference. Keep that read in
 * this helper, and pass an explicit env only from tests or callers that
 * genuinely override the build's key.
 */
export const RELEASE_PUBLIC_KEY_ENV = 'CLARA_RELEASE_PUBLIC_KEY'

export function releasePublicKey(env?: NodeJS.ProcessEnv): string | undefined {
  const value =
    env === undefined ? process.env.CLARA_RELEASE_PUBLIC_KEY : env[RELEASE_PUBLIC_KEY_ENV]
  return value?.trim() || undefined
}
