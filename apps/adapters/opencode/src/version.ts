/** The OpenCode line the pinned @opencode/client surface was tested against. */
const TESTED_OPENCODE_VERSION = '2.1.x'

const TESTED_VERSION_PATTERN = /^2\.1(?:\.|$)/

function isTestedOpenCodeVersion(version: string): boolean {
  return TESTED_VERSION_PATTERN.test(version.trim())
}

/**
 * Any OpenCode version is attempted, but the adapter is only verified against
 * the pinned 2.1.x line. Return the log line for an untested version.
 */
export function openCodeVersionWarning(version: string | undefined): string | undefined {
  if (!version) {
    return (
      `Could not determine the OpenCode version; this adapter is experimental and was only ` +
      `tested on OpenCode ${TESTED_OPENCODE_VERSION}.`
    )
  }
  if (isTestedOpenCodeVersion(version)) return undefined
  return (
    `OpenCode ${version} is experimental; this adapter was only tested on ` +
    `OpenCode ${TESTED_OPENCODE_VERSION}.`
  )
}
