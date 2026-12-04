import { create } from 'zustand'
import { createAstroConnectClient } from '@astrowallet/connect'
import { Networks, StellarWalletsKit } from '@creit.tech/stellar-wallets-kit'
import { defaultModules } from '@creit.tech/stellar-wallets-kit/modules/utils'
import type { Signer } from '@stellar/stellar-sdk/contract'
import { BRAND } from '../lib/brand'
import { isValidStellarAddress } from '../lib/address'
import { getAstroGateBotUsername } from '../lib/ecosystem'
import { NETWORK_NAME, networkStorageKey } from '../lib/network'
import { astroWalletConnectSigner, walletSigner } from '../lib/signer'
import { readStorageString, removeStorageKey, writeStorageString } from '../lib/storage'
import {
  getTelegramWebApp,
  openTelegramDeepLink,
  readTelegramUser,
} from '../lib/telegram'
import {
  MAX_DEMO_ACCOUNTS,
  createDemoAccounts,
  createSingleDemoAccount,
  demoLabelForIndex,
  demoSigner,
  loadActiveDemo,
  loadDemoAccounts,
  loadDemoMode,
  saveActiveDemo,
  saveDemoAccounts,
  saveDemoMode,
  type DemoAccount,
} from '../lib/demo'

/** Origin tolerante a SSR (el smoke test renderiza en node sin window). */
function appOrigin(): string {
  return globalThis.location?.origin ?? 'https://astrogate.local'
}

/**
 * Módulos de wallet de escritorio / navegador (fallback fuera de Telegram).
 * En Telegram Mini App y móviles, la firma y custodia pasan exclusivamente
 * por AstroWallet (Pillar 1 AstroConnect v1 / AstroID SSO).
 */
function walletModules() {
  return defaultModules()
}

async function connectViaAstroWalletSso(): Promise<
  | { kind: 'connected'; address: string; wallets: string[]; username?: string | null }
  | { kind: 'unavailable' }
> {
  const initData = getTelegramWebApp()?.initData?.trim()
  const fetchWithTelegramAuth: typeof fetch = (input, init) => {
    const headers = new Headers(init?.headers)
    if (initData) headers.set('X-Telegram-Init-Data', initData)
    return fetch(input, { ...init, headers })
  }

  const client = createAstroConnectClient({
    apiBaseUrl: appOrigin(),
    requestsPathPrefix: '/api/v1/wallet/connect/requests',
    app: {
      name: BRAND.name,
      botUsername: getAstroGateBotUsername(),
      origin: appOrigin(),
    },
    fetchFn: fetchWithTelegramAuth,
    openLinkFn: openTelegramDeepLink,
  })

  try {
    const res = await client.login({ timeoutMs: 180_000 })
    if (!isValidStellarAddress(res.address)) {
      throw new Error('AstroWallet returned an invalid Stellar address.')
    }
    const extraWallets = (res.accounts ?? [])
      .map((a) => a.address)
      .filter((addr) => isValidStellarAddress(addr))
    const wallets = Array.from(new Set([res.address, ...extraWallets]))
    return {
      kind: 'connected',
      address: res.address,
      wallets,
      username: res.username ?? null,
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : ''
    if (/\b(503|404)\b|not configured/i.test(msg)) {
      return { kind: 'unavailable' }
    }
    throw err
  }
}

let kit: typeof StellarWalletsKit | null = null
function walletKit(): typeof StellarWalletsKit {
  if (!kit) {
    StellarWalletsKit.init({
      modules: walletModules(),
      network: NETWORK_NAME === 'mainnet' ? Networks.PUBLIC : Networks.TESTNET,
    })
    kit = StellarWalletsKit
  }
  return kit
}

export type WalletMode = 'wallet' | 'demo'
export type WalletModalView = 'connect' | 'manage'

export interface TelegramWalletLinkMeta {
  tgUserId?: number
  username: string
  primaryPublicKey: string
  linkedAt: number
  verifiedTelegram?: boolean
}

const LINKED_WALLETS_KEY = networkStorageKey('astrogate.linked_wallets.v1')

function loadLinkedWallets(): string[] {
  const raw = readStorageString(LINKED_WALLETS_KEY)
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string' && isValidStellarAddress(x))
      : []
  } catch {
    return []
  }
}

function saveLinkedWallets(wallets: string[]): void {
  if (wallets.length > 0) writeStorageString(LINKED_WALLETS_KEY, JSON.stringify(wallets))
  else removeStorageKey(LINKED_WALLETS_KEY)
}

