import { useEffect, useState } from 'react'
import type { PilotTelegramPerks } from '../../worker/quests'
import { explorerTxUrl } from '../lib/explorer'
import {
  formatCollectorTrait,
  generationLabel,
  getRealmForItem,
  nextTierProgress,
  type SorobitOnChainItem,
} from '../lib/sorobits'
import { shareToTelegram, telegramMiniAppUrl } from '../lib/telegram'

export type SorobitEvolutionReveal =
  | {
      kind: 'sync'
      before: SorobitOnChainItem
      after: SorobitOnChainItem
      perks: PilotTelegramPerks
      txHash?: string
    }
  | {
      kind: 'forge'
      parents: [SorobitOnChainItem, SorobitOnChainItem]
      after: SorobitOnChainItem
      perks: PilotTelegramPerks
      txHash?: string
    }

type EvoPhase = 'anticipate' | 'morph' | 'revealed'

function findFrameTrait(item: SorobitOnChainItem): string | null {
  const found = item.attributes.find(
    (a) => a.trait_type.toLowerCase() === 'frame',
  )
  return found ? String(found.value) : null
}

/**
 * Minimalist retro Pokémon-style on-chain evolution & forge reveal modal.
 * Transitions between real pre-tx and post-tx Soroban SVGs and highlights
 * exact frame, tier, XP, and generation upgrades.
 */
