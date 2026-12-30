import {
  auditTokenApi,
  buildProtocolOverview,
  getSorobitsApi,
  inspectTokenApi,
  listMarketTokensApi,
  quoteTokenSwapApi,
} from './protocol'
import { fetchUserQuestStatus, resolveWorkerNetwork } from './rpc'
import { parseTelegramInitDataUser, verifyTelegramInitData } from './telegram-auth'
import type { Env } from './types'
import { isAccountAddr } from './views'
import {
  normalizeTelegramUsername,
  resolveWalletIdentity,
} from './wallet'

const MAX_LOGO_BYTES = 32_768
const MAX_JSON_BODY_BYTES = 131_072
const MAX_MEMORY_LOGOS = 64
const LOGO_RATE_LIMIT_PER_MIN = 10
const WALLET_RESOLVE_RATE_LIMIT_PER_MIN = 60
const RATE_LIMIT_WINDOW_MS = 60_000
const MAX_RATE_LIMIT_KEYS = 2_048
const logoMemoryStore = new Map<string, { bytes: Uint8Array; contentType: string }>()
const rateLimitBuckets = new Map<string, number[]>()

const SECURITY_RESPONSE_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
}

const PUBLIC_API_HEADERS: Record<string, string> = {
  ...SECURITY_RESPONSE_HEADERS,
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Logo-Sha256',
  'Cache-Control': 'public, max-age=10',
}

function walletCorsHeaders(request: Request, env: Env): Record<string, string> {
  const url = new URL(request.url)
  const origin = request.headers.get('Origin')
  const allowedOrigins = new Set<string>([
    'https://astrogate.pages.dev',
    'https://gate.astronuna.com',
    url.origin,
  ])
  if (env.APP_BASE_URL && env.APP_BASE_URL.startsWith('https://')) {
    allowedOrigins.add(env.APP_BASE_URL.replace(/\/+$/, ''))
  }
  const defaultAllowed =
    (env.APP_BASE_URL && env.APP_BASE_URL.startsWith('https://')
      ? env.APP_BASE_URL.replace(/\/+$/, '')
      : null) ?? 'https://astrogate.pages.dev'
  const allowedOrigin =
    origin &&
    (allowedOrigins.has(origin) || /^https:\/\/[a-z0-9-]+\.astrogate\.pages\.dev$/.test(origin))
      ? origin
      : defaultAllowed

  return {
    ...SECURITY_RESPONSE_HEADERS,
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Telegram-Init-Data, X-Connect-Token',
    Vary: 'Origin',
    'Cache-Control': 'no-store',
  }
}

function makeRequestId(): string {
  try {
    return crypto.randomUUID()
  } catch {
    return `req-${Date.now().toString(36)}`
  }
}

function isIpRateLimited(bucket: string, request: Request, limit: number): boolean {
  const ip = request.headers.get('CF-Connecting-IP')?.trim() || 'unknown'
  const key = `${bucket}:${ip}`
  const now = Date.now()
  const cutoff = now - RATE_LIMIT_WINDOW_MS
  const existing = (rateLimitBuckets.get(key) ?? []).filter((ts) => ts > cutoff)
  if (existing.length >= limit) {
    rateLimitBuckets.set(key, existing)
    return true
  }
  existing.push(now)
  if (!rateLimitBuckets.has(key) && rateLimitBuckets.size >= MAX_RATE_LIMIT_KEYS) {
    const oldest = rateLimitBuckets.keys().next().value
    if (oldest) rateLimitBuckets.delete(oldest)
  }
  rateLimitBuckets.set(key, existing)
  return false
}

function jsonOk(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  const reqId = makeRequestId()
  return Response.json(data, {
    status,
    headers: extraHeaders
      ? { ...PUBLIC_API_HEADERS, 'X-Request-Id': reqId, ...extraHeaders }
      : { ...PUBLIC_API_HEADERS, 'X-Request-Id': reqId },
  })
}

