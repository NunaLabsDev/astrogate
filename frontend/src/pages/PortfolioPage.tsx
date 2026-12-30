import { useMemo } from 'react'
import { Link } from 'react-router'
import { useQueries, useQuery } from '@tanstack/react-query'
import { useTokenList } from '../hooks/useTokenList'
import { useTokenMetadata } from '../hooks/useTokenMetadata'
import { useXlmBalance } from '../hooks/useXlmBalance'
import { useWallet } from '../store/wallet'
import { NETWORK_NAME, SOROBITS_CONTRACT_ID } from '../lib/network'
import { useCreatedTokens } from '../store/creations'
import { fetchTokenBalance } from '../lib/token'
import { errorMessage, formatAmount, shortAddress } from '../lib/format'
import type { PoolState } from '../lib/soroswap'
import { DEFAULT_XLM_USD_PRICE, xlmToStroops } from '../lib/xlm'
import { toast } from '../lib/toast'
import { useXlmUsdPrice } from '../hooks/useXlmUsdPrice'
import { TokenArt } from '../components/TokenArt'
import { ActivityFeed } from '../components/ActivityFeed'
import { useActivity } from '../store/activity'
import { explorerContractUrl } from '../lib/explorer'
import {
  fetchSorobitsByOwner,
  fetchSorobitsSummary,
  formatCollectorTrait,
  getRealmForItem,
} from '../lib/sorobits'
import {
  readTelegramUser,
  shareToTelegram,
  telegramMiniAppUrl,
} from '../lib/telegram'
import {
  ASTROGATE_QUEST_BADGES,
  computePilotPerks,
  computeQuestSummary,
} from '../../worker/quests'

type PortfolioToken = {
  id: string
  symbol: string
  name: string
  decimals: number
  created: boolean
  pool: PoolState | null
  ledger: number
}

const MAX_PORTFOLIO_TOKENS = 20

