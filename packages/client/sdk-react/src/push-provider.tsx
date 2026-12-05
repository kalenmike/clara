/* eslint-disable react-refresh/only-export-components */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { DeviceClass, PushSubscriptionPayload } from '@clara/sdk'
import {
  createBrowserPushClient,
  type ClaraPushClient,
  type ClaraPushPermission,
} from '@clara/sdk/browser'
import { useClaraConnection } from './connection-provider.tsx'

export type ClaraPushPermissionAdapter = {
  read: () => ClaraPushPermission
  request: () => Promise<ClaraPushPermission>
}

export type ClaraPushState = {
  supported: boolean
  available: boolean
  enabled: boolean
  busy: boolean
  error: string | null
  reason: string | null
  count: number | null
  isIosDevice: boolean
  isInstalled: boolean
  enable: () => Promise<void>
  disable: () => Promise<void>
  test: () => Promise<void>
}

const PushContext = createContext<ClaraPushState | null>(null)

export type ClaraPushProviderProps = {
  /** The frontend's push preference. */
  enabled: boolean
  onEnabledChange: (enabled: boolean) => void
  orchestrationOptIn?: boolean
  deviceClass?: DeviceClass
  permission?: ClaraPushPermissionAdapter
  userAgent?: string
  pushClient?: ClaraPushClient
  children: ReactNode
}

/**
 * Reconciles the browser's push subscription with the hub for the connected
 * connection. Notification preferences, sounds, and the service worker's
 * registration lifecycle stay with the frontend.
 */
