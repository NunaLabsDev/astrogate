import { Link } from 'react-router'
import { buildAstroDexMarketUrl } from '../lib/ecosystem'
import { explorerTxUrl } from '../lib/explorer'
import { openTelegramDeepLink } from '../lib/telegram'
import {
  CROWN_JACKPOT_TOKENS,
  GRADUATION_JACKPOT_TOKENS,
  SPARK_JACKPOT_TOKENS,
} from '../lib/tokenomics'

export type CurveRewardCelebration = {
  graduated: boolean
  rewardTokens: number
  boughtTokensFormatted: string
  spentXlmFormatted: string
  wonSpark: boolean
  wonCrown: boolean
  wonGrad: boolean
  reasonTitle: string
  reasonDetail: string
  txHash?: string
}

export function RewardCelebrationModal({
  celebration,
  symbol,
  onClose,
}: {
  celebration: CurveRewardCelebration
  symbol: string
  onClose: () => void
}) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="reward-celebration-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1433]/85 p-4 backdrop-blur-md"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-md overflow-hidden rounded-3xl border border-[#F5C928]/55 bg-gradient-to-br from-[#172C69] via-[#0B1433] to-[#0B1433] p-5 sm:p-6 shadow-2xl shadow-[#8050C8]/25 text-center space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close reward popup"
          className="absolute right-3 top-3 flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#A58BE0]/35 bg-[#0B1433]/85 text-base text-[#C8CBE8] hover:border-[#A58BE0]/70 hover:text-[#F8FAFF] transition-colors"
        >
          ×
        </button>

        {/* Animated Sorobits Mascot + Victory Banner Stage */}
        <div className="relative mx-auto flex h-32 w-56 items-center justify-center">
          <div className="absolute h-28 w-28 rounded-full bg-[#F5C928]/20 blur-xl animate-pulse" />
          <div className="absolute h-24 w-24 rounded-full border border-emerald-400/40 animate-ping" />

          <span
            aria-hidden="true"
            className="animate-confetti-float absolute left-3 top-2 text-lg"
          >
            ✨
          </span>
          <span
            aria-hidden="true"
            className="animate-confetti-float absolute right-4 top-1 text-lg"
          >
            🚀
          </span>
          <span
            aria-hidden="true"
            className="animate-confetti-float absolute left-5 bottom-3 text-base"
          >
            🪙
          </span>

          <div className="animate-mascot-wave relative z-10 flex items-end gap-1.5">
            <div className="relative rounded-2xl border-2 border-[#F5C928]/80 bg-[#0B1433] p-1.5 shadow-lg shadow-[#F5C928]/25">
              <img
                src="/badges/pioneer.png"
                alt="Sorobits Pioneer Mascot"
                width={76}
                height={76}
                className="pixel-art h-18 w-18 rounded-xl"
              />
            </div>

            <div className="animate-flag-flutter -ml-2 mb-1 flex flex-col items-center">
              <span className="rounded-lg border border-emerald-400/60 bg-emerald-500/20 px-2 py-0.5 text-[10px] font-black text-emerald-200 shadow">
                {celebration.graduated ? '🎓 DEX!' : '🏆 WIN!'}
              </span>
              <span aria-hidden="true" className="text-2xl leading-none mt-0.5">
                🏁
              </span>
            </div>
          </div>

          {celebration.graduated ? (
            <img
              src="/badges/graduate.png"
              alt="Graduate Badge"
              width={40}
              height={40}
              className="pixel-art animate-bounce absolute right-2 bottom-2 h-10 w-10 rounded-xl border border-emerald-400/70 bg-[#0B1433] shadow-md"
            />
          ) : null}
        </div>

        {/* Reward Headline & Amount */}
        <div className="space-y-1.5">
          <span className="inline-flex items-center gap-1 rounded-full bg-[#F5C928] px-3 py-0.5 text-[11px] font-black uppercase tracking-wider text-[#101D47]">
            🎁 On-Chain Bonus Unlocked
          </span>
          <p className="font-mono text-3xl sm:text-4xl font-black text-transparent bg-clip-text bg-gradient-to-r from-[#F5C928] via-[#F8FAFF] to-emerald-300 tabular-nums">
            {`+${celebration.rewardTokens.toLocaleString('en-US')} $${symbol}`}
          </p>
          <h2
            id="reward-celebration-title"
            className="text-base sm:text-lg font-extrabold text-[#F8FAFF]"
          >
            {celebration.reasonTitle}
          </h2>
          <p className="text-xs text-[#C8CBE8] leading-relaxed">
            {celebration.reasonDetail}
          </p>
        </div>

        {/* Breakdown Pills */}
        <div className="rounded-2xl border border-[#A58BE0]/25 bg-[#0B1433]/80 p-3 text-xs space-y-2">
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            {celebration.wonSpark ? (
              <span className="rounded-lg border border-emerald-400/50 bg-emerald-500/15 px-2 py-0.5 font-mono font-bold text-emerald-300 tabular-nums">
                ⚡ +{SPARK_JACKPOT_TOKENS.toLocaleString('en-US')} Spark (250 XLM)
              </span>
            ) : null}
            {celebration.wonCrown ? (
              <span className="rounded-lg border border-[#A58BE0]/50 bg-[#8050C8]/25 px-2 py-0.5 font-mono font-bold text-[#F8FAFF] tabular-nums">
                👑 +{CROWN_JACKPOT_TOKENS.toLocaleString('en-US')} Crown (500 XLM)
              </span>
            ) : null}
            {celebration.wonGrad ? (
              <span className="rounded-lg border border-[#F5C928]/60 bg-[#F5C928]/20 px-2 py-0.5 font-mono font-bold text-[#F5C928] tabular-nums">
                🏆 +{GRADUATION_JACKPOT_TOKENS.toLocaleString('en-US')} Graduation (1,000 XLM)
              </span>
            ) : null}
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-[#A58BE0]/20 pt-2 font-mono text-[11px] text-[#C8CBE8] tabular-nums">
            <span>Curve purchase ({celebration.spentXlmFormatted} XLM)</span>
            <span className="font-bold text-[#F8FAFF]">
              {celebration.boughtTokensFormatted} ${symbol}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-[#F5C928] tabular-nums">
            <span>Checkpoint jackpot bonus</span>
            <span className="font-black">
              +{celebration.rewardTokens.toLocaleString('en-US')} ${symbol}
            </span>
          </div>
        </div>

        {/* CTAs */}
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] flex-1 rounded-2xl bg-[#F5C928] px-4 py-2 text-xs sm:text-sm font-black text-[#101D47] shadow-lg hover:brightness-105 transition"
          >
            🎉 Awesome! Continue
          </button>
          {celebration.graduated ? (
            <>
              <Link
                to="/dex"
                onClick={onClose}
                className="min-h-[44px] inline-flex items-center justify-center rounded-2xl border border-emerald-400/50 bg-emerald-500/20 px-3.5 py-2 text-xs font-bold text-emerald-200 hover:bg-emerald-500/30 transition"
              >
                🎓 Soroswap DEX →
              </Link>
              <a
                href={buildAstroDexMarketUrl()}
                target="_blank"
                rel="noreferrer"
                onClick={(e) => {
                  e.preventDefault()
                  openTelegramDeepLink(buildAstroDexMarketUrl())
                }}
                className="min-h-[44px] inline-flex items-center justify-center rounded-2xl bg-[#F15A24] px-3.5 py-2 text-xs font-extrabold text-white hover:brightness-110 transition"
              >
                📈 Trade on AstroDex ↗
              </a>
            </>
          ) : null}
        </div>

        {celebration.txHash ? (
          <a
            href={explorerTxUrl(celebration.txHash)}
            target="_blank"
            rel="noreferrer"
            className="inline-block text-[11px] font-mono text-[#A58BE0] hover:text-[#F8FAFF] hover:underline"
          >
            Verify reward transaction on Stellar Explorer ↗
          </a>
        ) : null}
      </div>
    </div>
  )
}
