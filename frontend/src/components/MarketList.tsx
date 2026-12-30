import { useCallback, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useTokenList } from '../hooks/useTokenList'
import { shortAddress } from '../lib/format'
import { isValidContractAddress } from '../lib/address'
import {
  curveStageInfo,
  graduationProgressForListing,
  TOTAL_JACKPOT_TOKENS,
} from '../lib/tokenomics'
import { DEFAULT_XLM_USD_PRICE } from '../lib/xlm'
import { formatTokenPrice, formatUsdPrice, tokenPriceInXlmNumber } from '../lib/soroswap'
import { useXlmUsdPrice } from '../hooks/useXlmUsdPrice'
import { useWatchlist } from '../store/watchlist'
import {
  filterAndSortTokens,
  MARKET_SORT_OPTIONS,
  partitionMarketTokens,
  type MarketSortKey,
} from '../lib/market'
import { TokenArt } from './TokenArt'
import { KingOfTheHill } from './KingOfTheHill'
import { useTokenMetadata } from '../hooks/useTokenMetadata'
import type { LaunchpadToken } from '../lib/token'
import type { TokenListing } from '../lib/discovery'

type Props = {
  /** Token currently selected for swap. */
  selectedId: string | null
  onSelect: (token: LaunchpadToken) => void
  /** In homepage show only a subset. */
  limit?: number
  showFilters?: boolean
  /** Restrict view to Launchpad closed curves (`curves`), Graduated Soroswap DEX (`graduated`), or tabs (`all`). */
  mode?: 'all' | 'curves' | 'graduated'
}

function Price({ token }: { token: TokenListing }) {
  const { data: xlmUsd = DEFAULT_XLM_USD_PRICE } = useXlmUsdPrice()
  // Número en coma flotante: preserva fracciones exactas de stroop en pares
  // con precios cercanos al mínimo de 7 decimales en Soroswap.
  const price = tokenPriceInXlmNumber(token.pool, token.decimals)
  if (price <= 0) return <span className="text-[#A58BE0]/60 font-mono text-xs tabular-nums">—</span>
  const priceUsd = price * xlmUsd
  return (
    <div className="flex flex-col items-end tabular-nums">
      <span className="font-mono text-xs sm:text-sm font-semibold text-emerald-400 whitespace-nowrap">
        {formatTokenPrice(price)} XLM
      </span>
      <span className="font-mono text-xs text-[#C8CBE8]/75 whitespace-nowrap">
        ≈ ${formatUsdPrice(priceUsd)}
      </span>
    </div>
  )
}