export function SorobitEvolutionModal({
  reveal,
  initialPhase = 'anticipate',
  onClose,
}: {
  reveal: SorobitEvolutionReveal
  initialPhase?: EvoPhase
  onClose: () => void
}) {
  const [phase, setPhase] = useState<EvoPhase>(initialPhase)
  const [morphShowAfter, setMorphShowAfter] = useState(false)
  const [replayNonce, setReplayNonce] = useState(0)

  useEffect(() => {
    if (initialPhase === 'revealed') return

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reducedMotion) {
      const immediate = window.setTimeout(() => setPhase('revealed'), 0)
      return () => window.clearTimeout(immediate)
    }

    const t1 = window.setTimeout(() => setPhase('morph'), 850)
    const blink = window.setInterval(
      () => setMorphShowAfter((prev) => !prev),
      150,
    )
    const t2 = window.setTimeout(() => {
      window.clearInterval(blink)
      setMorphShowAfter(true)
      setPhase('revealed')
    }, 2050)

    return () => {
      window.clearTimeout(t1)
      window.clearTimeout(t2)
      window.clearInterval(blink)
    }
  }, [reveal, initialPhase, replayNonce])

  const { after, perks, txHash } = reveal
  const afterRealm = getRealmForItem(after)
  const afterTier = nextTierProgress(after.xpScore, after.rankTier)
  const afterFrame = findFrameTrait(after) ?? afterTier.currentTierName

  const isForge = reveal.kind === 'forge'
  const syncBefore = reveal.kind === 'sync' ? reveal.before : null
  const forgeParents = reveal.kind === 'forge' ? reveal.parents : null
  const beforeTier = syncBefore
    ? nextTierProgress(syncBefore.xpScore, syncBefore.rankTier)
    : null
  const beforeFrame = syncBefore
    ? (findFrameTrait(syncBefore) ?? beforeTier?.currentTierName ?? 'OriginHUD')
    : null

  const tierUp = syncBefore
    ? after.rankTier > syncBefore.rankTier
    : forgeParents
      ? after.rankTier >
        Math.max(forgeParents[0].rankTier, forgeParents[1].rankTier)
      : false
  const xpDelta = syncBefore
    ? Math.max(0, after.xpScore - syncBefore.xpScore)
    : forgeParents
      ? Math.max(
          0,
          after.xpScore -
            (forgeParents[0].xpScore + forgeParents[1].xpScore),
        )
      : 0

  const headline = forgeParents
    ? phase === 'revealed'
      ? `⚒️ Astral Forge Complete · #${after.tokenId}`
      : `Fusing #${forgeParents[0].tokenId} + #${forgeParents[1].tokenId}…`
    : phase === 'revealed'
      ? tierUp
        ? `✨ Sorobit #${after.tokenId} Evolved!`
        : `⚡ Sorobit #${after.tokenId} Synced!`
      : tierUp || after.rankTier > (syncBefore?.rankTier ?? 0)
        ? `What? Sorobit #${after.tokenId} is evolving!`
        : `Syncing Sorobit #${after.tokenId} on-chain…`

  const subline = isForge
    ? phase === 'revealed'
      ? `Born ${generationLabel(after)} in ${afterRealm.name} with +${xpDelta} Forge Bonus XP and 1 Capsule slot freed.`
      : 'Burning 2 parent Sorobits to forge a higher-generation DNA on Stellar Soroban…'
    : phase === 'revealed'
      ? tierUp
        ? `Upgraded to ${afterTier.currentTierName} (Tier ${after.rankTier}) — new pixel shield burned into token_uri(${after.tokenId})!`
        : `+${xpDelta} XP recorded on-chain from your Stellar Launchpad activity.`
      : 'Reading verified Launchpad telemetry and updating your on-chain SVG frame…'

  const stageImgSrc =
    phase === 'anticipate'
      ? syncBefore
        ? syncBefore.animatedDataUrl
        : forgeParents
          ? forgeParents[0].animatedDataUrl
          : after.animatedDataUrl
      : phase === 'morph'
        ? morphShowAfter
          ? after.animatedDataUrl
          : syncBefore
            ? syncBefore.imageDataUrl
            : forgeParents
              ? forgeParents[1].imageDataUrl
              : after.imageDataUrl
        : after.animatedDataUrl

  const displayTraits = after.attributes
    .filter((a) =>
      ['faction', 'suit', 'visor', 'relic', 'aura'].includes(
        a.trait_type.toLowerCase(),
      ),
    )
    .slice(0, 4)

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="sorobit-evolution-title"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[#0B1433]/85 p-4 backdrop-blur-md overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="relative my-auto w-full max-w-md overflow-hidden rounded-3xl border border-[#F5C928]/55 bg-gradient-to-br from-[#172C69] via-[#0B1433] to-[#8050C8]/30 p-5 sm:p-6 shadow-2xl shadow-[#8050C8]/25 text-center space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close evolution popup"
          className="absolute right-3 top-3 flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#A58BE0]/35 bg-[#0B1433]/85 text-base text-[#C8CBE8] hover:border-[#A58BE0]/70 hover:text-[#F8FAFF] transition-colors"
        >
          ×
        </button>

        {/* Retro Pixel Evolution Stage */}
        <div className="relative mx-auto flex h-36 w-64 items-center justify-center">
          <div
            className={`absolute h-32 w-32 rounded-full blur-xl transition-all duration-500 ${
              phase === 'morph'
                ? 'bg-[#A58BE0]/45 scale-125'
                : phase === 'revealed'
                  ? 'bg-[#F5C928]/25 scale-100'
                  : 'bg-[#8050C8]/30 animate-pulse'
            }`}
          />
          {phase !== 'revealed' ? (
            <div className="absolute h-28 w-28 rounded-full border border-[#A58BE0]/50 animate-ping" />
          ) : null}

          <span
            aria-hidden="true"
            className="animate-confetti-float absolute left-4 top-2 text-lg"
          >
            {isForge ? '⚒️' : '✨'}
          </span>
          <span
            aria-hidden="true"
            className="animate-confetti-float absolute right-5 top-1 text-lg"
          >
            ⚡
          </span>
          <span
            aria-hidden="true"
            className="animate-confetti-float absolute left-6 bottom-2 text-base"
          >
            🧬
          </span>

          {forgeParents && phase === 'anticipate' ? (
            <div className="relative z-10 flex items-center gap-3">
              {forgeParents.map((p) => (
                <div
                  key={p.tokenId}
                  className="animate-evo-shake rounded-2xl border-2 border-[#A58BE0]/70 bg-[#0B1433] p-1.5 shadow-lg"
                >
                  <img
                    src={p.imageDataUrl}
                    alt={p.name}
                    width={64}
                    height={64}
                    className="pixel-art h-16 w-16 rounded-xl"
                  />
                </div>
              ))}
            </div>
          ) : (
            <div
              className={`relative z-10 rounded-2xl border-2 bg-[#0B1433] p-2 shadow-xl transition-colors ${
                phase === 'revealed'
                  ? 'animate-evo-pop border-[#F5C928]/85 shadow-[#F5C928]/25'
                  : phase === 'morph'
                    ? 'animate-evo-flash border-[#A58BE0] shadow-[#A58BE0]/40'
                    : 'animate-evo-shake border-[#8050C8]/80 shadow-[#8050C8]/30'
              }`}
            >
              <img
                src={stageImgSrc}
                alt={after.name}
                width={96}
                height={96}
                className="pixel-art h-24 w-24 rounded-xl"
              />
            </div>
          )}
        </div>

        {/* Retro Dialog Caption */}
        <div className="space-y-1.5">
          <span className="inline-flex items-center gap-1 rounded-full bg-[#F5C928] px-3 py-0.5 text-[10px] font-black uppercase tracking-wider text-[#101D47] tabular-nums">
            {isForge
              ? `Gen ${after.generation} Ascended`
              : tierUp
                ? `Shield Tier ${after.rankTier} Unlocked`
                : 'On-Chain Epigenetics'}
          </span>
          <h2
            id="sorobit-evolution-title"
            className="text-lg sm:text-xl font-extrabold text-[#F8FAFF] tabular-nums"
          >
            {headline}
          </h2>
          <p className="text-xs text-[#C8CBE8] leading-relaxed">{subline}</p>
        </div>

        {/* Real Before -> After Visual & Stats Diff */}
        {phase === 'revealed' ? (
          <div className="rounded-2xl border border-[#A58BE0]/25 bg-[#0B1433]/80 p-3.5 text-left text-xs space-y-3">
            {/* Mini Visual Comparison */}
            <div className="flex items-center justify-between gap-2 rounded-xl border border-[#A58BE0]/25 bg-[#172C69]/55 px-3 py-2">
              {syncBefore ? (
                <div className="flex items-center gap-2">
                  <img
                    src={syncBefore.imageDataUrl}
                    alt={`Before #${syncBefore.tokenId}`}
                    width={40}
                    height={40}
                    className="pixel-art h-10 w-10 rounded-lg border border-[#A58BE0]/30 opacity-80"
                  />
                  <div>
                    <p className="text-[10px] uppercase text-[#C8CBE8]/70">
                      Before
                    </p>
                    <p className="font-mono text-[11px] text-[#C8CBE8] tabular-nums">
                      Tier {syncBefore.rankTier} · {syncBefore.xpScore} XP
                    </p>
                  </div>
                </div>
              ) : forgeParents ? (
                <div className="flex items-center gap-1.5">
                  {forgeParents.map((p) => (
                    <img
                      key={p.tokenId}
                      src={p.imageDataUrl}
                      alt={`Parent #${p.tokenId}`}
                      width={34}
                      height={34}
                      className="pixel-art h-8 w-8 rounded-lg border border-[#A58BE0]/30 opacity-75"
                    />
                  ))}
                  <span className="font-mono text-[10px] text-[#C8CBE8]/80">
                    Burned
                  </span>
                </div>
              ) : null}

              <span className="font-mono text-sm font-black text-[#F5C928]">
                →
              </span>

              <div className="flex items-center gap-2 text-right">
                <div>
                  <p className="text-[10px] uppercase text-emerald-400 font-bold">
                    After
                  </p>
                  <p className="font-mono text-[11px] font-bold text-[#F8FAFF] tabular-nums">
                    Tier {after.rankTier} · {after.xpScore} XP
                  </p>
                </div>
                <img
                  src={after.imageDataUrl}
                  alt={`After #${after.tokenId}`}
                  width={40}
                  height={40}
                  className="pixel-art h-10 w-10 rounded-lg border border-[#F5C928]/70"
                />
              </div>
            </div>

            {/* What Changed Pills */}
            <div className="space-y-1.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#A58BE0]">
                What Changed On-Chain
              </p>
              <div className="flex flex-wrap gap-1.5">
                {syncBefore ? (
                  <>
                    <span className="rounded-lg border border-emerald-400/45 bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-300 tabular-nums">
                      {`+${xpDelta} XP`}
                    </span>
                    <span className="rounded-lg border border-[#A58BE0]/40 bg-[#8050C8]/25 px-2 py-0.5 font-mono text-[11px] text-[#F8FAFF]">
                      {`${beforeFrame} → ${afterFrame}`}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="rounded-lg border border-[#F5C928]/50 bg-[#F5C928]/15 px-2 py-0.5 font-mono text-[11px] font-bold text-[#F5C928] tabular-nums">
                      {generationLabel(after)}
                    </span>
                    <span className="rounded-lg border border-emerald-400/45 bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-300 tabular-nums">
                      {`+${xpDelta} Forge Bonus XP`}
                    </span>
                    <span className="rounded-lg border border-[#A58BE0]/40 bg-[#172C69]/75 px-2 py-0.5 font-mono text-[11px] text-[#C8CBE8] tabular-nums">
                      +1 Capsule Slot Freed
                    </span>
                  </>
                )}
              </div>
            </div>

            {/* New Value & Perks */}
            <div className="space-y-1 border-t border-[#A58BE0]/20 pt-2 text-[11px] text-[#C8CBE8]">
              <p className="tabular-nums">
                <strong className="text-[#A58BE0]">On-Chain SVG &amp; Rarity:</strong>{' '}
                {afterTier.currentTierName} (Tier {after.rankTier}/4 ·{' '}
                {afterFrame} frame)
              </p>
              <p>
                <strong className="text-[#F5C928]">Pilot Value:</strong>{' '}
                {perks.chatTitle} · {perks.sprintMultiplier} Sprint Boost
                {perks.vipAlphaAccess ? ' · VIP Alpha' : ''}
              </p>
              {displayTraits.length > 0 ? (
                <p className="text-[#C8CBE8]/80">
                  <strong className="text-[#F8FAFF]">Traits:</strong>{' '}
                  {displayTraits
                    .map((t) => formatCollectorTrait(t.trait_type, t.value))
                    .join(' · ')}
                </p>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-[#A58BE0]/25 bg-[#0B1433]/75 px-3 py-2 font-mono text-[11px] text-[#A58BE0]">
            {phase === 'anticipate'
              ? '▸ Locking pre-evolution snapshot…'
              : '▸ Re-rendering 32×32 on-chain SVG shield…'}
          </div>
        )}

        {/* CTAs */}
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          {phase !== 'revealed' ? (
            <button
              type="button"
              onClick={() => setPhase('revealed')}
              className="min-h-[44px] flex-1 rounded-2xl border border-[#A58BE0]/35 bg-[#172C69]/75 px-4 py-2 text-xs font-bold text-[#F8FAFF] hover:border-[#A58BE0]/65 transition"
            >
              Skip Animation →
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] flex-1 rounded-2xl bg-[#F5C928] px-4 py-2 text-xs font-black text-[#101D47] shadow-lg hover:brightness-105 transition"
              >
                🎉 Awesome!
              </button>
              <button
                type="button"
                onClick={() => {
                  setPhase('anticipate')
                  setMorphShowAfter(false)
                  setReplayNonce((n) => n + 1)
                }}
                className="min-h-[44px] rounded-2xl border border-[#A58BE0]/40 bg-[#8050C8]/25 px-3.5 py-2 text-xs font-bold text-[#F8FAFF] hover:bg-[#8050C8]/40 transition"
              >
                ▶ Replay
              </button>
              <button
                type="button"
                onClick={() =>
                  shareToTelegram(
                    isForge
                      ? `⚒️ Just forged ${generationLabel(after)} Sorobit #${after.tokenId} (${afterTier.currentTierName} · ${after.xpScore} XP) on AstroGate!`
                      : `✨ My Sorobit #${after.tokenId} evolved to ${afterTier.currentTierName} (Tier ${after.rankTier} · ${after.xpScore} XP) on AstroGate!`,
                    telegramMiniAppUrl('sorobits'),
                  )
                }
                className="min-h-[44px] rounded-2xl border border-[#A58BE0]/35 bg-[#172C69]/75 px-3.5 py-2 text-xs font-semibold text-[#C8CBE8] hover:border-[#A58BE0]/65 hover:text-[#F8FAFF] transition"
              >
                📤 Share
              </button>
            </>
          )}
        </div>

        {txHash ? (
          <a
            href={explorerTxUrl(txHash)}
            target="_blank"
            rel="noreferrer"
            className="inline-block text-[11px] font-mono text-[#A58BE0] hover:text-[#F8FAFF] hover:underline"
          >
            Verify evolution on Stellar Explorer ↗
          </a>
        ) : null}
      </div>
    </div>
  )
}
