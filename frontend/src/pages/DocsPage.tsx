import { useEffect } from 'react'
import { Link } from 'react-router'
import { useCopy } from '../hooks/useCopy'
import { explorerContractUrl } from '../lib/explorer'
import {
  ASTRO_TOKEN_ID,
  DEVELOPER_TREASURY_ADDRESS,
  HORIZON_URL,
  LAUNCHPAD_CONTRACT_ID,
  NETWORK_NAME,
  RPC_URL,
  SOROBITS_CONTRACT_ID,
  SOROSWAP_FACTORY,
  SOROSWAP_ROUTER,
  XLM_SAC,
} from '../lib/network'
import { STELLAR_BURN_ADDRESS } from '../lib/tokenomics'

const GITHUB_ORG_URL = 'https://github.com/NunaLabsDev/astrogate'

const API_ENDPOINTS = [
  {
    method: 'GET',
    path: '/api/v1/health',
    desc: 'Network, live contract IDs, 3-stage curve fees, Graduation Jackpot, and Fair-Flywheel v4.5 constants.',
  },
  {
    method: 'GET',
    path: '/api/v1/tokens',
    desc: 'Live bonding curves and graduated Soroswap DEX pairs with XLM reserves.',
  },
  {
    method: 'GET',
    path: '/api/v1/tokens/:id',
    desc: 'Token metadata, curve vault progress, burn vault stage, King Shout, and recent shouts.',
  },
  {
    method: 'GET',
    path: '/api/v1/tokens/:id/audit',
    desc: 'Automated on-chain check: renounced ownership, Fair-Flywheel registry, 7-year LP contract lock (or legacy blackhole burn).',
  },
  {
    method: 'GET',
    path: '/api/v1/tokens/:id/quote?amountIn=50000000&direction=buy&slippage=2',
    desc: 'Deterministic buy/sell quote on Bonding Curve or Soroswap AMM.',
  },
  {
    method: 'GET',
    path: '/api/v1/sorobits',
    desc: 'Sorobits SEP-50 NFT supply, Genesis minted count, RLE render limits, and archetypes.',
  },
  {
    method: 'GET',
    path: '/api/v1/wallet/resolve?q=@username',
    desc: 'Resolves public @username handles via AstroID; numeric IDs and reverse address lookups require verified self-auth.',
  },
  {
    method: 'POST',
    path: '/api/v1/wallet/connect/requests',
    desc: 'Proxies AstroConnect v1 signing requests to AstroWallet with server-pinned AstroGate app identity and X-Astro-Network.',
  },
  {
    method: 'GET',
    path: '/api/v1/wallet/connect/requests/{id}',
    desc: 'Polls AstroConnect v1 signing request status using X-Connect-Token.',
  },
  {
    method: 'GET',
    path: '/openapi.json',
    desc: 'OpenAPI 3.1 machine specification for clients, SDK generators, and AI agents.',
  },
] as const

