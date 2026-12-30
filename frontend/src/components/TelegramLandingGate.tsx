import { BRAND } from '../lib/brand'
import { NETWORK_NAME } from '../lib/network'
import {
  buildTelegramDeepLinkForPath,
  TELEGRAM_BOT_USERNAME,
  TELEGRAM_COMMUNITY_URL,
  TELEGRAM_FEED_URL,
  TELEGRAM_FOLDER_URL,
} from '../lib/telegram'

export interface TelegramLandingGateProps {
  pathname?: string
  sessionNotice?: 'expired' | 'network_error'
  onRetry?: () => void
  onEnterSandbox?: () => void
}

const FEATURE_CARDS = [
  {
    icon: '🚀',
    title: 'Fair-Flywheel v4.5 Curves',
    description:
      '7 XLM launch, 10M fixed supply, 1,000 XLM graduation goal, 7-Year Soroswap LP lock & Escrowed 40K Jackpots.',
  },
  {
    icon: '🛡️',
    title: 'Anti-MEV & Audited Security',
    description:
      'Permissionless buybacks capped at min(0.25% pool, 0.80 XLM) / 300s (+2% XLM keeper rebate), 48h upgrade timelock & mint permanently renounced.',
  },
  {
    icon: '🧬',
    title: 'Sorobits (SBIT) SEP-50 NFTs',
    description:
      '100% on-chain 32×32 SVG art, Commit-Reveal RNG, 8 Season-1 Quest badges & epigenetic rank evolution.',
  },
  {
    icon: '🔐',
    title: 'AstroWallet (@AstroID) SSO',
    description:
      'Non-custodial Clear-Sign signing delegated exclusively to AstroWallet inside Telegram with PIN/passphrase baseline and optional device biometrics.',
  },
] as const

const PREVIEW_CARDS = [
  {
    src: '/telegram/market-hero-card.png',
    alt: 'AstroGate Fair-Flywheel v4.5 Market Preview',
    label: 'Fair-Flywheel Market & Graduation Curves',
  },
  {
    src: '/telegram/sorobits-hero-card.png',
    alt: 'Sorobits Commit-Reveal SEP-50 NFTs Preview',
    label: 'Sorobits (SBIT) On-Chain Genomic NFTs',
  },
  {
    src: '/telegram/wallet-quests-card.png',
    alt: 'AstroGate AstroWallet SSO & Season-1 Quests Preview',
    label: 'AstroID Clear-Sign & Season-1 Quests',
  },
] as const

