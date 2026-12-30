import {
  activityLabel,
  activitySummary,
  exportActivityAsCsv,
  exportActivityAsJson,
  triggerDownload,
  useActivity,
  type ActivityEntry,
  type ActivityKind,
} from '../store/activity'
import { shortAddress } from '../lib/format'
import { explorerTxUrl } from '../lib/explorer'

const KIND_CLASSES: Record<ActivityKind, string> = {
  create: 'border-emerald-800 bg-emerald-950/40 text-emerald-300',
  'add-liquidity': 'border-teal-800 bg-teal-950/40 text-teal-300',
  'remove-liquidity': 'border-amber-800 bg-amber-950/40 text-amber-300',
  swap: 'border-[#A58BE0]/40 bg-[#8050C8]/25 text-[#A58BE0]',
  transfer: 'border-[#A58BE0]/30 bg-[#172C69]/70 text-[#F8FAFF]',
  mint: 'border-emerald-800 bg-emerald-950/40 text-emerald-300',
  burn: 'border-rose-800 bg-rose-950/40 text-rose-300',
}

function formatWhen(at: number): string {
  return new Date(at).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function ActivityRow({ entry }: { entry: ActivityEntry }) {
  return (
    <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${KIND_CLASSES[entry.kind]}`}
          >
            {activityLabel(entry.kind)}
          </span>
          <span
            className={`text-[11px] ${
              entry.status === 'failed' ? 'text-rose-300' : 'text-emerald-400'
            }`}
          >
            {entry.status === 'failed' ? 'failed' : 'ok'}
          </span>
          <span className="font-mono text-[11px] tabular-nums text-[#A58BE0]/70">
            {formatWhen(entry.at)}
          </span>
        </div>

        <p className="mt-1 break-words text-sm text-[#F8FAFF]">
          {activitySummary(entry)}
        </p>
        <p className="mt-0.5 text-xs text-[#A58BE0]/70">
          {entry.account ? `account ${shortAddress(entry.account)}` : 'local'} ·
          saved in this browser
        </p>
        {entry.error ? (
          <p className="mt-1 break-words text-xs text-rose-300">{entry.error}</p>
        ) : null}
      </div>

      {entry.hash ? (
        <a
          href={explorerTxUrl(entry.hash)}
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-[44px] shrink-0 items-center text-xs text-[#A58BE0] underline underline-offset-2 hover:text-[#F8FAFF]"
        >
          tx {shortAddress(entry.hash)} ↗
        </a>
      ) : null}
    </li>
  )
}

/**
 * Local transaction history signed from this browser. Not a replacement
 * for a global indexer: does not include other sessions, devices, or users.
 */
export function ActivityFeed({ limit = 20 }: { limit?: number }) {
  const entries = useActivity((state) => state.entries)
  const clear = useActivity((state) => state.clear)
  const visible = entries.slice(0, limit)

  function onClear() {
    if (window.confirm('Clear local activity for this browser?')) {
      clear()
    }
  }

  function onExportCsv() {
    const csv = exportActivityAsCsv(entries)
    triggerDownload(csv, `astrogate-activity-${Date.now()}.csv`, 'text/csv')
  }

  function onExportJson() {
    const json = exportActivityAsJson(entries)
    triggerDownload(
      json,
      `astrogate-activity-${Date.now()}.json`,
      'application/json',
    )
  }

  return (
    <section className="liquid-glass-card rounded-2xl p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-[#F8FAFF]">Recent Activity</h2>
          <p className="mt-1 text-xs text-[#A58BE0]/75">
            Transactions signed from this browser. Stored locally, zero
            backend.
          </p>
        </div>
        {entries.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onExportCsv}
              title="Download CSV spreadsheet"
              className="min-h-[44px] rounded-xl border border-[#A58BE0]/25 bg-[#172C69]/55 px-3 py-1.5 text-xs text-[#F8FAFF] hover:border-[#A58BE0]/55 hover:bg-[#172C69]/80"
            >
              📥 Export CSV
            </button>
            <button
              type="button"
              onClick={onExportJson}
              title="Download JSON record"
              className="min-h-[44px] rounded-xl border border-[#A58BE0]/25 bg-[#172C69]/55 px-3 py-1.5 text-xs text-[#F8FAFF] hover:border-[#A58BE0]/55 hover:bg-[#172C69]/80"
            >
              {'{ }'} JSON
            </button>
            <button
              type="button"
              onClick={onClear}
              className="min-h-[44px] rounded-xl border border-rose-500/40 bg-rose-950/30 px-3 py-1.5 text-xs text-rose-300 hover:border-rose-400 hover:text-rose-100"
            >
              Clear
            </button>
          </div>
        ) : null}
      </div>

      {visible.length === 0 ? (
        <p className="mt-4 rounded-xl border border-dashed border-[#A58BE0]/25 bg-[#0B1433]/80 p-4 text-sm text-[#A58BE0]/85">
          No activity recorded yet. Launch a token, add liquidity, execute a swap, or
          transfer tokens to see it here.
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-[#A58BE0]/15">
          {visible.map((entry) => (
            <ActivityRow key={entry.id} entry={entry} />
          ))}
        </ul>
      )}

      {entries.length > visible.length ? (
        <p className="mt-3 text-xs tabular-nums text-[#A58BE0]/70">
          Showing latest {visible.length} of {entries.length}. Up to 200
          transactions kept locally.
        </p>
      ) : null}
    </section>
  )
}
