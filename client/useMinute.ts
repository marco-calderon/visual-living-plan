import { useEffect, useState } from 'react'

/**
 * The time, once a minute while the page is visible. It reads nothing: words such as "5m ago", the
 * time a plan has been open, and the start of a new day come from the plans the page has.
 */
export function useMinute(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === 'visible') setNow(Date.now())
    }
    const timer = window.setInterval(tick, 60_000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [])
  return now
}