function jsonError(message: string, status = 400, extraHeaders?: Record<string, string>): Response {
  const reqId = makeRequestId()
  return Response.json(
    { ok: false, error: message },
    {
      status,
      headers: extraHeaders
        ? { ...PUBLIC_API_HEADERS, 'Cache-Control': 'no-store', 'X-Request-Id': reqId, ...extraHeaders }
        : { ...PUBLIC_API_HEADERS, 'Cache-Control': 'no-store', 'X-Request-Id': reqId },
    },
  )
}

function detectImageFormat(bytes: Uint8Array): { contentType: string; ext: 'webp' | 'png' | 'jpg' | 'gif' } | null {
  if (bytes.byteLength < 12) return null
  // WebP: "RIFF" .... "WEBP"
  if (
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return { contentType: 'image/webp', ext: 'webp' }
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return { contentType: 'image/png', ext: 'png' }
  }
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { contentType: 'image/jpeg', ext: 'jpg' }
  }
  // GIF: "GIF8"
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
    return { contentType: 'image/gif', ext: 'gif' }
  }
  return null
}

function uint8ToBase64(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]!)
  }
  return btoa(bin)
}

function base64ToUint8(encoded: string): Uint8Array {
  const bin = atob(encoded)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i)
  }
  return out
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer)
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

function storeLogoInMemory(sha256: string, bytes: Uint8Array, contentType: string): void {
  if (logoMemoryStore.size >= MAX_MEMORY_LOGOS) {
    const oldest = logoMemoryStore.keys().next().value
    if (oldest) logoMemoryStore.delete(oldest)
  }
  logoMemoryStore.set(sha256, { bytes, contentType })
}

async function readDefaultEdgeCache(request: Request): Promise<Response | null> {
  try {
    const cacheStorage = (globalThis as { caches?: { default?: Cache } }).caches
    const hit = await cacheStorage?.default?.match(request)
    return hit ?? null
  } catch {
    return null
  }
}

async function writeDefaultEdgeCache(request: Request, response: Response): Promise<void> {
  try {
    const cacheStorage = (globalThis as { caches?: { default?: Cache } }).caches
    await cacheStorage?.default?.put(request, response.clone())
  } catch {
    // Edge Cache unavailable in unit tests / local node
  }
}