const AUDITED_CONTROLS = [
  {
    badge: 'CRITICAL · CONTRACTS',
    title: 'Escrowed Jackpots & Pool Griefing Fix (C-01)',
    detail:
      'Spark (+5K) and Crown (+10K) checkpoint rewards accrue in Launchpad escrow and claim after graduation via claim_jackpot(); seed_soroswap_and_burn_lp checks pair liquidity and pre-graduation P2P lock to prevent 1-stroop pair.sync() griefing.',
  },
  {
    badge: 'HIGH · CONTRACTS',
    title: 'Anti-MEV Buyback Chunking & 2% Keeper Rebate (H-01)',
    detail:
      'Permissionless DEX buyback-and-burn swaps are capped at min(0.25% of pool XLM reserve, 0.8000000 XLM) per call with a 300-second cooldown and a 2% XLM keeper bounty (max 0.05 XLM).',
  },
  {
    badge: 'CRITICAL · GOVERNANCE',
    title: '48h Upgrade Timelock & Curve Timeout Return (C-02 / C-04)',
    detail:
      'Both Launchpad and Sorobits enforce a 48-hour schedule/execute upgrade timelock; stalled curves can enter CurveClosed and refund contributor principal after 30 days alongside CEI + ReentrancyLock guards.',
  },
  {
    badge: 'CRITICAL · ASTROCONNECT V1',
    title: 'Zero-Custody Signing via AstroWallet SSO (C-03)',
    detail:
      'AstroGate never stores user private keys or prompts for vault PINs. All signing delegates via @astrowallet/connect v1.0.0 over the ASTROWALLET Cloudflare Service Binding with independent Clear-Sign Scan & Shield verification, while /api/v1/wallet/resolve cascades AstroID directory lookups cleanly.',
  },
  {
    badge: 'MEDIUM · SEP-50 NFTS',
    title: 'Commit-Reveal RNG & Anti-XP-Laundering (M-01)',
    detail:
      'Mystery Capsules and Astral Forge require two-ledger commit-reveal entropy (commit_capsule / reveal_capsule, commit_forge / reveal_forge), TokenBaseXp baselines block transfer/forge XP farming, and RLE layers stay bounded (720 runs / 12,800 bytes).',
  },
  {
    badge: 'MEDIUM · TELEGRAM WORKER',
    title: 'HMAC InitData, IP Rate-Limits & Pulse Dedupe',
    detail:
      'Automated broadcasts route to @AstroGateFeed with anti-dust filtering (>= 2 XLM or >= 80%). API routes enforce sliding-window IP rate limits, restricted wallet CORS, and single-claim pulse tx deduplication.',
  },
] as const

const STELLAR_PRACTICES = [
  {
    title: '1. State Archival & TTL Extension',
    body: 'Soroban ledger entries expire when TTL reaches zero. AstroGate extends instance, persistent curve, token TotalSupply, and Sorobits season asset TTLs via extend_ttl(), extend_launch_ttl(), and keepalive cron scripts.',
  },
  {
    title: '2. Fresh Simulation Before Submission',
    body: 'Every contract invocation runs simulateTransaction first to derive exact resource footprints, auth entries, and refundable resource fees — never hardcoded.',
  },
  {
    title: '3. Event Retention & Multi-RPC Failover',
    body: 'Stellar RPC retains ~7 days of getEvents history. Discovery queries use ordered failover across primary/fallback RPC nodes, and DEX quotes verify token_0()/get_reserves() directly on each pair contract.',
  },
  {
    title: '4. SEP-41 & SEP-50 Standards + Account Reserves',
    body: 'Tokens extend OpenZeppelin Stellar Capped Burnable SEP-41; NFTs follow SEP-50; client forms read Horizon subentry_count, sponsorships, and selling_liabilities so users never break minimum XLM base reserves.',
  },
] as const

const MCP_CONFIG_SNIPPET = `{
  "mcpServers": {
    "astrogate": {
      "command": "node",
      "args": ["frontend/scripts/mcp-server.mjs"],
      "env": {
        "STELLAR_NETWORK": "${NETWORK_NAME}"
      }
    }
  }
}`

const SDK_SNIPPET = `import {
  getMarketTokens,
  quoteSwap,
  verifyAntiRug,
  checkRpcHealth,
} from './src/sdk'

const health = await checkRpcHealth()
const market = await getMarketTokens({ maxTokens: 20 })
const audit = await verifyAntiRug(market[0].id)
const quote = await quoteSwap({
  tokenId: market[0].id,
  amountIn: 50_000_000n, // 5 XLM (7 decimals)
  direction: 'buy',
  slippagePercent: 2,
})`

