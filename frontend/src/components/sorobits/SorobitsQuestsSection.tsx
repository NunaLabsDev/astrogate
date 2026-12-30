import { Link } from 'react-router'
import type { QuestProgressSummary } from '../../../worker/quests'
import { SOROBITS_CONTRACT_ID, SOROBITS_WASM_HASH } from '../../lib/network'
import { COSMIC_REALMS } from '../../lib/sorobits'

export interface BonusBadgeItem {
  id: string
  emoji: string
  title: string
  criteria: string
}

export function SorobitsQuestsSection({
  bonusBadges,
  inspectedAddress,
  questProgress,
  claimedSet,
  isOwnerSession,
  anyBusy,
  claimingArchetype,
  onClaimQuestBadge,
}: {
  bonusBadges: readonly BonusBadgeItem[]
  inspectedAddress: string | null
  questProgress: QuestProgressSummary
  claimedSet: Set<number>
  isOwnerSession: boolean
  anyBusy: boolean
  claimingArchetype: number | null
  onClaimQuestBadge: (archetypeId: number, title: string) => void
}) {
  return (
    <>
      {/* Compact Bonus Milestone Unlocks */}
      <div className="pt-2 border-t border-[#A58BE0]/20 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[#F8FAFF]">
              ✨ Bonus Milestone Sorobits
            </h3>
            <p className="text-xs text-[#C8CBE8]/75">
              Unlocked automatically as you trade.
            </p>
          </div>
          <Link
            to="/market"
            className="inline-flex min-h-[44px] items-center text-xs font-semibold text-[#F5C928] hover:underline"
          >
            Explore Market →
          </Link>
        </div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {bonusBadges.map((badge, idx) => {
            const archetypeId = idx + 2
            const unlocked = Boolean(
              inspectedAddress &&
                questProgress.unlocked[badge.id as keyof QuestProgressSummary['unlocked']],
            )
            const claimedOnChain = claimedSet.has(archetypeId)
            const canClaim = unlocked && !claimedOnChain && isOwnerSession
            return (
              <div
                key={badge.id}
                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs ${
                  claimedOnChain || unlocked
                    ? 'border-emerald-500/35 bg-emerald-950/20'
                    : 'border-[#A58BE0]/20 bg-[#0B1433]/80'
                }`}
              >
                <div className="min-w-0">
                  <p className="truncate font-semibold text-[#F8FAFF]">
                    {badge.emoji} {badge.title}
                  </p>
                  <p className="truncate text-[11px] text-[#A58BE0]/75">
                    {badge.criteria}
                  </p>
                </div>
                {claimedOnChain ? (
                  <span className="shrink-0 font-mono text-[10px] font-bold text-emerald-300">
                    ✓ Claimed
                  </span>
                ) : canClaim ? (
                  <button
                    type="button"
                    disabled={anyBusy}
                    onClick={() => onClaimQuestBadge(archetypeId, badge.title)}
                    className="min-h-[44px] shrink-0 rounded-xl bg-[#F5C928] px-3 py-1.5 text-[11px] font-extrabold text-[#101D47] hover:brightness-105 disabled:opacity-50 transition"
                  >
                    {claimingArchetype === archetypeId ? '…' : 'Claim'}
                  </button>
                ) : (
                  <span className="shrink-0 text-[10px] text-[#A58BE0]/60">
                    {unlocked ? 'Ready' : 'Locked'}
                  </span>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </>
  )
}

export function SorobitsPendingCommitBanner({
  hasCapsule,
  hasForge,
  hasCapsuleEntropy,
  hasForgeEntropy,
  anyBusy,
  onFinalize,
}: {
  hasCapsule: boolean
  hasForge: boolean
  hasCapsuleEntropy: boolean
  hasForgeEntropy: boolean
  anyBusy: boolean
  onFinalize: (kind: 'capsule' | 'forge') => void
}) {
  if (!hasCapsule && !hasForge) return null
  return (
    <section
      role="status"
      className="rounded-2xl border border-[#F5C928]/40 bg-[#F5C928]/10 p-4 space-y-2.5"
    >
      <p className="text-sm font-bold text-[#F5C928]">
        Pending Sorobits Commit Detected
      </p>
      <p className="text-xs text-[#F8FAFF]/90 leading-relaxed">
        An interrupted {hasCapsule ? 'Capsule' : 'Forge'} commit is active on-chain.
        Finalize it after expiry (or resume from the same device if local entropy is saved) so nothing stays locked.
      </p>
      <div className="flex flex-wrap gap-2">
        {hasCapsule && (
          <button
            type="button"
            disabled={anyBusy}
            onClick={() => onFinalize('capsule')}
            className="min-h-[44px] rounded-xl bg-[#F5C928] px-3.5 py-2 text-xs font-extrabold text-[#101D47] hover:brightness-105 disabled:opacity-60"
          >
            {hasCapsuleEntropy
              ? 'Finalize / Recover Capsule Commit'
              : 'Finalize Expired Capsule Commit'}
          </button>
        )}
        {hasForge && (
          <button
            type="button"
            disabled={anyBusy}
            onClick={() => onFinalize('forge')}
            className="min-h-[44px] rounded-xl bg-[#F5C928] px-3.5 py-2 text-xs font-extrabold text-[#101D47] hover:brightness-105 disabled:opacity-60"
          >
            {hasForgeEntropy
              ? 'Finalize / Recover Forge Commit'
              : 'Finalize Expired Forge Commit'}
          </button>
        )}
      </div>
    </section>
  )
}

export function SorobitsRealmsSection() {
  return (
    <section className="liquid-glass-card rounded-2xl p-4 sm:p-6">
      <details>
        <summary className="flex min-h-[44px] cursor-pointer select-none items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-[#F8FAFF]">
            ✨ 7 Cosmic Realms
          </h2>
          <span className="rounded-full border border-[#A58BE0]/30 bg-[#0B1433]/75 px-2.5 py-0.5 font-mono text-[11px] tabular-nums text-[#C8CBE8]">
            7 realms
          </span>
        </summary>

        <p className="mt-2 text-xs text-[#C8CBE8]/75">
          Every Sorobit belongs to one of seven Stellar realms — shaping its palette and rare gear.
        </p>

        <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
          {COSMIC_REALMS.map((realm) => (
            <div
              key={realm.name}
              className={`rounded-xl border bg-gradient-to-br p-3 ${realm.accent}`}
            >
              <p className={`text-xs font-bold ${realm.badge}`}>{realm.name}</p>
              <p className="mt-0.5 text-[11px] font-medium text-[#F8FAFF]/90">
                {realm.tagline}
              </p>
              <p className="mt-1.5 text-[11px] text-[#C8CBE8]/80 leading-snug">
                {realm.description}
              </p>
            </div>
          ))}
        </div>

        <p className="mt-4 font-mono text-[11px] text-[#A58BE0]/70 break-all">
          Sorobits Contract: {SOROBITS_CONTRACT_ID} · WASM: {SOROBITS_WASM_HASH}
        </p>
      </details>
    </section>
  )
}
