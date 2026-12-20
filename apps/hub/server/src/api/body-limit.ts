import { bodyLimit } from 'hono/body-limit'

/** The panel control plane keeps the legacy 8 KB request body bound. */
export const controlBodyLimit = bodyLimit({
  maxSize: 8 * 1024,
  onError: (c) =>
    c.json(
      {
        error: {
          code: 'body_too_large',
          message: 'The request body may be at most 8192 bytes',
        },
      },
      413
    ),
})
