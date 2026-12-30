import {
  buildAstroDexMarketUrl,
  buildAstroDexXrayUrl,
  buildAstroWalletDropUrl,
} from '../../lib/ecosystem'
import { openTelegramDeepLink } from '../../lib/telegram'

export function TokenEcosystemBar({
  tokenId,
  symbol,
  pairId,
  isGraduated,
}: {
  tokenId: string
  symbol?: string
  pairId?: string | null
  isGraduated: boolean
}) {
  const xrayUrl = buildAstroDexXrayUrl(tokenId)
  const dexUrl = buildAstroDexMarketUrl({
    ...(pairId ? { pairId } : { tokenId }),
  })
  const dropUrl = buildAstroWalletDropUrl()

  return (
    <div
      aria-label="Astro Nuna Ecosystem Actions"
      className="flex flex-wrap items-center gap-2 pt-1"
    >
      <a
        href={xrayUrl}
        target="_blank"
        rel="noreferrer"
        onClick={(e) => {
          e.preventDefault()
          openTelegramDeepLink(xrayUrl)
        }}
        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#A58BE0]/35 bg-[#8050C8]/20 px-3.5 text-xs font-bold text-[#F8FAFF] hover:bg-[#8050C8]/35 transition-colors"
      >
        <span>🔍 Forensic X-Ray (AstroDex)</span>
        <span aria-hidden="true">↗</span>
      </a>
      {isGraduated ? (
        <a
          href={dexUrl}
          target="_blank"
          rel="noreferrer"
          onClick={(e) => {
            e.preventDefault()
            openTelegramDeepLink(dexUrl)
          }}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#F15A24] px-3.5 text-xs font-extrabold text-white hover:brightness-110 transition-all"
        >
          <span>📈 Pro Chart on AstroDex</span>
          <span aria-hidden="true">↗</span>
        </a>
      ) : null}
      <a
        href={dropUrl}
        target="_blank"
        rel="noreferrer"
        onClick={(e) => {
          e.preventDefault()
          openTelegramDeepLink(dropUrl)
        }}
        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#F5C928]/45 bg-[#F5C928]/15 px-3.5 text-xs font-bold text-[#F5C928] hover:bg-[#F5C928]/25 transition-colors"
      >
        <span>🎁 Drop {symbol ? `$${symbol}` : 'Token'} in Group</span>
        <span aria-hidden="true">↗</span>
      </a>
    </div>
  )
}
