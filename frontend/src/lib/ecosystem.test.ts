import { Keypair } from '@stellar/stellar-sdk'
import { describe, expect, it, vi } from 'vitest'
import {
  buildAstroDexMarketUrl,
  buildAstroDexXrayUrl,
  buildAstroWalletBridgeUrl,
  buildAstroWalletCollectiblesUrl,
  buildAstroWalletConnectUrl,
  buildAstroWalletDropUrl,
  buildSorobitsMarketplaceUrl,
  getAstroWalletApiBaseUrl,
  resolveAstroWalletIdentity,
} from './ecosystem'
import { astroWalletConnectSigner } from './signer'

describe('ecosystem helpers (AstroWallet SSO & AstroDex)', () => {
  it('provides canonical AstroNuna ecosystem defaults when env vars are omitted', () => {
    expect(buildAstroWalletConnectUrl('t-vault')).toBe(
      'https://t.me/AstroNunaWalletBot/wallet?startapp=t-vault',
    )
    expect(buildAstroWalletDropUrl()).toBe(
      'https://t.me/AstroNunaWalletBot/wallet?startapp=t-activity',
    )
    expect(buildAstroWalletBridgeUrl()).toBe(
      'https://t.me/AstroNunaWalletBot/wallet?startapp=t-wallet',
    )
    expect(buildAstroWalletCollectiblesUrl()).toBe(
      'https://t.me/AstroNunaWalletBot/wallet?startapp=t-nfts',
    )
    expect(buildAstroDexMarketUrl()).toBe(
      'https://t.me/AstroNunaDexBot/dex?startapp=tab_radar',
    )
    expect(buildAstroDexXrayUrl('CAI637WCEILQF3ZYOV6BRUCX532XQIVOOJ4CRWFPWHQRJHOH5OKHSXRE')).toBe(
      'https://t.me/AstroNunaDexBot/dex?startapp=scan_CAI637WCEILQF3ZYOV6BRUCX532XQIVOOJ4CRWFPWHQRJHOH5OKHSXRE',
    )
    expect(getAstroWalletApiBaseUrl()).toBe('https://wallet.astronuna.com')
  })

  it('builds Telegram deep links when bot usernames are provided', () => {
    expect(
      buildAstroWalletConnectUrl('t-vault', {
        botUsername: '@AstroWalletAppBot',
        shortName: 'wallet',
      }),
    ).toBe('https://t.me/AstroWalletAppBot/wallet?startapp=t-vault')

    expect(
      buildAstroDexMarketUrl({
        pairId: 'CA32TMZ2AODXI7K7B6T2YPZR52HJKFCY5GT2DNHMOL326DLSNPX55BUP',
        botUsername: 'AstroDexBot',
        shortName: 'dex',
      }),
    ).toBe(
      'https://t.me/AstroDexBot/dex?startapp=pair_CA32TMZ2AODXI7K7B6T2YPZR52HJKFCY5GT2DNHMOL326DLSNPX55BUP',
    )

    expect(
      buildAstroDexMarketUrl({
        tokenId: 'CAI637WCEILQF3ZYOV6BRUCX532XQIVOOJ4CRWFPWHQRJHOH5OKHSXRE',
        botUsername: 'AstroDexBot',
      }),
    ).toBe(
      'https://t.me/AstroDexBot?startapp=token_CAI637WCEILQF3ZYOV6BRUCX532XQIVOOJ4CRWFPWHQRJHOH5OKHSXRE',
    )
  })

  it('rejects insecure API URLs and resolves valid AstroWallet AstroID responses', async () => {
    expect(getAstroWalletApiBaseUrl('http://evil.example.org')).toBeNull()
    expect(getAstroWalletApiBaseUrl('https://astrowallet.example/')).toBe(
      'https://astrowallet.example',
    )

    const pub = Keypair.random().publicKey()
    const resolved = await resolveAstroWalletIdentity('@astro_pilot', {
      baseUrl: 'https://astrowallet.example',
      fetchFn: async (input) => {
        expect(String(input)).toBe(
          'https://astrowallet.example/v1/identity/resolve?q=astro_pilot',
        )
        return new Response(
          JSON.stringify({
            ok: true,
            found: true,
            username: 'astro_pilot',
            primaryAddress: pub,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      },
    })

    expect(resolved).toEqual({
      address: pub,
      username: 'astro_pilot',
      verifiedTelegram: true,
    })

    const offline = await resolveAstroWalletIdentity('@astro_pilot', {
      baseUrl: 'https://astrowallet.example',
      fetchFn: async () => {
        throw new Error('network down')
      },
    })
    expect(offline).toBeNull()
  })

  it('builds standalone Sorobits Marketplace URLs via HTTPS base or Telegram bot deep link', () => {
    expect(
      buildSorobitsMarketplaceUrl({
        baseUrl: 'https://sorobits.market/',
        tokenId: 42,
      }),
    ).toBe('https://sorobits.market/sorobits/42')

    expect(
      buildSorobitsMarketplaceUrl({
        botUsername: '@AstroMarketBot',
        shortName: 'market',
        tokenId: 7,
      }),
    ).toBe('https://t.me/AstroMarketBot/market?startapp=sorobit_7')

    expect(buildSorobitsMarketplaceUrl({ baseUrl: 'http://evil.example' })).toBeNull()
  })

  it('routes astroWalletConnectSigner through @astrowallet/connect with botUsername, sourceAddress, and xdrSha256', async () => {
    const pub = Keypair.random().publicKey()
    const captured: {
      networkHeader?: string | null
      app?: { botUsername?: string; returnStartAppParam?: string }
      payload?: { sourceAddress?: string; xdrSha256?: string; subAction?: string; fromAsset?: string; toAsset?: string }
    } = {}
    const originalFetch = globalThis.fetch
    globalThis.fetch = vi.fn(async (input, init) => {
      const url = String(input)
      if (url.endsWith('/api/v1/wallet/connect/requests') && init?.method === 'POST') {
        const headers = new Headers(init.headers)
        captured.networkHeader = headers.get('X-Astro-Network')
        const parsed = JSON.parse(String(init.body)) as typeof captured
        captured.app = parsed.app
        captured.payload = parsed.payload
        return new Response(
          JSON.stringify({
            ok: true,
            requestId: 'ac_gate_01',
            network: 'testnet',
            action: 'sign_xdr',
            trustTier: 'official',
            sig: 'a'.repeat(32),
            resultToken: 'rt_gate_01',
            expiresAt: Math.floor(Date.now() / 1000) + 300,
            deepLink: 'https://t.me/AstroWalletAppBot/wallet?startapp=c-ac_gate_01-aaaa',
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.endsWith('/api/v1/wallet/connect/requests/ac_gate_01')) {
        return new Response(
          JSON.stringify({
            ok: true,
            requestId: 'ac_gate_01',
            network: 'testnet',
            action: 'sign_xdr',
            status: 'approved',
            trustTier: 'official',
            expiresAt: Math.floor(Date.now() / 1000) + 300,
            result: {
              status: 'approved',
              address: pub,
              signedXdr: 'SIGNED_XDR_BASE64',
              completedAt: Math.floor(Date.now() / 1000),
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response('not found', { status: 404 })
    }) as typeof fetch

    try {
      const signer = astroWalletConnectSigner(pub, {
        humanSummary: 'Buy ASTRO on AstroGate Bonding Curve',
        subAction: 'astrogate_curve_buy',
        fromAsset: 'XLM',
        toAsset: 'ASTRO',
        returnStartAppParam: 'CAI637WCEILQF3ZYOV6BRUCX532XQIVOOJ4CRWFPWHQRJHOH5OKHSXRE',
      })
      const res = await signer.signTransaction('UNSIGNED_XDR_BASE64', {})
      expect(res.signedTxXdr).toBe('SIGNED_XDR_BASE64')
      expect(res.signerAddress).toBe(pub)
      expect(captured.networkHeader).toBe('testnet')
      expect(captured.app?.botUsername).toBe('AstroGateSorobanBot')
      expect(captured.app?.returnStartAppParam).toBe(
        'CAI637WCEILQF3ZYOV6BRUCX532XQIVOOJ4CRWFPWHQRJHOH5OKHSXRE',
      )
      expect(captured.payload?.sourceAddress).toBe(pub)
      expect(captured.payload?.subAction).toBe('astrogate_curve_buy')
      expect(captured.payload?.fromAsset).toBe('XLM')
      expect(captured.payload?.toAsset).toBe('ASTRO')
      expect(captured.payload?.xdrSha256).toMatch(/^[a-f0-9]{64}$/)
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('delegates astroWalletConnectSigner.signAuthEntry through @astrowallet/connect v1.0.0', async () => {
    const pub = Keypair.random().publicKey()
    let capturedAction: string | undefined
    const originalFetch = globalThis.fetch
    globalThis.fetch = vi.fn(async (input, init) => {
      const url = String(input)
      if (url.endsWith('/api/v1/wallet/connect/requests') && init?.method === 'POST') {
        const parsed = JSON.parse(String(init.body)) as { action?: string }
        capturedAction = parsed.action
        return new Response(
          JSON.stringify({
            ok: true,
            requestId: 'ac_gate_auth_01',
            network: 'testnet',
            action: 'sign_auth_entry',
            trustTier: 'official',
            sig: 'b'.repeat(32),
            resultToken: 'rt_gate_auth_01',
            expiresAt: Math.floor(Date.now() / 1000) + 300,
            deepLink: 'https://t.me/AstroWalletAppBot/wallet?startapp=c-ac_gate_auth_01-bbbb',
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.endsWith('/api/v1/wallet/connect/requests/ac_gate_auth_01')) {
        return new Response(
          JSON.stringify({
            ok: true,
            requestId: 'ac_gate_auth_01',
            network: 'testnet',
            action: 'sign_auth_entry',
            status: 'approved',
            trustTier: 'official',
            expiresAt: Math.floor(Date.now() / 1000) + 300,
            result: {
              status: 'approved',
              address: pub,
              signedAuthEntry: 'SIGNED_AUTH_ENTRY_BASE64',
              completedAt: Math.floor(Date.now() / 1000),
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response('not found', { status: 404 })
    }) as typeof fetch

    try {
      const signer = astroWalletConnectSigner(pub)
      const res = await signer.signAuthEntry!('AUTH_ENTRY_XDR_BASE64', {})
      expect(capturedAction).toBe('sign_auth_entry')
      expect(res.signedAuthEntry).toBe('SIGNED_AUTH_ENTRY_BASE64')
      expect(res.signerAddress).toBe(pub)
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})
