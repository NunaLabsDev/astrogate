import type { BotLang, InlineKeyboardButton } from './types'

export const DEFAULT_APP_BASE_URL = 'https://astrogate.pages.dev'
export const DEFAULT_BOT_USERNAME = 'AstroGateSorobanBot'

const STROOPS_PER_XLM = 10_000_000n
const GRADUATION_GOAL_STROOPS = 10_000_000_000n // 1,000 XLM

export interface ViewLinkOptions {
  baseUrl?: string
  botUsername?: string
  inGroup?: boolean
  hasMainApp?: boolean
  folderUrl?: string
}

export function resolveLang(_languageCode?: string): BotLang {
  // Rule 9: Telegram channels, groups, and bot interactions stay strictly in English.
  return 'en'
}

export function langFlag(_lang: BotLang): 'e' | 's' {
  return 'e'
}

export function parseLangFlag(_flag?: string): BotLang {
  return 'en'
}

export function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

export function shortAddr(addr: string): string {
  if (addr.length <= 12) return addr
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`
}

export function formatXlm(stroops: bigint, decimals = 2): string {
  const neg = stroops < 0n
  const abs = neg ? -stroops : stroops
  const whole = abs / STROOPS_PER_XLM
  const frac = abs % STROOPS_PER_XLM
  if (decimals <= 0) {
    return `${neg ? '-' : ''}${whole.toLocaleString('en-US')}`
  }
  const fracStr = frac
    .toString()
    .padStart(7, '0')
    .slice(0, decimals)
  return `${neg ? '-' : ''}${whole.toLocaleString('en-US')}.${fracStr}`
}

export function formatTokensCompact(amountStroops: bigint, decimals = 7): string {
  const scale = 10n ** BigInt(Math.max(0, Math.min(18, decimals)))
  const whole = Number(amountStroops / scale)
  if (!Number.isFinite(whole)) return '0'
  if (whole >= 1_000_000) return `${(whole / 1_000_000).toFixed(2)}M`
  if (whole >= 1_000) return `${(whole / 1_000).toFixed(1)}K`
  return whole.toLocaleString('en-US')
}

export function progressBar(percent: number, width = 10): string {
  const clamped = Math.max(0, Math.min(100, percent))
  const filled = Math.round((clamped / 100) * width)
  return `${'▓'.repeat(filled)}${'░'.repeat(Math.max(0, width - filled))}`
}

export function curvePercent(curveXlmNet: bigint): number {
  if (curveXlmNet <= 0n) return 0
  const pct = Number((curveXlmNet * 1000n) / GRADUATION_GOAL_STROOPS) / 10
  return Math.max(0, Math.min(100, pct))
}

export function appUrl(baseUrl: string, path = '/'): string {
  const cleanBase = baseUrl.replace(/\/+$/, '')
  const cleanPath = path.startsWith('/') ? path : `/${path}`
  return `${cleanBase}${cleanPath}`
}

export function telegramHeroUrl(baseUrl: string, fileName: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/telegram/${fileName}`
}

export function isContractAddr(value: string): boolean {
  return /^C[A-Z2-7]{55}$/.test(value)
}

export function isAccountAddr(value: string): boolean {
  return /^G[A-Z2-7]{55}$/.test(value)
}

export function isSecretSeed(value: string): boolean {
  return /^S[A-Z2-7]{55}$/.test(value)
}

export function explorerNetworkSegment(network?: string): 'public' | 'testnet' {
  return network === 'mainnet' ? 'public' : 'testnet'
}

export function detectStellarAddress(
  text: string,
): { kind: 'contract' | 'account' | 'secret'; value: string } | null {
  const parts = text.trim().split(/[^A-Z2-7]+/)
  // Always prioritize Stellar secret seeds (S...) anywhere in the message
  // so pasting "SECRET=SB..." or "CA... SB..." still triggers immediate auto-deletion & warning.
  for (const part of parts) {
    if (isSecretSeed(part)) return { kind: 'secret', value: part }
  }
  const tokens = text.trim().split(/\s+/)
  for (const raw of tokens) {
    const clean = raw.replace(/[^A-Z2-7]/g, '')
    if (isSecretSeed(clean)) return { kind: 'secret', value: clean }
  }
  for (const part of parts) {
    if (isContractAddr(part)) return { kind: 'contract', value: part }
    if (isAccountAddr(part)) return { kind: 'account', value: part }
  }
  for (const raw of tokens) {
    const clean = raw.replace(/[^A-Z2-7]/g, '')
    if (isContractAddr(clean)) return { kind: 'contract', value: clean }
    if (isAccountAddr(clean)) return { kind: 'account', value: clean }
  }
  return null
}

/** Extracts `$TICKER` mentions like `$ASTRO` (requires >=1 letter so `$50` is ignored). */
export function detectTickerMention(text: string): string | null {
  const match = text.match(/(?:^|\s)\$([A-Za-z0-9]{2,12})\b/)
  if (!match?.[1]) return null
  const sym = match[1].toUpperCase()
  if (!/[A-Z]/.test(sym)) return null
  return sym
}

export function parseCommandAndArg(text: string): {
  command: string | null
  arg: string
} {
  const trimmed = text.trim()
  if (!trimmed.startsWith('/')) {
    return { command: null, arg: '' }
  }
  const [rawCmd, ...rest] = trimmed.split(/\s+/)
  const withoutBot = (rawCmd ?? '').slice(1).split('@')[0]?.toLowerCase() ?? ''
  return {
    command: withoutBot || null,
    arg: rest.join(' ').trim(),
  }
}

/** Extracts `@botusername` from `/cmd@botusername` when present (lowercased). */
export function extractCommandTargetBot(text: string): string | null {
  const trimmed = text.trim()
  if (!trimmed.startsWith('/')) return null
  const [rawCmd] = trimmed.split(/\s+/)
  const atIdx = (rawCmd ?? '').indexOf('@')
  if (atIdx < 0) return null
  const target = (rawCmd ?? '').slice(atIdx + 1).trim().toLowerCase()
  return target || null
}

export function miniAppStartUrl(
  botUsername = DEFAULT_BOT_USERNAME,
  startParam?: string,
  hasMainApp = false,
  shortName?: string,
): string {
  const cleanShort = shortName?.trim()
  const base = cleanShort
    ? `https://t.me/${botUsername}/${cleanShort}`
    : `https://t.me/${botUsername}`
  const param = startParam || 'home'
  if (hasMainApp || cleanShort) {
    return `${base}?startapp=${encodeURIComponent(param)}`
  }
  return `${base}?start=${encodeURIComponent(param)}`
}

export function webAppBtn(text: string, url: string): InlineKeyboardButton {
  return { text, web_app: { url } }
}

export function miniAppBtn(
  text: string,
  path: string,
  baseUrl: string,
  inGroup = false,
  startParam?: string,
  botUsername = DEFAULT_BOT_USERNAME,
  hasMainApp = false,
): InlineKeyboardButton {
  if (inGroup) {
    return { text, url: miniAppStartUrl(botUsername, startParam, hasMainApp) }
  }
  return webAppBtn(text, appUrl(baseUrl, path))
}

export function cbBtn(text: string, data: string): InlineKeyboardButton {
  return { text, callback_data: data }
}
