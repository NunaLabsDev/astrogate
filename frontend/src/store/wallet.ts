import { create } from 'zustand'
import type { Signer } from '@stellar/stellar-sdk/contract'
import { isValidStellarAddress } from '../lib/address'
import { buildAstroWalletConnectUrl } from '../lib/ecosystem'
import { NETWORK_NAME, networkStorageKey } from '../lib/network'
import {
  astroWalletConnectSigner,
  createGateConnectClient,
  type SigningContext,
} from '../lib/signer'
import { readStorageString, removeStorageKey, writeStorageString } from '../lib/storage'
import {
  getTelegramInitDataRaw,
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

export type WalletMode = 'wallet' | 'demo'
export type WalletModalView = 'connect' | 'manage'

export interface LinkedAccountInfo {
  address: string
  kind: 'classic' | 'smart'
  label: string
  isDefault?: boolean
}

export interface TelegramWalletLinkMeta {
  tgUserId?: number
  username: string
  primaryPublicKey: string
  linkedAt: number
  verifiedTelegram?: boolean
}

const LINKED_WALLETS_KEY = networkStorageKey('astrogate.linked_wallets.v1')
const LINKED_ACCOUNTS_KEY = networkStorageKey('astrogate.linked_accounts.v1')

function isStellarAnyAddress(addr: string): boolean {
  return isValidStellarAddress(addr) || /^C[A-Z2-7]{55}$/.test(addr)
}

function loadLinkedWallets(): string[] {
  const raw = readStorageString(LINKED_WALLETS_KEY)
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string' && isStellarAnyAddress(x))
      : []
  } catch {
    return []
  }
}

function loadLinkedAccounts(): LinkedAccountInfo[] {
  const raw = readStorageString(LINKED_ACCOUNTS_KEY)
  if (!raw) {
    return loadLinkedWallets().map((address, idx) => ({
      address,
      kind: address.startsWith('C') ? 'smart' : 'classic',
      label: `Wallet ${idx + 1}`,
      isDefault: idx === 0,
    }))
  }
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter(
        (item): item is LinkedAccountInfo =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof item.address === 'string' &&
          isStellarAnyAddress(item.address),
      )
      .map((item, idx) => ({
        address: item.address,
        kind: item.kind === 'smart' || item.address.startsWith('C') ? 'smart' : 'classic',
        label: typeof item.label === 'string' && item.label.trim() ? item.label : `Wallet ${idx + 1}`,
        isDefault: Boolean(item.isDefault ?? idx === 0),
      }))
  } catch {
    return []
  }
}

function saveLinkedAccounts(accounts: LinkedAccountInfo[]): void {
  const wallets = accounts.map((a) => a.address)
  if (wallets.length > 0) {
    writeStorageString(LINKED_WALLETS_KEY, JSON.stringify(wallets))
    writeStorageString(LINKED_ACCOUNTS_KEY, JSON.stringify(accounts))
  } else {
    removeStorageKey(LINKED_WALLETS_KEY)
    removeStorageKey(LINKED_ACCOUNTS_KEY)
  }
}

async function connectViaAstroWalletSso(): Promise<{
  address: string
  accounts: LinkedAccountInfo[]
  username?: string | null
}> {
  const client = createGateConnectClient()
  const tgUserId = readTelegramUser().id
  try {
    const res = await client.login({
      timeoutMs: 180_000,
      ...(tgUserId ? { expectedTelegramUserId: String(tgUserId) } : {}),
    })
    if (!isStellarAnyAddress(res.address)) {
      throw new Error('AstroWallet returned an invalid Stellar address.')
    }
    const rawAccounts: LinkedAccountInfo[] = (res.accounts ?? [])
      .filter((a) => isStellarAnyAddress(a.address))
      .map((a, idx) => ({
        address: a.address,
        kind: a.kind === 'smart' || a.address.startsWith('C') ? 'smart' : 'classic',
        label: a.label?.trim() || `Wallet ${idx + 1}`,
        isDefault: Boolean(a.isDefault || a.address === res.address),
      }))
    const hasPrimary = rawAccounts.some((a) => a.address === res.address)
    const accounts: LinkedAccountInfo[] = hasPrimary
      ? rawAccounts
      : [
          {
            address: res.address,
            kind: res.address.startsWith('C') ? 'smart' : 'classic',
            label: 'Primary Wallet',
            isDefault: true,
          },
          ...rawAccounts,
        ]
    return {
      address: res.address,
      accounts,
      username: res.username ?? null,
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : ''
    if (/\b(503|404|401)\b|not configured/i.test(msg)) {
      const link = buildAstroWalletConnectUrl('t-vault')
      throw new Error(
        `Open AstroWallet inside Telegram (${link}) to sign in with your @AstroID.`,
      )
    }
    throw err
  }
}

type WalletState = {
  publicKey: string | null
  pending: boolean
  error: string | null
  mode: WalletMode
  walletProvider: 'astro'
  activeAccountKind: 'classic' | 'smart'
  linkedWallets: string[]
  linkedAccounts: LinkedAccountInfo[]
  telegramLink: TelegramWalletLinkMeta | null
  /** Disposable Testnet demo accounts (disabled on Mainnet). */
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
  /** Active signer (AstroWallet AstroConnect v1 or disposable Testnet demo account). */
  getSigner: (context?: SigningContext) => Signer | null
  /** Alias for signing UI components. */
  requireSignerOrPrompt: (context?: SigningContext) => Signer | null
}

const isMainnet = NETWORK_NAME === 'mainnet'
const storedDemo = isMainnet ? [] : loadDemoAccounts()
const storedDemoActive = Math.min(
  loadActiveDemo(),
  Math.max(storedDemo.length - 1, 0),
)
const startInDemo = !isMainnet && storedDemo.length > 0 && loadDemoMode()
const initialAccounts = loadLinkedAccounts()

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown error'
}

