import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useSoroswapPool } from '../hooks/useSoroswapPool'
import { useCurveState } from '../hooks/useCurveState'
import { useTokenBalance } from '../hooks/useTokenBalance'
import { useXlmBalance } from '../hooks/useXlmBalance'
import { useXlmUsdPrice } from '../hooks/useXlmUsdPrice'
import {
  errorMessage,
  formatAmount,
  parseAmount,
} from '../lib/format'
import {
  formatUsdPrice,
  localQuoteTokenForXlm,
  localQuoteXlmForToken,
  priceImpactPercent,
  SLIPPAGE_OPTIONS,
  SLIPPAGE_PERCENT,
  swapTokenForXlm,
  swapXlmForToken,
  tokenPriceInXlmNumber,
  withSlippage,
} from '../lib/soroswap'
import {
  CROWN_JACKPOT_TOKENS,
  CURVE_REAL_XLM_GOAL_STROOPS,
  curveMaxBuyXlmStroops,
  curveNextCheckpointStroops,
  curveStageInfo,
  curveVirtualReserves,
  GRADUATION_JACKPOT_TOKENS,
  GRADUATION_TARGET_XLM,
  graduationProgressForListing,
  JACKPOT_MIN_BUY_XLM_STROOPS,
  localCurveQuoteBuy,
  localCurveQuoteSell,
  MIN_BUY_XLM_STROOPS,
  SOROSWAP_SWAP_FEE_PERCENT,
  SPARK_JACKPOT_TOKENS,
  STAGE_1_XLM_STROOPS,
  STAGE_2_XLM_STROOPS,
  whaleThresholdBase,
} from '../lib/tokenomics'
import { buildAstroWalletBridgeUrl } from '../lib/ecosystem'
import { notifySwapAlert } from '../lib/alerts'
import { AMOUNT_PERCENTS, FORM_INPUT_CLASS, UNSUPPORTED_SIGNER_MESSAGE } from '../lib/constants'
import { explorerTxUrl } from '../lib/explorer'
import { NETWORK_NAME } from '../lib/network'
import { DEFAULT_XLM_USD_PRICE, validateXlmReserve, XLM_DECIMALS, xlmToStroops } from '../lib/xlm'
import { buyCurveToken, sellCurveToken, type LaunchpadToken } from '../lib/token'
import { useWallet } from '../store/wallet'
import { recordActivity } from '../store/activity'
import { toast } from '../lib/toast'
import { notifyTelegramPulse, openTelegramDeepLink, triggerTelegramHaptic } from '../lib/telegram'
import { TxProgress } from './TxProgress'
import type { CurveRewardCelebration } from './RewardCelebrationModal'

const inputClass = FORM_INPUT_CLASS

type Direction = 'sell' | 'buy'

type SwapDone = {
  direction: Direction
  in: bigint
  out: bigint
  hash?: string
  celebration?: CurveRewardCelebration
}

const QUICK_XLM_AMOUNTS = ['5', '10', '25', '100'] as const

function impactClass(impact: number): string {
  if (impact >= 20) return 'text-rose-300'
  if (impact >= 10) return 'text-[#F5C928]'
  return 'text-[#C8CBE8]'
}

/**
 * Buy or Sell a token against XLM using the Soroswap pair.
 */
