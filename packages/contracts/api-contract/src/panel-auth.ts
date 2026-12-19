import { z } from 'zod'

/** Tunnel requests carry the panel login session in this header. */
export const CLARA_PANEL_SESSION_HEADER = 'x-clara-panel-session'

export const claraPanelAuthUserSchema = z
  .object({
    id: z.string().min(1),
    username: z.string().min(1),
    role: z.literal('superadmin'),
  })
  .meta({ id: 'ClaraPanelAuthUser' })

/** The signed-in panel user without internal storage fields. */
export const claraPanelAuthInfoSchema = z
  .object({
    username: z.string().min(1),
    role: z.literal('superadmin'),
  })
  .meta({ id: 'ClaraPanelAuthInfo' })

export const claraPanelAuthStatusSchema = z
  .discriminatedUnion('authenticated', [
    z.object({
      authenticated: z.literal(false),
      setupRequired: z.boolean(),
      /** A host-supplied token gates the setup form; local setup does not need one. */
      setupTokenRequired: z.boolean(),
      resetPending: z.boolean(),
    }),
    z.object({
      authenticated: z.literal(true),
      user: claraPanelAuthUserSchema,
    }),
  ])
  .meta({ id: 'ClaraPanelAuthStatus' })

export const claraPanelLoginRequestSchema = z
  .object({
    username: z.string().min(1),
    password: z.string().min(1),
    /** Keep the session across app restarts until sign-out or revocation. */
    remember: z.boolean().optional(),
  })
  .meta({ id: 'ClaraPanelLoginRequest' })

export const claraPanelSetupRequestSchema = z
  .object({
    /** Required only when the hub is started with a host setup token. */
    token: z.string().min(1).optional(),
    username: z.string().min(1),
    password: z.string().min(1),
    /** Keep the session across app restarts until sign-out or revocation. */
    remember: z.boolean().optional(),
  })
  .meta({ id: 'ClaraPanelSetupRequest' })

export const claraPanelPasswordChangeRequestSchema = z
  .object({
    currentPassword: z.string().min(1),
    newPassword: z.string().min(1),
  })
  .meta({ id: 'ClaraPanelPasswordChangeRequest' })

export const claraPanelLoginResultSchema = z
  .object({
    user: claraPanelAuthUserSchema,
    token: z.string().min(1),
    maxAgeSeconds: z.number().int().nonnegative(),
    remember: z.boolean(),
  })
  .meta({ id: 'ClaraPanelLoginResult' })

export const claraPanelLogoutResultSchema = z
  .object({
    ok: z.literal(true),
  })
  .meta({ id: 'ClaraPanelLogoutResult' })

export type ClaraPanelAuthUser = z.infer<typeof claraPanelAuthUserSchema>
export type ClaraPanelAuthInfo = z.infer<typeof claraPanelAuthInfoSchema>
export type ClaraPanelAuthStatus = z.infer<typeof claraPanelAuthStatusSchema>
export type ClaraPanelLoginRequest = z.infer<typeof claraPanelLoginRequestSchema>
export type ClaraPanelSetupRequest = z.infer<typeof claraPanelSetupRequestSchema>
export type ClaraPanelPasswordChangeRequest = z.infer<typeof claraPanelPasswordChangeRequestSchema>
export type ClaraPanelLoginResult = z.infer<typeof claraPanelLoginResultSchema>
export type ClaraPanelLogoutResult = z.infer<typeof claraPanelLogoutResultSchema>
