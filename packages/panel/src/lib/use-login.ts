import { useCallback, useEffect, useState } from 'react'
import type { ClaraPanelAuthStatus, ClaraPanelLoginResult } from '@clara/api-contract'
import type { PanelAuthInfo, PanelAuthStatus } from '@clara/shared-types'
import { getPanelHubClient } from './hub-api.ts'
import {
  clearPanelLoginToken,
  getPanelUsername,
  rememberLoginToken,
  type PanelLoginResponse,
} from './panel-login.ts'
import { isPanelUnauthorized, isPanelUnavailable, panelErrorMessage } from './panel-errors.ts'

type LoginResponse = PanelLoginResponse & { user: PanelAuthInfo }

/** The status a signed-out panel shows; a host reset re-reads it for the token. */
const SIGNED_OUT_STATUS: PanelAuthStatus = {
  authenticated: false,
  setupRequired: false,
  setupTokenRequired: false,
  resetPending: false,
}

export type LoginState = {
  status?: PanelAuthStatus
  loading: boolean
  error?: string
  unavailable?: boolean
}

function toLoginStatus(status: ClaraPanelAuthStatus): PanelAuthStatus {
  if (!status.authenticated) {
    return {
      authenticated: false,
      setupRequired: status.setupRequired,
      setupTokenRequired: status.setupTokenRequired,
      resetPending: status.resetPending,
    }
  }
  return {
    authenticated: true,
    user: { username: status.user.username, role: status.user.role },
  }
}

function toLoginResponse(result: ClaraPanelLoginResult): LoginResponse {
  rememberLoginToken(result)
  return {
    ...(typeof result.token === 'string' && result.token ? { token: result.token } : {}),
    remember: result.remember,
    user: { username: result.user.username, role: result.user.role },
  }
}

export function useLogin() {
  const [state, setState] = useState<LoginState>({ loading: true })

  const refresh = useCallback(async () => {
    setState((previous) => ({
      ...previous,
      loading: true,
      error: undefined,
      unavailable: false,
    }))
    try {
      const status = await getPanelHubClient().panelAuth.status()
      setState({ status: toLoginStatus(status), loading: false })
    } catch (cause) {
      // A rejected login token is dead; the next sign-in issues a new one.
      if (isPanelUnauthorized(cause)) clearPanelLoginToken()
      const unavailable = isPanelUnavailable(cause)
      setState({
        loading: false,
        ...(unavailable ? { unavailable: true } : {}),
        error: panelErrorMessage(cause),
      })
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const login = useCallback(async (username: string, password: string, remember = false) => {
    const result = await getPanelHubClient().panelAuth.login({ username, password, remember })
    const response = toLoginResponse(result)
    setState({ status: { authenticated: true, user: response.user }, loading: false })
    return response.user
  }, [])

  const setup = useCallback(
    async (token: string, username: string, password: string, remember = true) => {
      // A reset token already names the existing owner, so the form sends no
      // username. The hub contract still requires one; the hub ignores it when
      // the token is bound to an existing user.
      const name = username.trim() ? username : (getPanelUsername() ?? 'admin')
      const result = await getPanelHubClient().panelAuth.setup({
        ...(token ? { token } : {}),
        username: name,
        password,
        remember,
      })
      const response = toLoginResponse(result)
      setState({ status: { authenticated: true, user: response.user }, loading: false })
      return response.user
    },
    []
  )

  const logout = useCallback(async () => {
    try {
      await getPanelHubClient().panelAuth.logout()
    } finally {
      clearPanelLoginToken()
      setState({ status: SIGNED_OUT_STATUS, loading: false })
    }
  }, [])

  const changePassword = useCallback(async (currentPassword: string, newPassword: string) => {
    const result = await getPanelHubClient().panelAuth.changePassword({
      currentPassword,
      newPassword,
    })
    const response = toLoginResponse(result)
    setState({ status: { authenticated: true, user: response.user }, loading: false })
    return response.user
  }, [])

  const invalidate = useCallback(() => {
    clearPanelLoginToken()
    setState({ status: SIGNED_OUT_STATUS, loading: false })
    // A host reset revokes the login and issues a token. Re-read the status so
    // the sign-in screen can offer the reset form without a manual reload.
    void refresh()
  }, [refresh])

  return { ...state, refresh, login, setup, logout, changePassword, invalidate }
}

export type LoginController = ReturnType<typeof useLogin>
