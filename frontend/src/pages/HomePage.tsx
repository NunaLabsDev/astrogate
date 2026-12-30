import { Link, useNavigate } from 'react-router'
import { MarketList } from '../components/MarketList'
import type { LaunchpadToken } from '../lib/token'

/**
 * Minimalist Telegram-first market feed: compact single-row header,
 * zero layout shift spotlight, and scannable token cards.
 */
export function HomePage() {
  const navigate = useNavigate()

  function openToken(token: LaunchpadToken) {
    navigate(`/token/${token.id}`)
  }

  return (
    <div className="space-y-3 sm:space-y-4">
      <div className="flex items-center justify-between gap-3 px-0.5">
        <div className="min-w-0">
          <h1 className="text-xl font-black sm:text-3xl text-white tracking-tight truncate">
            Memecoin Market
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 truncate">
            Fair bonding curves → Soroswap DEX
          </p>
        </div>

        <Link
          to="/create"
          className="astro-cta-primary shrink-0 px-4 sm:px-5 text-xs sm:text-sm whitespace-nowrap"
        >
          🚀 Launch Coin
        </Link>
      </div>

      <MarketList selectedId={null} onSelect={openToken} mode="curves" />
    </div>
  )
}
