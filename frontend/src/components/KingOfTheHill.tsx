import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import type { TokenListing } from '../lib/discovery'
import type { LaunchpadToken } from '../lib/token'
import { effectiveLiquidityStroops, pickGraduatingCandidates } from '../lib/market'
import { tokenPriceInXlmNumber } from '../lib/soroswap'
import {
  FAIR_LAUNCH_TOTAL_BASIS,
  GRADUATION_TARGET_XLM,
  graduationProgressForListing,
} from '../lib/tokenomics'
import { DEFAULT_XLM_USD_PRICE } from '../lib/xlm'
import { useXlmUsdPrice } from '../hooks/useXlmUsdPrice'
import { useTokenInfo } from '../hooks/useTokenInfo'
import { useTokenMetadata } from '../hooks/useTokenMetadata'
import { TokenArt } from './TokenArt'

export const CAROUSEL_INTERVAL_MS = 4_000

export function KingOfTheHill({
  tokens,
  pending = false,
  onSelect,
}: {
  tokens: TokenListing[]
  pending?: boolean
  onSelect?: (token: LaunchpadToken) => void
}) {
  const { data: xlmUsd = DEFAULT_XLM_USD_PRICE } = useXlmUsdPrice()
  const candidates = useMemo(() => pickGraduatingCandidates(tokens), [tokens])
  const [slideIndex, setSlideIndex] = useState(0)
  const [paused, setPaused] = useState(false)

  const activeIndex = candidates.length > 0 ? slideIndex % candidates.length : 0
  const active = candidates[activeIndex] ?? null

  useEffect(() => {
    if (paused || candidates.length <= 1) return
    const timer = window.setInterval(() => {
      setSlideIndex((prev) => (prev + 1) % candidates.length)
    }, CAROUSEL_INTERVAL_MS)
    return () => window.clearInterval(timer)
  }, [paused, candidates.length])

  // Ungraduated Fair-Flywheel launches have a fixed 10M supply — skip extra RPC reads on each 4s slide tick.
  const isVerifiedUngraduated = Boolean(
    active?.verifiedLaunchpad && !active.curve?.graduated,
  )
  const activeInfo = useTokenInfo(
    active && !isVerifiedUngraduated ? active.id : '',
  )
  const activeMeta = useTokenMetadata(active?.id ?? '')

  // Reserve identical vertical space during initial market fetch so list never jumps (0 CLS).
  if (pending && !active) {
    return (
      <div
        aria-hidden="true"
        className="h-[224px] sm:h-[188px] rounded-2xl border border-[#F5C928]/25 bg-[#172C69]/55 p-3.5 sm:p-4 animate-pulse flex flex-col justify-between"
      >
        <div className="flex items-center justify-between">
          <div className="h-6 w-32 rounded-full bg-[#0B1433]/80" />
          <div className="h-9 w-24 rounded-lg bg-[#0B1433]/80" />
        </div>
        <div className="flex items-center gap-3">
          <div className="h-14 w-14 rounded-xl bg-[#0B1433]/80 shrink-0" />
          <div className="flex-1 space-y-2">
            <div className="h-5 w-40 rounded bg-[#0B1433]/80" />
            <div className="h-3.5 w-48 rounded bg-[#0B1433]/65" />
          </div>
        </div>
        <div className="h-10 w-full rounded-xl bg-[#0B1433]/75" />
      </div>
    )
  }

  if (!active) return null

  const grad = graduationProgressForListing(active)
  const priceXlm = tokenPriceInXlmNumber(active.pool, active.decimals)
  const displayLiquidity = effectiveLiquidityStroops(active)
  const reserveXlmNum = Number(displayLiquidity) / 1e7
  const totalSupply = isVerifiedUngraduated
    ? Number(FAIR_LAUNCH_TOTAL_BASIS)
    : activeInfo.data
      ? Number(activeInfo.data.totalSupply) / 10 ** activeInfo.data.decimals
      : 0
  const marketCapUsd = priceXlm * totalSupply * xlmUsd

  const stepPrev = () => {
    setSlideIndex((prev) => (prev - 1 + candidates.length) % candidates.length)
  }

  const stepNext = () => {
    setSlideIndex((prev) => (prev + 1) % candidates.length)
  }

  return (
    <div
      role="region"
      aria-roledescription="carousel"
      aria-label="Tokens graduating soon"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="relative min-h-[224px] sm:min-h-[188px] overflow-hidden rounded-2xl border border-[#F5C928]/40 bg-gradient-to-br from-[#8050C8]/30 via-[#172C69]/75 to-[#0B1433]/92 px-3.5 pt-2.5 pb-1 sm:px-4 sm:pt-3 sm:pb-1 shadow-lg flex flex-col justify-between gap-2"
    >
      {/* Top row: locked single line */}
      <div className="flex h-11 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="astro-pill-gold shrink-0 px-2.5 py-0.5 text-xs">
            🔥 Graduating Soon
          </span>
          <span className="hidden xs:inline-flex astro-pill-cosmic truncate px-2.5 py-0.5 text-xs tabular-nums">
            #{activeIndex + 1} Curve
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {candidates.length > 1 ? (
            <>
              <button
                type="button"
                onClick={stepPrev}
                aria-label="Previous graduating token"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#A58BE0]/25 bg-[#0B1433]/80 text-base font-bold text-[#F8FAFF] hover:border-[#F5C928]/60 transition-colors"
              >
                ‹
              </button>
              <span className="min-w-[36px] text-center font-mono text-xs tabular-nums text-[#C8CBE8]">
                {activeIndex + 1}/{candidates.length}
              </span>
              <button
                type="button"
                onClick={stepNext}
                aria-label="Next graduating token"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#A58BE0]/25 bg-[#0B1433]/80 text-base font-bold text-[#F8FAFF] hover:border-[#F5C928]/60 transition-colors"
              >
                ›
              </button>
            </>
          ) : (
            <span className="text-xs font-mono tabular-nums text-emerald-300">1/1</span>
          )}
        </div>
      </div>

      {/* Main content row: fixed heights & truncation so 4s transitions produce 0 CLS */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3 min-w-0">
          <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-[#F5C928]/70 shadow-md">
            <TokenArt
              id={active.id}
              symbol={active.symbol}
              logoUrl={activeMeta.data?.logoUrl}
              className="h-full w-full"
            />
            <span
              aria-hidden="true"
              className="absolute right-0 top-0 rounded-bl-md bg-[#F5C928] px-1 py-0.5 text-[10px] font-bold leading-none text-[#101D47] tabular-nums"
            >
              #{activeIndex + 1}
            </span>
          </div>

          <div className="min-w-0 flex-1">
            <h3 className="h-6 truncate text-base sm:text-lg font-extrabold text-[#F8FAFF] leading-6">
              ${active.symbol}{' '}
              <span className="text-xs sm:text-sm font-normal text-[#C8CBE8]/75">
                · {active.name}
              </span>
            </h3>

            <div className="mt-1 flex h-5 items-center gap-3 text-xs text-[#C8CBE8] font-mono tabular-nums whitespace-nowrap overflow-hidden">
              <span className="text-emerald-300 font-semibold">
                {reserveXlmNum.toFixed(1)}/{GRADUATION_TARGET_XLM.toLocaleString('en-US')} XLM
              </span>
              <span className="text-[#A58BE0]/55">·</span>
              <span className="text-[#F5C928] font-semibold truncate">
                MCap {marketCapUsd > 0 ? `$${marketCapUsd.toLocaleString('en-US', { maximumFractionDigits: 0 })}` : '—'}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 sm:min-w-[240px]">
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between text-xs font-mono tabular-nums">
              <span className="text-[#C8CBE8]/75 truncate">To DEX</span>
              <span className="font-bold text-[#F5C928]">
                {grad.percent.toFixed(1)}%
              </span>
            </div>
            <progress
              max={100}
              value={Math.min(100, Math.max(5, grad.percent))}
              aria-label={`King graduation progress ${grad.percent.toFixed(1)}%`}
              className="astro-progress mt-1 astro-progress--gold border border-[#F5C928]/35"
            />
          </div>

          {onSelect ? (
            <button
              type="button"
              onClick={() =>
                onSelect({
                  id: active.id,
                  decimals: active.decimals,
                  symbol: active.symbol,
                })
              }
              className="inline-flex min-h-[44px] shrink-0 items-center rounded-xl bg-[#F5C928] px-3.5 py-2 text-xs font-extrabold text-[#101D47] hover:brightness-105 whitespace-nowrap"
            >
              🔥 Trade →
            </button>
          ) : (
            <Link
              to={`/token/${active.id}`}
              className="inline-flex min-h-[44px] shrink-0 items-center rounded-xl bg-[#F5C928] px-3.5 py-2 text-xs font-extrabold text-[#101D47] hover:brightness-105 whitespace-nowrap"
            >
              🔥 Trade →
            </Link>
          )}
        </div>
      </div>

      {/* Fixed-height dot slot so layout never shifts when indicators mount */}
      <div
        className="flex h-11 items-center justify-center gap-1"
        aria-label="Select graduating token slide"
      >
        {candidates.length > 1
          ? candidates.map((candidate, idx) => (
              <button
                key={candidate.id}
                type="button"
                onClick={() => setSlideIndex(idx)}
                aria-label={`Show ${candidate.symbol} (${idx + 1} of ${candidates.length})`}
                aria-current={idx === activeIndex ? 'true' : undefined}
                className="flex min-h-[44px] min-w-[28px] items-center justify-center rounded-full"
              >
                <span
                  aria-hidden="true"
                  className={`h-1.5 rounded-full transition-all ${
                    idx === activeIndex
                      ? 'w-5 bg-[#F5C928]'
                      : 'w-1.5 bg-[#A58BE0]/40 hover:bg-[#A58BE0]/75'
                  }`}
                />
              </button>
            ))
          : null}
      </div>
    </div>
  )
}