type WalletState = {
  publicKey: string | null
  pending: boolean
  error: string | null
  mode: WalletMode
  walletProvider: 'astro' | 'kit'
  linkedWallets: string[]
  telegramLink: TelegramWalletLinkMeta | null
  /** Cuentas desechables de testnet (modo prueba, sin wallet). */
  demoAccounts: DemoAccount[]
  demoActive: number
  demoPending: boolean
  demoStage: string | null
  demoError: string | null
  openWalletModal: (view?: WalletModalView) => void
  hydrateFromTelegramCloud: () => Promise<void>
  connect: () => Promise<void>
  disconnect: () => Promise<void>
  switchLinkedWallet: (address: string) => void
  startDemo: () => Promise<void>
  addDemoAccount: () => Promise<void>
  resetDemoAccounts: () => Promise<void>
  selectDemo: (index: number) => void
  /** Firmante de la cuenta activa (AstroWallet Connect v1, wallet externa o cuenta demo). */
  getSigner: () => Signer | null
  /** Alias compatible para componentes de firma. */
  requireSignerOrPrompt: () => Signer | null
}

const isMainnet = NETWORK_NAME === 'mainnet'
const storedDemo = isMainnet ? [] : loadDemoAccounts()
const storedDemoActive = Math.min(
  loadActiveDemo(),
  Math.max(storedDemo.length - 1, 0),
)
const startInDemo = !isMainnet && storedDemo.length > 0 && loadDemoMode()

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown error'
}

