import { isValidStellarAddress } from './address'
import { resolveAstroWalletIdentity } from './ecosystem'

export interface ResolvedRecipient {
  address: string
  username: string | null
  verifiedTelegram: boolean
}

function normalizeTelegramUsername(raw: string): string {
  return raw.trim().replace(/^@/, '').toLowerCase()
}

function directoryEndpoints(path: string, customBase?: string): string[] {
  if (customBase) {
    return [`${customBase.replace(/\/+$/, '')}${path}`]
  }
  return [path]
}

function timeoutSignal(ms = 5_000): AbortSignal | undefined {
  return typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal
    ? AbortSignal.timeout(ms)
    : undefined
}

/**
 * Resolves either a direct Stellar `G...` address or a `@username` handle.
 * Calls same-origin AstroGate Worker (`/api/v1/wallet/resolve`) FIRST so strict CSP
 * and `X-Astro-Network` routing are preserved (Worker prioritizes `env.ASTROWALLET`).
 * Only falls back to direct `resolveAstroWalletIdentity` if `VITE_ASTROWALLET_API_BASE_URL`
 * is explicitly configured and no `options.baseUrl` override was provided.
 */
export async function resolveUsernameOrAddress(
  input: string,
  options?: { baseUrl?: string; fetchFn?: typeof fetch },
): Promise<ResolvedRecipient | null> {
  const trimmed = input.trim()
  if (!trimmed) return null

  if (isValidStellarAddress(trimmed)) {
    return { address: trimmed, username: null, verifiedTelegram: false }
  }

  if (!/^@?[a-zA-Z0-9_]{3,32}$/.test(trimmed)) {
    return null
  }
  const cleanUsername = normalizeTelegramUsername(trimmed)

  const fetchImpl = options?.fetchFn ?? globalThis.fetch
  if (typeof fetchImpl !== 'function') return null

  const queryPath = `/api/v1/wallet/resolve?q=${encodeURIComponent(cleanUsername)}`
  for (const endpoint of directoryEndpoints(queryPath, options?.baseUrl)) {
    try {
      const res = await fetchImpl(endpoint, {
        method: 'GET',
        signal: timeoutSignal(),
      })
      if (!res.ok) continue
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean
        found?: boolean
        username?: string
        primaryPublicKey?: string
        verifiedTelegram?: boolean
      } | null
      if (
        json?.ok &&
        json.found &&
        typeof json.primaryPublicKey === 'string' &&
        isValidStellarAddress(json.primaryPublicKey)
      ) {
        return {
          address: json.primaryPublicKey,
          username: json.username ?? cleanUsername,
          verifiedTelegram: Boolean(json.verifiedTelegram),
        }
      }
    } catch {
      // Fall through to optional explicit override below
    }
  }

  const explicitAstroWalletUrl = (
    import.meta.env as Record<string, string | undefined> | undefined
  )?.VITE_ASTROWALLET_API_BASE_URL?.trim()
  if (!options?.baseUrl && explicitAstroWalletUrl) {
    const astroIdMatch = await resolveAstroWalletIdentity(cleanUsername, {
      baseUrl: explicitAstroWalletUrl,
      fetchFn: fetchImpl,
    })
    if (astroIdMatch) {
      return astroIdMatch
    }
  }

  return null
}
