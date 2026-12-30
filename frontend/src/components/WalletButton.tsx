import { useState } from 'react'
import { useWallet } from '../store/wallet'
import { useXlmBalance } from '../hooks/useXlmBalance'
import { errorMessage, shortAddress } from '../lib/format'
import { NETWORK_NAME } from '../lib/network'
import { toast } from '../lib/toast'
import { AccountSwitcherDrawer } from './AccountSwitcherDrawer'

function formatCompactXlm(balance: number): string {
  if (balance >= 10_000) {
    const compact = (balance / 1000).toFixed(1)
    return `${compact.endsWith('.0') ? compact.slice(0, -2) : compact}k XLM`
  }
  return `${balance.toLocaleString('en-US', { maximumFractionDigits: 1 })} XLM`
}

export function WalletButton() {
  const [drawerOpen, setDrawerOpen] = useState(false)
  const {
    publicKey,
    pending,
    mode,
    telegramLink,
    demoAccounts,
    demoActive,
    demoPending,
    startDemo,
    openWalletModal,
  } = useWallet()
  const xlmBalance = useXlmBalance(publicKey)

  async function onStartDemo() {
    try {
      await startDemo()
      toast.success('Testnet demo wallet active', {
        message: 'Funded with 10,000 XLM from Friendbot.',
      })
    } catch (err) {
      toast.error('Failed to start Testnet demo', {
        message: errorMessage(err),
      })
    }
  }

  if (publicKey) {
    const activeLabel =
      mode === 'demo'
        ? `Demo ${demoAccounts[demoActive]?.label ?? 'A'}`
        : telegramLink?.username
          ? `@${telegramLink.username}`
          : shortAddress(publicKey)

    return (
      <>
        <div className="flex flex-nowrap items-center gap-1.5">
          <span
            title={`Connected to Stellar ${NETWORK_NAME}`}
            className={`hidden lg:inline-flex items-center px-2.5 py-1 text-[10px] uppercase tracking-wide ${
              NETWORK_NAME === 'mainnet'
                ? 'rounded-full border border-emerald-400/45 bg-emerald-500/15 font-bold text-emerald-200'
                : 'astro-pill-gold'
            }`}
          >
            {NETWORK_NAME}
          </span>
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={drawerOpen}
            aria-label={`Active account ${activeLabel}. Tap to switch or manage wallets`}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-2xl border border-[#A58BE0]/35 bg-[#172C69]/75 px-3 text-xs font-bold text-[#F8FAFF] hover:border-[#A58BE0]/65 transition-colors"
          >
            <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" aria-hidden="true" />
            <span className="max-w-[96px] sm:max-w-[140px] truncate">{activeLabel}</span>
            {xlmBalance.data !== undefined ? (
              <span className="hidden sm:inline text-[#F5C928] tabular-nums whitespace-nowrap">
                · {formatCompactXlm(xlmBalance.data)}
              </span>
            ) : null}
            <span aria-hidden="true" className="text-[11px] opacity-80">
              ▾
            </span>
          </button>
        </div>
        <AccountSwitcherDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} />
      </>
    )
  }

  const hasSavedDemo = (demoAccounts?.length ?? 0) > 0

  return (
    <div className="flex flex-nowrap items-center gap-1.5">
      {NETWORK_NAME !== 'mainnet' ? (
        <button
          type="button"
          disabled={demoPending || pending}
          onClick={() => void onStartDemo()}
          title={
            hasSavedDemo
              ? `Resume saved Testnet demo account(s) (${demoAccounts.length})`
              : 'Create a disposable Friendbot-funded Testnet wallet with 10,000 XLM'
          }
          className="inline-flex min-h-[44px] items-center whitespace-nowrap rounded-2xl border border-[#A58BE0]/35 bg-[#8050C8]/20 px-3 text-xs font-bold text-[#F8FAFF] hover:bg-[#8050C8]/35 disabled:opacity-60"
        >
          {demoPending ? 'Funding…' : hasSavedDemo ? 'Resume Demo' : 'Demo'}
        </button>
      ) : null}
      <button
        type="button"
        disabled={pending}
        onClick={() => openWalletModal('connect')}
        className="astro-cta-primary px-3.5 text-xs sm:text-sm whitespace-nowrap"
      >
        {pending ? 'Connecting…' : 'Connect'}
      </button>
    </div>
  )
}
