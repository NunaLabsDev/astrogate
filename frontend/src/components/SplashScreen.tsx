import { useEffect, useState } from 'react'

const SPLASH_STORAGE_KEY = 'astrogate_splash_seen_v1'
const FADE_DELAY_MS = 1050
const UNMOUNT_DELAY_MS = 1350

const SHOWCASE_NFTS = [
  { src: '/badges/pioneer.png', label: 'Pioneer #00' },
  { src: '/badges/graduate.png', label: 'Graduate' },
  { src: '/badges/legend.png', label: 'Legend' },
] as const

type SplashPhase = 'show' | 'fade' | 'done'

function resolveInitialSplashPhase(): SplashPhase {
  if (typeof window === 'undefined') return 'done'
  try {
    if (window.sessionStorage?.getItem(SPLASH_STORAGE_KEY) === '1') {
      return 'done'
    }
    window.sessionStorage?.setItem(SPLASH_STORAGE_KEY, '1')
  } catch {
    // Restricted webview storage: fall back to showing splash cleanly once per mount.
  }
  return 'show'
}

/**
 * Curated Mini App startup splash showing Sorobits NFTs once per browser session.
 */
export function SplashScreen() {
  const [initialPhase] = useState<SplashPhase>(resolveInitialSplashPhase)
  const [phase, setPhase] = useState<SplashPhase>(initialPhase)

  useEffect(() => {
    if (initialPhase === 'done') return
    const fadeTimer = window.setTimeout(() => setPhase('fade'), FADE_DELAY_MS)
    const doneTimer = window.setTimeout(() => setPhase('done'), UNMOUNT_DELAY_MS)
    return () => {
      window.clearTimeout(fadeTimer)
      window.clearTimeout(doneTimer)
    }
  }, [initialPhase])

  if (phase === 'done') return null

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading AstroGate Mini App"
      onClick={() => setPhase('done')}
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#0B1433]/95 backdrop-blur-md px-6 transition-opacity duration-300 ${
        phase === 'fade' ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <div className="liquid-glass-card relative flex w-full max-w-sm flex-col items-center rounded-3xl p-6 text-center shadow-2xl shadow-[#8050C8]/25">
        <div className="mb-4 flex items-center justify-center gap-3">
          {SHOWCASE_NFTS.map((nft, index) => (
            <div
              key={nft.label}
              className={`rounded-2xl border bg-[#0B1433]/90 p-1.5 shadow-lg ${
                index === 1
                  ? 'scale-110 border-[#F5C928]/60 shadow-[#F5C928]/20'
                  : 'border-[#A58BE0]/20 opacity-90'
              }`}
            >
              <img
                src={nft.src}
                alt={nft.label}
                width={56}
                height={56}
                className="pixel-art h-14 w-14 rounded-xl"
              />
            </div>
          ))}
        </div>

        <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#A58BE0]">
          Sorobits · SEP-50 · Stellar Soroban
        </p>
        <h2 className="mt-1.5 text-2xl font-black tracking-tight text-[#F8FAFF]">
          AstroGate
        </h2>
        <p className="mt-1 text-xs text-[#A58BE0]/80">
          Fair-Flywheel v4.5 · 7Y LP Lock · Stellar Soroban
        </p>

        <div className="mt-5 h-1.5 w-full overflow-hidden rounded-full bg-[#172C69]/80">
          <div className="h-full w-2/3 animate-pulse rounded-full bg-gradient-to-r from-[#8050C8] via-[#F5C928] to-[#F15A24]" />
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            setPhase('done')
          }}
          className="mt-4 inline-flex min-h-[44px] items-center rounded-xl px-4 text-xs font-semibold text-[#A58BE0] hover:text-[#F8FAFF] transition-colors"
        >
          Tap anywhere to enter →
        </button>
      </div>
    </div>
  )
}