export const useWallet = create<WalletState>((set, get) => ({
  publicKey: startInDemo ? (storedDemo[storedDemoActive]?.publicKey ?? null) : null,
  pending: false,
  error: null,
  mode: startInDemo ? 'demo' : 'wallet',
  walletProvider: 'astro',
  activeAccountKind: 'classic',
  linkedWallets: initialAccounts.map((a) => a.address),
  linkedAccounts: initialAccounts,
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
      const initData = getTelegramInitDataRaw()
      const headers: Record<string, string> = { Accept: 'application/json' }
      if (initData) headers['X-Telegram-Init-Data'] = initData
      try {
        const res = await fetch(`/api/v1/wallet/resolve?q=${encodeURIComponent(q)}`, {
          headers,
        })
        if (res.ok) {
          const data = (await res.json()) as {
            found?: boolean
            primaryPublicKey?: string
            activeAddress?: string
            wallets?: string[]
            accounts?: LinkedAccountInfo[]
            username?: string | null
            tgUserId?: number
            verifiedTelegram?: boolean
          }
          const primaryCandidate =
            data.activeAddress && isStellarAnyAddress(data.activeAddress)
              ? data.activeAddress
              : data.primaryPublicKey
          if (data.found && primaryCandidate && isStellarAnyAddress(primaryCandidate)) {
            const parsedAccounts: LinkedAccountInfo[] = Array.isArray(data.accounts) && data.accounts.length > 0
              ? data.accounts
                  .filter((a) => isStellarAnyAddress(a.address))
                  .map((a, idx) => ({
                    address: a.address,
                    kind: a.kind === 'smart' || a.address.startsWith('C') ? 'smart' : 'classic',
                    label: a.label?.trim() || `Wallet ${idx + 1}`,
                    isDefault: Boolean(a.isDefault || a.address === data.primaryPublicKey),
                  }))
              : Array.from(
                  new Set([
                    primaryCandidate,
                    ...(data.wallets ?? []).filter((w) => isStellarAnyAddress(w)),
                  ]),
                ).map((address, idx) => ({
                  address,
                  kind: address.startsWith('C') ? 'smart' : 'classic',
                  label: `Wallet ${idx + 1}`,
                  isDefault: idx === 0,
                }))
            const activeInfo = parsedAccounts.find((a) => a.address === primaryCandidate)
            saveDemoMode(false)
            saveLinkedAccounts(parsedAccounts)
            set({
              mode: 'wallet',
              walletProvider: 'astro',
              publicKey: primaryCandidate,
              activeAccountKind: activeInfo?.kind ?? (primaryCandidate.startsWith('C') ? 'smart' : 'classic'),
              linkedWallets: parsedAccounts.map((a) => a.address),
              linkedAccounts: parsedAccounts,
              telegramLink: data.username
                ? {
                    username: data.username,
                    tgUserId: data.tgUserId ?? tgUser.id ?? 0,
                    primaryPublicKey: data.primaryPublicKey ?? primaryCandidate,
                    verifiedTelegram: Boolean(data.verifiedTelegram ?? true),
                    linkedAt: Date.now(),
                  }
                : null,
            })
          }
        }
      } catch {
        // Offline or worker unreachable: proceed cleanly in read-only mode
      }
    }
  },

  connect: async () => {
    set({ pending: true, error: null })
    try {
      const sso = await connectViaAstroWalletSso()
      const activeInfo = sso.accounts.find((a) => a.address === sso.address)
      saveDemoMode(false)
      saveLinkedAccounts(sso.accounts)
      set({
        publicKey: sso.address,
        activeAccountKind: activeInfo?.kind ?? (sso.address.startsWith('C') ? 'smart' : 'classic'),
        linkedWallets: sso.accounts.map((a) => a.address),
        linkedAccounts: sso.accounts,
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
        set({ mode: 'wallet', publicKey: null, activeAccountKind: 'classic' })
        return
      }
      saveLinkedAccounts([])
      set({
        publicKey: null,
        activeAccountKind: 'classic',
        linkedWallets: [],
        linkedAccounts: [],
        telegramLink: null,
      })
    } finally {
      set({ pending: false })
    }
  },

  switchLinkedWallet: (address) => {
    if (!isStellarAnyAddress(address)) return
    const info = get().linkedAccounts.find((a) => a.address === address)
    set({
      mode: 'wallet',
      walletProvider: 'astro',
      publicKey: address,
      activeAccountKind: info?.kind ?? (address.startsWith('C') ? 'smart' : 'classic'),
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
        activeAccountKind: 'classic',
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
        activeAccountKind: 'classic',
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
        activeAccountKind: 'classic',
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
        activeAccountKind: 'classic',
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
      activeAccountKind: 'classic',
      demoError: null,
    })
  },

  getSigner: (context) => {
    const { mode, publicKey, demoAccounts, demoActive } = get()
    if (!publicKey) return null
    if (mode === 'demo') {
      const account = demoAccounts[demoActive]
      return account ? demoSigner(account) : null
    }
    return astroWalletConnectSigner(publicKey, context)
  },

  requireSignerOrPrompt: (context) => get().getSigner(context),
}))