export function SwapCard({
  token,
  onSwapped,
  onOpenLiquidityTools,
}: {
  token: LaunchpadToken
  onSwapped?: (graduated?: boolean, celebration?: CurveRewardCelebration) => void
  onOpenLiquidityTools?: () => void
}) {
  const {
    publicKey,
    requireSignerOrPrompt,
    openWalletModal,
    startDemo,
    demoPending,
    pending,
  } = useWallet()
  const queryClient = useQueryClient()
  const [direction, setDirection] = useState<Direction>('buy')
  const [amount, setAmount] = useState('10')
  const [slippage, setSlippage] = useState<number>(SLIPPAGE_PERCENT)
  const [slippageInput, setSlippageInput] = useState(String(SLIPPAGE_PERCENT))
  const [showSlippage, setShowSlippage] = useState(false)
  const [confirmHighRisk, setConfirmHighRisk] = useState(false)
  const [cappedNotice, setCappedNotice] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [swapped, setSwapped] = useState<SwapDone | null>(null)

  const isBuy = direction === 'buy'
  const tokenSymbol = token.symbol ?? 'TOKEN'
  const inputDecimals = isBuy ? XLM_DECIMALS : token.decimals
  const outputDecimals = isBuy ? token.decimals : XLM_DECIMALS
  const inputSymbol = isBuy ? 'XLM' : tokenSymbol
  const outputSymbol = isBuy ? tokenSymbol : 'XLM'

  const pool = useSoroswapPool(token.id)
  const curve = useCurveState(token.id)
  const tokenBalance = useTokenBalance(publicKey, token.id)
  const xlmBalance = useXlmBalance(publicKey)
  const { data: xlmUsd = DEFAULT_XLM_USD_PRICE } = useXlmUsdPrice()

  const isBondingCurve = Boolean(curve.data && !curve.data.graduated)
  const stageInfo =
    isBondingCurve && curve.data
      ? curveStageInfo(curve.data.curve_xlm_net, curve.data.burn_milestone_stage)
      : null
  const nextCheckpoint =
    isBondingCurve && isBuy && curve.data
      ? curveNextCheckpointStroops(
          curve.data.curve_xlm_net,
          curve.data.burn_milestone_stage,
        )
      : null
  const maxBuyStroops =
    isBondingCurve && isBuy && curve.data
      ? curveMaxBuyXlmStroops(curve.data.curve_xlm_net)
      : null
  const curveReserves =
    isBondingCurve && curve.data
      ? curveVirtualReserves(curve.data.curve_xlm_net, curve.data.tokens_sold)
      : null
  const effectivePool =
    isBondingCurve && curveReserves
      ? {
          exists: true,
          pairId: '',
          reserveToken: curveReserves.virtualTokens,
          reserveXlm: curveReserves.virtualXlm,
        }
      : pool.data

  const xlmBase =
    xlmBalance.data !== undefined
      ? xlmToStroops(xlmBalance.data)
      : undefined
  const inputBalanceBase = isBuy ? xlmBase : tokenBalance.data
  const sellMaxBalance = tokenBalance.data

  const amountIn = parseAmount(amount, inputDecimals)

  function updateBuyOrSellAmount(raw: string) {
    setConfirmHighRisk(false)
    if (isBondingCurve && isBuy && maxBuyStroops !== null && maxBuyStroops > 0n) {
      const parsed = parseAmount(raw, XLM_DECIMALS)
      if (parsed > maxBuyStroops) {
        setAmount(formatAmount(maxBuyStroops, XLM_DECIMALS))
        setCappedNotice(true)
        return
      }
    }
    setCappedNotice(false)
    setAmount(raw)
  }

  const curveBuyQuote =
    isBondingCurve && isBuy && curve.data && amountIn > 0n
      ? localCurveQuoteBuy(
          curve.data.curve_xlm_net,
          curve.data.tokens_sold,
          amountIn,
        )
      : null
  const curveSellQuote =
    isBondingCurve && !isBuy && curve.data && amountIn > 0n
      ? localCurveQuoteSell(
          curve.data.curve_xlm_net,
          curve.data.tokens_sold,
          amountIn,
        )
      : null

  // Instant deterministic 0ms quote (Virtual Curve pre-grad or Soroswap DEX post-grad).
  const quoted = isBondingCurve
    ? isBuy
      ? curveBuyQuote?.tokens_out
      : curveSellQuote?.net_xlm_out
    : amountIn > 0n && pool.data?.exists
      ? isBuy
        ? localQuoteXlmForToken(amountIn, pool.data)
        : localQuoteTokenForXlm(amountIn, pool.data)
      : undefined

  const effectiveAmountIn =
    isBondingCurve && isBuy && curveBuyQuote
      ? curveBuyQuote.total_xlm_charged
      : amountIn
  const curveFeeBps = isBondingCurve
    ? isBuy
      ? (curveBuyQuote?.total_fee_bps ?? stageInfo?.buyFeeBps ?? 40n)
      : (curveSellQuote?.total_fee_bps ?? stageInfo?.sellFeeBps ?? 200n)
    : 30n

  const minimum = quoted !== undefined ? withSlippage(quoted, slippage) : null
  const impact =
    effectivePool?.exists && quoted !== undefined && amountIn > 0n
      ? priceImpactPercent(
          isBondingCurve && isBuy && curveBuyQuote
            ? curveBuyQuote.net_xlm_to_curve
            : amountIn,
          isBondingCurve && !isBuy && curveSellQuote
            ? curveSellQuote.gross_xlm_out
            : quoted,
          isBuy ? effectivePool.reserveXlm : effectivePool.reserveToken,
          isBuy ? effectivePool.reserveToken : effectivePool.reserveXlm,
          isBondingCurve ? 0 : SOROSWAP_SWAP_FEE_PERCENT,
        )
      : null

  const spotPriceXlm = effectivePool
    ? tokenPriceInXlmNumber(effectivePool, token.decimals)
    : 0
  const inputUsd =
    effectiveAmountIn > 0n
      ? isBuy
        ? (Number(effectiveAmountIn) / 10 ** XLM_DECIMALS) * xlmUsd
        : (Number(effectiveAmountIn) / 10 ** token.decimals) * spotPriceXlm * xlmUsd
      : 0
  const outputUsd =
    quoted !== undefined && quoted > 0n
      ? isBuy
        ? (Number(quoted) / 10 ** token.decimals) * spotPriceXlm * xlmUsd
        : (Number(quoted) / 10 ** XLM_DECIMALS) * xlmUsd
      : 0
  const tradedTokenBase = isBuy ? (quoted ?? 0n) : amountIn
  const isWhaleOrder =
    tradedTokenBase > 0n &&
    tradedTokenBase >= whaleThresholdBase(token.decimals)

  function handleSlippageInput(raw: string) {
    const cleaned = raw.replace(/[^0-9.]/g, '')
    setSlippageInput(cleaned)
    setConfirmHighRisk(false)
    if (!cleaned) return
    const num = Number(cleaned)
    if (Number.isFinite(num) && num > 0) {
      setSlippage(Math.max(0.1, Math.min(50, num)))
    }
  }

  function changeDirection(next: Direction) {
    if (busy || next === direction) return
    setDirection(next)
    setAmount('')
    setError(null)
    setSwapped(null)
    setConfirmHighRisk(false)
    setCappedNotice(false)
  }

  async function onSwap(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    setSwapped(null)

    if (!publicKey) {
      setError('Connect your wallet or activate demo mode to execute a swap.')
      return
    }
    const signer = requireSignerOrPrompt({
      humanSummary: `${isBuy ? 'Buy' : 'Sell'} ${tokenSymbol} on ${isBondingCurve ? 'AstroGate Bonding Curve' : 'Soroswap AMM'}`,
      subAction: isBondingCurve
        ? isBuy
          ? 'astrogate_curve_buy'
          : 'astrogate_curve_sell'
        : 'dex_swap',
      fromAsset: inputSymbol,
      toAsset: outputSymbol,
      returnStartAppParam: token.id,
    })
    if (!signer) {
      setError(UNSUPPORTED_SIGNER_MESSAGE)
      return
    }
    if (amountIn <= 0n) {
      setError('Please enter an amount greater than 0.')
      return
    }
    if (isBondingCurve && isBuy && amountIn < MIN_BUY_XLM_STROOPS) {
      setError('Minimum curve buy is 0.01 XLM (anti-dust protection).')
      return
    }
    const MAX_SAFE_SWAP_AMOUNT = 10n ** 30n
    if (amountIn > MAX_SAFE_SWAP_AMOUNT) {
      setError('Amount is too large. Please enter a smaller trade amount.')
      return
    }
    const effectiveSpentXlm = isBuy ? effectiveAmountIn : 0n
    if (isBuy && xlmBase !== undefined && effectiveSpentXlm > xlmBase) {
      setError('Insufficient XLM balance for this purchase.')
      return
    }
    if (!isBuy && inputBalanceBase !== undefined && amountIn > inputBalanceBase) {
      setError(`Insufficient ${tokenSymbol} balance for this sale.`)
      return
    }
    const xlmReserveError = validateXlmReserve(
      xlmBalance.data,
      effectiveSpentXlm,
      publicKey,
    )
    if (xlmReserveError) {
      setError(xlmReserveError)
      return
    }

    const quotedAmount = quoted ?? 0n
    if (quotedAmount <= 0n) {
      setError(
        pool.isPending
          ? 'Loading pool reserves; please wait a moment.'
          : 'No quote available for that amount (pool may lack sufficient liquidity).',
      )
      return
    }

    const needsSecondTap =
      slippage >= 10 || (impact !== null && impact >= 15)
    if (needsSecondTap && !confirmHighRisk) {
      setConfirmHighRisk(true)
      triggerTelegramHaptic('medium')
      return
    }
    setConfirmHighRisk(false)

    setBusy(true)
    let hash: string | undefined
    const preCurve = isBondingCurve ? curve.data : null
    try {
      let actualIn = amountIn
      let received = quotedAmount
      let didGraduate = false
      let netToCurve = 0n

      if (isBondingCurve) {
        const res = isBuy
          ? await buyCurveToken({
              tokenId: token.id,
              maxXlmIn: effectiveAmountIn,
              minTokensOut: withSlippage(quotedAmount, slippage),
              signer,
              onHash: (value) => {
                hash = value
              },
            })
          : await sellCurveToken({
              tokenId: token.id,
              tokenAmount: amountIn,
              minXlmOut: withSlippage(quotedAmount, slippage),
              signer,
              onHash: (value) => {
                hash = value
              },
            })
        hash = res.hash ?? hash
        actualIn = isBuy ? res.trade.xlm : res.trade.tokens
        received = isBuy ? res.trade.tokens : res.trade.xlm
        didGraduate = res.trade.graduated
        if (isBuy) {
          const totalFee = res.trade.treasury_fee + res.trade.floor_bonus
          netToCurve = res.trade.xlm > totalFee ? res.trade.xlm - totalFee : 0n
        }
      } else {
        const amounts = isBuy
          ? await swapXlmForToken({
              tokenId: token.id,
              amountIn,
              amountOutMin: withSlippage(quotedAmount, slippage),
              signer,
              onHash: (value) => {
                hash = value
              },
            })
          : await swapTokenForXlm({
              tokenId: token.id,
              amountIn,
              amountOutMin: withSlippage(quotedAmount, slippage),
              signer,
              onHash: (value) => {
                hash = value
              },
            })
        received = amounts[1] ?? quotedAmount
      }

      const inFormatted = formatAmount(actualIn, inputDecimals)
      const outFormatted = formatAmount(received, outputDecimals)

      let celebration: CurveRewardCelebration | undefined
      if (isBondingCurve && isBuy && preCurve) {
        const eligible = preCurve.burn_vault_remaining === 0n && actualIn >= 100_000_000n
        const postNetXlm = didGraduate
          ? CURVE_REAL_XLM_GOAL_STROOPS
          : preCurve.curve_xlm_net + netToCurve
        const wonSpark =
          eligible &&
          preCurve.burn_milestone_stage < 1 &&
          postNetXlm >= STAGE_1_XLM_STROOPS
        const wonCrown =
          eligible &&
          preCurve.burn_milestone_stage < 2 &&
          postNetXlm >= STAGE_2_XLM_STROOPS
        const wonGrad = eligible && didGraduate
        const rewardTokens =
          (wonSpark ? SPARK_JACKPOT_TOKENS : 0) +
          (wonCrown ? CROWN_JACKPOT_TOKENS : 0) +
          (wonGrad ? GRADUATION_JACKPOT_TOKENS : 0)

        if (rewardTokens > 0 || didGraduate) {
          const reasonTitle = didGraduate
            ? `🎓 Graduated $${tokenSymbol} to Soroswap DEX!`
            : wonSpark && wonCrown
              ? '⚡👑 Double Checkpoint Breakout!'
              : wonCrown
                ? '👑 500 XLM King Crown Escrowed!'
                : '⚡ 250 XLM Spark Checkpoint Escrowed!'
          const reasonDetail = didGraduate
            ? `Your ${inFormatted} XLM buy completed the 1,000 XLM bonding curve goal, unlocked Soroswap AMM trading + 7-Year LP Lock, and won +${rewardTokens.toLocaleString('en-US')} $${tokenSymbol} on-chain!`
            : wonSpark && wonCrown
              ? `Your ${inFormatted} XLM buy pushed $${tokenSymbol} across BOTH 250 XLM (+5K) and 500 XLM (+10K) checkpoints, crowning it King of the Hill (escrowed on-chain until graduation)!`
              : wonCrown
                ? `Your ${inFormatted} XLM buy pushed $${tokenSymbol} past 500 XLM (50% curve), crowning it King of the Hill with +${CROWN_JACKPOT_TOKENS.toLocaleString('en-US')} $${tokenSymbol} escrowed until graduation!`
                : `Your ${inFormatted} XLM buy pushed $${tokenSymbol} past 250 XLM (25% curve), locking +${SPARK_JACKPOT_TOKENS.toLocaleString('en-US')} $${tokenSymbol} Spark Bonus in escrow until graduation!`
          celebration = {
            graduated: didGraduate,
            rewardTokens,
            boughtTokensFormatted: outFormatted,
            spentXlmFormatted: inFormatted,
            wonSpark,
            wonCrown,
            wonGrad,
            reasonTitle,
            reasonDetail,
            txHash: hash,
          }
        }
      }

      setSwapped({ direction, in: actualIn, out: received, hash, celebration })
      setAmount('')
      recordActivity({
        kind: 'swap',
        tokenId: token.id,
        tokenSymbol,
        amount: isBuy ? outFormatted : inFormatted,
        secondaryAmount: isBuy ? inFormatted : outFormatted,
        secondarySymbol: 'XLM',
        swapDirection: direction,
        detail: isBuy ? 'buy' : 'sell',
        account: publicKey,
        hash,
      })
      toast.success(
        celebration
          ? celebration.graduated
            ? `🎓 Graduated to Soroswap & Won +${celebration.rewardTokens.toLocaleString('en-US')} $${tokenSymbol}!`
            : `🎁 Escrowed +${celebration.rewardTokens.toLocaleString('en-US')} $${tokenSymbol} Bonus!`
          : 'Swap completed',
        {
          message: celebration
            ? celebration.graduated
              ? `${inFormatted} ${inputSymbol} → ${outFormatted} ${outputSymbol} + ${celebration.rewardTokens.toLocaleString('en-US')} ${tokenSymbol} reward`
              : `${inFormatted} ${inputSymbol} → ${outFormatted} ${outputSymbol} + ${celebration.rewardTokens.toLocaleString('en-US')} ${tokenSymbol} escrowed until graduation`
            : `${inFormatted} ${inputSymbol} → ${outFormatted} ${outputSymbol}`,
          hash,
        },
      )
      const postGrad = graduationProgressForListing({
        pool: effectivePool ?? {
          exists: false,
          pairId: '',
          reserveToken: 0n,
          reserveXlm: 0n,
        },
        curve: curve.data
          ? {
              ...curve.data,
              graduated: curve.data.graduated || didGraduate,
              curve_xlm_net: isBuy
                ? curve.data.curve_xlm_net +
                  (curveBuyQuote?.net_xlm_to_curve ?? actualIn)
                : curve.data.curve_xlm_net >
                    (curveSellQuote?.gross_xlm_out ?? received)
                  ? curve.data.curve_xlm_net -
                    (curveSellQuote?.gross_xlm_out ?? received)
                  : 0n,
            }
          : null,
      })
      void notifySwapAlert({
        tokenId: token.id,
        symbol: tokenSymbol,
        direction,
        xlmAmount: isBuy ? inFormatted : outFormatted,
        tokenAmount: isBuy ? outFormatted : inFormatted,
        isWhale: isWhaleOrder,
        graduationPercent: postGrad.percent,
        explorerUrl: hash ? explorerTxUrl(hash) : undefined,
      })
      if (hash) void notifyTelegramPulse(hash)
      onSwapped?.(didGraduate, celebration)
      triggerTelegramHaptic('success')
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['launch-curve', token.id],
        }),
        queryClient.invalidateQueries({
          queryKey: ['soroswap-pool', token.id],
        }),
        queryClient.invalidateQueries({
          queryKey: ['token-info', token.id],
        }),
        queryClient.invalidateQueries({
          queryKey: ['lp-position', token.id],
        }),
        queryClient.invalidateQueries({
          queryKey: ['lp-burn'],
        }),
        queryClient.invalidateQueries({
          queryKey: ['token-events', token.id],
        }),
        queryClient.invalidateQueries({
          queryKey: ['token-balance', token.id],
        }),
        queryClient.invalidateQueries({
          queryKey: ['xlm-balance'],
        }),
        queryClient.invalidateQueries({
          queryKey: ['token-list'],
          refetchType: 'none',
        }),
      ])
    } catch (err) {
      triggerTelegramHaptic('error')
      const message = errorMessage(err)
      setError(message)
      if (message === 'Transaction cancelled in wallet.') {
        toast.info('Swap cancelled', {
          message: 'You cancelled the transaction in your wallet.',
        })
      } else {
        recordActivity({
          kind: 'swap',
          status: 'failed',
          tokenId: token.id,
          tokenSymbol,
          amount: formatAmount(amountIn, inputDecimals),
          swapDirection: direction,
          detail: isBuy ? 'failed buy' : 'failed sell',
          account: publicKey,
          error: message,
        })
        toast.error('Swap failed', { message })
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <section
      id="swap-card"
      className="liquid-glass-card rounded-2xl border border-[#A58BE0]/25 bg-[#0B1433]/80 p-4 sm:p-5"
    >
      <h2 className="sr-only">Swap with XLM</h2>

      <div
        role="group"
        aria-label="Swap direction"
        className="grid grid-cols-2 gap-1.5 rounded-xl border border-[#A58BE0]/25 bg-[#0B1433]/85 p-1.5"
      >
        <button
          type="button"
          aria-pressed={isBuy}
          disabled={busy}
          onClick={() => changeDirection('buy')}
          className={`min-h-[44px] rounded-lg text-sm font-bold transition-all ${
            isBuy
              ? 'bg-emerald-500 text-[#0B1433] shadow-md shadow-emerald-500/25'
              : 'text-[#C8CBE8]/75 hover:text-[#F8FAFF] hover:bg-[#172C69]/55'
          }`}
        >
          Buy with XLM 🟢
        </button>
        <button
          type="button"
          aria-pressed={!isBuy}
          disabled={busy}
          onClick={() => changeDirection('sell')}
          className={`min-h-[44px] rounded-lg text-sm font-bold transition-all ${
            !isBuy
              ? 'bg-rose-500 text-[#0B1433] shadow-md shadow-rose-500/25'
              : 'text-[#C8CBE8]/75 hover:text-[#F8FAFF] hover:bg-[#172C69]/55'
          }`}
        >
          Sell Token 🔴
        </button>
      </div>

      {isBondingCurve && curve.data && curveReserves ? (
        <p className="mt-3 h-5 text-xs text-[#C8CBE8]/75 flex items-center justify-between gap-2 tabular-nums whitespace-nowrap">
          <span className="inline-flex shrink-0 items-center gap-1 text-[#A58BE0] font-semibold">
            ⚡ Bonding Curve
          </span>
          <span className="font-mono text-[#F8FAFF] truncate">
            {(Number(curve.data.curve_xlm_net) / 1e7).toFixed(1)}/{GRADUATION_TARGET_XLM} XLM ·{' '}
            {(Number(curveReserves.remainingCurveTokens) / 10 ** token.decimals).toLocaleString('en-US', { maximumFractionDigits: 0 })} {tokenSymbol}
          </span>
        </p>
      ) : effectivePool?.exists ? (
        <p className="mt-3 h-5 text-xs text-[#C8CBE8]/75 flex items-center justify-between gap-2 tabular-nums whitespace-nowrap">
          <span className="shrink-0">Reserves</span>
          <span className="font-mono text-[#F8FAFF] truncate">
            {(Number(effectivePool.reserveToken) / 10 ** token.decimals).toLocaleString('en-US', { maximumFractionDigits: 2 })} {tokenSymbol} ·{' '}
            {(Number(effectivePool.reserveXlm) / 1e7).toFixed(1)} XLM
          </span>
        </p>
      ) : pool.isPending || curve.isPending ? (
        <p className="mt-3 h-5 text-xs text-[#C8CBE8]/75 animate-pulse truncate">
          Syncing curve &amp; Soroswap reserves…
        </p>
      ) : (
        <div className="mt-3 rounded-xl border border-[#F5C928]/35 bg-[#172C69]/55 p-3 text-center">
          <p className="text-xs font-semibold text-[#F5C928]">
            This token has no pair with XLM yet: seed liquidity first.
          </p>
          <p className="mt-1 text-[11px] text-[#C8CBE8]/75">
            Be the first participant to initialize the AMM pool.
          </p>
          <a
            href="#advanced-tools"
            onClick={() => onOpenLiquidityTools?.()}
            className="mt-2 inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#F5C928] px-4 py-2 text-xs font-extrabold text-[#101D47] hover:brightness-105"
          >
            ⚡ Open Seed Liquidity Tool
          </a>
        </div>
      )}

      <form onSubmit={onSwap} aria-busy={busy} className="mt-4 grid gap-3">
        <label className="block text-sm">
          <div className="flex items-center justify-between">
            <span className="text-[#F8FAFF] font-medium">
              {isBuy ? 'Amount in XLM' : `Amount in ${tokenSymbol}`}
            </span>
            <div className="flex items-center gap-2">
              {inputUsd > 0 ? (
                <span className="font-mono text-xs text-[#C8CBE8]/75 tabular-nums">
                  ≈ ${formatUsdPrice(inputUsd)} USD
                </span>
              ) : null}
              {amount ? (
                <button
                  type="button"
                  onClick={() => updateBuyOrSellAmount('')}
                  className="inline-flex min-h-[44px] items-center px-1 text-xs text-[#A58BE0] hover:text-[#F8FAFF] underline"
                >
                  Clear
                </button>
              ) : null}
            </div>
          </div>
          <input
            className={`${inputClass} mt-1`}
            value={amount}
            onChange={(e) => updateBuyOrSellAmount(e.target.value)}
            placeholder={isBuy ? 'e.g. 10' : 'e.g. 500000'}
            inputMode="decimal"
          />
          {cappedNotice && maxBuyStroops !== null ? (
            <p className="mt-1 text-[11px] font-medium text-[#F5C928] tabular-nums">
              Capped to {formatAmount(maxBuyStroops, XLM_DECIMALS)} XLM (exact remaining amount to graduate &amp; win +{GRADUATION_JACKPOT_TOKENS.toLocaleString('en-US')} ${tokenSymbol}).
            </p>
          ) : null}
        </label>

        {/* Quick Amount Chips — Buy uses safe XLM presets + exact Graduation cap chip */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#C8CBE8]/75">
          <span className="tabular-nums">
            {isBuy ? 'Balance' : 'Your Token'}:{' '}
            <span className="font-mono text-[#F8FAFF] font-semibold">
              {publicKey && inputBalanceBase !== undefined
                ? formatAmount(inputBalanceBase, inputDecimals)
                : '—'}
            </span>
          </span>

          <div className="flex flex-wrap gap-1.5">
            {isBuy ? (
              <>
                {QUICK_XLM_AMOUNTS.map((quickXlm) => (
                  <button
                    key={quickXlm}
                    type="button"
                    disabled={busy}
                    onClick={() => updateBuyOrSellAmount(quickXlm)}
                    className="inline-flex min-h-[44px] items-center rounded-xl border border-[#A58BE0]/25 bg-[#0B1433]/80 px-3 py-1.5 text-xs font-semibold tabular-nums text-emerald-300 hover:border-emerald-400/60 hover:bg-emerald-950/30 transition-colors"
                  >
                    {quickXlm} XLM
                  </button>
                ))}
                {nextCheckpoint &&
                nextCheckpoint.targetXlm < GRADUATION_TARGET_XLM &&
                nextCheckpoint.grossXlmNeededStroops > 0n ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setCappedNotice(false)
                      setAmount(
                        formatAmount(nextCheckpoint.grossXlmNeededStroops, XLM_DECIMALS),
                      )
                    }}
                    className="inline-flex min-h-[44px] items-center rounded-xl border border-[#A58BE0]/45 bg-[#8050C8]/25 px-3 py-1.5 text-xs font-bold tabular-nums text-[#F8FAFF] hover:bg-[#8050C8]/40 transition-colors"
                    title={`Break ${nextCheckpoint.targetXlm} XLM checkpoint & escrow +${nextCheckpoint.rewardTokens.toLocaleString('en-US')} ${tokenSymbol} until graduation`}
                  >
                    {nextCheckpoint.targetXlm === 250 ? '⚡' : '👑'} Win +
                    {(nextCheckpoint.rewardTokens / 1000).toFixed(0)}K at{' '}
                    {nextCheckpoint.targetXlm} XLM (
                    {Number(
                      formatAmount(nextCheckpoint.grossXlmNeededStroops, XLM_DECIMALS),
                    ).toFixed(1)}{' '}
                    XLM)
                  </button>
                ) : null}
                {maxBuyStroops !== null && maxBuyStroops > 0n ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setCappedNotice(false)
                      setAmount(formatAmount(maxBuyStroops, XLM_DECIMALS))
                    }}
                    className="inline-flex min-h-[44px] items-center rounded-xl border border-[#F5C928]/55 bg-[#F5C928]/15 px-3 py-1.5 text-xs font-bold tabular-nums text-[#F5C928] hover:bg-[#F5C928]/25 transition-colors"
                    title={`Buy exact remaining curve & win +${GRADUATION_JACKPOT_TOKENS.toLocaleString('en-US')} ${tokenSymbol} jackpot`}
                  >
                    🎓 Graduate +25K ({Number(formatAmount(maxBuyStroops, XLM_DECIMALS)).toFixed(1)} XLM)
                  </button>
                ) : null}
              </>
            ) : (
              AMOUNT_PERCENTS.map((pct) => {
                const slice =
                  sellMaxBalance !== undefined ? (sellMaxBalance * BigInt(pct)) / 100n : 0n
                return (
                  <button
                    key={pct}
                    type="button"
                    disabled={sellMaxBalance === undefined || sellMaxBalance <= 0n || busy}
                    onClick={() => {
                      if (slice > 0n) {
                        updateBuyOrSellAmount(formatAmount(slice, inputDecimals))
                      }
                    }}
                    className="inline-flex min-h-[44px] items-center rounded-xl border border-[#A58BE0]/25 bg-[#0B1433]/80 px-3 py-1.5 text-xs font-semibold tabular-nums text-rose-300 hover:border-rose-500 hover:bg-rose-950/30 transition-colors disabled:opacity-50"
                  >
                    {pct === 100 ? 'MAX' : `${pct}%`}
                  </button>
                )
              })
            )}
          </div>
        </div>

        {/* Compact Slippage Control */}
        <div className="space-y-2 text-xs text-[#C8CBE8]/75">
          <div className="flex items-center justify-between gap-2">
            <span>Slippage</span>
            <button
              type="button"
              aria-expanded={showSlippage}
              disabled={busy}
              onClick={() => setShowSlippage((prev) => !prev)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#A58BE0]/25 bg-[#0B1433]/80 px-3 py-1.5 font-mono text-xs tabular-nums text-[#F8FAFF] hover:border-[#A58BE0]/55 transition-colors"
            >
              <span>{slippage}%</span>
              <span className="text-[#A58BE0]">{showSlippage ? '▴' : '⚙'}</span>
            </button>
          </div>

          {showSlippage ? (
            <div className="space-y-1.5 rounded-xl border border-[#A58BE0]/25 bg-[#0B1433]/80 p-2.5">
              <div
                role="group"
                aria-label="Slippage tolerance"
                className="flex flex-wrap items-center gap-1.5"
              >
                {SLIPPAGE_OPTIONS.map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={slippage === option}
                    disabled={busy}
                    onClick={() => {
                      setSlippage(option)
                      setSlippageInput(String(option))
                      setConfirmHighRisk(false)
                    }}
                    className={`min-h-[44px] rounded-xl border px-3 py-1.5 font-mono text-xs tabular-nums transition-colors ${
                      slippage === option
                        ? 'border-[#A58BE0]/65 bg-[#8050C8]/30 font-semibold text-[#F8FAFF]'
                        : 'border-[#A58BE0]/20 bg-[#172C69]/40 text-[#C8CBE8]/75 hover:border-[#A58BE0]/45 hover:text-[#F8FAFF]'
                    }`}
                  >
                    {option}%
                  </button>
                ))}
                <label className="flex items-center rounded-xl border border-[#A58BE0]/25 bg-[#0B1433]/85 px-2.5 py-1.5 min-h-[44px] focus-within:border-[#A58BE0]/65">
                  <span className="sr-only">Custom slippage percent</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    aria-label="Custom slippage percent"
                    value={slippageInput}
                    disabled={busy}
                    onChange={(e) => handleSlippageInput(e.target.value)}
                    onBlur={() => setSlippageInput(String(slippage))}
                    className="w-14 bg-transparent text-right font-mono text-base tabular-nums text-[#F8FAFF] outline-none"
                  />
                  <span className="ml-0.5 font-mono text-xs text-[#A58BE0]/70">%</span>
                </label>
              </div>
              {slippage >= 10 ? (
                <p className="text-xs text-[#F5C928] tabular-nums">
                  High slippage ({slippage}%) — your order may execute at a worse price.
                </p>
              ) : null}
            </div>
          ) : null}
        </div>

        {amountIn > 0n && (effectivePool?.exists || pool.isPending || curve.isPending) ? (
          <div className="min-h-[82px] grid gap-1.5 text-sm text-[#C8CBE8] tabular-nums">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p>
                You receive ≈{' '}
                <span className="font-semibold text-emerald-400">
                  {quoted !== undefined
                    ? `${formatAmount(quoted, outputDecimals)} ${outputSymbol}`
                    : 'quoting…'}
                </span>
              </p>
              {outputUsd > 0 ? (
                <span className="font-mono text-xs text-[#C8CBE8]/75">
                  ≈ ${formatUsdPrice(outputUsd)} USD
                </span>
              ) : null}
            </div>

            <div className="min-h-[38px] space-y-1.5 rounded-xl border border-[#A58BE0]/20 bg-[#172C69]/45 px-3 py-2 text-xs">
              {quoted !== undefined && quoted > 0n ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[#C8CBE8]/80">
                    <span>
                      Min. received:{' '}
                      <strong className="font-mono text-[#F8FAFF]">
                        {formatAmount(minimum ?? 0n, outputDecimals)} {outputSymbol}
                      </strong>
                    </span>
                    <span>
                      Fee:{' '}
                      <strong className="font-mono text-[#F8FAFF]">
                        {isBondingCurve
                          ? `${(Number(curveFeeBps) / 100).toFixed(2)}%`
                          : `${SOROSWAP_SWAP_FEE_PERCENT.toFixed(2)}%`}
                      </strong>
                    </span>
                  </div>

                  {impact !== null && impact >= 0.1 ? (
                    <p className={`text-xs ${isBuy ? 'text-emerald-300' : impactClass(impact)}`}>
                      {isBuy
                        ? `Curve lift: +${impact.toFixed(impact >= 1 ? 1 : 2)}% price boost from this buy.`
                        : `Sell impact: ~${impact.toFixed(impact >= 1 ? 1 : 2)}% on pool price.`}
                    </p>
                  ) : null}

                  {(() => {
                    if (!isBondingCurve || !curve.data || !curveBuyQuote) return null
                    const postNetXlm =
                      curve.data.curve_xlm_net + curveBuyQuote.net_xlm_to_curve
                    const eligibleCheckpoints =
                      curve.data.burn_vault_remaining === 0n &&
                      effectiveAmountIn >= JACKPOT_MIN_BUY_XLM_STROOPS
                    const wonSpark =
                      eligibleCheckpoints &&
                      curve.data.burn_milestone_stage < 1 &&
                      postNetXlm >= STAGE_1_XLM_STROOPS
                    const wonCrown =
                      eligibleCheckpoints &&
                      curve.data.burn_milestone_stage < 2 &&
                      postNetXlm >= STAGE_2_XLM_STROOPS
                    const wonGrad = eligibleCheckpoints && curveBuyQuote.will_graduate
                    const totalBonus =
                      (wonSpark ? SPARK_JACKPOT_TOKENS : 0) +
                      (wonCrown ? CROWN_JACKPOT_TOKENS : 0) +
                      (wonGrad ? GRADUATION_JACKPOT_TOKENS : 0)
                    if (totalBonus <= 0 && !curveBuyQuote.will_graduate) return null
                    return (
                      <div className="mt-1 rounded-lg border border-[#F5C928]/50 bg-gradient-to-r from-emerald-950/40 to-[#8050C8]/30 px-2.5 py-2 text-xs font-semibold text-emerald-200 space-y-0.5">
                        {curveBuyQuote.will_graduate ? (
                          <div>
                            🎓 This buy graduates ${tokenSymbol} to Soroswap DEX &amp; wins{' '}
                            <span className="text-[#F5C928]">
                              +{totalBonus.toLocaleString('en-US')} ${tokenSymbol} Jackpot
                            </span>{' '}
                            (24h post-grad lock)!
                          </div>
                        ) : (
                          <div>
                            🎯 Checkpoint unlocked! This buy (&ge; 10 XLM) escrows{' '}
                            <span className="text-[#F5C928]">
                              +{totalBonus.toLocaleString('en-US')} ${tokenSymbol} bonus
                            </span>{' '}
                            on-chain!
                          </div>
                        )}
                        {effectiveAmountIn < amountIn ? (
                          <div className="font-mono text-[11px] text-emerald-300 tabular-nums">
                            Exact XLM needed: {formatAmount(effectiveAmountIn, XLM_DECIMALS)} XLM
                          </div>
                        ) : null}
                      </div>
                    )
                  })()}
                </>
              ) : (
                <p className="text-[#A58BE0]/70 animate-pulse">Calculating live on-chain quote…</p>
              )}
            </div>
          </div>
        ) : null}

        <div>
          {isBondingCurve && !isBuy ? (
            <p className="mb-2 rounded-xl border border-[#F5C928]/35 bg-[#F5C928]/10 px-3 py-2 text-xs text-[#F8FAFF]">
              ⚠️ Selling on the bonding curve forfeits any unclaimed pre-graduation checkpoint jackpot (F3-2B rule).
            </p>
          ) : null}
          {isBuy && publicKey && xlmBase !== undefined && effectiveAmountIn > xlmBase ? (
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#A58BE0]/35 bg-[#8050C8]/15 px-3 py-2 text-xs text-[#F8FAFF]">
              <span>Need more XLM to buy {tokenSymbol}?</span>
              <a
                href={buildAstroWalletBridgeUrl()}
                target="_blank"
                rel="noreferrer"
                onClick={(e) => {
                  e.preventDefault()
                  openTelegramDeepLink(buildAstroWalletBridgeUrl())
                }}
                className="inline-flex min-h-[44px] items-center rounded-xl bg-[#F5C928] px-3.5 text-xs font-extrabold text-[#101D47] hover:brightness-105"
              >
                🌉 Bridge USDC via AstroWallet ↗
              </a>
            </div>
          ) : null}
          {confirmHighRisk ? (
            <p className="mb-2 rounded-xl border border-[#F5C928]/45 bg-[#F5C928]/12 px-3 py-2 text-xs font-medium text-[#F5C928] tabular-nums">
              {slippage >= 10
                ? `Wide slippage tolerance (${slippage}%).`
                : `High price impact (~${(impact ?? 0).toFixed(1)}%).`}{' '}
              Tap once more to confirm this {isBuy ? 'buy' : 'sell'}.
            </p>
          ) : null}
          {!publicKey ? (
            <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
              <button
                type="button"
                disabled={pending}
                onClick={() => openWalletModal('connect')}
                className="astro-cta-primary min-h-[48px] w-full px-6 py-3.5 text-base font-black"
              >
                {pending ? 'Connecting…' : '⚡ Connect / Create Wallet to Trade'}
              </button>
              {NETWORK_NAME !== 'mainnet' ? (
                <button
                  type="button"
                  disabled={demoPending || pending}
                  onClick={() => void startDemo().catch((err) => toast.error('Failed to start demo', { message: errorMessage(err) }))}
                  className="min-h-[48px] rounded-2xl border border-[#A58BE0]/40 bg-[#8050C8]/20 px-4 py-3 text-xs font-bold text-[#F8FAFF] hover:bg-[#8050C8]/35 disabled:opacity-60"
                >
                  {demoPending ? 'Funding…' : 'Testnet Demo'}
                </button>
              ) : null}
            </div>
          ) : !effectivePool?.exists ? null : (
            <button
              type="submit"
              disabled={busy || amountIn <= 0n}
              className={`min-h-[48px] w-full rounded-2xl px-6 py-3.5 text-base font-black transition-all shadow-md disabled:opacity-50 disabled:cursor-not-allowed ${
                confirmHighRisk
                  ? 'bg-[#F5C928] hover:brightness-105 text-[#101D47] shadow-[#F5C928]/25 active:scale-[0.99]'
                  : isBuy
                    ? 'bg-emerald-500 hover:bg-emerald-400 text-[#0B1433] shadow-emerald-500/25 active:scale-[0.99]'
                    : 'bg-rose-500 hover:bg-rose-400 text-[#0B1433] shadow-rose-500/25 active:scale-[0.99]'
              }`}
            >
              {busy
                ? 'Executing on-chain…'
                : confirmHighRisk
                  ? `⚠️ Confirm ${isBuy ? 'Buy' : 'Sell'} ${tokenSymbol}`
                  : isBuy
                    ? `🚀 Quick Buy ${tokenSymbol} Now`
                    : `💰 Quick Sell ${tokenSymbol} for XLM`}
            </button>
          )}
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#C8CBE8]/75 tabular-nums">
            <span>Slippage: {slippage}%</span>
            <span className="text-emerald-400 font-medium">
              {isBondingCurve && stageInfo
                ? isBuy
                  ? `${stageInfo.buyFeePercent}% buy · ${stageInfo.badge}`
                  : `${stageInfo.sellFeePercent}% sell (${stageInfo.sellFloorPercent}% stays in LP/buyback floor)`
                : `${SOROSWAP_SWAP_FEE_PERCENT.toFixed(2)}% DEX LP fee · 0% protocol fee`}
            </span>
          </div>
        </div>

        {busy ? (
          <TxProgress
            steps={[
              {
                label: isBuy
                  ? 'Signing and submitting buy order to router'
                  : 'Signing and submitting sell order to router',
                status: 'active',
              },
            ]}
          />
        ) : null}
      </form>

      {error ? (
        <p
          role="alert"
          className="mt-4 rounded-xl border border-rose-900 bg-rose-950/40 px-3 py-2 text-sm text-rose-300"
        >
          {error}
        </p>
      ) : null}

      {swapped ? (
        <div className="mt-4 rounded-xl border border-emerald-900 bg-emerald-950/40 px-3.5 py-2.5 text-sm text-emerald-300 space-y-2 tabular-nums">
          <p>
            Swap executed ✓{' '}
            {formatAmount(
              swapped.in,
              swapped.direction === 'buy' ? XLM_DECIMALS : token.decimals,
            )}{' '}
            {swapped.direction === 'buy' ? 'XLM' : tokenSymbol} →{' '}
            {formatAmount(
              swapped.out,
              swapped.direction === 'buy' ? token.decimals : XLM_DECIMALS,
            )}{' '}
            {swapped.direction === 'buy' ? tokenSymbol : 'XLM'}
          </p>
          {swapped.celebration && swapped.celebration.rewardTokens > 0 ? (
            <div className="flex items-center gap-2.5 rounded-xl border border-[#F5C928]/50 bg-[#172C69]/75 px-3 py-2 text-xs">
              <div className="animate-mascot-wave relative shrink-0 flex items-end">
                <img
                  src="/badges/pioneer.png"
                  alt="Reward Mascot"
                  width={34}
                  height={34}
                  className="pixel-art h-8 w-8 rounded-lg border border-[#F5C928]/60 bg-[#0B1433]"
                />
                <span aria-hidden="true" className="animate-flag-flutter -ml-1.5 text-sm">
                  🏁
                </span>
              </div>
              <div className="min-w-0">
                <p className="font-black text-[#F5C928]">
                  +{swapped.celebration.rewardTokens.toLocaleString('en-US')} ${tokenSymbol} Reward!
                </p>
                <p className="text-[11px] text-[#F8FAFF] truncate">
                  {swapped.celebration.reasonTitle}
                </p>
              </div>
            </div>
          ) : null}
          {swapped.hash ? (
            <a
              href={explorerTxUrl(swapped.hash)}
              target="_blank"
              rel="noreferrer"
              className="mt-1 inline-flex min-h-[44px] items-center text-xs underline underline-offset-2"
            >
              View on Stellar Explorer ↗
            </a>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
