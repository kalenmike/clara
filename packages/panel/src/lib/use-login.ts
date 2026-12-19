import { useCallback, useEffect, useState } from 'react'
import type { PanelAuthStatus, PanelAuthInfo } from '@clara/shared-types'
import {
  deletePanel,
  getPanel,
  isPanelUnavailable,
  PanelApiError,
  panelErrorMessage,
  postPanel,
} from './panel-api.ts'
import { clearPanelLoginToken, rememberLoginToken, type PanelLoginResponse } from './panel-login.ts'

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
      const status = await getPanel<PanelAuthStatus>('/panel/api/v1/login')
      setState({ status, loading: false })
    } catch (cause) {
      // A rejected login token is dead; the next sign-in issues a new one.
      if (cause instanceof PanelApiError && cause.status === 401) clearPanelLoginToken()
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
    const result = await postPanel<LoginResponse>('/panel/api/v1/login', {
      username,
      password,
      remember,
    })
    rememberLoginToken(result)
    setState({ status: { authenticated: true, user: result.user }, loading: false })
    return result.user
  }, [])

  const setup = useCallback(
    async (token: string, username: string, password: string, remember = true) => {
      const result = await postPanel<LoginResponse>('/panel/api/v1/setup', {
        ...(token ? { token } : {}),
        username,
        password,
        remember,
      })
      rememberLoginToken(result)
      setState({ status: { authenticated: true, user: result.user }, loading: false })
      return result.user
    },
    []
  )

  const logout = useCallback(async () => {
    try {
      await deletePanel('/panel/api/v1/login')
    } finally {
      clearPanelLoginToken()
      setState({ status: SIGNED_OUT_STATUS, loading: false })
    }
  }, [])

  const changePassword = useCallback(async (currentPassword: string, newPassword: string) => {
    const result = await postPanel<LoginResponse>('/panel/api/v1/account/password', {
      currentPassword,
      newPassword,
    })
    rememberLoginToken(result)
    setState({ status: { authenticated: true, user: result.user }, loading: false })
    return result.user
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
