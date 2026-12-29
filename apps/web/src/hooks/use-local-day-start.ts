import { useEffect, useState } from 'react'
import { msUntilNextLocalDay, startOfLocalDay } from '@/lib/local-day'

/** Local midnight of the current day, rolling over at midnight and on tab return. */
export function useLocalDayStart(): number {
  const [dayStart, setDayStart] = useState(() => startOfLocalDay(Date.now()))

  useEffect(() => {
    let timer: number | undefined
    const sync = () => {
      const now = Date.now()
      setDayStart(startOfLocalDay(now))
      window.clearTimeout(timer)
      timer = window.setTimeout(sync, msUntilNextLocalDay(now))
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') sync()
    }
    sync()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  return dayStart
}