export function buildOpenApiSpec(origin: string) {
  return {
    openapi: '3.1.0',
    info: {
      title: 'AstroGate Public Read-Only & Content-Addressed Logo API',
      version: '1.2.0',
      description:
        'Public, unauthenticated JSON API for inspecting Stellar Soroban Fair-Flywheel v4.5 launches, anti-rug proofs, swap quotes, Sorobits SEP-50 NFTs, on-chain quests, and SHA-256 content-addressed token logos.',
    },
    servers: [{ url: origin }],
    paths: {
      '/api/v1/health': {
        get: {
          summary: 'Protocol overview, contracts, and tokenomics parameters',
          responses: { '200': { description: 'Protocol metadata JSON' } },
        },
      },
      '/api/v1/tokens': {
        get: {
          summary: 'List active bonding curves and graduated Soroswap DEX pairs (edge-cached 10s)',
          responses: { '200': { description: 'Market tokens snapshot' } },
        },
      },
      '/api/v1/tokens/{id}': {
        get: {
          summary: 'Inspect a token contract, curve state, king shout, and recent shouts',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Token details' }, '404': { description: 'Token not found' } },
        },
      },
      '/api/v1/tokens/{id}/audit': {
        get: {
          summary: 'Run automated on-chain anti-rug & ownership checks for a token',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Audit verification summary' } },
        },
      },
      '/api/v1/tokens/{id}/quote': {
        get: {
          summary: 'Quote a buy or sell swap against bonding curve or Soroswap AMM',
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'amountIn', in: 'query', required: true, schema: { type: 'string' } },
            { name: 'direction', in: 'query', required: false, schema: { type: 'string', enum: ['buy', 'sell'] } },
            { name: 'slippage', in: 'query', required: false, schema: { type: 'number' } },
          ],
          responses: { '200': { description: 'Deterministic swap quote' } },
        },
      },
      '/api/v1/sorobits': {
        get: {
          summary: 'Sorobits SEP-50 NFT collection stats and Genesis Archetypes (edge-cached 10s)',
          responses: { '200': { description: 'Sorobits metadata & supply' } },
        },
      },
      '/api/v1/quests/{address}': {
        get: {
          summary: 'Read verified on-chain Sorobits Season-1 quest progress for a Stellar account (G...)',
          parameters: [{ name: 'address', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Quest summary & Sorobits holdings' } },
        },
      },
      '/api/v1/logos': {
        post: {
          summary: 'Store a compressed raster token logo (<=32KB) and return its immutable SHA-256 URL',
          responses: { '200': { description: 'Content-addressed URL JSON' }, '413': { description: 'Logo > 32KB' }, '415': { description: 'Unsupported image magic bytes' } },
        },
      },
      '/api/v1/logos/{hash}.{ext}': {
        get: {
          summary: 'Fetch an immutable SHA-256 content-addressed token logo',
          parameters: [
            { name: 'hash', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'ext', in: 'path', required: true, schema: { type: 'string', enum: ['webp', 'png', 'jpg', 'gif'] } },
          ],
          responses: { '200': { description: 'Binary image bytes' }, '404': { description: 'Logo not found' } },
        },
      },
      '/api/v1/wallet/resolve': {
        get: {
          summary: 'Resolve a public @username handle, or authenticated self-lookup by Telegram user ID / Stellar address via AstroID',
          parameters: [{ name: 'q', in: 'query', required: true, schema: { type: 'string' } }],
          responses: {
            '200': { description: 'Public handle mapping or verified self AstroID profile' },
            '401': { description: 'Invalid X-Telegram-Init-Data' },
            '403': { description: 'Reverse or numeric ID lookup requires verified self-auth' },
            '404': { description: 'Wallet link not found' },
          },
        },
      },
      '/api/v1/wallet/connect/requests': {
        post: {
          summary: 'Proxy AstroConnect v1 signing requests to AstroWallet with server-pinned app identity',
          responses: {
            '201': { description: 'Created AstroConnect request handle' },
            '401': { description: 'Invalid or missing Telegram initData' },
            '413': { description: 'Payload exceeds 128 KB limit' },
          },
        },
      },
      '/api/v1/wallet/connect/requests/{id}': {
        get: {
          summary: 'Poll AstroConnect v1 signing request status using X-Connect-Token',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: {
            '200': { description: 'Request status' },
            '401': { description: 'Missing X-Connect-Token' },
          },
        },
      },
    },
  }
}

