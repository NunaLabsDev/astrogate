import { Keypair } from '@stellar/stellar-sdk'
import { describe, expect, it } from 'vitest'
import type { Env } from './types'
import { resolveWalletIdentity } from './wallet'

describe('AstroGate Worker resolveWalletIdentity AstroWallet precedence & privacy', () => {
  it('prioritizes Pillar 1 AstroWallet AstroID directory over stale local ASTRO_KV records on internal lookup', async () => {
    const staleKvPub = Keypair.random().publicKey()
    const astroWalletPub = Keypair.random().publicKey()
    const smartAddr = `C${astroWalletPub.slice(1)}`

    const kvStore = new Map<string, string>([
      [
        'wlink:testnet:uid:777888',
        JSON.stringify({
          network: 'testnet',
          username: 'pilot_stale',
          tgUserId: 777888,
          primaryPublicKey: staleKvPub,
          wallets: [staleKvPub],
          verifiedTelegram: true,
          updatedAt: 1_000,
        }),
      ],
    ])

    const env = {
      STELLAR_NETWORK: 'testnet',
      ECOSYSTEM_SHARED_INTENT_SECRET: 'test-eco-secret-32-chars-minimum!!',
      ASTRO_KV: {
        get: async (key: string) => kvStore.get(key) ?? null,
        put: async () => undefined,
        delete: async () => undefined,
      },
      ASTROWALLET: {
        fetch: async (input: RequestInfo | URL) => {
          const req = input instanceof Request ? input : new Request(String(input))
          expect(req.url).toContain('/v1/identity/resolve?q=777888')
          expect(req.headers.get('X-Ecosystem-Secret')).toBe('test-eco-secret-32-chars-minimum!!')
          expect(req.headers.get('X-Astro-Network')).toBe('testnet')
          return new Response(
            JSON.stringify({
              ok: true,
              found: true,
              username: 'pilot_astroid',
              telegramUserId: '777888',
              primaryAddress: astroWalletPub,
              preferredNetwork: 'testnet',
              activeAddress: astroWalletPub,
              accounts: [
                { address: astroWalletPub, kind: 'classic', label: 'Main Classic', isDefault: true },
                { address: smartAddr, kind: 'smart', label: 'Smart Vault', isDefault: false },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        },
      },
    } as unknown as Env

    const resolved = await resolveWalletIdentity('777888', env, { internal: true })
    expect(resolved?.primaryPublicKey).toBe(astroWalletPub)
    expect(resolved?.username).toBe('pilot_astroid')
    expect(resolved?.preferredNetwork).toBe('testnet')
    expect(resolved?.activeAddress).toBe(astroWalletPub)
    expect(resolved?.accounts).toHaveLength(2)
    expect(resolved?.accounts?.[1]?.kind).toBe('smart')
  })

  it('blocks numeric ID and reverse address lookups when internal=false and omits X-Ecosystem-Secret', async () => {
    const astroWalletPub = Keypair.random().publicKey()
    let sawSecretHeader: string | null = null
    let sawNetworkHeader: string | null = null

    const env = {
      STELLAR_NETWORK: 'testnet',
      ECOSYSTEM_SHARED_INTENT_SECRET: 'should-never-leak-on-public-lookup',
      ASTROWALLET: {
        fetch: async (input: RequestInfo | URL) => {
          const req = input instanceof Request ? input : new Request(String(input))
          sawSecretHeader = req.headers.get('X-Ecosystem-Secret')
          sawNetworkHeader = req.headers.get('X-Astro-Network')
          return new Response(
            JSON.stringify({
              ok: true,
              found: true,
              username: 'public_pilot',
              primaryAddress: astroWalletPub,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        },
      },
    } as unknown as Env

    expect(await resolveWalletIdentity('777888', env)).toBeNull()
    expect(await resolveWalletIdentity(astroWalletPub, env)).toBeNull()

    const byUsername = await resolveWalletIdentity('@public_pilot', env)
    expect(byUsername?.primaryPublicKey).toBe(astroWalletPub)
    expect(sawSecretHeader).toBeNull()
    expect(sawNetworkHeader).toBe('testnet')
  })

  it('falls back to local ASTRO_KV when AstroWallet binding is absent or misses (internal lookup)', async () => {
    const kvPub = Keypair.random().publicKey()
    const kvStore = new Map<string, string>([
      [
        'wlink:testnet:uid:999000',
        JSON.stringify({
          network: 'testnet',
          username: 'legacy_pilot',
          tgUserId: 999000,
          primaryPublicKey: kvPub,
          wallets: [kvPub],
          verifiedTelegram: true,
          updatedAt: 2_000,
        }),
      ],
    ])

    const env = {
      STELLAR_NETWORK: 'testnet',
      ASTRO_KV: {
        get: async (key: string) => kvStore.get(key) ?? null,
        put: async () => undefined,
        delete: async () => undefined,
      },
    } as unknown as Env

    const resolved = await resolveWalletIdentity('999000', env, { internal: true })
    expect(resolved?.primaryPublicKey).toBe(kvPub)
  })
})
