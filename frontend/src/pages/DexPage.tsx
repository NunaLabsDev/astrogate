import { useMemo } from 'react'
import { Link, useNavigate } from 'react-router'
import { MarketList } from '../components/MarketList'
import { useTokenList } from '../hooks/useTokenList'
import { useXlmUsdPrice } from '../hooks/useXlmUsdPrice'
import { buildAstroDexMarketUrl } from '../lib/ecosystem'
import { partitionMarketTokens } from '../lib/market'
import { openTelegramDeepLink } from '../lib/telegram'
import { formatUsdPrice } from '../lib/soroswap'
import type { LaunchpadToken } from '../lib/token'
import { DEFAULT_XLM_USD_PRICE } from '../lib/xlm'

/**
 * Dedicated Soroswap DEX market (`/dex`) for graduated Launchpad tokens and
 * live AMM liquidity pools, intentionally separated from the closed bonding curve game.
 */
export function DexPage() {
  const navigate = useNavigate()
  const list = useTokenList()
  const { data: xlmUsd = DEFAULT_XLM_USD_PRICE } = useXlmUsdPrice()

  const { liveCurves, graduatedDex } = useMemo(
    () => partitionMarketTokens(list.data ?? []),
    [list.data],
  )

  const totalDexXlm = useMemo(() => {
    const stroops = graduatedDex.reduce((sum, t) => sum + t.pool.reserveXlm, 0n)
    return Number(stroops) / 1e7
  }, [graduatedDex])

  const totalDexUsd = totalDexXlm * xlmUsd
  const astroDexUrl = buildAstroDexMarketUrl()

  function openToken(token: LaunchpadToken) {
    navigate(`/token/${token.id}`)
  }

  return (
    <div className="space-y-3 sm:space-y-4">
      <div className="liquid-glass-card rounded-2xl sm:rounded-3xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
                🎓 Soroswap AMM Connected
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-[#A58BE0]/35 bg-[#8050C8]/20 px-2.5 py-0.5 text-[11px] font-semibold text-[#C8CBE8]">
                🛡️ 7-Year LP Lock
              </span>
            </div>
            <h1 className="text-xl font-black sm:text-3xl text-[#F8FAFF] tracking-tight truncate">
              Soroswap DEX Market
            </h1>
            <p className="text-xs sm:text-sm text-[#C8CBE8]/75">
              Open AMM pools · 0.30% LP fee
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={astroDexUrl}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => {
                e.preventDefault()
                openTelegramDeepLink(astroDexUrl)
              }}
              className="astro-cta-primary min-h-[44px] shrink-0 px-4 text-xs sm:text-sm whitespace-nowrap"
            >
              📊 Pro Terminal on AstroDex
            </a>
            <Link
              to="/"
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-xl sm:rounded-2xl border border-[#F5C928]/45 bg-[#F5C928]/15 px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-bold text-[#F5C928] hover:bg-[#F5C928]/25 transition whitespace-nowrap"
            >
              🔥 Live Curves ({liveCurves.length})
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs font-mono tabular-nums">
          <div className="metric-tile rounded-xl px-3 py-2">
            <p className="font-sans text-[11px] text-[#C8CBE8]/75">Graduated Tokens</p>
            <p className="mt-0.5 text-base font-black text-emerald-300">
              {graduatedDex.length}
            </p>
          </div>
          <div className="metric-tile rounded-xl px-3 py-2">
            <p className="font-sans text-[11px] text-[#C8CBE8]/75">DEX Pool Reserves</p>
            <p className="mt-0.5 text-base font-black text-[#F8FAFF]">
              {totalDexXlm.toFixed(1)} XLM
            </p>
          </div>
          <div className="metric-tile col-span-2 sm:col-span-1 rounded-xl px-3 py-2">
            <p className="font-sans text-[11px] text-[#C8CBE8]/75">Est. Pool TVL (USD)</p>
            <p className="mt-0.5 text-base font-black text-[#F5C928]">
              ≈ ${formatUsdPrice(totalDexUsd)}
            </p>
          </div>
        </div>
      </div>

      <MarketList selectedId={null} onSelect={openToken} mode="graduated" />
    </div>
  )
}
