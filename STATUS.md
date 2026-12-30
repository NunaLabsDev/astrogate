# AstroGate Status Snapshot

> **Live Testnet IDs (`v4.5`):** [`docs/CONTRACTS_AND_NETWORK.md`](./docs/CONTRACTS_AND_NETWORK.md) · **Docs Index:** [`docs/INDEX.md`](./docs/INDEX.md)

## Verified State (`main`, 2026-12-30)
- **Hardened `AstroWallet` Integration (`@AstroID` SSO & `AstroConnect v1`):**
  - Closed **P0-1** (`GET /api/v1/wallet/resolve` enforces `403` on unauthenticated numeric ID / reverse `G...`/`C...` lookups, strips private fields on public `@username` lookups, adds IP rate limit `60/min`).
  - Closed **P0-2** (`POST /api/v1/wallet/connect/requests` enforces `X-Telegram-Init-Data` verification, `401` unauth on Mainnet, zero `X-Ecosystem-Secret` on unauth Testnet sandbox, server-side canonical `app` & `expectedTelegramUserId` pinning, `128 KB` body cap, `X-Request-Id`, and `X-Astro-Network` routing).
  - Retired legacy local custody endpoints (`/api/v1/wallet/link`, `/api/v1/wallet/vault` → `410 Gone`).
  - Synced refreshed `@astrowallet/connect@1.0.0` & `@astrowallet/ui-tokens@1.0.0` vendor tarballs and **removed `@creit.tech/stellar-wallets-kit` v2** (-355 packages, zero Reown/WalletConnect/Web3Modal origins).
- **Orbital Glass UX & Strict CSP:**
  - Adopted genuine 5-color orbital palette (`#0B1433`, `#172C69`, `#8050C8`, `#A58BE0`, `#F5C928`, `#F15A24`), mobile GPU blur budget, `>= 44px` touch targets, `tabular-nums`, and self-healing `sw.js`.
  - Removed hard login wall (instant read-only browsing + Connect Strip), added `AccountSwitcherDrawer` (`G... Classic` / `C... Smart` + Friendbot + Astro Nuna quick links), Testnet Web-Audit Sandbox, and ecosystem CTAs (`AstroDex` Forensic X-Ray / Pro Chart, `AstroWallet` Drop & ClearRail Bridge, Sorobits Collectibles).
  - Eliminated all inline `style={{}}` across TSX/HTML and enforced strict CSP (`style-src 'self'`, zero `'unsafe-inline'`, zero Reown/WalletConnect) across `_headers`, `vercel.json`, and `nginx.conf`.
- **Fair-Flywheel v4.5 + `F3-2B` Bindings:**
  - Live Testnet contracts (`CB5VMD...FAPK`, `CBVETC...7G3I3`, `CAI637...SXRE`) remain active with zero pending upgrade; `F3-2B` WASMs (`9175f58e...55f1`, `3e952520...a4dd`) are built locally with regenerated TS bindings (`frontend/src/contracts/`), `MIN_BUY_XLM_STROOPS` (`0.01 XLM`), `JACKPOT_MIN_BUY_XLM_STROOPS` (`10 XLM`), sell-forfeit & 24h lock UI guards, and `finalize_expired_*` recovery bindings ready for Testnet/Gate 3 upgrade.
- **Live Cloudflare Testnet:** Worker `astrogate-stellar` (cron `*/5 * * * *`) · Pages `https://astrogate.pages.dev` (`@AstroGateSorobanBot`, `@AstroNunaCommunity`, `@AstroGateFeed`).
- **Next Gate:** Testnet `F3-2B` contract upgrade + Gate 3 Mainnet rollout (explicit owner approval required), plus `divCeil` parity sync in `ASTROdex/packages/dex-aggregator/src/astrogate-curve/curve-math.ts`.
