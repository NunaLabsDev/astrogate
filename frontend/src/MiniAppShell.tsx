import { useEffect } from 'react'
import { Link, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router'
import { WalletButton } from './components/WalletButton'
import { ScrollToTop } from './components/ScrollToTop'
import { OfflineBanner } from './components/OfflineBanner'
import { SplashScreen } from './components/SplashScreen'
import { ErrorBoundary, PageErrorFallback } from './components/ErrorBoundary'
import { HomePage } from './pages/HomePage'
import { MarketPage } from './pages/MarketPage'
import { DexPage } from './pages/DexPage'
import { TokenPage } from './pages/TokenPage'
import { PortfolioPage } from './pages/PortfolioPage'
import { SorobitsPage } from './pages/SorobitsPage'
import { CreatePage } from './pages/CreatePage'
import { DocsPage } from './pages/DocsPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { BRAND } from './lib/brand'
import { buildAstroWalletConnectUrl } from './lib/ecosystem'
import { NETWORK_NAME } from './lib/network'
import {
  initTelegramMiniApp,
  openTelegramDeepLink,
  readTelegramStartParam,
  syncTelegramBackButton,
  triggerTelegramHaptic,
} from './lib/telegram'
import { useWallet } from './store/wallet'

const MOBILE_NAV_ITEMS = [
  { to: '/', label: 'Market', icon: '🔥' },
  { to: '/dex', label: 'DEX', icon: '🎓' },
  { to: '/create', label: 'Launch', icon: '🚀' },
  { to: '/sorobits', label: 'Sorobits', icon: '🧬' },
  { to: '/portfolio', label: 'Portfolio', icon: '👛' },
] as const

const DESKTOP_NAV_ITEMS = [
  ...MOBILE_NAV_ITEMS,
  { to: '/docs', label: 'Docs', icon: '📘' },
] as const

function navLinkClass(active: boolean) {
  return `inline-flex min-h-[44px] items-center whitespace-nowrap rounded-xl px-3.5 text-xs sm:text-sm font-semibold transition-all border ${
    active
      ? 'bg-[#8050C8]/30 text-[#F8FAFF] border-[#A58BE0]/50'
      : 'text-[#C8CBE8] border-transparent hover:text-[#F8FAFF] hover:bg-white/[0.05]'
  }`
}

function mobileTabClass(active: boolean) {
  return `flex flex-1 min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-2xl px-1 py-1 text-[11px] font-semibold transition-colors border ${
    active
      ? 'bg-[#8050C8]/30 text-[#F8FAFF] border-[#A58BE0]/50'
      : 'text-[#C8CBE8]/80 hover:text-[#F8FAFF] border-transparent'
  }`
}

function NavItems({ mobile = false }: { mobile?: boolean }) {
  const { pathname } = useLocation()
  const items = mobile ? MOBILE_NAV_ITEMS : DESKTOP_NAV_ITEMS
  return (
    <>
      {items.map((item) => {
        const isMarketRoot = item.to === '/' && pathname === '/market'
        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            onClick={() => triggerTelegramHaptic('light')}
            className={({ isActive }) =>
              mobile
                ? mobileTabClass(isActive || isMarketRoot)
                : navLinkClass(isActive || isMarketRoot)
            }
          >
            {mobile ? (
              <>
                <span aria-hidden="true" className="text-sm leading-none">
                  {item.icon}
                </span>
                <span>{item.label}</span>
              </>
            ) : (
              item.label
            )}
          </NavLink>
        )
      })}
    </>
  )
}

