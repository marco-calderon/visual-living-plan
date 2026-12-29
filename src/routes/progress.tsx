import { createFileRoute, redirect } from '@tanstack/react-router'

/** The Progress page became the dashboard. Its address still opens it. */
export const Route = createFileRoute('/progress')({
  beforeLoad: () => {
    throw redirect({ to: '/dashboard' })
  },
})
