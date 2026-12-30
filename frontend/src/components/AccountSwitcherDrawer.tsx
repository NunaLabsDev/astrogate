import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useWallet } from '../store/wallet'
import { useXlmBalance } from '../hooks/useXlmBalance'
import { useCopy } from '../hooks/useCopy'
import { MAX_DEMO_ACCOUNTS, fundTestnetAddress } from '../lib/demo'
import {
  buildAstroDexMarketUrl,
  buildAstroWalletBridgeUrl,
  buildAstroWalletConnectUrl,
} from '../lib/ecosystem'
import { errorMessage, shortAddress } from '../lib/format'
import { NETWORK_NAME } from '../lib/network'
import { openTelegramDeepLink } from '../lib/telegram'
import { toast } from '../lib/toast'

export function AccountSwitcherDrawer({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const { copy, copied } = useCopy()
  const {
    publicKey,
    mode,
    activeAccountKind,
    linkedAccounts,
    telegramLink,
    demoAccounts,
    demoActive,
    demoPending,
    selectDemo,
    switchLinkedWallet,
    addDemoAccount,
    resetDemoAccounts,
    disconnect,
  } = useWallet()
  const xlmBalance = useXlmBalance(publicKey)

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!open || !publicKey) return null

  const astroWalletUrl = buildAstroWalletConnectUrl('t-vault')
  const astroBridgeUrl = buildAstroWalletBridgeUrl()
  const astroDexUrl = buildAstroDexMarketUrl()

  async function onFundFaucet() {
    if (!publicKey) return
    try {
      await fundTestnetAddress(publicKey)
      toast.success('Funded with 10,000 Testnet XLM')
      await queryClient.invalidateQueries({ queryKey: ['xlm-balance'] })
    } catch (err) {
      const msg = errorMessage(err)
      if (/400|already\s*exist/i.test(msg)) {
        toast.info('Account already funded on Testnet', {
          message: 'Friendbot only funds newly created accounts once.',
        })
      } else {
        toast.error('Testnet faucet failed', { message: msg })
      }
    }
  }

  async function onAddDemo() {
    try {
      await addDemoAccount()
      toast.success('Testnet demo account added', {
        message: 'Funded with 10,000 XLM from Friendbot.',
      })
    } catch (err) {
      toast.error('Could not add demo account', { message: errorMessage(err) })
    }
  }

  async function onResetDemo() {
    try {
      await resetDemoAccounts()
      toast.success('Demo accounts regenerated')
    } catch (err) {
      toast.error('Reset failed', { message: errorMessage(err) })
    }
  }

  async function onDisconnect() {
    try {
      await disconnect()
      onClose()
    } catch (err) {
      toast.error('Failed to disconnect wallet', { message: errorMessage(err) })
    }
  }

  return (
    <div
      className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Wallet and account switcher"
    >
      <button
        type="button"
        aria-label="Close wallet drawer"
        onClick={onClose}
        className="fixed inset-0 bg-[#050A1D]/75 cursor-default"
      />
      <div className="glass-drawer relative z-10 w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-5 space-y-4 tg-safe-bottom max-h-[88dvh] overflow-y-auto">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
              <h2 className="text-base font-extrabold text-[#F8FAFF] truncate">
                {mode === 'demo'
                  ? 'Testnet Demo Wallets'
                  : telegramLink?.username
                    ? `@${telegramLink.username}`
                    : 'AstroWallet Connected'}
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-[#C8CBE8] tabular-nums">
              {activeAccountKind === 'smart' ? 'Smart Account (C...)' : 'Classic Account (G...)'}{' '}
              · {NETWORK_NAME.toUpperCase()}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-h-[44px] min-w-[44px] rounded-2xl border border-[#A58BE0]/25 bg-[#0B1433]/70 text-sm font-bold text-[#F8FAFF] hover:border-[#A58BE0]/55"
          >
            ✕
          </button>
        </div>

        {/* Active balance card */}
        <div className="rounded-2xl border border-[#A58BE0]/25 bg-[#0B1433]/80 p-4 space-y-3">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-medium text-[#C8CBE8]">Available Balance</span>
            <span className="text-xl font-black text-[#F8FAFF] tabular-nums">
              {xlmBalance.data !== undefined
                ? `${xlmBalance.data.toLocaleString('en-US', { maximumFractionDigits: 2 })} XLM`
                : '…'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <code className="flex-1 truncate rounded-xl bg-[#172C69]/55 px-3 py-2 text-xs text-[#F8FAFF] tabular-nums">
              {publicKey}
            </code>
            <button
              type="button"
              onClick={() => void copy(publicKey)}
              className="min-h-[44px] shrink-0 rounded-xl border border-[#A58BE0]/30 bg-[#172C69]/70 px-3 text-xs font-bold text-[#F8FAFF] hover:border-[#A58BE0]/60"
            >
              {copied ? '✓ Copied' : 'Copy'}
            </button>
          </div>
          {NETWORK_NAME !== 'mainnet' && (
            <button
              type="button"
              onClick={() => void onFundFaucet()}
              className="min-h-[44px] w-full rounded-xl bg-[#F5C928] text-[#101D47] text-xs font-extrabold hover:brightness-105"
            >
              🚰 Get +10,000 Testnet XLM
            </button>
          )}
        </div>

        {/* Accounts list */}
        <div className="space-y-2">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#A58BE0]">
            {mode === 'demo' ? 'Switch Demo Account' : 'Switch AstroWallet Account'}
          </p>
          {mode === 'demo' ? (
            <div className="space-y-1.5">
              {demoAccounts.map((acc, idx) => {
                const active = idx === demoActive
                return (
                  <button
                    key={acc.publicKey}
                    type="button"
                    onClick={() => {
                      selectDemo(idx)
                      onClose()
                    }}
                    className={`flex min-h-[48px] w-full items-center justify-between gap-2 rounded-2xl border px-3.5 py-2 text-left transition-colors ${
                      active
                        ? 'border-[#A58BE0]/65 bg-[#8050C8]/25 text-[#F8FAFF]'
                        : 'border-[#A58BE0]/20 bg-[#0B1433]/65 text-[#C8CBE8] hover:border-[#A58BE0]/40'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold truncate">Demo {acc.label}</p>
                      <p className="text-xs opacity-80 font-mono tabular-nums">
                        {shortAddress(acc.publicKey)}
                      </p>
                    </div>
                    {active ? (
                      <span className="astro-pill-gold px-2.5 py-0.5 text-[10px]">Active</span>
                    ) : null}
                  </button>
                )
              })}
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  disabled={demoPending || demoAccounts.length >= MAX_DEMO_ACCOUNTS}
                  onClick={() => void onAddDemo()}
                  className="min-h-[44px] rounded-xl border border-[#A58BE0]/30 bg-[#172C69]/60 px-3 text-xs font-bold text-[#F8FAFF] disabled:opacity-45"
                >
                  {demoPending ? 'Funding…' : '+ Add Demo'}
                </button>
                <button
                  type="button"
                  disabled={demoPending}
                  onClick={() => void onResetDemo()}
                  className="min-h-[44px] rounded-xl border border-[#A58BE0]/25 bg-[#0B1433]/75 px-3 text-xs font-semibold text-[#C8CBE8] disabled:opacity-45"
                >
                  Reset Demos
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-1.5">
              {(linkedAccounts.length > 0
                ? linkedAccounts
                : [
                    {
                      address: publicKey,
                      kind: activeAccountKind,
                      label: 'Primary Wallet',
                      isDefault: true,
                    },
                  ]
              ).map((acc) => {
                const active = acc.address === publicKey
                return (
                  <button
                    key={acc.address}
                    type="button"
                    onClick={() => {
                      switchLinkedWallet(acc.address)
                      onClose()
                    }}
                    className={`flex min-h-[48px] w-full items-center justify-between gap-2 rounded-2xl border px-3.5 py-2 text-left transition-colors ${
                      active
                        ? 'border-[#A58BE0]/65 bg-[#8050C8]/25 text-[#F8FAFF]'
                        : 'border-[#A58BE0]/20 bg-[#0B1433]/65 text-[#C8CBE8] hover:border-[#A58BE0]/40'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="text-sm font-bold truncate">{acc.label}</p>
                        <span className="rounded-md bg-[#8050C8]/30 px-1.5 py-0.5 text-[10px] font-bold text-[#F8FAFF]">
                          {acc.kind === 'smart' ? 'C… Smart' : 'G… Classic'}
                        </span>
                      </div>
                      <p className="text-xs opacity-80 font-mono tabular-nums">
                        {shortAddress(acc.address)}
                      </p>
                    </div>
                    {active ? (
                      <span className="astro-pill-gold px-2.5 py-0.5 text-[10px]">Active</span>
                    ) : null}
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {/* Ecosystem quick links */}
        <div className="space-y-2 border-t border-[#A58BE0]/20 pt-3">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#A58BE0]">
            Astro Nuna Suite
          </p>
          <div className="grid grid-cols-1 gap-2">
            <a
              href={astroWalletUrl}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => {
                e.preventDefault()
                openTelegramDeepLink(astroWalletUrl)
              }}
              className="flex min-h-[44px] items-center justify-between rounded-xl border border-[#A58BE0]/25 bg-[#0B1433]/75 px-3.5 text-xs font-bold text-[#F8FAFF] hover:border-[#A58BE0]/55"
            >
              <span>🛡️ Open AstroWallet (AstroID)</span>
              <span aria-hidden="true">↗</span>
            </a>
            <a
              href={astroBridgeUrl}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => {
                e.preventDefault()
                openTelegramDeepLink(astroBridgeUrl)
              }}
              className="flex min-h-[44px] items-center justify-between rounded-xl border border-[#A58BE0]/25 bg-[#0B1433]/75 px-3.5 text-xs font-bold text-[#F8FAFF] hover:border-[#A58BE0]/55"
            >
              <span>🌉 Bridge USDC via ClearRail</span>
              <span aria-hidden="true">↗</span>
            </a>
            <a
              href={astroDexUrl}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => {
                e.preventDefault()
                openTelegramDeepLink(astroDexUrl)
              }}
              className="flex min-h-[44px] items-center justify-between rounded-xl border border-[#A58BE0]/25 bg-[#0B1433]/75 px-3.5 text-xs font-bold text-[#F8FAFF] hover:border-[#A58BE0]/55"
            >
              <span>📊 Open AstroDex Terminal</span>
              <span aria-hidden="true">↗</span>
            </a>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void onDisconnect()}
          className="min-h-[44px] w-full rounded-2xl border border-rose-500/40 bg-rose-500/12 px-4 text-xs font-bold text-rose-200 hover:bg-rose-500/22"
        >
          Disconnect
        </button>
      </div>
    </div>
  )
}
