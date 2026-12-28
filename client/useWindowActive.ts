import { useEffect, useRef, useState } from 'react'
import { DASHBOARD_IDLE_MS, dashboardActive } from '../src/dashboardPoll.ts'

const USE_EVENTS = ['focus', 'pointerdown', 'pointermove', 'keydown', 'wheel'] as const

/**
 * True while this window has focus and someone used it in the last few minutes. A page that reads D1
 * refreshes only then. `onReturn` runs when the person comes back to it.
 */
export function useWindowActive(onReturn: () => void): boolean {
  const [active, setActive] = useState(() => (typeof document === 'undefined' ? true : document.hasFocus()))
  // Read in the handlers without re-adding the listeners on every refresh.
  const latest = useRef({ active, onReturn, lastActivityAt: Date.now() })
  latest.current.active = active
  latest.current.onReturn = onReturn
  useEffect(() => {
    function used() {
      if (!document.hasFocus()) return
      latest.current.lastActivityAt = Date.now()
      if (latest.current.active) return
      setActive(true)
      latest.current.onReturn()
    }
    function away() {
      setActive(false)
    }
    function checkIdle() {
      if (!dashboardActive({ focused: document.hasFocus(), lastActivityAt: latest.current.lastActivityAt, now: Date.now() })) away()
    }
    for (const name of USE_EVENTS) window.addEventListener(name, used, { passive: true })
    window.addEventListener('blur', away)
    const idleTimer = window.setInterval(checkIdle, DASHBOARD_IDLE_MS / 5)
    return () => {
      for (const name of USE_EVENTS) window.removeEventListener(name, used)
      window.removeEventListener('blur', away)
      window.clearInterval(idleTimer)
    }
  }, [])
  return active
}