export function TelegramLandingGate({
  pathname = '/',
  sessionNotice,
  onRetry,
  onEnterSandbox,
}: TelegramLandingGateProps) {
  const deepLink = buildTelegramDeepLinkForPath(pathname)

  return (
    <div className="min-h-[100dvh] w-full overflow-x-clip text-[#F8FAFF] relative">
      {/* Top presentation bar */}
      <header className="relative z-10 mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <img
            src="/badges/pioneer.png"
            alt=""
            width={32}
            height={32}
            className="pixel-art h-8 w-8 shrink-0 rounded-lg border border-[#A58BE0]/40 bg-[#0B1433]/90"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate text-base font-bold tracking-tight text-[#F8FAFF]">
                {BRAND.name}
              </span>
              <span className="hidden sm:inline text-[11px] font-medium text-[#C8CBE8]">
                · Astro Nuna Suite
              </span>
            </div>
          </div>
        </div>

        <span
          className={
            NETWORK_NAME === 'testnet'
              ? 'astro-pill-gold shrink-0 px-3 py-1 text-[11px]'
              : 'astro-pill-cosmic shrink-0 px-3 py-1 text-[11px]'
          }
        >
          Telegram · Stellar {NETWORK_NAME.toUpperCase()}
        </span>
      </header>

      <main className="relative z-10 mx-auto flex max-w-5xl flex-col gap-8 px-4 pt-2 pb-16">
        {sessionNotice === 'expired' && (
          <div
            role="alert"
            className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-2xl border border-[#F5C928]/45 bg-[#F5C928]/12 px-4 py-3.5 text-sm text-[#F8FAFF]"
          >
            <p className="leading-relaxed">
              Your Telegram session expired or could not be authenticated. Reopen
              AstroGate directly from{' '}
              <span className="font-semibold text-[#F5C928]">
                @{TELEGRAM_BOT_USERNAME}
              </span>{' '}
              to launch a verified Mini App session.
            </p>
            <a
              href={deepLink}
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-xl bg-[#F5C928] px-4 py-2 text-xs font-extrabold text-[#101D47] hover:brightness-105 transition-all"
            >
              Reopen in Telegram ↗
            </a>
          </div>
        )}

        {sessionNotice === 'network_error' && (
          <div
            role="alert"
            className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-2xl border border-rose-400/40 bg-rose-500/12 px-4 py-3.5 text-sm text-rose-100"
          >
            <p className="leading-relaxed">
              Could not reach Telegram session verification right now. Check your
              connection and retry, or reopen via{' '}
              <span className="font-semibold text-[#F8FAFF]">
                @{TELEGRAM_BOT_USERNAME}
              </span>
              .
            </p>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[#A58BE0]/35 bg-[#172C69]/75 px-4 py-2 text-xs font-semibold text-[#F8FAFF] hover:border-[#A58BE0]/60 transition-colors cursor-pointer"
                >
                  Retry Verification
                </button>
              )}
              <a
                href={deepLink}
                className="astro-cta-primary px-4 text-xs"
              >
                Open in Telegram ↗
              </a>
            </div>
          </div>
        )}

        {/* Hero presentation block */}
        <section className="liquid-glass rounded-3xl p-6 sm:p-10">
          <div className="mx-auto flex max-w-3xl flex-col items-center text-center gap-5">
            <div className="astro-pill-cosmic px-3.5 py-1 text-xs">
              <span>🌊🚀 Fair-Flywheel v4.5 Protocol</span>
              <span aria-hidden="true">·</span>
              <span>Telegram Mini App</span>
            </div>

            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-[#F8FAFF] leading-[1.12]">
              Fair Memecoin Launchpad &amp; On-Chain Sorobits — Built on Stellar
            </h1>

            <p className="max-w-2xl text-sm sm:text-base text-[#C8CBE8] leading-relaxed">
              AstroGate&apos;s trading terminal, 7 XLM fair launchpad, and
              AstroWallet Clear-Sign SSO run natively inside Telegram Mini App
              with zero local key custody.
            </p>

            <div className="flex w-full flex-col sm:flex-row items-center justify-center gap-3 pt-1">
              <a
                href={deepLink}
                className="astro-cta-primary w-full sm:w-auto px-7 text-sm sm:text-base"
              >
                Open AstroGate in Telegram ↗
              </a>
              {NETWORK_NAME !== 'mainnet' && onEnterSandbox && (
                <button
                  type="button"
                  onClick={onEnterSandbox}
                  className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-2xl border border-[#A58BE0]/40 bg-[#8050C8]/25 px-6 text-sm font-bold text-[#F8FAFF] hover:bg-[#8050C8]/40 transition-colors cursor-pointer"
                >
                  🧪 Explore Testnet Sandbox
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <a
                href={TELEGRAM_COMMUNITY_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#A58BE0]/25 bg-[#0B1433]/65 px-3.5 text-xs font-semibold text-[#C8CBE8] hover:border-[#A58BE0]/55 hover:text-[#F8FAFF] transition-colors"
              >
                💬 Community (@AstroNunaCommunity)
              </a>
              <a
                href={TELEGRAM_FEED_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#A58BE0]/25 bg-[#0B1433]/65 px-3.5 text-xs font-semibold text-[#C8CBE8] hover:border-[#A58BE0]/55 hover:text-[#F8FAFF] transition-colors"
              >
                📡 Live Feed (@AstroGateFeed)
              </a>
              <a
                href={TELEGRAM_FOLDER_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#A58BE0]/25 bg-[#0B1433]/65 px-3.5 text-xs font-semibold text-[#C8CBE8] hover:border-[#A58BE0]/55 hover:text-[#F8FAFF] transition-colors"
              >
                📂 Add All 3 Chats Folder
              </a>
            </div>

            <p className="text-xs text-[#C8CBE8]/80">
              On desktop? Open Telegram Desktop and start{' '}
              <a
                href={`https://t.me/${TELEGRAM_BOT_USERNAME}`}
                className="font-semibold text-[#F5C928] hover:underline"
              >
                @{TELEGRAM_BOT_USERNAME}
              </a>{' '}
              to launch the verified Mini App.
            </p>
          </div>
        </section>

        {/* Visual preview cards */}
        <section aria-label="Mini App Previews" className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {PREVIEW_CARDS.map((card) => (
            <figure
              key={card.src}
              className="liquid-glass-card overflow-hidden rounded-2xl"
            >
              <img
                src={card.src}
                alt={card.alt}
                loading="lazy"
                className="aspect-[1200/630] w-full object-cover"
              />
              <figcaption className="px-3.5 py-2.5 text-xs font-medium text-[#C8CBE8] border-t border-[#A58BE0]/20">
                {card.label}
              </figcaption>
            </figure>
          ))}
        </section>

        {/* v4.5 Architecture Feature Cards */}
        <section aria-label="Fair-Flywheel v4.5 Highlights" className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {FEATURE_CARDS.map((feat) => (
            <article
              key={feat.title}
              className="liquid-glass-card rounded-2xl p-5"
            >
              <div className="flex items-center gap-2.5 mb-2">
                <span aria-hidden="true" className="text-xl">
                  {feat.icon}
                </span>
                <h2 className="text-base font-bold text-[#F8FAFF]">{feat.title}</h2>
              </div>
              <p className="text-sm text-[#C8CBE8] leading-relaxed">
                {feat.description}
              </p>
            </article>
          ))}
        </section>
      </main>

      {/* Developer & Public Read-Only Endpoints Footer */}
      <footer className="relative z-10 mx-auto max-w-5xl border-t border-[#A58BE0]/20 px-4 py-6 text-center text-xs text-[#C8CBE8]/80">
        <p className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2">
          <span>
            {BRAND.emoji} {BRAND.name} · Built by NunaLabs
          </span>
          <span aria-hidden="true">·</span>
          <a
            href="https://github.com/NunaLabsDev/astrogate"
            target="_blank"
            rel="noreferrer"
            className="text-[#F8FAFF] hover:underline"
          >
            GitHub ↗
          </a>
          <span aria-hidden="true">·</span>
          <a href="/api/v1/health" className="text-[#A58BE0] hover:text-[#F8FAFF] hover:underline">
            Public Read-Only API
          </a>
          <span aria-hidden="true">·</span>
          <a href="/openapi.json" className="text-[#A58BE0] hover:text-[#F8FAFF] hover:underline">
            OpenAPI
          </a>
          <span aria-hidden="true">·</span>
          <a href="/mcp" className="text-[#A58BE0] hover:text-[#F8FAFF] hover:underline">
            MCP
          </a>
          <span aria-hidden="true">·</span>
          <a
            href="/.well-known/stellar.toml"
            className="text-[#A58BE0] hover:text-[#F8FAFF] hover:underline"
          >
            stellar.toml
          </a>
          <span aria-hidden="true">·</span>
          <a href="/llms.txt" className="text-[#A58BE0] hover:text-[#F8FAFF] hover:underline">
            llms.txt
          </a>
        </p>
      </footer>
    </div>
  )
}
