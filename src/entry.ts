import handler from '@tanstack/react-start/server-entry'
import { handleHostRequest, type HostEnv } from './host/app.ts'
import { AccountObject } from './host/accountObject.ts'
import { PlanObject } from './host/planObject.ts'
import { faviconFromAsset } from './favicon.ts'
import { pwaIconFromAsset, pwaIconName } from './pwaIcons.ts'
import { isServerFunctionPath, planIdFromPath, tanstackPage } from './pageRoutes.ts'
import shellWorkerSource from './shellWorker.js?raw'
import { SHELL_WORKER_PATH, shellWorkerResponse } from './shellWorkerResponse.ts'
import { WEB_MANIFEST_PATH, webManifestResponse } from './webManifest.ts'

export { AccountObject, PlanObject }

type StartEnv = HostEnv

export default {
  async fetch(request: Request, env: StartEnv): Promise<Response> {
    const upgrade = request.headers.get('upgrade')
    const url = new URL(request.url)
    if (!upgrade && url.pathname.startsWith('/client/')) {
      return new Response(null, { status: 404 })
    }
    if (!upgrade && url.pathname === SHELL_WORKER_PATH) return shellWorkerResponse(shellWorkerSource)
    if (!upgrade && url.pathname === WEB_MANIFEST_PATH) return webManifestResponse()
    if (!upgrade && url.pathname === '/favicon.png') return serveFavicon(request, env)
    const icon = upgrade ? undefined : pwaIconName(url.pathname)
    if (icon) return serveIcon(request, env, icon)
    if (!upgrade && isServerFunctionPath(url.pathname)) return notKept(await handler.fetch(request))
    const page = upgrade ? null : tanstackPage(url.pathname, request.method)
    if (!page) return handleHostRequest(request, env)
    if (page === 'plan') {
      const id = planIdFromPath(url.pathname)
      if (id && url.pathname.endsWith('/')) {
        url.pathname = `/plans/${id}`
        request = new Request(url, request)
      }
    } else if (url.pathname.length > 1 && url.pathname.endsWith('/')) {
      url.pathname = url.pathname.replace(/\/+$/, '') || '/'
      request = new Request(url, request)
    }
    return notKept(await handler.fetch(request))
  },
}

/**
 * A page holds the plans of whoever is signed in. Browsers show a page from their own cache on Back
 * without asking the server, also after a log out, so they must not keep it. The shell worker keeps
 * its own copy for reading offline, and drops that at log out.
 */
function notKept(response: Response): Response {
  if (response.headers.has('cache-control')) return response
  const page = new Response(response.body, response)
  page.headers.set('cache-control', 'no-store')
  return page
}

async function serveFavicon(request: Request, env: StartEnv): Promise<Response> {
  let asset: Response | null = null
  try {
    asset = await env.ASSETS.fetch(request)
  } catch {
    asset = null
  }
  return faviconFromAsset(asset)
}

async function serveIcon(request: Request, env: StartEnv, name: string): Promise<Response> {
  const url = new URL(request.url)
  url.pathname = `/icons/${name}`
  try {
    return pwaIconFromAsset(await env.ASSETS.fetch(new Request(url, request)))
  } catch {
    return pwaIconFromAsset(null)
  }
}
