import { explorerAccountUrl, explorerContractUrl, explorerTxUrl } from '../../lib/explorer'
import { formatAmount, shortAddress } from '../../lib/format'
import type { HolderAnalysis } from '../../lib/holders'
import { LAUNCHPAD_CONTRACT_ID } from '../../lib/network'
import { SOROSWAP_MINIMUM_LIQUIDITY } from '../../lib/soroswap'
import type { TokenEvent } from '../../lib/token-events'
import { classifyTokenEvent } from '../../lib/token-events'
import {
  DEVELOPER_TREASURY_ADDRESS,
  SOROSWAP_SWAP_FEE_PERCENT,
  STELLAR_BURN_ADDRESS,
} from '../../lib/tokenomics'
import { XLM_DECIMALS } from '../../lib/xlm'

function formatGroupedAmount(amount: bigint, decimals: number): string {
  const plain = formatAmount(amount, decimals)
  const [whole, frac] = plain.split('.')
  const grouped = Number(whole).toLocaleString('en-US')
  return frac ? `${grouped}.${frac.slice(0, 2)}` : grouped
}

export interface TokenSupplyAuditSectionProps {
  activeTab: 'holders' | 'audit' | 'trades'
  tokenSymbol: string
  tokenDecimals: number
  isBondingCurve: boolean
  holderAnalysis: HolderAnalysis
  poolSupplyPct: number
  walletsSupplyPct: number
  launchpadCustodyBase: bigint
  reserveToken: bigint
  liquidity: bigint
  circulatingWalletsBase: bigint
  burnedSupplyBase: bigint
  verifiedLaunchpad: boolean
  creator?: string | null
  ownerSupported: boolean
  owner?: string | null
  totalSupply: bigint
  initialSupply?: bigint
  xlmLpAmount?: bigint
  tokenLpAmount?: bigint
  pairId?: string | null
  lpBurnPending: boolean
  lpBurnData?: {
    lpProtection?: string
    fullyBurned: boolean
    burnedPercent: number
    burnedLp: bigint
    totalSupply: bigint
  } | null
  extendingTtl: boolean
  onExtendTtl: () => void
  trades: TokenEvent[]
  tradePairScope?: string | null
  whaleThreshold: bigint
}