export const useWallet = create<WalletState>((set, get) => ({
  publicKey: startInDemo ? (storedDemo[storedDemoActive]?.publicKey ?? null) : null,
  pending: false,
  error: null,
  mode: startInDemo ? 'demo' : 'wallet',
  walletProvider: 'astro',
  linkedWallets: loadLinkedWallets(),
  telegramLink: null,
  demoAccounts: storedDemo,
  demoActive: storedDemoActive,
  demoPending: false,
  demoStage: null,
  demoError: null,

  openWalletModal: (_view) => {
    void get().connect()
  },

  hydrateFromTelegramCloud: async () => {
    const current = get()
    const tgUser = readTelegramUser()
    // 0-click AstroID SSO auto-resolution inside Telegram Mini App
    if (
      !current.publicKey &&
      current.mode !== 'demo' &&
      (tgUser.id || tgUser.username) &&
      typeof fetch === 'function'
    ) {
      const q = tgUser.id ? String(tgUser.id) : tgUser.username!
      try {
        const res = await fetch(`/api/v1/wallet/resolve?q=${encodeURIComponent(q)}`)
        if (res.ok) {
          const data = (await res.json()) as {
            found?: boolean
            primaryPublicKey?: string
            wallets?: string[]
            username?: string | null
            tgUserId?: number
            verifiedTelegram?: boolean
          }
          if (data.found && data.primaryPublicKey && isValidStellarAddress(data.primaryPublicKey)) {
            const wallets = (data.wallets ?? [data.primaryPublicKey]).filter((w) =>
              isValidStellarAddress(w),
            )
            const uniqueWallets = Array.from(new Set([data.primaryPublicKey, ...wallets]))
            saveDemoMode(false)
            saveLinkedWallets(uniqueWallets)
            set({
              mode: 'wallet',
              walletProvider: 'astro',
              publicKey: data.primaryPublicKey,
              linkedWallets: uniqueWallets,
              telegramLink: data.username
                ? {
                    username: data.username,
                    tgUserId: data.tgUserId ?? tgUser.id ?? 0,
                    primaryPublicKey: data.primaryPublicKey,
                    verifiedTelegram: Boolean(data.verifiedTelegram ?? true),
                    linkedAt: Date.now(),
                  }
                : null,
            })
          }
        }
      } catch {
        // Offline or worker unreachable: proceed cleanly without blocking startup
      }
    }
  },

  connect: async () => {
    set({ pending: true, error: null })
    try {
      const sso = await connectViaAstroWalletSso()
      if (sso.kind === 'connected') {
        saveDemoMode(false)
        saveLinkedWallets(sso.wallets)
        set({
          publicKey: sso.address,
          linkedWallets: sso.wallets,
          mode: 'wallet',
          walletProvider: 'astro',
          ...(sso.username
            ? {
                telegramLink: {
                  username: sso.username,
                  primaryPublicKey: sso.address,
                  verifiedTelegram: true,
                  linkedAt: Date.now(),
                },
              }
            : {}),
        })
        return
      }
      const { address } = await walletKit().authModal()
      saveDemoMode(false)
      set({
        publicKey: address,
        mode: 'wallet',
        walletProvider: 'kit',
      })
    } catch (error) {
      const message = messageOf(error)
      const dismissed =
        /close|cancel|dismiss|abort/i.test(message) ||
        message.toLowerCase().startsWith('error: code: ')
      if (!dismissed) set({ error: message })
    } finally {
      set({ pending: false })
    }
  },

  disconnect: async () => {
    if (get().pending) return
    set({ pending: true })
    try {
      if (get().mode === 'demo') {
        saveDemoMode(false)
        set({ mode: 'wallet', publicKey: null })
        return
      }
      if (get().walletProvider === 'kit') {
        await walletKit().disconnect().catch(() => undefined)
      }
      saveLinkedWallets([])
      set({ publicKey: null, linkedWallets: [], telegramLink: null })
    } finally {
      set({ pending: false })
    }
  },

  switchLinkedWallet: (address) => {
    if (!isValidStellarAddress(address)) return
    set({
      mode: 'wallet',
      walletProvider: 'astro',
      publicKey: address,
    })
  },

  startDemo: async () => {
    if (isMainnet) {
      throw new Error('Demo accounts are disabled on Stellar Mainnet.')
    }
    const { demoAccounts, demoActive } = get()
    if (demoAccounts.length > 0) {
      const index = Math.min(demoActive, demoAccounts.length - 1)
      saveActiveDemo(index)
      saveDemoMode(true)
      set({
        mode: 'demo',
        demoActive: index,
        publicKey: demoAccounts[index].publicKey,
        demoError: null,
      })
      return
    }

    set({
      demoPending: true,
      demoStage: 'Generating testnet accounts…',
      demoError: null,
    })
    try {
      const { accounts, failed } = await createDemoAccounts(({ index, status }) => {
        const label = demoLabelForIndex(index)
        set({
          demoStage:
            status === 'funding'
              ? `Funding account ${label} with 10,000 XLM…`
              : `Account ${label} ready ✓`,
        })
      })
      saveDemoAccounts(accounts)
      saveActiveDemo(0)
      saveDemoMode(true)
      set({
        demoAccounts: accounts,
        demoActive: 0,
        mode: 'demo',
        publicKey: accounts[0].publicKey,
        demoStage: null,
      })
      if (failed > 0) {
        set({
          demoError: `Funded ${accounts.length} of ${accounts.length + failed} accounts (Friendbot rate limit). You can add more from the menu.`,
        })
      }
    } catch (error) {
      set({ demoError: messageOf(error) })
    } finally {
      set({ demoPending: false, demoStage: null })
    }
  },

  addDemoAccount: async () => {
    if (isMainnet) return
    const { demoAccounts, demoPending } = get()
    if (demoPending) return
    if (demoAccounts.length >= MAX_DEMO_ACCOUNTS) {
      set({
        demoError: `You have reached the maximum of ${MAX_DEMO_ACCOUNTS} test accounts in this browser.`,
      })
      return
    }
    const nextIndex = demoAccounts.length
    const label = demoLabelForIndex(nextIndex)
    set({
      demoPending: true,
      demoStage: `Creating and funding account ${label} with 10,000 XLM…`,
      demoError: null,
    })
    try {
      const newAccount = await createSingleDemoAccount(label)
      const updated = [...demoAccounts, newAccount]
      saveDemoAccounts(updated)
      saveActiveDemo(nextIndex)
      saveDemoMode(true)
      set({
        demoAccounts: updated,
        demoActive: nextIndex,
        mode: 'demo',
        publicKey: newAccount.publicKey,
        demoStage: null,
      })
    } catch (error) {
      set({ demoError: messageOf(error) })
    } finally {
      set({ demoPending: false, demoStage: null })
    }
  },

  resetDemoAccounts: async () => {
    if (isMainnet || get().demoPending) return
    set({
      demoPending: true,
      demoStage: 'Regenerating new testnet accounts…',
      demoError: null,
    })
    try {
      const { accounts, failed } = await createDemoAccounts(({ index, status }) => {
        const label = demoLabelForIndex(index)
        set({
          demoStage:
            status === 'funding'
              ? `Funding new account ${label} with 10,000 XLM…`
              : `Account ${label} ready ✓`,
        })
      })
      saveDemoAccounts(accounts)
      saveActiveDemo(0)
      saveDemoMode(true)
      set({
        demoAccounts: accounts,
        demoActive: 0,
        mode: 'demo',
        publicKey: accounts[0].publicKey,
        demoStage: null,
      })
      if (failed > 0) {
        set({
          demoError: `Funded ${accounts.length} of ${accounts.length + failed} accounts (Friendbot rate limit).`,
        })
      }
    } catch (error) {
      set({ demoError: messageOf(error) })
    } finally {
      set({ demoPending: false, demoStage: null })
    }
  },

  selectDemo: (index) => {
    if (isMainnet) return
    const account = get().demoAccounts[index]
    if (!account) return
    saveActiveDemo(index)
    saveDemoMode(true)
    set({
      mode: 'demo',
      demoActive: index,
      publicKey: account.publicKey,
      demoError: null,
    })
  },

  getSigner: () => {
    const { mode, publicKey, demoAccounts, demoActive, walletProvider } = get()
    if (!publicKey) return null
    if (mode === 'demo') {
      const account = demoAccounts[demoActive]
      return account ? demoSigner(account) : null
    }
    if (walletProvider === 'astro' || Boolean(readTelegramUser().id)) {
      return astroWalletConnectSigner(publicKey)
    }
    return walletSigner(publicKey)
  },

  requireSignerOrPrompt: () => get().getSigner(),
}))
