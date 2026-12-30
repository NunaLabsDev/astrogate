import { createAstroConnectClient } from '@astrowallet/connect'
import type { Signer } from '@stellar/stellar-sdk/contract'
import { isValidStellarAddress } from './address'
import { BRAND } from './brand'
import { getAstroGateBotUsername } from './ecosystem'
import { NETWORK_NAME, NETWORK_PASSPHRASE } from './network'
import {
  getTelegramInitDataRaw,
  getTelegramWebApp,
  openTelegramDeepLink,
  readTelegramUser,
} from './telegram'

export interface SigningContext {
  humanSummary?: string
  subAction?: string
  fromAsset?: string
  toAsset?: string
  returnStartAppParam?: string
}

function isStellarAnyAddress(address: string): boolean {
  return isValidStellarAddress(address) || /^C[A-Z2-7]{55}$/.test(address)
}

function assertNetworkPassphrase(provided?: string): string {
  if (provided && provided !== NETWORK_PASSPHRASE) {
    throw new Error(
      'Transaction network passphrase does not match active AstroGate network.',
    )
  }
  return NETWORK_PASSPHRASE
}

function signerAddress(expected: string, provided?: string): string {
  if (provided && provided !== expected) {
    throw new Error(
      `Active wallet (${provided.slice(0, 6)}…${provided.slice(-4)}) does not match expected account (${expected.slice(0, 6)}…${expected.slice(-4)}). Please reconnect your wallet and try again.`,
    )
  }
  return expected
}

export function inferReturnStartAppParam(): string {
  if (typeof window === 'undefined') return 'market'
  const clean = window.location.pathname.trim().replace(/\/+$/, '') || '/'
  const tokenMatch = /^\/token\/(C[A-Z2-7]{55})$/.exec(clean)
  if (tokenMatch?.[1]) return tokenMatch[1]
  if (clean === '/sorobits') return 'sorobits'
  if (clean === '/dex') return 'dex'
  if (clean === '/create') return 'create'
  if (clean === '/portfolio') return 'portfolio'
  return 'market'
}

function openConnectLink(url: string): void {
  if (getTelegramWebApp()?.openTelegramLink && url.startsWith('https://t.me/')) {
    openTelegramDeepLink(url)
    return
  }
  if (typeof window !== 'undefined') {
    window.open(url, '_blank', 'noopener,noreferrer')
  }
}

export function createGateConnectClient() {
  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const initData = getTelegramInitDataRaw() || getTelegramWebApp()?.initData?.trim() || ''
  const fetchWithTelegramAuth: typeof fetch = (input, init) => {
    const headers = new Headers(init?.headers)
    if (initData) headers.set('X-Telegram-Init-Data', initData)
    return fetch(input, { ...init, headers })
  }
  return createAstroConnectClient({
    apiBaseUrl: origin,
    network: NETWORK_NAME,
    requestsPathPrefix: '/api/v1/wallet/connect/requests',
    app: {
      name: BRAND.name,
      botUsername: getAstroGateBotUsername(),
      miniAppShortName: 'app',
      ...(origin ? { origin } : {}),
    },
    fetchFn: fetchWithTelegramAuth,
    openLinkFn: openConnectLink,
  })
}

/**
 * Universal Clear-Sign delegator backed exclusively by AstroWallet (Pillar 1 AstroConnect v1).
 * Keeps `submit: false` because `@stellar/stellar-sdk/contract`'s `AssembledTransaction.signAndSend()`
 * broadcasts the returned `signedTxXdr` itself.
 */
export function astroWalletConnectSigner(
  address: string,
  context?: SigningContext,
): Signer {
  if (!isStellarAnyAddress(address)) {
    throw new Error(`Invalid Stellar wallet address: ${address}`)
  }

  return {
    address,
    signTransaction: async (xdr, opts) => {
      assertNetworkPassphrase(opts?.networkPassphrase)
      signerAddress(address, opts?.address)
      const client = createGateConnectClient()
      const tgUserId = readTelegramUser().id
      const result = await client.signTransaction(xdr, {
        submit: false,
        sourceAddress: address,
        humanSummary:
          context?.humanSummary ?? `Sign ${BRAND.name} Soroban transaction`,
        ...(context?.subAction ? { subAction: context.subAction } : {}),
        ...(context?.fromAsset ? { fromAsset: context.fromAsset } : {}),
        ...(context?.toAsset ? { toAsset: context.toAsset } : {}),
        ...(tgUserId ? { expectedTelegramUserId: String(tgUserId) } : {}),
        returnStartAppParam:
          context?.returnStartAppParam ?? inferReturnStartAppParam(),
        timeoutMs: 180_000,
      })
      if (!result.signedXdr) {
        throw new Error('AstroWallet did not return a signed XDR.')
      }
      return {
        signedTxXdr: result.signedXdr,
        signerAddress: result.address ?? address,
      }
    },
    signAuthEntry: async (authEntry, opts) => {
      assertNetworkPassphrase(opts?.networkPassphrase)
      signerAddress(address, opts?.address)
      const client = createGateConnectClient()
      const tgUserId = readTelegramUser().id
      const result = await client.signAuthEntry(authEntry, {
        sourceAddress: address,
        humanSummary:
          context?.humanSummary ?? `Authorize ${BRAND.name} Soroban entry`,
        ...(context?.subAction ? { subAction: context.subAction } : {}),
        ...(tgUserId ? { expectedTelegramUserId: String(tgUserId) } : {}),
        timeoutMs: 180_000,
      })
      return {
        signedAuthEntry: result.signedAuthEntry,
        signerAddress: result.address ?? address,
      }
    },
  }
}