function MarketCard({
  token,
  selected,
  onSelect,
}: {
  token: TokenListing
  selected: boolean
  onSelect: (token: LaunchpadToken) => void
}) {
  const grad = graduationProgressForListing(token)
  const displayLiquidity =
    token.curve && !token.curve.graduated
      ? token.curve.curve_xlm_net
      : token.pool.reserveXlm
  const liquidityXlm = Number(displayLiquidity) / 1e7
  const isFav = useWatchlist((s) => s.favorites.includes(token.id))
  const toggleFav = useWatchlist((s) => s.toggle)
  const meta = useTokenMetadata(token.id)

  const isGraduated = grad.graduated
  const isHeating = grad.stage === 'heating'
  const ageLabel = token.ledger > 0 ? `#${token.ledger}` : null
  const curveStage =
    token.curve && !token.curve.graduated
      ? curveStageInfo(token.curve.curve_xlm_net, token.curve.burn_milestone_stage)
      : null
  const stageShortPill = curveStage
    ? curveStage.stage === 1
      ? '🌱 0.30% · +5K'
      : curveStage.stage === 2
        ? '👑 0.50% · +10K'
        : '🔥 0.25% · +25K'
    : null

  return (
    <li
      className={`liquid-glass-card group relative overflow-hidden rounded-2xl sm:rounded-3xl ${
        selected
          ? 'ring-2 ring-[#A58BE0] border-[#A58BE0]/60'
          : isHeating
            ? 'ring-1 ring-[#F5C928]/60 border-[#F5C928]/45'
            : ''
      }`}
    >
      <button
        type="button"
        aria-label={`Select ${token.name} (${token.symbol})`}
        onClick={() =>
          onSelect({
            id: token.id,
            decimals: token.decimals,
            symbol: token.symbol,
          })
        }
        className="flex w-full cursor-pointer flex-row sm:flex-col text-left focus-visible:outline-none"
      >
        {/* Mobile Compact 64x64 Emblem | Desktop Wide Top Banner */}
        <div className="relative h-16 w-16 m-3 rounded-xl sm:m-0 sm:rounded-none sm:h-36 sm:w-full shrink-0 overflow-hidden bg-[#0B1433]">
          <TokenArt
            id={token.id}
            symbol={token.symbol}
            logoUrl={meta.data?.logoUrl}
            className="h-full w-full transition-transform duration-500 ease-out group-hover:scale-105"
          />

          <div className="holo-sheen absolute inset-0" />
          <div className="hidden sm:block pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[#0B1433]/92 via-[#0B1433]/40 to-transparent" />

          {/* Desktop overlay pills (flat translucent bg avoids stacking GPU blur inside scrollable rows) */}
          <div className="hidden sm:flex absolute top-2.5 left-2.5 flex-wrap items-center gap-1.5 pr-12">
            <span className="rounded-full border border-[#A58BE0]/40 bg-[#0B1433]/85 px-2.5 py-0.5 text-xs font-bold tracking-wider text-[#C8CBE8] font-mono">
              ${token.symbol}
            </span>
            {token.verifiedLaunchpad ? (
              <span
                title="Verified Fair Launch"
                className="rounded-full border border-emerald-400/50 bg-emerald-950/85 px-2 py-0.5 text-xs font-semibold text-emerald-300"
              >
                ✓ Fair
              </span>
            ) : ageLabel ? (
              <span className="rounded-full border border-[#A58BE0]/25 bg-[#0B1433]/85 px-2 py-0.5 font-mono text-xs tabular-nums text-[#C8CBE8]">
                {ageLabel}
              </span>
            ) : null}
          </div>

          <div className="hidden sm:flex absolute bottom-2.5 left-2.5 items-center gap-1.5">
            {selected ? (
              <span className="rounded-full border border-[#A58BE0]/60 bg-[#8050C8]/85 px-2.5 py-0.5 text-xs font-bold tracking-wider text-white uppercase">
                ✦ in swap
              </span>
            ) : !token.verifiedLaunchpad ? (
              <span className="rounded-full border border-[#A58BE0]/30 bg-[#0B1433]/85 px-2.5 py-0.5 text-xs font-medium text-[#C8CBE8]">
                Soroswap DEX
              </span>
            ) : isGraduated ? (
              <span className="rounded-full border border-emerald-400/40 bg-emerald-950/80 px-2.5 py-0.5 text-xs font-bold text-emerald-300">
                🎓 Soroswap DEX
              </span>
            ) : isHeating ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-[#F5C928]/60 bg-[#0B1433]/90 px-2.5 py-0.5 text-xs font-bold text-[#F5C928] tabular-nums">
                {stageShortPill ?? '🔥'} · {grad.percent.toFixed(0)}%
              </span>
            ) : (
              <span className="rounded-full border border-[#A58BE0]/40 bg-[#0B1433]/85 px-2.5 py-0.5 text-xs font-medium text-[#C8CBE8] tabular-nums">
                {stageShortPill ?? '⚡ Curve'} · {grad.percent.toFixed(0)}%
              </span>
            )}
          </div>
        </div>

        {/* Content Body: ultra-clean minimalist horizontal row on mobile, card pedestal on desktop */}
        <div className="flex flex-1 min-w-0 flex-col justify-between gap-2 py-2.5 pr-3 sm:p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="font-mono text-xs sm:text-sm font-bold text-[#A58BE0] shrink-0">
                  ${token.symbol}
                </span>
                <h3 className="truncate text-sm sm:text-base font-bold text-[#F8FAFF] group-hover:text-[#F5C928] transition-colors">
                  {token.name}
                </h3>
                {token.verifiedLaunchpad ? (
                  <span className="sm:hidden shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                    Fair
                  </span>
                ) : null}
              </div>
              <p className="mt-0.5 truncate text-xs text-[#C8CBE8]/75 tabular-nums">
                {meta.data?.description
                  ? meta.data.description
                  : token.curve && !token.curve.graduated
                    ? `Vault ${liquidityXlm.toFixed(1)} XLM · ${grad.percent.toFixed(0)}%`
                    : `Liquidity ${liquidityXlm > 0 ? `${liquidityXlm.toFixed(1)} XLM` : 'Empty'}`}
              </p>
            </div>

            <div className="flex items-center gap-1.5 shrink-0 pr-11 sm:pr-0">
              <Price token={token} />
            </div>
          </div>

          {/* Bottom row: progress hairline + TVL/Arrow */}
          <div className="flex items-center gap-2.5">
            <progress
              max={100}
              value={Math.max(4, Math.min(100, grad.percent))}
              aria-label={`Graduation progress ${grad.percent.toFixed(1)}%`}
              className={`astro-progress astro-progress--sm flex-1 ${
                isGraduated ? 'astro-progress--emerald' : ''
              }`}
            />
            <span className="shrink-0 font-mono text-xs tabular-nums text-emerald-300">
              {displayLiquidity === 0n ? '0 XLM' : `${liquidityXlm.toFixed(1)} XLM`}
            </span>
          </div>

          <div className="hidden sm:flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#A58BE0]/25 bg-[#172C69]/55 py-2 text-center text-xs font-semibold text-[#F8FAFF] group-hover:border-[#A58BE0]/50 group-hover:text-[#F5C928] transition">
            <span>
              {isGraduated || !token.verifiedLaunchpad
                ? 'Swap & LP on DEX'
                : 'Play Curve & Win Jackpots'}
            </span>
            <span aria-hidden="true">→</span>
          </div>
        </div>
      </button>

      {/* Sibling Favorite buttons avoid nested interactive <button> inside a primary action (blur-free for GPU scroll budget) */}
      <button
        type="button"
        onClick={() => toggleFav(token.id)}
        aria-label={
          isFav ? `Remove ${token.symbol} from favorites` : `Add ${token.symbol} to favorites`
        }
        aria-pressed={isFav}
        className={`hidden sm:flex absolute top-2 right-2 z-10 min-h-[44px] min-w-[44px] items-center justify-center rounded-full border bg-[#0B1433]/85 text-base transition-transform hover:scale-105 ${
          isFav
            ? 'border-[#F5C928]/60 text-[#F5C928]'
            : 'border-[#A58BE0]/25 text-[#F8FAFF]/80 hover:border-[#A58BE0]/50 hover:text-white'
        }`}
      >
        {isFav ? '★' : '☆'}
      </button>

      <button
        type="button"
        onClick={() => toggleFav(token.id)}
        aria-label={
          isFav ? `Remove ${token.symbol} from favorites` : `Add ${token.symbol} to favorites`
        }
        aria-pressed={isFav}
        className={`sm:hidden absolute top-1.5 right-1.5 z-10 flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border bg-[#0B1433]/80 text-sm ${
          isFav ? 'text-[#F5C928] border-[#F5C928]/50' : 'border-[#A58BE0]/20 text-[#C8CBE8]/70'
        }`}
      >
        {isFav ? '★' : '☆'}
      </button>
    </li>
  )
}

export function MarketList({
  selectedId,
  onSelect,
  limit,
  showFilters = true,
  mode = 'all',
}: Props) {
  const list = useTokenList()
  const [searchParams, setSearchParams] = useSearchParams()

  const [localQuery, setLocalQuery] = useState('')
  const [localSort, setLocalSort] = useState<MarketSortKey>('graduation')
  const [localFavsOnly, setLocalFavsOnly] = useState(false)
  const [localVerifiedOnly, setLocalVerifiedOnly] = useState(false)
  const [localSection, setLocalSection] = useState<'curves' | 'graduated'>('curves')

  const query = showFilters ? (searchParams.get('q') ?? localQuery) : ''
  const sort = showFilters
    ? ((searchParams.get('sort') as MarketSortKey) || localSort)
    : 'graduation'
  const favsOnly = showFilters
    ? (searchParams.has('favs') ? searchParams.get('favs') === '1' : localFavsOnly)
    : false
  const verifiedOnly = showFilters
    ? (searchParams.has('fair') ? searchParams.get('fair') === '1' : localVerifiedOnly)
    : false
  const section: 'curves' | 'graduated' =
    mode === 'curves'
      ? 'curves'
      : mode === 'graduated'
        ? 'graduated'
        : showFilters
          ? searchParams.get('tab') === 'graduated'
            ? 'graduated'
            : searchParams.get('tab') === 'curves'
              ? 'curves'
              : localSection
          : localSection

  const setQuery = useCallback(
    (newQ: string) => {
      setLocalQuery(newQ)
      if (showFilters) {
        setSearchParams(
          (prev) => {
            const next = new URLSearchParams(prev)
            if (newQ.trim()) next.set('q', newQ)
            else next.delete('q')
            return next
          },
          { replace: true },
        )
      }
    },
    [showFilters, setSearchParams],
  )

  const setSort = useCallback(
    (newSort: MarketSortKey) => {
      setLocalSort(newSort)
      if (showFilters) {
        setSearchParams(
          (prev) => {
            const next = new URLSearchParams(prev)
            if (newSort !== 'graduation') next.set('sort', newSort)
            else next.delete('sort')
            return next
          },
          { replace: true },
        )
      }
    },
    [showFilters, setSearchParams],
  )

  const setFavsOnly = useCallback(
    (newFavs: boolean) => {
      setLocalFavsOnly(newFavs)
      if (showFilters) {
        setSearchParams(
          (prev) => {
            const next = new URLSearchParams(prev)
            if (newFavs) next.set('favs', '1')
            else next.delete('favs')
            return next
          },
          { replace: true },
        )
      }
    },
    [showFilters, setSearchParams],
  )

  const setVerifiedOnly = useCallback(
    (next: boolean) => {
      setLocalVerifiedOnly(next)
      if (showFilters) {
        setSearchParams(
          (prev) => {
            const params = new URLSearchParams(prev)
            if (next) params.set('fair', '1')
            else params.delete('fair')
            return params
          },
          { replace: true },
        )
      }
    },
    [showFilters, setSearchParams],
  )

  const setSection = useCallback(
    (nextSection: 'curves' | 'graduated') => {
      setLocalSection(nextSection)
      if (showFilters) {
        setSearchParams(
          (prev) => {
            const next = new URLSearchParams(prev)
            if (nextSection === 'graduated') next.set('tab', 'graduated')
            else next.delete('tab')
            return next
          },
          { replace: true },
        )
      }
    },
    [showFilters, setSearchParams],
  )

  const resetFilters = useCallback(() => {
    setLocalQuery('')
    setLocalFavsOnly(false)
    setLocalVerifiedOnly(false)
    if (showFilters) {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          next.delete('q')
          next.delete('favs')
          next.delete('fair')
          return next
        },
        { replace: true },
      )
    }
  }, [showFilters, setSearchParams])

  const favorites = useWatchlist((s) => s.favorites)
  const isFavorite = useCallback((id: string) => favorites.includes(id), [favorites])

  const filteredBase = useMemo(() => {
    let result = filterAndSortTokens(list.data ?? [], query, sort)
    if (favsOnly) {
      result = result.filter((t) => isFavorite(t.id))
    }
    if (verifiedOnly) {
      result = result.filter((t) => Boolean(t.verifiedLaunchpad))
    }
    return result
  }, [list.data, query, sort, favsOnly, verifiedOnly, isFavorite])

  const { liveCurves, graduatedDex } = useMemo(
    () => partitionMarketTokens(filteredBase),
    [filteredBase],
  )

  const activeList = section === 'graduated' ? graduatedDex : liveCurves
  const tokens = useMemo(
    () => (typeof limit === 'number' ? activeList.slice(0, limit) : activeList),
    [activeList, limit],
  )
  const otherSectionCount =
    section === 'graduated' ? liveCurves.length : graduatedDex.length

  const trimmedQuery = query.trim()
  const isDirectContract = isValidContractAddress(trimmedQuery)
  const exactMatchInList = tokens.some((t) => t.id === trimmedQuery)

  return (
    <section className="liquid-glass rounded-2xl sm:rounded-3xl p-3.5 sm:p-6 space-y-3.5 sm:space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-base sm:text-lg font-semibold text-[#F8FAFF] truncate">
            {section === 'graduated' ? 'Soroswap DEX Market' : 'Launchpad Arena'}
          </h2>
          <p className="text-xs text-[#C8CBE8]/75 truncate">
            {section === 'graduated'
              ? 'Graduated tokens live on Soroswap AMM · Full DEX charts, LP pools & P2P transfers'
              : `Closed bonding curves (1.00× → 4.00×) · ${TOTAL_JACKPOT_TOKENS.toLocaleString('en-US')} token 3-checkpoint jackpots`}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void list.refetch()}
          disabled={list.isFetching}
          className="min-h-[44px] shrink-0 rounded-xl border border-[#A58BE0]/25 bg-[#0B1433]/80 px-3.5 py-2 text-xs font-medium text-[#C8CBE8] hover:border-[#A58BE0]/55 hover:text-[#F8FAFF] disabled:opacity-50"
        >
          {list.isFetching ? 'Syncing…' : 'Refresh'}
        </button>
      </div>

      {list.isPending || (list.data && list.data.length > 0) ? (
        <KingOfTheHill
          tokens={list.data ?? []}
          pending={list.isPending}
          onSelect={onSelect}
        />
      ) : null}

      <div className="flex flex-col gap-2">
        {mode === 'all' ? (
          <div
            role="tablist"
            aria-label="Market sections"
            className="grid grid-cols-2 gap-2 rounded-2xl border border-[#A58BE0]/25 bg-[#0B1433]/80 p-1.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={section === 'curves'}
              onClick={() => setSection('curves')}
              className={`min-h-[44px] rounded-xl px-3 py-2 text-xs sm:text-sm font-semibold tabular-nums transition ${
                section === 'curves'
                  ? 'bg-[#8050C8]/30 text-[#F8FAFF] border border-[#A58BE0]/55 shadow-sm'
                  : 'text-[#C8CBE8]/70 hover:text-[#F8FAFF] border border-transparent'
              }`}
            >
              🔥 Live Curves · Launchpad ({liveCurves.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={section === 'graduated'}
              onClick={() => setSection('graduated')}
              className={`min-h-[44px] rounded-xl px-3 py-2 text-xs sm:text-sm font-semibold tabular-nums transition ${
                section === 'graduated'
                  ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-500/40 shadow-sm'
                  : 'text-[#C8CBE8]/70 hover:text-[#F8FAFF] border border-transparent'
              }`}
            >
              🎓 Graduated &amp; Soroswap DEX ({graduatedDex.length})
            </button>
          </div>
        ) : null}

        {section === 'graduated' ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/25 bg-emerald-950/25 px-3.5 py-2 text-xs text-emerald-200/90">
            <span>
              Soroswap DEX pools — full Pair History charts, LP liquidity management &amp; instant XLM/token swaps.
            </span>
            {mode === 'graduated' ? (
              <Link
                to="/"
                className="inline-flex min-h-[44px] shrink-0 items-center font-bold text-[#F5C928] hover:underline tabular-nums"
              >
                🔥 {liveCurves.length} in Launchpad →
              </Link>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#F5C928]/25 bg-[#172C69]/55 px-3.5 py-2 text-xs text-[#F8FAFF]/90">
            <span>
              Soft 3-stage fees (0.30%→0.50%→0.25% buy) + 🏆 40,000 Jackpot Ladder (+5K at 250 · +10K at 500 · +25K at 1,000 XLM).
            </span>
            {mode === 'curves' ? (
              <Link
                to="/dex"
                className="inline-flex min-h-[44px] shrink-0 items-center rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-3 py-1.5 font-bold text-emerald-200 hover:bg-emerald-500/25 transition tabular-nums"
              >
                🎓 {graduatedDex.length} on Soroswap DEX →
              </Link>
            ) : null}
          </div>
        )}
      </div>

      {showFilters ? (
        <div className="mt-4 grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
          <label className="block text-sm">
            <span className="sr-only">Search tokens</span>
            <span className="relative block">
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search by name, symbol, or contract address…"
                className="min-h-[44px] w-full rounded-xl border border-[#A58BE0]/25 bg-[#0B1433]/80 px-3.5 py-2.5 pr-12 text-base text-[#F8FAFF] placeholder:text-[#C8CBE8]/50 outline-none focus:border-[#A58BE0]/65"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear search"
                  className="absolute right-0.5 top-1/2 flex min-h-[44px] min-w-[44px] -translate-y-1/2 items-center justify-center rounded-lg text-lg text-[#C8CBE8]/70 hover:bg-[#172C69]/65 hover:text-[#F8FAFF]"
                >
                  ×
                </button>
              ) : null}
            </span>
          </label>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-pressed={verifiedOnly}
              onClick={() => setVerifiedOnly(!verifiedOnly)}
              className={`min-h-[44px] rounded-xl border px-3 py-2 text-xs font-medium transition ${
                verifiedOnly
                  ? 'border-emerald-500/60 bg-emerald-950/40 text-emerald-300'
                  : 'border-[#A58BE0]/25 bg-[#0B1433]/80 text-[#C8CBE8]/75 hover:border-[#A58BE0]/50 hover:text-[#F8FAFF]'
              }`}
            >
              {verifiedOnly ? '✓ Fair Launches Only' : '✓ Fair Only'}
            </button>

            <button
              type="button"
              aria-pressed={favsOnly}
              onClick={() => setFavsOnly(!favsOnly)}
              className={`min-h-[44px] rounded-xl border px-3 py-2 text-xs font-medium transition ${
                favsOnly
                  ? 'border-[#F5C928]/60 bg-[#F5C928]/15 text-[#F5C928]'
                  : 'border-[#A58BE0]/25 bg-[#0B1433]/80 text-[#C8CBE8]/75 hover:border-[#A58BE0]/50 hover:text-[#F8FAFF]'
              }`}
            >
              {favsOnly ? '★ Favorites Only' : '☆ All'}
            </button>

            <label className="flex items-center gap-1.5 text-xs text-[#C8CBE8]/75">
              <span className="sr-only sm:not-sr-only">Sort by</span>
              <select
                value={sort}
                onChange={(event) =>
                  setSort(event.target.value as MarketSortKey)
                }
                aria-label="Sort tokens"
                className="min-h-[44px] rounded-xl border border-[#A58BE0]/25 bg-[#0B1433]/80 px-2.5 py-2 text-base text-[#F8FAFF] outline-none focus:border-[#A58BE0]/65"
              >
                {MARKET_SORT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      ) : null}

      <p aria-live="polite" className="min-h-[16px] text-xs text-[#C8CBE8]/75 tabular-nums">
        {list.data ? (
          <>
            Showing {tokens.length}{' '}
            {section === 'graduated' ? 'graduated / DEX pairs' : 'live curves'}
            {query ? ` for “${query.trim()}”` : ''}
          </>
        ) : (
          'Syncing on-chain market…'
        )}
      </p>

      {list.isPending ? (
        <ul
          aria-hidden="true"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4"
        >
          {Array.from({ length: limit ?? 4 }).map((_, idx) => (
            <li
              key={idx}
              className="flex flex-row sm:flex-col overflow-hidden rounded-2xl sm:rounded-3xl border border-[#A58BE0]/20 bg-[#172C69]/35"
            >
              <div className="h-16 w-16 m-3 rounded-xl sm:m-0 sm:rounded-none sm:h-36 sm:w-full shrink-0 animate-pulse bg-[#0B1433]/80" />
              <div className="flex-1 space-y-2 py-3 pr-3 sm:p-4">
                <div className="h-4 w-28 animate-pulse rounded bg-[#172C69]/75" />
                <div className="h-3 w-40 animate-pulse rounded bg-[#172C69]/55" />
                <div className="h-2 w-full animate-pulse rounded bg-[#0B1433]/80" />
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      {isDirectContract && !exactMatchInList ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-800/80 bg-emerald-950/20 px-4 py-3 text-sm">
          <div className="min-w-0">
            <p className="font-medium text-emerald-200">
              Soroban Contract Detected ({shortAddress(trimmedQuery)})
            </p>
            <p className="truncate font-mono text-xs text-[#C8CBE8]/75">
              {trimmedQuery}
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              onSelect({
                id: trimmedQuery,
                decimals: 7,
                symbol: shortAddress(trimmedQuery),
              })
            }
            className="min-h-[44px] shrink-0 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-[#0B1433] hover:bg-emerald-400"
          >
            Open token directly →
          </button>
        </div>
      ) : null}

      {list.isError ? (
        <div className="mt-4 rounded-lg border border-rose-900 bg-rose-950/40 px-3 py-2 text-sm text-rose-300">
          Unable to read market: {list.error.message}
        </div>
      ) : null}

      {list.data && list.data.length === 0 ? (
        <p className="mt-4 text-sm text-[#C8CBE8]/75">
          No new pairs discovered in the recent ledger window. Launch a token to premiere the market.
        </p>
      ) : null}

      {list.data && list.data.length > 0 && tokens.length === 0 ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#A58BE0]/25 bg-[#0B1433]/80 p-4 text-sm text-[#C8CBE8]">
          <div className="space-y-1">
            <p>
              {query || favsOnly || verifiedOnly
                ? `No ${section === 'graduated' ? 'graduated or DEX pairs' : 'live bonding curves'} match your filters.`
                : section === 'curves'
                  ? 'No active bonding curve launches right now.'
                  : 'No graduated or DEX pairs discovered yet.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {otherSectionCount > 0 ? (
              mode === 'curves' ? (
                <Link
                  to="/dex"
                  className="min-h-[44px] inline-flex items-center rounded-xl bg-emerald-500/20 border border-emerald-500/40 px-3.5 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/30 tabular-nums"
                >
                  View {otherSectionCount} in 🎓 Soroswap DEX →
                </Link>
              ) : mode === 'graduated' ? (
                <Link
                  to="/"
                  className="min-h-[44px] inline-flex items-center rounded-xl bg-[#8050C8]/25 border border-[#A58BE0]/45 px-3.5 py-2 text-xs font-semibold text-[#F8FAFF] hover:bg-[#8050C8]/40 tabular-nums"
                >
                  View {otherSectionCount} in 🔥 Live Curves →
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    setSection(section === 'graduated' ? 'curves' : 'graduated')
                  }
                  className="min-h-[44px] rounded-xl bg-emerald-500/20 border border-emerald-500/40 px-3.5 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/30 tabular-nums"
                >
                  View {otherSectionCount} in{' '}
                  {section === 'graduated' ? '🔥 Live Curves' : '🎓 Graduated & DEX'} →
                </button>
              )
            ) : null}
            {section === 'curves' && !query && !favsOnly && !verifiedOnly ? (
              <Link
                to="/create"
                className="min-h-[44px] inline-flex items-center rounded-xl bg-[#F5C928] px-3.5 py-2 text-xs font-bold text-[#101D47] hover:brightness-105"
              >
                🚀 Launch Coin →
              </Link>
            ) : null}
            {(query || favsOnly || verifiedOnly) ? (
              <button
                type="button"
                onClick={resetFilters}
                className="min-h-[44px] rounded-xl border border-[#A58BE0]/30 bg-[#172C69]/55 px-3.5 py-2 text-xs font-medium text-emerald-300 hover:border-emerald-400/60"
              >
                Clear filters
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {tokens.length > 0 ? (
        <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
          {tokens.map((token) => (
            <MarketCard
              key={token.id}
              token={token}
              selected={token.id === selectedId}
              onSelect={onSelect}
            />
          ))}
        </ul>
      ) : null}
    </section>
  )
}
