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
      className="rounded-xl border border-amber-500/35 bg-amber-950/15 p-4 space-y-3"
    >
      <div>
        <p className="text-sm font-bold text-amber-200">
          ⚒️ Astral Forge (2 → 1 Ascended Gen+1)
        </p>
        <p className="text-xs text-slate-400">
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
          className="min-h-[44px] min-w-[160px] flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 disabled:opacity-50"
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
        <span className="font-mono text-xs font-bold text-amber-300">+</span>
        <select
          aria-label="Second Sorobit to burn"
          disabled={anyBusy}
          value={String(resolvedForgeIds[1] ?? '')}
          onChange={(e) => {
            onChangeSelection([forgeSelection[0], e.target.value])
            onClearConfirm()
          }}
          className="min-h-[44px] min-w-[160px] flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 disabled:opacity-50"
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
              className="min-h-[44px] rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 disabled:opacity-50 transition"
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
            className="min-h-[44px] rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50 transition"
          >
            {forging ? 'Forging…' : '🔥 Burn 2 & Forge Gen+1'}
          </button>
        )}
      </div>
    </div>
  )
}