function CopySnippet({ title, code }: { title: string; code: string }) {
  const { copied, copy } = useCopy()
  return (
    <div className="rounded-xl border border-[#A58BE0]/20 bg-[#0B1433]/90 overflow-hidden">
      <div className="flex items-center justify-between border-b border-[#A58BE0]/15 px-3.5 py-2 text-xs">
        <span className="font-mono font-semibold text-[#F8FAFF]">{title}</span>
        <button
          type="button"
          onClick={() => void copy(code)}
          className="min-h-[44px] rounded-xl border border-[#A58BE0]/30 bg-[#172C69]/55 px-3 py-1.5 text-[11px] font-semibold text-[#F5C928] hover:border-[#F5C928]/60"
        >
          {copied ? 'Copied ✓' : 'Copy'}
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 text-xs font-mono text-[#F8FAFF]/90 leading-relaxed">
        <code>{code}</code>
      </pre>
    </div>
  )
}

export function DocsPage() {
  useEffect(() => {
    document.title = 'Docs, Audits & Developer API — AstroGate'
  }, [])

  return (
    <div className="space-y-4">
      {/* Compact Hero Header */}
      <section className="liquid-glass-card rounded-3xl p-5 sm:p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/40 bg-emerald-950/40 px-3 py-1 text-xs font-semibold text-emerald-300">
              <span>📘 Open Source · NunaLabs</span>
              <span aria-hidden="true">·</span>
              <span className="uppercase">{NETWORK_NAME} Live</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#F8FAFF]">
              AstroGate Developer, Audit &amp; Protocol Hub
            </h1>
            <p className="max-w-2xl text-sm text-[#C8CBE8]/80">
              Protocol mechanics, security controls, REST API, MCP &amp; verified contracts.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <a
              href={GITHUB_ORG_URL}
              target="_blank"
              rel="noreferrer"
              className="astro-cta-primary min-h-[44px] px-4 py-2 text-xs"
            >
              Open Source (NunaLabs) ↗
            </a>
            <a
              href="/llms.txt"
              target="_blank"
              rel="noreferrer"
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-[#A58BE0]/35 bg-[#8050C8]/25 px-4 py-2 text-xs font-bold text-[#F8FAFF] hover:bg-[#8050C8]/40 transition"
            >
              /llms.txt ↗
            </a>
            <a
              href="/llms-full.txt"
              target="_blank"
              rel="noreferrer"
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-[#F5C928]/35 bg-[#F5C928]/15 px-4 py-2 text-xs font-bold text-[#F5C928] hover:bg-[#F5C928]/25 transition"
            >
              /llms-full.txt ↗
            </a>
          </div>
        </div>

        <p className="rounded-xl border border-[#F5C928]/35 bg-[#F5C928]/10 px-3.5 py-2 text-xs text-[#F8FAFF]/90">
          <strong className="text-[#F5C928]">Testnet Status:</strong> Internal audits &amp; automated tests passing; external audit pending before Mainnet.
        </p>
      </section>

      {/* Section 1: Always-visible crisp 4-step lifecycle */}
      <section className="liquid-glass-card rounded-3xl p-5 sm:p-6 space-y-3">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-[#F8FAFF]">
            1. How AstroGate Fair-Flywheel v4.5 Works
          </h2>
          <p className="text-xs sm:text-sm text-[#C8CBE8]/75">
            Launch → Bonding Curve → Soroswap Graduation → Flywheel.
          </p>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="metric-tile rounded-2xl p-3.5 space-y-1">
            <span className="text-[11px] font-mono font-bold text-[#A58BE0]">STEP 1 · LAUNCH</span>
            <h3 className="text-sm font-bold text-[#F8FAFF]">Atomic Fair Mint</h3>
            <p className="text-xs text-[#C8CBE8]/80 tabular-nums">
              10M supply · 7 XLM fee · renounced.
            </p>
          </div>
          <div className="metric-tile rounded-2xl p-3.5 space-y-1">
            <span className="text-[11px] font-mono font-bold text-emerald-400">STEP 2 · CURVE</span>
            <h3 className="text-sm font-bold text-[#F8FAFF]">66% Virtual Curve</h3>
            <p className="text-xs text-[#C8CBE8]/80 tabular-nums">
              1,000 XLM goal · +5K / +10K jackpots.
            </p>
          </div>
          <div className="metric-tile rounded-2xl p-3.5 space-y-1">
            <span className="text-[11px] font-mono font-bold text-[#F5C928]">STEP 3 · GRADUATE</span>
            <h3 className="text-sm font-bold text-[#F8FAFF]">33% DEX + 7Y Lock</h3>
            <p className="text-xs text-[#C8CBE8]/80 tabular-nums">
              Soroswap pool · +25K jackpot · P2P live.
            </p>
          </div>
          <div className="metric-tile rounded-2xl p-3.5 space-y-1">
            <span className="text-[11px] font-mono font-bold text-[#F15A24]">STEP 4 · FLYWHEEL</span>
            <h3 className="text-sm font-bold text-[#F8FAFF]">Burns &amp; Vesting</h3>
            <p className="text-xs text-[#C8CBE8]/80 tabular-nums">
              Buyback burns · 0.3% 15d creator vest.
            </p>
          </div>
        </div>
      </section>

      {/* Section 2: Audited Security Controls (collapsible) */}
      <details className="liquid-glass-card rounded-3xl px-5 py-3 sm:px-6">
        <summary className="flex min-h-[44px] cursor-pointer select-none flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg sm:text-xl font-bold text-[#F8FAFF]">
            2. Security Hardening &amp; Audited Invariants
          </h2>
          <span className="rounded-full border border-emerald-500/35 bg-emerald-500/15 px-3 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-emerald-300">
            6 controls
          </span>
        </summary>

        <div className="pt-3 pb-2 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs sm:text-sm text-[#C8CBE8]/75">
              Hardened invariants verified by automated Rust &amp; Vitest suites.
            </p>
            <Link
              to="/market"
              className="inline-flex min-h-[44px] items-center text-xs font-semibold text-[#F5C928] hover:underline"
            >
              Inspect live tokens →
            </Link>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            {AUDITED_CONTROLS.map((item) => (
              <div
                key={item.title}
                className="rounded-2xl border border-[#A58BE0]/20 bg-[#0B1433]/80 p-4 space-y-1.5"
              >
                <span className="inline-block rounded-md bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                  {item.badge}
                </span>
                <h3 className="text-sm font-bold text-[#F8FAFF]">{item.title}</h3>
                <p className="text-xs text-[#C8CBE8]/80 leading-relaxed">{item.detail}</p>
              </div>
            ))}
          </div>
        </div>
      </details>

      {/* Section 3: Stellar & Soroban Best Practices (collapsible) */}
      <details className="liquid-glass-card rounded-3xl px-5 py-3 sm:px-6">
        <summary className="flex min-h-[44px] cursor-pointer select-none flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg sm:text-xl font-bold text-[#F8FAFF]">
            3. Stellar &amp; Soroban Best Practices
          </h2>
          <span className="rounded-full border border-[#A58BE0]/30 bg-[#8050C8]/20 px-3 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-[#C8CBE8]">
            4 practices
          </span>
        </summary>

        <div className="pt-3 pb-2 space-y-3">
          <p className="text-xs sm:text-sm text-[#C8CBE8]/75">
            Aligned with official{' '}
            <a
              href="https://developers.stellar.org/"
              target="_blank"
              rel="noreferrer"
              className="text-[#F5C928] underline underline-offset-2"
            >
              developers.stellar.org
            </a>{' '}
            guidelines for resilient dApps.
          </p>

          <div className="grid gap-3 md:grid-cols-2">
            {STELLAR_PRACTICES.map((p) => (
              <div
                key={p.title}
                className="rounded-2xl border border-[#A58BE0]/20 bg-[#0B1433]/80 p-4 space-y-1"
              >
                <h3 className="text-sm font-semibold text-[#F5C928]">{p.title}</h3>
                <p className="text-xs text-[#C8CBE8]/80 leading-relaxed">{p.body}</p>
              </div>
            ))}
          </div>
        </div>
      </details>

      {/* Section 4: Public REST API, MCP Server & SDK (collapsible) */}
      <details className="liquid-glass-card rounded-3xl px-5 py-3 sm:px-6">
        <summary className="flex min-h-[44px] cursor-pointer select-none flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg sm:text-xl font-bold text-[#F8FAFF]">
            4. REST API, MCP &amp; SDK
          </h2>
          <span className="rounded-full border border-[#F5C928]/35 bg-[#F5C928]/15 px-3 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-[#F5C928]">
            10 endpoints + MCP/SDK
          </span>
        </summary>

        <div className="pt-3 pb-2 space-y-4">
          <p className="text-xs sm:text-sm text-[#C8CBE8]/75">
            Zero-auth endpoints for explorers, bots, AI auditors, and MCP clients.
          </p>

          <div className="overflow-x-auto rounded-2xl border border-[#A58BE0]/20 bg-[#0B1433]/85">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#A58BE0]/20 text-[#C8CBE8]/80">
                <tr>
                  <th className="px-3.5 py-2.5 font-mono">Method</th>
                  <th className="px-3.5 py-2.5 font-mono">Endpoint</th>
                  <th className="px-3.5 py-2.5">Description</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#A58BE0]/15">
                {API_ENDPOINTS.map((ep) => (
                  <tr key={ep.path}>
                    <td className="px-3.5 py-2.5 font-mono font-bold text-emerald-300">
                      {ep.method}
                    </td>
                    <td className="px-3.5 py-2.5 font-mono text-[#F5C928] break-all">
                      {ep.path}
                    </td>
                    <td className="px-3.5 py-2.5 text-[#F8FAFF]/85">{ep.desc}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <CopySnippet
              title="MCP Server Config (Claude Desktop / Cursor / Antigravity)"
              code={MCP_CONFIG_SNIPPET}
            />
            <CopySnippet title="@astrogate/sdk (frontend/src/sdk/index.ts)" code={SDK_SNIPPET} />
          </div>
        </div>
      </details>

      {/* Section 5: Verified On-Chain Addresses (collapsible) */}
      <details className="liquid-glass-card rounded-3xl px-5 py-3 sm:px-6">
        <summary className="flex min-h-[44px] cursor-pointer select-none flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg sm:text-xl font-bold text-[#F8FAFF]">
            5. Verified Contract Registry ({NETWORK_NAME})
          </h2>
          <span className="rounded-full border border-[#A58BE0]/30 bg-[#0B1433]/75 px-3 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-[#C8CBE8]">
            10 addresses
          </span>
        </summary>

        <div className="pt-3 pb-2 grid gap-2 text-xs font-mono">
          {[
            ['Launchpad v4.5', LAUNCHPAD_CONTRACT_ID, explorerContractUrl(LAUNCHPAD_CONTRACT_ID)],
            ['Sorobits SEP-50 NFTs', SOROBITS_CONTRACT_ID, explorerContractUrl(SOROBITS_CONTRACT_ID)],
            ['Genesis $ASTRO Token', ASTRO_TOKEN_ID, explorerContractUrl(ASTRO_TOKEN_ID)],
            ['Soroswap Factory', SOROSWAP_FACTORY, explorerContractUrl(SOROSWAP_FACTORY)],
            ['Soroswap Router', SOROSWAP_ROUTER, explorerContractUrl(SOROSWAP_ROUTER)],
            ['XLM SAC', XLM_SAC, explorerContractUrl(XLM_SAC)],
            ['LP Blackhole Address', STELLAR_BURN_ADDRESS, null],
            ['Treasury', DEVELOPER_TREASURY_ADDRESS, null],
            ['Soroban RPC', RPC_URL, null],
            ['Horizon API', HORIZON_URL, null],
          ].map(([label, value, href]) => (
            <div
              key={label}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#A58BE0]/20 bg-[#0B1433]/80 px-3 py-2"
            >
              <span className="text-[#C8CBE8]/80">{label}</span>
              {href ? (
                <a
                  href={href}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-[44px] items-center text-[#F5C928] hover:underline break-all"
                >
                  {value} ↗
                </a>
              ) : (
                <span className="text-[#F8FAFF]/90 break-all">{value}</span>
              )}
            </div>
          ))}
        </div>
      </details>
    </div>
  )
}