export function PortfolioPage() {
  const {
    publicKey,
    openWalletModal,
    startDemo,
    demoPending,
    pending,
  } = useWallet()
  const createdTokens = useCreatedTokens((state) => state.tokens)
  const activityEntries = useActivity((state) => state.entries)
  const tokenList = useTokenList()
  const xlmBalance = useXlmBalance(publicKey)
  const { data: xlmUsd = DEFAULT_XLM_USD_PRICE } = useXlmUsdPrice()
  const tgUser = readTelegramUser()

  const sorobitsSummary = useQuery({
    queryKey: ['sorobits-summary', SOROBITS_CONTRACT_ID],
    queryFn: fetchSorobitsSummary,
    staleTime: 60_000,
    retry: 1,
  })

  const ownedSorobits = useQuery({
    queryKey: ['sorobits-owner', SOROBITS_CONTRACT_ID, publicKey],
    queryFn: () => fetchSorobitsByOwner(publicKey as string),
    enabled: Boolean(publicKey),
    staleTime: 30_000,
    retry: 1,
  })

  const tokens = useMemo<PortfolioToken[]>(() => {
    const map = new Map<string, PortfolioToken>()

    for (const token of createdTokens) {
      if (token.creator && publicKey && token.creator !== publicKey) {
        continue
      }
      map.set(token.id, {
        id: token.id,
        symbol: token.symbol ?? shortAddress(token.id),
        name: token.name ?? 'Token created by you',
        decimals: token.decimals,
        created: true,
        pool: null,
        ledger: 0,
      })
    }

    for (const token of tokenList.data ?? []) {
      const existing = map.get(token.id)
      const isOnChainCreator = Boolean(publicKey && token.creator === publicKey)
      map.set(token.id, {
        id: token.id,
        symbol: token.symbol,
        name: token.name,
        decimals: token.decimals,
        created: Boolean(existing?.created || isOnChainCreator),
        pool: token.pool,
        ledger: token.ledger,
      })
    }

    return [...map.values()].sort((a, b) => {
      if (a.created !== b.created) return a.created ? -1 : 1
      return b.ledger - a.ledger
    })
  }, [createdTokens, tokenList.data, publicKey])

  const queriedTokens = useMemo(() => tokens.slice(0, MAX_PORTFOLIO_TOKENS), [tokens])

  const balances = useQueries({
    queries: queriedTokens.map((token) => ({
      queryKey: ['token-balance', token.id, publicKey],
      queryFn: () => fetchTokenBalance(token.id, publicKey as string),
      enabled: Boolean(publicKey),
      staleTime: 30_000,
      retry: 1,
    })),
  })

  const rows = queriedTokens.map((token, index) => ({
    token,
    balance: balances[index],
  }))
  const createdRows = rows.filter((row) => row.token.created)
  const holdingRows = rows.filter(
    (row) => !row.token.created && (row.balance.data ?? 0n) > 0n,
  )
  const balancesPending =
    Boolean(publicKey) && rows.some((row) => row.balance.isPending)

  const totalXlm = rows.reduce((sum, { token, balance }) => {
    if (!balance.data || !token.pool || token.pool.reserveToken === 0n) {
      return sum
    }
    return sum + (balance.data * token.pool.reserveXlm) / token.pool.reserveToken
  }, 0n)

  const walletXlmStroops =
    xlmBalance.data !== undefined ? xlmToStroops(xlmBalance.data) : 0n
  const walletXlmUsd = (Number(walletXlmStroops) / 1e7) * xlmUsd
  const totalUsd = (Number(totalXlm) / 1e7) * xlmUsd
  const netWorthStroops = walletXlmStroops + totalXlm
  const netWorthUsd = walletXlmUsd + totalUsd

  const heldTokenCount = rows.filter((row) => (row.balance.data ?? 0n) > 0n).length

  const accountEntries = publicKey
    ? activityEntries.filter(
        (entry) =>
          entry.status === 'success' &&
          (!entry.account || entry.account === publicKey),
      )
    : []
  const shoutEntries = accountEntries.filter(
    (entry) =>
      entry.kind === 'burn' &&
      Boolean(entry.detail?.toLowerCase().includes('burn-to-chat')),
  )
  const shoutCount = shoutEntries.length
  const kingBurnCount = shoutEntries.filter(
    (entry) => Number((entry.amount ?? '0').replace(/,/g, '')) >= 5000,
  ).length
  const swapCount = accountEntries.filter((entry) => entry.kind === 'swap').length
  const graduatedIds = new Set(
    (tokenList.data ?? [])
      .filter((t) =>
        t.curve
          ? t.curve.graduated
          : Boolean(t.pool?.exists && t.pool.reserveXlm > 0n),
      )
      .map((t) => t.id),
  )
  const createdTokensList = tokens.filter((t) => t.created)
  const graduatedCount = new Set([
    ...createdTokensList.filter((t) => graduatedIds.has(t.id)).map((t) => t.id),
    ...accountEntries
      .filter((entry) => entry.kind === 'swap' && graduatedIds.has(entry.tokenId))
      .map((entry) => entry.tokenId),
  ]).size

  const questProgress = computeQuestSummary({
    accountId: publicKey ?? '',
    funded: Boolean(publicKey && walletXlmStroops > 0n),
    launchedCount: createdTokensList.length,
    shoutCount,
    graduatedCount,
    swapCount,
    assetCount: heldTokenCount,
    kingBurnCount,
  })
  const pilotPerks = computePilotPerks(questProgress)

  return (
    <>
      <div>
        <h1 className="text-2xl font-bold text-[#F8FAFF] sm:text-3xl">Your Portfolio</h1>
        <p className="mt-1 max-w-2xl text-[#A58BE0]/85">
          On-chain launches created by your wallet and holdings from discovered pools.
          Everything is queried directly from Stellar Soroban without a backend.
        </p>
      </div>

      {!publicKey ? (
        <section className="rounded-2xl border border-[#F5C928]/35 bg-[#F5C928]/10 p-4 text-sm text-[#F8FAFF] sm:p-6">
          {NETWORK_NAME === 'mainnet'
            ? 'Connect your Stellar wallet to inspect your launches and balances.'
            : 'Connect your wallet or start a 1-click Testnet demo wallet to inspect your launches and balances.'}
          <div className="mt-3 flex flex-wrap gap-2">
            {NETWORK_NAME !== 'mainnet' ? (
              <button
                type="button"
                disabled={demoPending || pending}
                onClick={() => void startDemo().catch((err) => toast.error('Failed to start demo', { message: errorMessage(err) }))}
                className="inline-flex min-h-[44px] items-center rounded-xl bg-[#F5C928] px-4 py-2 text-sm font-extrabold text-[#101D47] hover:brightness-105 disabled:opacity-60"
              >
                {demoPending ? 'Funding Demo…' : 'Testnet Demo (10k XLM)'}
              </button>
            ) : null}
            <button
              type="button"
              disabled={pending}
              onClick={() => openWalletModal('connect')}
              className="astro-cta-primary px-4 py-2 text-sm"
            >
              {pending ? 'Connecting…' : '⚡ Connect / Create Wallet'}
            </button>
            <Link
              to="/"
              className="inline-flex min-h-[44px] items-center rounded-xl border border-[#A58BE0]/30 bg-[#172C69]/55 px-4 py-2 text-sm font-semibold text-[#F8FAFF] hover:border-[#A58BE0]/55 hover:bg-[#172C69]/80"
            >
              Explore Market
            </Link>
          </div>
        </section>
      ) : (
        <>
          <section className="grid gap-3 sm:grid-cols-3">
          <div className="metric-tile rounded-2xl p-4">
            <p className="text-xs uppercase tracking-wide text-[#A58BE0]/75">
              Wallet XLM Balance
            </p>
            <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#F8FAFF]">
              {xlmBalance.isPending
                ? '…'
                : `${formatAmount(walletXlmStroops, 7)} XLM`}
            </p>
            <p className="mt-1 text-xs tabular-nums text-[#A58BE0]/80">
              {xlmBalance.isPending
                ? 'Reading Horizon…'
                : `≈ $${walletXlmUsd.toLocaleString('en-US', { maximumFractionDigits: 2 })} USD (native liquid XLM)`}
            </p>
          </div>

          <div className="metric-tile rounded-2xl p-4">
            <p className="text-xs uppercase tracking-wide text-[#A58BE0]/75">
              Token Holdings Value
            </p>
            <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-emerald-300">
              {balancesPending
                ? '…'
                : `${formatAmount(totalXlm, 7)} XLM`}
            </p>
            <p className="mt-1 text-xs tabular-nums text-[#A58BE0]/80">
              {balancesPending
                ? 'Reading Soroswap pools…'
                : `≈ $${totalUsd.toLocaleString('en-US', { maximumFractionDigits: 2 })} USD spot pool value`}
            </p>
          </div>

          <div className="metric-tile rounded-2xl p-4">
            <p className="text-xs uppercase tracking-wide text-[#A58BE0]/75">
              Total Net Worth · Launches
            </p>
            <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#F5C928]">
              {xlmBalance.isPending || balancesPending
                ? '…'
                : `$${netWorthUsd.toLocaleString('en-US', { maximumFractionDigits: 2 })}`}
            </p>
            <p className="mt-1 text-xs tabular-nums text-[#A58BE0]/80">
              {`${formatAmount(netWorthStroops, 7)} XLM total · `}
              <Link
                to="/create"
                className="text-emerald-400 underline underline-offset-2 hover:text-emerald-300"
              >
                {createdRows.length} {createdRows.length === 1 ? 'launch' : 'launches'} →
              </Link>
            </p>
          </div>
        </section>
        </>
      )}

      <section className="liquid-glass-card rounded-3xl p-5 sm:p-8 space-y-4">
        <h2 className="text-lg font-semibold text-[#F8FAFF]">Your Launches</h2>
        {createdRows.length === 0 ? (
          <p className="mt-2 text-sm text-[#A58BE0]/85">
            You have not launched any tokens in this browser yet.{' '}
            <Link
              to="/create"
              className="text-[#F5C928] underline underline-offset-2 hover:brightness-110"
            >
              Launch your first token
            </Link>
            .
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-[#A58BE0]/15">
            {createdRows.map(({ token, balance }) => (
              <HoldingRow
                key={token.id}
                token={token}
                balance={balance.data}
                pending={balance.isPending}
                isError={balance.isError}
                hasAccount={Boolean(publicKey)}
              />
            ))}
          </ul>
        )}
      </section>

      <section className="liquid-glass-card rounded-3xl p-5 sm:p-8 space-y-4">
        <h2 className="text-lg font-semibold text-[#F8FAFF]">Market Holdings</h2>
        {!publicKey ? (
          <p className="mt-2 text-sm text-[#A58BE0]/80">
            Connect your wallet to inspect your on-chain token balances.
          </p>
        ) : tokenList.isPending || balancesPending ? (
          <ul aria-hidden="true" className="mt-3 divide-y divide-[#A58BE0]/15">
            {Array.from({ length: 3 }).map((_, i) => (
              <li key={i} className="flex min-h-[64px] items-center gap-3 py-3 animate-pulse">
                <div className="h-10 w-10 shrink-0 rounded-lg bg-[#172C69]/80" />
                <div className="flex-1 space-y-2">
                  <div className="h-4 w-24 rounded bg-[#172C69]/80" />
                  <div className="h-3 w-40 rounded bg-[#172C69]/55" />
                </div>
                <div className="h-4 w-16 rounded bg-[#172C69]/80" />
              </li>
            ))}
          </ul>
        ) : tokenList.isError ? (
          <p className="mt-2 text-sm text-rose-300">
            Unable to read market: {tokenList.error.message}
          </p>
        ) : holdingRows.length === 0 ? (
          <p className="mt-2 text-sm text-[#A58BE0]/85">
            You don't hold any tokens from discovered pairs yet. Receive a transfer or trade on market.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-[#A58BE0]/15">
            {holdingRows.map(({ token, balance }) => (
              <HoldingRow
                key={token.id}
                token={token}
                balance={balance.data}
                pending={balance.isPending}
                isError={balance.isError}
                hasAccount={Boolean(publicKey)}
              />
            ))}
          </ul>
        )}
      </section>

      <section className="liquid-glass-card rounded-2xl p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-[#F8FAFF]">
              🧬 Sorobits (<code className="font-mono text-[#A58BE0]">SBIT</code>) · Pilot &amp; Quest NFTs
            </h2>
            <p className="text-xs text-[#A58BE0]/80">
              {tgUser.username || tgUser.firstName ? (
                <span className="text-[#F5C928] font-medium">
                  {tgUser.username ? `@${tgUser.username}` : tgUser.firstName}
                </span>
              ) : (
                'Stellar Pilot'
              )}{' '}
              · {pilotPerks.chatTitle} ·{' '}
              <span className="font-mono tabular-nums text-emerald-300">
                {questProgress.unlockedCount}/{ASTROGATE_QUEST_BADGES.length} Season-1 Quests
              </span>{' '}
              · Built by NunaLabs
            </p>
          </div>
          {publicKey ? (
            <button
              type="button"
              onClick={() =>
                shareToTelegram(
                  `🧬 ${tgUser.username ? `@${tgUser.username}` : 'Pilot'} unlocked ${questProgress.unlockedCount}/${ASTROGATE_QUEST_BADGES.length} Sorobits Season-1 Quests (${pilotPerks.chatTitle}) · Built by NunaLabs`,
                  telegramMiniAppUrl('portfolio'),
                )
              }
              className="min-h-[44px] rounded-xl border border-[#A58BE0]/35 bg-[#8050C8]/25 px-3.5 py-2 text-xs font-semibold text-[#F8FAFF] hover:bg-[#8050C8]/40 transition"
            >
              📤 Share Sorobits
            </button>
          ) : null}
        </div>

        <div className="mt-3 rounded-xl border border-[#A58BE0]/25 bg-[#0B1433]/80 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <span className="astro-pill-cosmic px-2 py-0.5 font-mono text-[10px]">
                SEP-50 · 100% ON-CHAIN SVG
              </span>
              <span className="text-[#F8FAFF]/90">
                Minted:{' '}
                <span className="font-mono font-semibold tabular-nums text-[#F8FAFF]">
                  {sorobitsSummary.data?.totalSupply ?? '…'}
                </span>
                {' · '}Season 1:{' '}
                <span className="text-emerald-300 font-semibold">
                  {sorobitsSummary.data?.season1Sealed ?? true ? 'Sealed' : 'Open'}
                </span>
              </span>
            </div>
            <div className="flex items-center gap-3">
              <Link
                to="/sorobits"
                className="inline-flex min-h-[44px] items-center font-semibold text-[#F5C928] hover:underline"
              >
                Explore Sorobits Hub →
              </Link>
              <a
                href={explorerContractUrl(SOROBITS_CONTRACT_ID)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-[44px] items-center font-mono text-[11px] text-[#A58BE0] hover:text-[#F8FAFF] hover:underline"
              >
                {shortAddress(SOROBITS_CONTRACT_ID)} ↗
              </a>
            </div>
          </div>

          {(() => {
            const onChainList = ownedSorobits.data ?? []
            if (onChainList.length === 0) {
              return (
                <p className="mt-3 text-xs text-[#A58BE0]/80">
                  {publicKey
                    ? 'You do not hold any minted Sorobits in this wallet yet. Claim your free AGQ01 Pilot in the Sorobits Hub.'
                    : 'Connect your wallet to inspect the Sorobits held by your address.'}
                </p>
              )
            }
            return (
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {onChainList.map((item) => {
                  const realm = getRealmForItem(item)
                  const suitAttr = item.attributes.find((a) => a.trait_type === 'Suit')
                  return (
                    <Link
                      key={item.tokenId}
                      to={`/sorobits?token=${item.tokenId}`}
                      className="flex items-center gap-3 rounded-xl border border-[#A58BE0]/20 bg-[#172C69]/55 p-2.5 hover:border-[#A58BE0]/55 transition"
                    >
                      <img
                        src={item.animatedDataUrl}
                        alt={item.name}
                        className="pixel-art h-16 w-16 shrink-0 rounded-lg border border-[#A58BE0]/25 bg-[#0B1433]"
                      />
                      <div className="min-w-0 flex-1 text-xs">
                        <p className="truncate font-semibold text-[#F8FAFF]">
                          {item.name}
                        </p>
                        <p className="font-mono text-[10px] tabular-nums text-[#A58BE0]/80">
                          {item.soulbound ? 'Starter' : `Gen ${item.generation}`} · Tier{' '}
                          {item.rankTier} · {item.xpScore} XP
                        </p>
                        <p className="mt-0.5 truncate text-[11px] text-[#F5C928]">
                          {realm.name}
                          {suitAttr
                            ? ` · ${formatCollectorTrait('Suit', suitAttr.value)}`
                            : ''}
                        </p>
                      </div>
                      <span className="shrink-0 text-[11px] font-semibold text-[#A58BE0]">
                        View →
                      </span>
                    </Link>
                  )
                })}
              </div>
            )
          })()}
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl border border-[#A58BE0]/20 bg-[#0B1433]/80 p-2.5 text-center text-xs">
          <div>
            <p className="text-[10px] uppercase tracking-wider text-[#A58BE0]/70">Sprint Boost</p>
            <p className="font-mono font-bold tabular-nums text-[#F5C928]">{pilotPerks.sprintMultiplier}</p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-wider text-[#A58BE0]/70">Feed Priority</p>
            <p className="font-mono font-bold text-[#A58BE0]">
              {pilotPerks.feedPriority ? 'Active' : 'Launch Token'}
            </p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-wider text-[#A58BE0]/70">VIP Alpha</p>
            <p className="font-mono font-bold text-emerald-300">
              {pilotPerks.vipAlphaAccess ? 'Eligible' : 'Graduate Pool'}
            </p>
          </div>
        </div>
      </section>

      <ActivityFeed />
    </>
  )
}

function HoldingRow({
  token,
  balance,
  pending,
  isError,
  hasAccount,
}: {
  token: PortfolioToken
  balance: bigint | undefined
  pending: boolean
  isError?: boolean
  hasAccount: boolean
}) {
  const meta = useTokenMetadata(token.id)
  // Valor de la tenencia en stroops: balance * reserveXlm / reserveToken.
  // No depende del precio unitario, que en un fair launch es < 1 stroop.
  const value =
    balance && token.pool && token.pool.reserveToken > 0n
      ? (balance * token.pool.reserveXlm) / token.pool.reserveToken
      : 0n
  const hasLiquidity = Boolean(
    token.pool?.exists && token.pool.reserveToken > 0n && token.pool.reserveXlm > 0n,
  )

  return (
    <li>
      <Link
        to={`/token/${token.id}`}
        className="flex min-h-[64px] items-center gap-3 py-3 hover:bg-[#172C69]/35 transition rounded-lg px-1"
      >
        <TokenArt
          id={token.id}
          symbol={token.symbol}
          logoUrl={meta.data?.logoUrl}
          className="h-10 w-10 shrink-0 rounded-lg"
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-[#F8FAFF]">
            {token.symbol}
            {token.created ? (
              <span className="ml-2 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-emerald-300">
                created
              </span>
            ) : null}
          </p>
          <p className="truncate text-xs text-[#A58BE0]/75">
            {token.name} · {shortAddress(token.id)}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="font-mono text-sm tabular-nums text-[#F8FAFF]">
            {!hasAccount
              ? '—'
              : pending
                ? '…'
                : isError
                  ? <span className="text-rose-400 text-xs">Error</span>
                  : `${formatAmount(balance ?? 0n, token.decimals)} ${token.symbol}`}
          </p>
          {hasAccount && !pending && !isError && token.pool ? (
            <p className="text-xs tabular-nums text-[#A58BE0]/75">
              {!hasLiquidity
                ? 'no liquidity'
                : value > 0n
                  ? `≈ ${formatAmount(value, 7)} XLM`
                  : (balance ?? 0n) > 0n
                    ? '< 0.0000001 XLM'
                    : null}
            </p>
          ) : null}
        </div>
      </Link>
    </li>
  )
}
