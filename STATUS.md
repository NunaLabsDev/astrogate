# AstroGate Status Snapshot

> **Live Testnet IDs (`v4.5`):** [`docs/CONTRACTS_AND_NETWORK.md`](./docs/CONTRACTS_AND_NETWORK.md) · **Docs Index:** [`docs/INDEX.md`](./docs/INDEX.md)

## Verified State (`main`, 2026-12-04)
- **Exclusive `AstroWallet` Custody (`@AstroID` SSO & `AstroConnect v1`):** Fully removed legacy `<HotWalletModal />`, `src/lib/hot-wallet/`, and Reown connectors; `MiniAppShell` uses 0-click `AstroID` auto-resolution, `@astrowallet/connect@1.0.0` (`astroWalletConnectSigner` supporting both `signTransaction` and `signAuthEntry`), `@astrowallet/ui-tokens@1.0.0`, 1-tap multi-key switching, and `ASTROWALLET` Service Binding (`env.ASTROWALLET` before `ASTRO_KV`), keeping disposable Testnet `Demo` accounts only. Dedicated Mainnet KV namespace (`ca8b049fffe34e84882b4bea199b8783`) provisioned in `wrangler.jsonc`.
- **Fair-Flywheel v4.5 + Sorobits Pillar 4 Decoupling:** Live Testnet Launchpad (`CB5VMD...FAPK`, 48h timelock, 7Y LP lock, escrowed Spark/Crown jackpots, `trigger_buyback_burn_with_bounty`), `$ASTRO` SEP-41 token (`CAI637...SXRE`), and decoupled Sorobits SEP-50 (`CBVETC...7G3I3`, `set_launchpad_optional(Option<Address>)`).
- **Verification Passed:**
  - Rust (`cargo test --workspace`): **69/69** (`19` launchpad + `23` sorobits + `27` token).
  - Worker & Frontend (`tsc -p tsconfig.worker.json && npm run check`): `oxlint` `0` errors/warnings, **29 Vitest files / 236 tests**, `smoke:render`, `verify:pwa`, `check:csp`.
- **Live Cloudflare Testnet:** Worker `astrogate-stellar` (`e6e480ab-039f-44a8-ac9c-4024d394cfa2`, cron `*/5 * * * *`) · Pages `https://astrogate.pages.dev` (`@AstroGateSorobanBot`, `@AstroSoroban`, `@AstroGateFeed`).
- **Next Gate:** Prepare Gate 3 Mainnet contracts (using dedicated Mainnet KV `ca8b049fffe34e84882b4bea199b8783`) & standalone Pillar 4 `Sorobits NFT Marketplace` while Gate 1 (`AstroWallet`) and Gate 2 (`AstroDex`) run live dual-network execution.
