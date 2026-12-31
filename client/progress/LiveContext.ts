import { createContext } from 'react'

/** True once the page shows what the host has now. A change after that is live, and it moves. */
export const LiveContext = createContext(false)