export function TokenSupplyAuditSection({
  activeTab,
  tokenSymbol,
  tokenDecimals,
  isBondingCurve,
  holderAnalysis,
  poolSupplyPct,
  walletsSupplyPct,
  launchpadCustodyBase,
  reserveToken,
  liquidity,
  circulatingWalletsBase,
  burnedSupplyBase,
  verifiedLaunchpad,
  creator,
  ownerSupported,
  owner,
  totalSupply,
  initialSupply,
  xlmLpAmount,
  tokenLpAmount,
  pairId,
  lpBurnPending,
  lpBurnData,
  extendingTtl,
  onExtendTtl,
  trades,
  tradePairScope,
  whaleThreshold,
}: TokenSupplyAuditSectionProps) {
  if (activeTab === 'holders') {
    return (
      <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-4 shadow-sm space-y-4 text-xs">
        <div
          className={`rounded-xl border p-3.5 space-y-1.5 ${
            holderAnalysis.riskLevel === 'low'
              ? 'border-emerald-500/30 bg-emerald-950/20 text-emerald-200'
              : holderAnalysis.riskLevel === 'medium'
                ? 'border-amber-500/30 bg-amber-950/20 text-amber-200'
                : 'border-rose-500/40 bg-rose-950/25 text-rose-200'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-sm">
              {holderAnalysis.riskLevel === 'low'
                ? '🟢'
                : holderAnalysis.riskLevel === 'medium'
                  ? '🟡'
                  : '🔴'}{' '}
              {holderAnalysis.riskLabel}
            </span>
            <span className="font-mono text-[11px] opacity-90">
              Top Wallet: {holderAnalysis.topSingleWalletPercent.toFixed(2)}% · Top 10:{' '}
              {holderAnalysis.top10WalletsPercent.toFixed(2)}%
            </span>
          </div>
          <p className="text-[11px] leading-relaxed opacity-90">
            {holderAnalysis.riskSummary}
          </p>
        </div>

        {/* Supply Distribution Bar (CSP-safe SVG) */}
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-300">
            <span>
              🟩 {isBondingCurve ? 'Launchpad Vault' : 'Pool AMM'}:{' '}
              <strong>{poolSupplyPct.toFixed(1)}%</strong>
            </span>
            <span>
              🟨 Creator: <strong>{holderAnalysis.creatorSharePercent.toFixed(2)}%</strong>
            </span>
            <span>
              🟦 Traders / Outside:{' '}
              <strong>
                {Math.max(0, walletsSupplyPct - holderAnalysis.creatorSharePercent).toFixed(2)}%
              </strong>
            </span>
          </div>
          {(() => {
            const poolW = Math.max(0, Math.min(100, poolSupplyPct))
            const creatorW = Math.max(0, Math.min(100 - poolW, holderAnalysis.creatorSharePercent))
            const traderW = Math.max(
              0,
              Math.min(100 - poolW - creatorW, walletsSupplyPct - holderAnalysis.creatorSharePercent),
            )
            return (
              <svg
                viewBox="0 0 100 4"
                preserveAspectRatio="none"
                role="img"
                aria-label={`Supply distribution: pool ${poolW.toFixed(1)}%, creator ${creatorW.toFixed(1)}%, traders ${traderW.toFixed(1)}%`}
                className="h-2.5 w-full overflow-hidden rounded-full bg-[#0B1433] border border-[#A58BE0]/25 block"
              >
                <rect x={0} y={0} width={poolW} height={4} fill="#10b981" />
                <rect x={poolW} y={0} width={creatorW} height={4} fill="#f5c928" />
                <rect x={poolW + creatorW} y={0} width={traderW} height={4} fill="#8050c8" />
              </svg>
            )
          })()}
        </div>

        {/* Top Observed Addresses */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 border-b border-slate-800/80 pb-1.5">
            <span>Observed Custody &amp; Top Wallets</span>
            <span>Balance · Supply %</span>
          </div>
          {holderAnalysis.holders.length === 0 ? (
            <p className="py-4 text-center text-slate-500">
              No holder movements observed in recent ledger window.
            </p>
          ) : (
            <div className="divide-y divide-slate-800/50 max-h-64 overflow-y-auto font-mono">
              {holderAnalysis.holders.slice(0, 15).map((entry) => {
                const tagBadge =
                  entry.tag === 'pool'
                    ? { text: 'AMM Pool', cls: 'bg-emerald-500/20 text-emerald-300' }
                    : entry.tag === 'creator'
                      ? { text: 'Creator', cls: 'bg-amber-500/20 text-amber-300' }
                      : entry.tag === 'burn'
                        ? { text: 'Burned', cls: 'bg-slate-700/40 text-slate-300' }
                        : { text: 'Wallet', cls: 'bg-sky-500/20 text-sky-300' }
                const url = entry.address.startsWith('C')
                  ? explorerContractUrl(entry.address)
                  : explorerAccountUrl(entry.address)
                return (
                  <div
                    key={entry.address}
                    className="flex items-center justify-between gap-2 py-2 text-[11px]"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${tagBadge.cls}`}>
                        {tagBadge.text}
                      </span>
                      <a
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                        className="truncate text-sky-400 hover:underline"
                      >
                        {shortAddress(entry.address)} ↗
                      </a>
                    </div>
                    <div className="shrink-0 text-right">
                      <span className="text-white font-semibold">
                        {formatGroupedAmount(entry.balance, tokenDecimals)}
                      </span>{' '}
                      <span className="text-slate-400">
                        ({entry.sharePercent.toFixed(2)}%)
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <p className="text-[10px] text-slate-500">
          Live estimate built directly from Soroswap pool reserves, creator balance, and recent RPC SEP-41 transfer events without a centralized indexer.
        </p>
      </div>
    )
  }

  if (activeTab === 'audit') {
    return (
      <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-4 shadow-sm space-y-4 text-xs">
        <div className="grid gap-2.5 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-800/80 bg-slate-950/50 p-3">
            <p className="text-slate-400">Launchpad Registry</p>
            <p className="mt-1 font-semibold text-white">
              {verifiedLaunchpad
                ? '✓ AstroGate Fair Launch (On-Chain)'
                : 'Soroswap External Discovery'}
            </p>
            {creator ? (
              <a
                href={explorerAccountUrl(creator)}
                target="_blank"
                rel="noreferrer"
                className="mt-1 inline-block font-mono text-[11px] text-sky-400 hover:underline"
              >
                Creator {shortAddress(creator)} ↗
              </a>
            ) : null}
          </div>

          <div className="rounded-xl border border-slate-800/80 bg-slate-950/50 p-3">
            <p className="text-slate-400">Mint Ownership</p>
            <p className="mt-1 font-semibold text-white">
              {!ownerSupported
                ? 'Unknown (no get_owner)'
                : !owner || owner === STELLAR_BURN_ADDRESS
                  ? '✓ Renounced Forever (0 supply inflation)'
                  : `⚠️ Active: ${shortAddress(owner)}`}
            </p>
          </div>

          <div className="rounded-xl border border-slate-800/80 bg-slate-950/50 p-3">
            <p className="text-slate-400">Soroswap LP Lock</p>
            <p className="mt-1 font-semibold text-white">
              {lpBurnPending
                ? 'Verifying LP lock…'
                : lpBurnData?.lpProtection === 'locked-7y'
                  ? '✓ 100% Initial LP Locked 7 Years (Launchpad)'
                  : lpBurnData?.fullyBurned
                    ? '✓ 100% Withdrawable LP Burned'
                    : lpBurnData
                      ? `${lpBurnData.burnedPercent.toFixed(1)}% LP protected`
                      : 'No AMM pair'}
            </p>
            {lpBurnData ? (
              <div className="mt-1.5 space-y-1">
                <progress
                  max={100}
                  value={Math.min(100, Math.max(0, lpBurnData.burnedPercent))}
                  aria-label={`LP protection ${lpBurnData.burnedPercent.toFixed(1)}%`}
                  className={`astro-progress astro-progress--sm ${
                    lpBurnData.fullyBurned ? 'astro-progress--emerald' : 'astro-progress--gold'
                  }`}
                />
                <p className="font-mono text-[10px] text-slate-400">
                  {formatAmount(lpBurnData.burnedLp, XLM_DECIMALS)} /{' '}
                  {formatAmount(lpBurnData.totalSupply, XLM_DECIMALS)} LP @{' '}
                  {lpBurnData.lpProtection === 'locked-7y' ? (
                    <a
                      href={explorerContractUrl(LAUNCHPAD_CONTRACT_ID)}
                      target="_blank"
                      rel="noreferrer"
                      className="text-sky-400 hover:underline"
                    >
                      {shortAddress(LAUNCHPAD_CONTRACT_ID)} ↗
                    </a>
                  ) : (
                    <a
                      href={explorerAccountUrl(STELLAR_BURN_ADDRESS)}
                      target="_blank"
                      rel="noreferrer"
                      className="text-sky-400 hover:underline"
                    >
                      {shortAddress(STELLAR_BURN_ADDRESS)} ↗
                    </a>
                  )}
                </p>
                <p className="font-mono text-[10px] text-slate-500">
                  + {SOROSWAP_MINIMUM_LIQUIDITY.toString()} stroops locked permanently in Pair
                </p>
              </div>
            ) : null}
          </div>

          <div className="rounded-xl border border-slate-800/80 bg-slate-950/50 p-3">
            <p className="text-slate-400">Live Supply &amp; Contracts</p>
            <p className="mt-1 font-mono font-semibold text-white">
              {formatGroupedAmount(totalSupply, tokenDecimals)} ${tokenSymbol}
            </p>
            {burnedSupplyBase > 0n ? (
              <p className="mt-0.5 font-mono text-[10px] text-amber-300">
                🔥 {formatGroupedAmount(burnedSupplyBase, tokenDecimals)} burned permanently
              </p>
            ) : null}
            {pairId ? (
              <a
                href={explorerContractUrl(pairId)}
                target="_blank"
                rel="noreferrer"
                className="mt-1 inline-block font-mono text-[11px] text-sky-400 hover:underline"
              >
                Pair {shortAddress(pairId)} ↗
              </a>
            ) : null}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800/80 bg-slate-950/50 p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold text-slate-200">
              📊 Token &amp; XLM Custody Breakdown
            </p>
            {initialSupply ? (
              <span className="font-mono text-[11px] text-slate-400">
                Initial Cap: {formatGroupedAmount(initialSupply, tokenDecimals)}
              </span>
            ) : null}
          </div>

          <div className="space-y-1.5 font-mono text-[11px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-slate-400">
                {isBondingCurve
                  ? 'Launchpad Curve + DEX/Burn Custody'
                  : 'Soroswap AMM Pool (Tradable)'}
              </span>
              <span className="text-emerald-300 font-semibold">
                {formatGroupedAmount(
                  isBondingCurve ? launchpadCustodyBase : reserveToken,
                  tokenDecimals,
                )}{' '}
                ${tokenSymbol} ({poolSupplyPct.toFixed(2)}%) +{' '}
                {formatGroupedAmount(liquidity, XLM_DECIMALS)} XLM
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-slate-400">Holder Wallets (Creator + Buyers)</span>
              <span className="text-sky-300 font-semibold">
                {formatGroupedAmount(circulatingWalletsBase, tokenDecimals)} ${tokenSymbol} (
                {walletsSupplyPct.toFixed(2)}%)
              </span>
            </div>
            {xlmLpAmount !== undefined && tokenLpAmount !== undefined ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-slate-400">Genesis Pool Seed</span>
                <span className="text-slate-300">
                  {formatGroupedAmount(tokenLpAmount, tokenDecimals)} ${tokenSymbol} +{' '}
                  {formatAmount(xlmLpAmount, XLM_DECIMALS)} XLM
                </span>
              </div>
            ) : null}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-slate-400">Swap Fee Flow</span>
              <span className="text-slate-300">
                {isBondingCurve
                  ? '0.30% / 0.50% / 0.25% Buy · 1.20%–1.80% Sell · 40K Jackpot Ladder'
                  : `${SOROSWAP_SWAP_FEE_PERCENT.toFixed(2)}% LP → Pool · 0% Protocol Fee · 0% Transfer Tax`}
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-slate-400">Developer Treasury</span>
              <a
                href={explorerAccountUrl(DEVELOPER_TREASURY_ADDRESS)}
                target="_blank"
                rel="noreferrer"
                className="font-mono text-sky-400 hover:text-sky-300"
              >
                {shortAddress(DEVELOPER_TREASURY_ADDRESS)} ↗
              </a>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
          <span className="text-[11px] text-slate-400">
            Keep Soroban token &amp; registry state alive for 90 days.
          </span>
          <button
            type="button"
            disabled={extendingTtl}
            onClick={onExtendTtl}
            className="min-h-[44px] rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-slate-200 hover:border-sky-500 hover:text-sky-300 disabled:opacity-50"
          >
            {extendingTtl ? 'Extending TTL…' : '⏳ Refresh 90-Day TTL'}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-4 shadow-sm space-y-2">
      <div className="flex items-center justify-between pb-2 border-b border-slate-800/80 text-[11px] font-mono text-slate-400">
        <span>Action · Amount</span>
        <span>Trader · Ledger · Tx</span>
      </div>
      {trades.length === 0 ? (
        <p className="text-xs text-slate-500 text-center py-6">
          No on-chain swaps recorded yet. Trade to initiate the curve!
        </p>
      ) : (
        <div className="divide-y divide-slate-800/50 max-h-72 overflow-y-auto">
          {trades.map((ev) => {
            const isBuy = classifyTokenEvent(ev, tradePairScope) === 'buy'
            const isWhale = ev.amount >= whaleThreshold
            return (
              <div
                key={ev.id}
                className="py-2 flex items-center justify-between gap-2 text-xs font-mono"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                      isBuy
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-rose-500/20 text-rose-300'
                    }`}
                  >
                    {isBuy ? '🟢 BUY' : '🔴 SELL'}
                  </span>
                  <span className="text-white font-bold">
                    {formatAmount(ev.amount, tokenDecimals)} ${tokenSymbol}
                  </span>
                  {isWhale ? (
                    <span
                      className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300"
                      title="Trade ≥ 1% of fair-launch supply"
                    >
                      🐋 Whale
                    </span>
                  ) : null}
                </div>
                <div className="flex items-center gap-2 text-slate-400 text-[11px] shrink-0">
                  <span>by {shortAddress((isBuy ? ev.to : ev.from) ?? '')}</span>
                  <span className="text-slate-500">#{ev.ledger}</span>
                  {ev.txHash ? (
                    <a
                      href={explorerTxUrl(ev.txHash)}
                      target="_blank"
                      rel="noreferrer"
                      className="text-sky-400 hover:text-sky-300 underline"
                    >
                      tx ↗
                    </a>
                  ) : null}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
