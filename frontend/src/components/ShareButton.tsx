import { BRAND } from '../lib/brand'
import { useCopy } from '../hooks/useCopy'
import { getTelegramWebApp, shareToTelegram } from '../lib/telegram'

type Props = {
  text: string
  url: string
  label?: string
  compact?: boolean
}

export function ShareButton({ text, url, label = 'Share 🎉', compact = false }: Props) {
  const { copied, copy } = useCopy()

  async function onShare() {
    if (getTelegramWebApp()) {
      shareToTelegram(text, url)
      return
    }
    const nav = typeof navigator !== 'undefined' ? navigator : undefined
    if (nav?.share) {
      try {
        await nav.share({ title: `${BRAND.name} ${BRAND.emoji}`, text, url })
        return
      } catch {
        return
      }
    }
    if (nav?.clipboard) {
      await copy(`${text} ${url}`)
    }
  }

  return (
    <button
      type="button"
      onClick={() => void onShare()}
      className={
        compact
          ? 'min-h-[44px] shrink-0 rounded-xl border border-[#A58BE0]/35 bg-[#8050C8]/20 px-3 py-1.5 text-xs font-semibold text-[#F8FAFF] hover:border-[#A58BE0]/65 hover:bg-[#8050C8]/35 transition'
          : 'min-h-[44px] rounded-xl border border-[#A58BE0]/35 bg-[#8050C8]/20 px-3.5 py-2 text-xs font-semibold text-[#F8FAFF] hover:border-[#A58BE0]/65 hover:bg-[#8050C8]/35 transition'
      }
    >
      {copied ? 'Link copied ✓' : label}
    </button>
  )
}
