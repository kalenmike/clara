// Kept apart from the schemas so a client can use it without bundling zod.

/** The largest artifact one read returns whole, in bytes. */
export const CLARA_ARTIFACT_MAX_BYTES = 5 * 1024 * 1024