export function ClaraPushProvider({
  enabled,
  onEnabledChange,
  orchestrationOptIn = false,
  deviceClass = 'desktop',
  permission,
  userAgent,
  pushClient: providedClient,
  children,
}: ClaraPushProviderProps) {
  const { control, generation, relayStatus } = useClaraConnection()
  const [pushClient] = useState(() => providedClient ?? createBrowserPushClient())
  const [subscribed, setSubscribed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [count, setCount] = useState<number | null>(null)
  const onEnabledChangeRef = useRef(onEnabledChange)
  onEnabledChangeRef.current = onEnabledChange

  const supported = pushClient.supported()
  const publicKey = relayStatus?.agent?.pushPublicKey
  const online = relayStatus?.state === 'open'
  const available = supported && online && Boolean(control && publicKey)
  const isIosDevice = pushClient.isIos()
  const isInstalled = pushClient.isStandalone()
  const readPermission = permission?.read ?? pushClient.readPermission
  const requestPermission = permission?.request ?? pushClient.requestPermission

  const reason = useMemo(() => {
    if (!supported) return 'This browser does not support Web Push notifications.'
    if (!online) return 'Connect to the Clara home server to manage push notifications.'
    if (!publicKey) {
      return 'The Clara home server does not support push notifications yet. Update and reconnect it.'
    }
    if (!control) return 'The Clara transport is still starting.'
    if (isIosDevice && !isInstalled) {
      return 'On iPhone and iPad, add Clara to the Home Screen and open it from that icon first.'
    }
    return null
  }, [control, isInstalled, isIosDevice, online, publicKey, supported])

  const sendSubscription = useCallback(
    async (subscription: PushSubscriptionPayload) => {
      if (!control) throw new Error('The Clara transport is not connected')
      const reportedAgent = userAgent ?? navigator.userAgent.slice(0, 200)
      await control.send({
        type: 'push.subscribe',
        id: requestId(),
        subscription,
        userAgent: reportedAgent,
        deviceClass,
        orchestrationOptIn,
      })
    },
    [control, deviceClass, orchestrationOptIn, userAgent]
  )

  const refresh = useCallback(async () => {
    if (!supported) {
      setSubscribed(false)
      return
    }

    if (!available || !control || !publicKey) {
      setSubscribed(false)
      return
    }

    if (!enabled) {
      await pushClient.unsubscribe()
      setSubscribed(false)
      return
    }

    try {
      if (readPermission() !== 'granted') {
        onEnabledChangeRef.current(false)
        setSubscribed(false)
        return
      }

      const existing = await pushClient.readSubscription()
      if (!existing) {
        onEnabledChangeRef.current(false)
        setSubscribed(false)
        return
      }

      const subscription = await pushClient.subscribe(publicKey)
      await sendSubscription(pushClient.toPayload(subscription))
      setSubscribed(true)
      setError(null)
    } catch (cause) {
      setSubscribed(false)
      setError(pushClient.describeError(cause))
    }
  }, [
    available,
    control,
    enabled,
    publicKey,
    pushClient,
    readPermission,
    sendSubscription,
    supported,
  ])

  useEffect(() => {
    void refresh()
  }, [refresh, generation])

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    const onChange = (event: MessageEvent) => {
      if (event.data?.type === 'clara.push.subscription-change') void refresh()
    }
    navigator.serviceWorker.addEventListener('message', onChange)
    return () => navigator.serviceWorker.removeEventListener('message', onChange)
  }, [refresh])

  useEffect(() => {
    if (!control) return
    return control.subscribePush((state) => {
      if (state.error) {
        setError(state.error)
        if (!state.tested || !state.subscribed) setSubscribed(false)
        return
      }
      if (typeof state.count === 'number') setCount(state.count)
      if (state.tested) {
        setError(null)
        if (!state.subscribed) setSubscribed(false)
        return
      }
      if (state.subscribed) {
        setSubscribed(true)
        setError(null)
      }
    })
  }, [control])

  const enable = useCallback(async () => {
    if (!available || !control || !publicKey) {
      setError(reason ?? 'Push notifications are not available')
      return
    }

    setBusy(true)
    setError(null)
    try {
      if (readPermission() !== 'granted') {
        const result = await requestPermission()
        if (result !== 'granted') {
          throw new Error('Notification permission was not granted')
        }
      }

      const subscription = await pushClient.subscribe(publicKey)
      await sendSubscription(pushClient.toPayload(subscription))
      onEnabledChangeRef.current(true)
      setSubscribed(true)
    } catch (cause) {
      setError(pushClient.describeError(cause))
      setSubscribed(false)
    } finally {
      setBusy(false)
    }
  }, [
    available,
    control,
    publicKey,
    pushClient,
    readPermission,
    reason,
    requestPermission,
    sendSubscription,
  ])

  const disable = useCallback(async () => {
    setBusy(true)
    setError(null)
    try {
      const subscription = await pushClient.readSubscription()
      if (subscription && control) {
        await control
          .send({
            type: 'push.unsubscribe',
            id: requestId(),
            endpoint: subscription.endpoint,
          })
          .catch(() => undefined)
      }
      await pushClient.unsubscribe()
      onEnabledChangeRef.current(false)
      setSubscribed(false)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }, [control, pushClient])

  const test = useCallback(async () => {
    if (!control) {
      setError('The Clara transport is not connected')
      return
    }

    setBusy(true)
    setError(null)
    try {
      const subscription = await pushClient.readSubscription()
      if (!subscription) throw new Error('This device is not subscribed to push notifications')
      await control.send({
        type: 'push.test',
        id: requestId(),
        endpoint: subscription.endpoint,
      })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }, [control, pushClient])

  const value = useMemo<ClaraPushState>(
    () => ({
      supported,
      available,
      enabled: subscribed,
      busy,
      error,
      reason,
      count,
      isIosDevice,
      isInstalled,
      enable,
      disable,
      test,
    }),
    [
      available,
      busy,
      count,
      disable,
      enable,
      error,
      isInstalled,
      isIosDevice,
      reason,
      subscribed,
      supported,
      test,
    ]
  )

  return <PushContext.Provider value={value}>{children}</PushContext.Provider>
}

export function useClaraPush(): ClaraPushState {
  const value = useContext(PushContext)
  if (!value) throw new Error('useClaraPush must be used inside ClaraPushProvider')
  return value
}

function requestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return Math.random().toString(36).slice(2)
}