export default function MiniAppShell({
  ssrPublicKey,
  sandboxMode = false,
}: {
  ssrPublicKey?: string
  sandboxMode?: boolean
} = {}) {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const storePublicKey = useWallet((state) => state.publicKey)
  const publicKey = storePublicKey ?? ssrPublicKey ?? null
  const pending = useWallet((state) => state.pending)
  const demoPending = useWallet((state) => state.demoPending)
  const walletError = useWallet((state) => state.error)
  const connect = useWallet((state) => state.connect)
  const startDemo = useWallet((state) => state.startDemo)
  const hydrateFromTelegramCloud = useWallet(
    (state) => state.hydrateFromTelegramCloud,
  )

  useEffect(() => {
    const { info, cleanup } = initTelegramMiniApp()
    if (info.isMiniApp) {
      void hydrateFromTelegramCloud()
      const startParam = readTelegramStartParam()
      if (startParam && pathname === '/') {
        if (/^C[A-Z2-7]{55}$/.test(startParam)) {
          void navigate(`/token/${startParam}`, { replace: true })
        } else if (startParam === 'market') {
          void navigate('/market', { replace: true })
        } else if (startParam === 'dex' || startParam === 'graduated') {
          void navigate('/dex', { replace: true })
        } else if (startParam === 'create' || startParam === 'launch') {
          void navigate('/create', { replace: true })
        } else if (startParam === 'portfolio' || startParam === 'wallet') {
          void navigate('/portfolio', { replace: true })
        } else if (startParam === 'sorobits' || startParam === 'nfts') {
          void navigate('/sorobits', { replace: true })
        } else if (startParam === 'docs' || startParam === 'audit') {
          void navigate('/docs', { replace: true })
        }
      }
    }
    return cleanup
    // Run once on Mini App mount to avoid overriding manual navigation
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    return syncTelegramBackButton(pathname !== '/', () => {
      if ((window.history.state as { idx?: number } | null)?.idx) {
        void navigate(-1)
      } else {
        void navigate('/')
      }
    })
  }, [pathname, navigate])

  const astroWalletUrl = buildAstroWalletConnectUrl('t-vault')

  return (
    <div className="min-h-[100dvh] text-[#F8FAFF] w-full max-w-full overflow-x-clip">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[110] focus:rounded-lg focus:bg-[#F5C928] focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-[#101D47]"
      >
        Skip to content
      </a>

      <OfflineBanner />

      <header className="sticky top-0 z-40 mx-auto max-w-5xl px-3 sm:px-4 tg-safe-top">
        <div className="liquid-glass-pill rounded-2xl px-3 py-1.5 sm:px-5 sm:py-2">
          <div className="flex items-center justify-between gap-2">
            <Link
              to="/"
              aria-label={`${BRAND.name} — Market`}
              className="flex min-h-[44px] min-w-0 shrink items-center gap-2 text-sm sm:text-lg font-bold tracking-tight text-[#F8FAFF] hover:text-[#F5C928] transition-colors"
            >
              <img
                src="/badges/pioneer.png"
                alt=""
                width={28}
                height={28}
                className="pixel-art h-7 w-7 shrink-0 rounded-lg border border-[#A58BE0]/40 bg-[#0B1433]/85"
              />
              <span className="truncate">{BRAND.name}</span>
              {sandboxMode && NETWORK_NAME !== 'mainnet' && (
                <span className="astro-pill-gold hidden sm:inline-flex px-2 py-0.5 text-[10px]">
                  Sandbox
                </span>
              )}
            </Link>

            <nav
              aria-label="Main navigation"
              className="hidden sm:flex items-center gap-1 rounded-2xl bg-[#0B1433]/55 p-1 border border-[#A58BE0]/20"
            >
              <NavItems />
            </nav>

            <div className="flex shrink-0 items-center gap-1.5">
              <WalletButton />
            </div>
          </div>
        </div>
      </header>

      <main
        id="main"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-5xl min-w-0 flex-col gap-3.5 sm:gap-5 px-3 sm:px-4 pt-3 pb-24 sm:py-6"
      >
        <ScrollToTop />

        {/* Read-only browsing enabled — compact Connect Strip instead of blocking Login Wall */}
        {!publicKey && (
          <section
            aria-label="Connect AstroWallet"
            className="liquid-glass rounded-2xl px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
          >
            <div className="min-w-0">
              <p className="text-sm font-bold text-[#F8FAFF]">
                Browsing in Read-Only Mode
              </p>
              <p className="text-xs text-[#C8CBE8]">
                Connect <strong>AstroWallet (@AstroID)</strong> to launch, trade, or mint Sorobits with Clear-Sign protection.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={pending}
                onClick={() => void connect()}
                className="astro-cta-primary px-4 text-xs"
              >
                {pending ? 'Connecting…' : 'Connect AstroWallet'}
              </button>
              <a
                href={astroWalletUrl}
                target="_blank"
                rel="noreferrer"
                onClick={(e) => {
                  e.preventDefault()
                  openTelegramDeepLink(astroWalletUrl)
                }}
                className="inline-flex min-h-[44px] items-center rounded-2xl border border-[#A58BE0]/35 bg-[#8050C8]/20 px-3.5 text-xs font-bold text-[#F8FAFF] hover:bg-[#8050C8]/35"
              >
                Get AstroWallet ↗
              </a>
              {NETWORK_NAME !== 'mainnet' && (
                <button
                  type="button"
                  disabled={demoPending || pending}
                  onClick={() => {
                    void startDemo().catch(() => undefined)
                  }}
                  className="inline-flex min-h-[44px] items-center rounded-2xl border border-[#F5C928]/45 bg-[#F5C928]/15 px-3.5 text-xs font-bold text-[#F5C928] hover:bg-[#F5C928]/25 disabled:opacity-60"
                >
                  {demoPending ? 'Funding…' : '⚡ Testnet Demo'}
                </button>
              )}
            </div>
            {walletError && (
              <p
                role="alert"
                className="sm:basis-full rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
              >
                {walletError}
              </p>
            )}
          </section>
        )}

        <ErrorBoundary fallback={(err, retry) => <PageErrorFallback error={err} onRetry={retry} />}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/market" element={<MarketPage />} />
            <Route path="/dex" element={<DexPage />} />
            <Route path="/token/:id" element={<TokenPage />} />
            <Route path="/sorobits" element={<SorobitsPage />} />
            <Route path="/portfolio" element={<PortfolioPage />} />
            <Route path="/create" element={<CreatePage />} />
            <Route path="/docs" element={<DocsPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </ErrorBoundary>
      </main>

      <footer className="hidden sm:block mx-auto w-full max-w-5xl border-t border-[#A58BE0]/20 px-4 py-5 text-center text-xs text-[#C8CBE8]/75">
        <p className="flex flex-wrap items-center justify-center gap-3">
          <span>
            {BRAND.emoji} {BRAND.name} · Fair Memecoin Launchpad on Stellar Soroban
          </span>
          <span aria-hidden="true">·</span>
          <Link to="/docs" className="text-[#A58BE0] hover:text-[#F8FAFF] hover:underline">
            Docs, Audits &amp; API
          </Link>
          <span aria-hidden="true">·</span>
          <a
            href="https://github.com/NunaLabsDev/astrogate"
            target="_blank"
            rel="noreferrer"
            className="text-[#F8FAFF] hover:underline"
          >
            GitHub ↗
          </a>
        </p>
      </footer>

      {/* Always-accessible fixed mobile / Telegram Mini App bottom navigation */}
      <nav
        aria-label="Mobile navigation"
        className="sm:hidden fixed inset-x-0 bottom-0 z-40 border-t border-[#A58BE0]/25 bg-[#0B1433]/92 backdrop-blur-md px-3 pt-1.5 tg-safe-bottom"
      >
        <div className="mx-auto flex max-w-md items-center gap-1.5">
          <NavItems mobile />
        </div>
      </nav>

      <SplashScreen />
    </div>
  )
}