export async function handlePublicApiRequest(
  request: Request,
  env: Env,
): Promise<Response | null> {
  const url = new URL(request.url)
  const path = url.pathname

  if (path !== '/openapi.json' && path !== '/api/v1' && !path.startsWith('/api/v1/')) {
    return null
  }

  const isRestrictedWalletRoute =
    path === '/api/v1/wallet/link' ||
    path === '/api/v1/wallet/vault' ||
    path === '/api/v1/wallet/resolve' ||
    path === '/api/v1/wallet/connect/requests' ||
    path.startsWith('/api/v1/wallet/connect/requests/')

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: isRestrictedWalletRoute ? walletCorsHeaders(request, env) : PUBLIC_API_HEADERS,
    })
  }

  // Legacy local custody endpoints retired: custody lives exclusively in AstroWallet (@AstroNunaWalletBot).
  if (path === '/api/v1/wallet/link' || path === '/api/v1/wallet/vault') {
    const walletCors = walletCorsHeaders(request, env)
    return jsonOk(
      {
        ok: false,
        error:
          'Wallet custody and vault sync moved exclusively to AstroWallet (@AstroNunaWalletBot).',
      },
      410,
      walletCors,
    )
  }

  // Content-addressed immutable token logo upload (no API key required; verified by magic bytes + SHA-256)
  if (path === '/api/v1/logos' && request.method === 'POST') {
    if (isIpRateLimited('logos', request, LOGO_RATE_LIMIT_PER_MIN)) {
      return jsonError('Too many logo uploads. Try again in a minute.', 429, {
        'Cache-Control': 'no-store',
        'Retry-After': '60',
      })
    }
    try {
      const buf = await request.arrayBuffer()
      if (buf.byteLength <= 0 || buf.byteLength > MAX_LOGO_BYTES) {
        return jsonError(`Logo payload must be 1..=${MAX_LOGO_BYTES} bytes`, 413)
      }
      const bytes = new Uint8Array(buf)
      const detected = detectImageFormat(bytes)
      if (!detected) {
        return jsonError('Unsupported image bytes (expected WebP, PNG, JPEG, or GIF)', 415)
      }
      const sha256 = await sha256Hex(bytes)
      const declaredHash = request.headers.get('X-Logo-Sha256')?.trim().toLowerCase()
      if (declaredHash && declaredHash !== sha256) {
        return jsonError('SHA-256 integrity mismatch', 400)
      }

      storeLogoInMemory(sha256, bytes, detected.contentType)
      if (env.ASTRO_KV) {
        await env.ASTRO_KV.put(
          `logo:${sha256}`,
          JSON.stringify({ contentType: detected.contentType, base64: uint8ToBase64(bytes) }),
          { expirationTtl: 31_536_000 },
        )
      }

      const publicUrl = `${url.origin}/api/v1/logos/${sha256}.${detected.ext}`
      await writeDefaultEdgeCache(
        new Request(publicUrl, { method: 'GET' }),
        new Response(bytes.slice().buffer, {
          status: 200,
          headers: {
            'Content-Type': detected.contentType,
            'Cache-Control': 'public, max-age=31536000, immutable',
            ETag: `"${sha256}"`,
            'Access-Control-Allow-Origin': '*',
            'X-Content-Type-Options': 'nosniff',
          },
        }),
      )

      return jsonOk({
        ok: true,
        sha256,
        contentType: detected.contentType,
        bytes: bytes.byteLength,
        url: publicUrl,
      })
    } catch (err) {
      return jsonError(err instanceof Error ? err.message : 'Logo upload failed', 400)
    }
  }

  if (path === '/api/v1/wallet/connect/requests' && request.method === 'POST') {
    const walletCors = walletCorsHeaders(request, env)
    if (isIpRateLimited('wallet-connect-create', request, 30)) {
      return jsonError('Too many connect requests. Try again in a minute.', 429, {
        ...walletCors,
        'Retry-After': '60',
      })
    }
    if (!env.ASTROWALLET && !env.ASTROWALLET_API_BASE_URL) {
      return jsonOk(
        { ok: false, error: 'AstroWallet Connect service binding is not configured' },
        503,
        walletCors,
      )
    }
    const { network } = resolveWorkerNetwork(env)
    const initData = request.headers.get('X-Telegram-Init-Data')?.trim()
    let verifiedTgUser: { id: number; username?: string } | null = null

    if (initData) {
      if (!env.TELEGRAM_BOT_TOKEN) {
        return jsonOk(
          { ok: false, error: 'Telegram bot verification is not configured on this worker.' },
          503,
          walletCors,
        )
      }
      const validInit = await verifyTelegramInitData(initData, env.TELEGRAM_BOT_TOKEN, 300)
      if (!validInit) {
        return jsonOk(
          { ok: false, error: 'Invalid or expired Telegram initData.' },
          401,
          walletCors,
        )
      }
      const parsedUser = parseTelegramInitDataUser(initData)
      if (!parsedUser) {
        return jsonOk(
          { ok: false, error: 'Missing Telegram user payload in initData.' },
          401,
          walletCors,
        )
      }
      verifiedTgUser = parsedUser
    } else if (network === 'mainnet') {
      return jsonOk(
        { ok: false, error: 'Verified Telegram initData required.' },
        401,
        walletCors,
      )
    }

    try {
      const contentLen = Number(request.headers.get('Content-Length') ?? '0')
      if (Number.isFinite(contentLen) && contentLen > MAX_JSON_BODY_BYTES) {
        return jsonOk(
          { ok: false, error: 'Connect request payload exceeds 128 KB limit' },
          413,
          walletCors,
        )
      }
      const bodyText = await request.text()
      if (new TextEncoder().encode(bodyText).byteLength > MAX_JSON_BODY_BYTES) {
        return jsonOk(
          { ok: false, error: 'Connect request payload exceeds 128 KB limit' },
          413,
          walletCors,
        )
      }
      let parsedBody: unknown
      try {
        parsedBody = JSON.parse(bodyText)
      } catch {
        return jsonOk({ ok: false, error: 'Invalid JSON body' }, 400, walletCors)
      }
      if (!parsedBody || typeof parsedBody !== 'object' || Array.isArray(parsedBody)) {
        return jsonOk({ ok: false, error: 'Invalid connect request body' }, 400, walletCors)
      }
      const reqObj = parsedBody as {
        action?: unknown
        app?: Record<string, unknown> | null
        payload?: Record<string, unknown> | null
        ttlSeconds?: unknown
      }
      const validActions = new Set(['auth', 'sign_xdr', 'sign_message', 'sign_auth_entry'])
      if (
        typeof reqObj.action !== 'string' ||
        !validActions.has(reqObj.action) ||
        !reqObj.payload ||
        typeof reqObj.payload !== 'object' ||
        Array.isArray(reqObj.payload)
      ) {
        return jsonOk(
          { ok: false, error: 'Invalid connect request: valid action and payload are required' },
          400,
          walletCors,
        )
      }

      const canonicalOrigin =
        env.APP_BASE_URL && env.APP_BASE_URL.startsWith('https://')
          ? env.APP_BASE_URL.replace(/\/+$/, '')
          : url.origin
      const rawReturnParam =
        reqObj.app && typeof reqObj.app === 'object'
          ? reqObj.app.returnStartAppParam
          : undefined
      const safeReturnParam =
        typeof rawReturnParam === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(rawReturnParam)
          ? rawReturnParam
          : undefined

      // Server-side canonical app identity & expectedTelegramUserId pinning
      const sanitizedPayload: Record<string, unknown> = { ...reqObj.payload }
      if (verifiedTgUser) {
        sanitizedPayload.expectedTelegramUserId = String(verifiedTgUser.id)
      }
      const sanitizedBody: Record<string, unknown> = {
        action: reqObj.action,
        app: {
          name: 'AstroGate',
          botUsername: env.TELEGRAM_BOT_USERNAME?.trim() || 'AstroGateSorobanBot',
          miniAppShortName: env.TELEGRAM_MINI_APP_SHORT_NAME?.trim() || 'app',
          origin: canonicalOrigin,
          ...(safeReturnParam ? { returnStartAppParam: safeReturnParam } : {}),
        },
        payload: sanitizedPayload,
      }
      if (typeof reqObj.ttlSeconds === 'number' && Number.isFinite(reqObj.ttlSeconds)) {
        sanitizedBody.ttlSeconds = reqObj.ttlSeconds
      }

      const initHeaders = new Headers({
        'Content-Type': 'application/json',
        'X-Astro-Network': network,
      })
      if (verifiedTgUser && initData) {
        initHeaders.set('X-Telegram-Init-Data', initData)
        // Only grant official Astro Nuna trustTier to cryptographically verified Telegram sessions
        if (env.ECOSYSTEM_SHARED_INTENT_SECRET?.trim()) {
          initHeaders.set('X-Ecosystem-Secret', env.ECOSYSTEM_SHARED_INTENT_SECRET.trim())
        }
      }

      const serializedBody = JSON.stringify(sanitizedBody)
      const upstreamRes = env.ASTROWALLET
        ? await env.ASTROWALLET.fetch('https://astrowallet.internal/v1/connect/requests', {
            method: 'POST',
            headers: initHeaders,
            body: serializedBody,
          })
        : await fetch(
            `${env.ASTROWALLET_API_BASE_URL!.replace(/\/+$/, '')}/v1/connect/requests`,
            {
              method: 'POST',
              headers: initHeaders,
              body: serializedBody,
            },
          )
      const data = await upstreamRes.json().catch(() => ({}))
      return jsonOk(data, upstreamRes.status, walletCors)
    } catch (err) {
      return jsonOk(
        { ok: false, error: err instanceof Error ? err.message : 'AstroConnect proxy failed' },
        502,
        walletCors,
      )
    }
  }

  if (request.method !== 'GET') {
    return jsonError('Method Not Allowed', 405)
  }

  try {
    const logoGetMatch = /^\/api\/v1\/logos\/([0-9a-f]{64})\.(webp|png|jpg|gif)$/.exec(path)
    if (logoGetMatch?.[1]) {
      const sha256 = logoGetMatch[1]
      const canonicalCacheReq = new Request(`${url.origin}${path}`, { method: 'GET' })
      const cached = await readDefaultEdgeCache(canonicalCacheReq)
      if (cached) return cached

      let entry = logoMemoryStore.get(sha256)
      if (!entry && env.ASTRO_KV) {
        const raw = await env.ASTRO_KV.get(`logo:${sha256}`)
        if (raw) {
          const parsed = JSON.parse(raw) as { contentType?: string; base64?: string }
          if (parsed.contentType && parsed.base64) {
            entry = {
              contentType: parsed.contentType,
              bytes: base64ToUint8(parsed.base64),
            }
            storeLogoInMemory(sha256, entry.bytes, entry.contentType)
          }
        }
      }
      if (!entry) {
        return jsonError('Logo not found', 404)
      }
      const res = new Response(entry.bytes.slice().buffer, {
        status: 200,
        headers: {
          'Content-Type': entry.contentType,
          'Cache-Control': 'public, max-age=31536000, immutable',
          ETag: `"${sha256}"`,
          'Access-Control-Allow-Origin': '*',
          'X-Content-Type-Options': 'nosniff',
        },
      })
      await writeDefaultEdgeCache(canonicalCacheReq, res)
      return res
    }

    if (path === '/openapi.json') {
      return jsonOk(buildOpenApiSpec(url.origin))
    }
    if (path === '/api/v1' || path === '/api/v1/health') {
      return jsonOk({ ok: true, ...buildProtocolOverview(env) })
    }
    if (path === '/api/v1/tokens') {
      const canonicalCacheReq = new Request(`${url.origin}${path}`, { method: 'GET' })
      const cached = await readDefaultEdgeCache(canonicalCacheReq)
      if (cached) return cached
      const data = await listMarketTokensApi(env)
      const res = jsonOk(data, 200, {
        'Cache-Control': 'public, max-age=10, stale-while-revalidate=30',
      })
      if (data.ok) await writeDefaultEdgeCache(canonicalCacheReq, res)
      return res
    }
    if (path === '/api/v1/sorobits') {
      const canonicalCacheReq = new Request(`${url.origin}${path}`, { method: 'GET' })
      const cached = await readDefaultEdgeCache(canonicalCacheReq)
      if (cached) return cached
      const data = await getSorobitsApi(env)
      const res = jsonOk(
        { ok: true, ...data },
        200,
        { 'Cache-Control': 'public, max-age=10, stale-while-revalidate=30' },
      )
      await writeDefaultEdgeCache(canonicalCacheReq, res)
      return res
    }

    const questMatch = /^\/api\/v1\/quests\/(G[A-Z2-7]{55})$/.exec(path)
    if (questMatch?.[1]) {
      if (!isAccountAddr(questMatch[1])) {
        return jsonError('Invalid Stellar account address', 400)
      }
      const summary = await fetchUserQuestStatus(questMatch[1], env)
      return jsonOk({ ok: true, ...summary })
    }

    const tokenAuditMatch = /^\/api\/v1\/tokens\/([A-Z0-9]+)\/audit$/.exec(path)
    if (tokenAuditMatch?.[1]) {
      const result = await auditTokenApi(tokenAuditMatch[1], env)
      if (!result) return jsonError('Token not found', 404)
      return jsonOk({ ok: true, ...result })
    }

    const tokenQuoteMatch = /^\/api\/v1\/tokens\/([A-Z0-9]+)\/quote$/.exec(path)
    if (tokenQuoteMatch?.[1]) {
      const rawAmount = (url.searchParams.get('amountIn') ?? '').trim()
      if (!/^\d+$/.test(rawAmount)) {
        return jsonError('Query parameter `amountIn` must be a positive integer string in stroops/base units')
      }
      const dirParam = (url.searchParams.get('direction') ?? 'buy').trim().toLowerCase()
      if (dirParam !== 'buy' && dirParam !== 'sell') {
        return jsonError('Query parameter `direction` must be `buy` or `sell`')
      }
      const slippageRaw = Number(url.searchParams.get('slippage') ?? '2')
      const quote = await quoteTokenSwapApi(
        {
          tokenId: tokenQuoteMatch[1],
          amountInStroops: BigInt(rawAmount),
          direction: dirParam,
          slippagePercent: Number.isFinite(slippageRaw) ? slippageRaw : 2,
        },
        env,
      )
      return jsonOk({ ok: true, ...quote })
    }

    if (path === '/api/v1/wallet/resolve') {
      const initData = request.headers.get('X-Telegram-Init-Data')?.trim() ?? ''
      const walletCors = walletCorsHeaders(request, env)
      const respHeaders = initData
        ? { ...walletCors, 'Cache-Control': 'no-store' }
        : { 'Cache-Control': 'no-store' }

      if (isIpRateLimited('wallet-resolve', request, WALLET_RESOLVE_RATE_LIMIT_PER_MIN)) {
        return jsonError('Too many wallet resolve requests. Try again in a minute.', 429, {
          ...respHeaders,
          'Retry-After': '60',
        })
      }

      const q = (url.searchParams.get('q') ?? '').trim()
      if (!q || q.length > 64) {
        return jsonOk({ ok: false, found: false, error: 'Missing query parameter q' }, 400, respHeaders)
      }

      let verifiedTgUser: { id: number; username?: string } | null = null
      if (initData) {
        if (!env.TELEGRAM_BOT_TOKEN) {
          return jsonOk(
            { ok: false, found: false, error: 'Telegram bot verification is not configured' },
            503,
            respHeaders,
          )
        }
        const validInit = await verifyTelegramInitData(initData, env.TELEGRAM_BOT_TOKEN, 300)
        const parsedUser = validInit ? parseTelegramInitDataUser(initData) : null
        if (!validInit || !parsedUser) {
          return jsonOk(
            { ok: false, found: false, error: 'Invalid or expired Telegram initData' },
            401,
            respHeaders,
          )
        }
        verifiedTgUser = parsedUser
      }

      const isNumericId = /^\d{1,20}$/.test(q)
      const isStellarAddr = /^[GC][A-Z2-7]{55}$/.test(q)
      const isUsername = /^@?[a-zA-Z0-9_]{3,32}$/.test(q)
      if (!isNumericId && !isStellarAddr && !isUsername) {
        return jsonOk({ ok: false, found: false, error: 'Unsupported AstroID query format' }, 400, respHeaders)
      }

      if (isNumericId) {
        if (!verifiedTgUser || String(verifiedTgUser.id) !== q) {
          return jsonOk(
            { ok: false, found: false, error: 'Numeric Telegram ID lookup requires authenticated self-lookup' },
            403,
            respHeaders,
          )
        }
        const link = await resolveWalletIdentity(q, env, { internal: true })
        if (!link) {
          return jsonOk({ ok: false, found: false, error: 'Wallet link not found' }, 404, respHeaders)
        }
        return jsonOk({ ok: true, found: true, ...link }, 200, respHeaders)
      }

      if (isStellarAddr) {
        if (!verifiedTgUser) {
          return jsonOk(
            { ok: false, found: false, error: 'Reverse address lookup requires authenticated self-lookup' },
            403,
            respHeaders,
          )
        }
        const link = await resolveWalletIdentity(q, env, { internal: true })
        if (!link || link.tgUserId !== verifiedTgUser.id) {
          return jsonOk(
            { ok: false, found: false, error: 'Reverse address lookup forbidden for other accounts' },
            403,
            respHeaders,
          )
        }
        return jsonOk({ ok: true, found: true, ...link }, 200, respHeaders)
      }

      // Username handle lookup
      const cleanUname = normalizeTelegramUsername(q)
      const isSelfUsername = Boolean(
        verifiedTgUser?.username && normalizeTelegramUsername(verifiedTgUser.username) === cleanUname,
      )
      if (isSelfUsername) {
        const link = await resolveWalletIdentity(cleanUname, env, { internal: true })
        if (!link) {
          return jsonOk({ ok: false, found: false, error: 'Wallet link not found' }, 404, respHeaders)
        }
        return jsonOk({ ok: true, found: true, ...link }, 200, respHeaders)
      }

      const publicLink = await resolveWalletIdentity(cleanUname, env, { internal: false })
      if (!publicLink) {
        return jsonOk({ ok: false, found: false, error: 'Wallet link not found' }, 404, respHeaders)
      }
      return jsonOk(
        {
          ok: true,
          found: true,
          username: publicLink.username,
          primaryPublicKey: publicLink.primaryPublicKey,
        },
        200,
        respHeaders,
      )
    }

    const connectReqMatch = /^\/api\/v1\/wallet\/connect\/requests\/([A-Za-z0-9_-]{8,96})$/.exec(path)
    if (connectReqMatch?.[1]) {
      const walletCors = walletCorsHeaders(request, env)
      if (isIpRateLimited('wallet-connect-poll', request, 120)) {
        return jsonError('Too many connect status checks. Try again shortly.', 429, {
          ...walletCors,
          'Retry-After': '60',
        })
      }
      const connectToken = request.headers.get('X-Connect-Token')?.trim()
      if (!connectToken) {
        return jsonOk({ ok: false, error: 'Missing X-Connect-Token header' }, 401, walletCors)
      }
      if (!env.ASTROWALLET && !env.ASTROWALLET_API_BASE_URL) {
        return jsonOk(
          { ok: false, error: 'AstroWallet Connect service binding is not configured' },
          503,
          walletCors,
        )
      }
      const { network } = resolveWorkerNetwork(env)
      const reqId = connectReqMatch[1]
      const pollHeaders = {
        'X-Connect-Token': connectToken,
        'X-Astro-Network': network,
      }
      const upstreamRes = env.ASTROWALLET
        ? await env.ASTROWALLET.fetch(
            `https://astrowallet.internal/v1/connect/requests/${reqId}`,
            { headers: pollHeaders },
          )
        : await fetch(
            `${env.ASTROWALLET_API_BASE_URL!.replace(/\/+$/, '')}/v1/connect/requests/${reqId}`,
            { headers: pollHeaders },
          )
      const data = await upstreamRes.json().catch(() => ({}))
      return jsonOk(data, upstreamRes.status, walletCors)
    }

    const tokenDetailMatch = /^\/api\/v1\/tokens\/([A-Z0-9]+)$/.exec(path)
    if (tokenDetailMatch?.[1]) {
      const details = await inspectTokenApi(tokenDetailMatch[1], env)
      if (!details) return jsonError('Token not found', 404)
      return jsonOk({ ok: true, ...details })
    }

    return jsonError('API endpoint not found', 404)
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unexpected API error'
    return jsonError(msg, 400)
  }
}
