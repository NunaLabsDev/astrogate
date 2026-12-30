/**
 * Shared UI constants for AstroGate forms and cards.
 * Economic parameters live in `lib/tokenomics.ts` and network configs in `lib/network.ts`.
 */

/** Standard percentage quick-fill buttons offered across swap/liquidity cards. */
export const AMOUNT_PERCENTS = [25, 50, 75, 100] as const

/** Standard error copy when the active signer cannot be constructed. */
export const UNSUPPORTED_SIGNER_MESSAGE =
  'Unable to prepare signer for the active account.'

/** Base form input class aligned with the ASTRO 5-color orbital palette (>=16px, >=44px target). */
export const FORM_INPUT_CLASS =
  'min-h-[44px] w-full rounded-xl border border-[#A58BE0]/25 bg-[#0B1433]/80 px-3.5 py-2.5 text-base tabular-nums text-[#F8FAFF] placeholder:text-[#C8CBE8]/50 outline-none transition-colors focus:border-[#A58BE0]/65'
