/**
 * AstroGate Service Worker with MIME/HTML self-healing.
 *
 * - Pre-caches application shell (index + hashed assets + manifest/icons).
 * - Navigation: network-first, falling back to cached index.
 * - Static assets: cache-first with HTML-poisoning detection and reload recovery.
 * - NEVER caches RPC, Horizon, wallet relays, or live blockchain data.
 */
// Build ID injected by scripts/stamp-sw.mjs at build time.
const CACHE = 'astrogate-shell-__BUILD_ID__'
const SHELL = [
  '/manifest.webmanifest',
  '/favicon.svg',
  '/icon-192.png',
  '/icon-512.png',
]

function isValidAssetResponse(pathname, res) {
  if (!res || !res.ok) return false
  const ct = (res.headers.get('Content-Type') || '').toLowerCase()
  if (ct.includes('text/html')) return false
  if (pathname.endsWith('.css')) return ct.includes('text/css')
  if (pathname.endsWith('.js') || pathname.endsWith('.mjs')) return ct.includes('javascript')
  if (pathname.endsWith('.wasm')) return ct.includes('wasm')
  if (pathname.endsWith('.webmanifest') || pathname.endsWith('.json')) {
    return ct.includes('json') || ct.includes('manifest')
  }
  if (/\.(png|jpe?g|webp|svg|ico|gif)$/i.test(pathname)) return ct.startsWith('image/')
  return true
}

async function precache() {
  const cache = await caches.open(CACHE)
  const index = await fetch('/', { cache: 'no-cache' })
  if (!index.ok) throw new Error('Failed to precache index shell')
  await cache.put('/', index.clone())

  const html = await index.text()
  const assets = new Set(
    [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(
      (match) => match[1],
    ),
  )

  await Promise.all(
    [...assets].map(async (url) => {
      try {
        const response = await fetch(url, { cache: 'no-cache' })
        if (isValidAssetResponse(url, response)) await cache.put(url, response)
      } catch {
        // Failing asset does not invalidate cached shell.
      }
    }),
  )

  await Promise.all(
    SHELL.map(async (url) => {
      try {
        const response = await fetch(url, { cache: 'no-cache' })
        if (isValidAssetResponse(url, response)) await cache.put(url, response)
      } catch {
        // Non-critical icons / manifest assets.
      }
    }),
  )
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache())
})

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    void self.skipWaiting()
  }
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      await Promise.all(
        keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)),
      )
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  // Never intercept or cache Worker API, MCP, OpenAPI, health, webhook, SEP-1, or LLM specs
  if (
    url.pathname === '/api' ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/.well-known/') ||
    url.pathname === '/llms.txt' ||
    url.pathname === '/llms-full.txt' ||
    url.pathname === '/telegram/webhook' ||
    url.pathname === '/mcp' ||
    url.pathname === '/openapi.json' ||
    url.pathname === '/health'
  ) {
    return
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request, { cache: 'no-cache' })
          const contentType = response.headers.get('content-type') ?? ''
          if (response.ok && contentType.includes('text/html')) {
            const cache = await caches.open(CACHE)
            await cache.put('/', response.clone())
          }
          return response
        } catch {
          const cache = await caches.open(CACHE)
          return (await cache.match('/')) ?? Response.error()
        }
      })(),
    )
    return
  }

  if (url.pathname.startsWith('/assets/') || SHELL.includes(url.pathname)) {
    event.respondWith(
      (async () => {
        const cached = await caches.match(request)
        if (cached && isValidAssetResponse(url.pathname, cached)) {
          return cached
        }
        if (cached) {
          const cache = await caches.open(CACHE)
          await cache.delete(request)
        }
        let response = await fetch(request, cached ? { cache: 'reload' } : undefined)
        if (!isValidAssetResponse(url.pathname, response)) {
          // Retry bypassing & overwriting any poisoned browser HTTP disk-cache entry
          response = await fetch(request, { cache: 'reload' })
        }
        if (isValidAssetResponse(url.pathname, response)) {
          const cache = await caches.open(CACHE)
          await cache.put(request, response.clone())
        }
        return response
      })(),
    )
  }
})
