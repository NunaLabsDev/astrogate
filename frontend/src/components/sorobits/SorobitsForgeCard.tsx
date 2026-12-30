import { getRealmForItem, type SorobitOnChainItem } from '../../lib/sorobits'

export function SorobitsForgeCard({
  tradeableOwned,
  resolvedForgeIds,
  forgeSelection,
  confirmForgePair,
  anyBusy,
  forging,
  onChangeSelection,
  onClearConfirm,
  onForgeAscend,
}: {
  tradeableOwned: SorobitOnChainItem[]
  resolvedForgeIds: [number | null, number | null]
  forgeSelection: [string, string]
  confirmForgePair: string | null
  anyBusy: boolean
  forging: boolean
  onChangeSelection: (next: [string, string]) => void
  onClearConfirm: () => void
  onForgeAscend: () => void
}) {
  if (tradeableOwned.length < 2) return null

  return (
    <div
      id="astral-forge"
      className="rounded-2xl border border-[#F5C928]/35 bg-[#F5C928]/10 p-4 space-y-3"
    >
      <div>
        <p className="text-sm font-bold text-[#F5C928]">
          ⚒️ Astral Forge (2 → 1 Ascended Gen+1)
        </p>
        <p className="text-xs text-[#A58BE0]/85">
          Combine any 2 tradeable Sorobits to forge 1 higher-generation pilot (+500 bonus XP, +1 Shield Tier, and 1 freed Capsule slot).
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="First Sorobit to burn"
          disabled={anyBusy}
          value={String(resolvedForgeIds[0] ?? '')}
          onChange={(e) => {
            onChangeSelection([e.target.value, forgeSelection[1]])
            onClearConfirm()
          }}
          className="min-h-[44px] min-w-[160px] flex-1 rounded-xl border border-[#A58BE0]/30 bg-[#0B1433]/90 px-3 py-2 font-mono text-base sm:text-xs text-[#F8FAFF] disabled:opacity-50"
        >
          {tradeableOwned.map((t) => (
            <option
              key={t.tokenId}
              value={String(t.tokenId)}
              disabled={t.tokenId === resolvedForgeIds[1]}
            >
              #{t.tokenId} · {getRealmForItem(t).name} (Gen {t.generation} · {t.xpScore} XP)
            </option>
          ))}
        </select>
        <span className="font-mono text-xs font-bold text-[#F5C928]">+</span>
        <select
          aria-label="Second Sorobit to burn"
          disabled={anyBusy}
          value={String(resolvedForgeIds[1] ?? '')}
          onChange={(e) => {
            onChangeSelection([forgeSelection[0], e.target.value])
            onClearConfirm()
          }}
          className="min-h-[44px] min-w-[160px] flex-1 rounded-xl border border-[#A58BE0]/30 bg-[#0B1433]/90 px-3 py-2 font-mono text-base sm:text-xs text-[#F8FAFF] disabled:opacity-50"
        >
          {tradeableOwned.map((t) => (
            <option
              key={t.tokenId}
              value={String(t.tokenId)}
              disabled={t.tokenId === resolvedForgeIds[0]}
            >
              #{t.tokenId} · {getRealmForItem(t).name} (Gen {t.generation} · {t.xpScore} XP)
            </option>
          ))}
        </select>
        {confirmForgePair === `${resolvedForgeIds[0]}:${resolvedForgeIds[1]}` &&
        resolvedForgeIds[0] !== null &&
        resolvedForgeIds[1] !== null ? (
          <>
            <button
              type="button"
              disabled={anyBusy}
              onClick={onForgeAscend}
              className="min-h-[44px] rounded-xl bg-rose-500 px-4 py-2 text-xs font-bold text-white hover:bg-rose-400 disabled:opacity-50 transition"
            >
              {forging
                ? 'Forging…'
                : `⚠️ Confirm Burn #${resolvedForgeIds[0]} & #${resolvedForgeIds[1]}`}
            </button>
            <button
              type="button"
              disabled={anyBusy}
              onClick={onClearConfirm}
              className="min-h-[44px] rounded-xl border border-[#A58BE0]/30 bg-[#172C69]/55 px-3 py-2 text-xs font-semibold text-[#F8FAFF] hover:bg-[#172C69]/80 disabled:opacity-50 transition"
            >
              Cancel
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={
              anyBusy ||
              resolvedForgeIds[0] === null ||
              resolvedForgeIds[1] === null ||
              resolvedForgeIds[0] === resolvedForgeIds[1]
            }
            onClick={onForgeAscend}
            className="min-h-[44px] rounded-xl bg-[#F5C928] px-4 py-2 text-xs font-extrabold text-[#101D47] hover:brightness-105 disabled:opacity-50 transition"
          >
            {forging ? 'Forging…' : '🔥 Burn 2 & Forge Gen+1'}
          </button>
        )}
      </div>
    </div>
  )
}
