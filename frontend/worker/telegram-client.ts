import type { BotRenderedView, Env } from './types'

const TELEGRAM_API = 'https://api.telegram.org'
const seenPulseTxHashes = new Set<string>()
const pulseIpTimestamps = new Map<string, number>()

export const API_SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
}

export async function callTelegram(
  token: string,
  method: string,
  payload: Record<string, unknown>,
): Promise<Response> {
  const signal =
    typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal
      ? AbortSignal.timeout(8_000)
      : undefined
  return fetch(`${TELEGRAM_API}/bot${encodeURIComponent(token)}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  })
}

export function sendTypingNonBlocking(
  token: string,
  chatId: number,
  threadId?: number,
): void {
  const payload: Record<string, unknown> = {
    chat_id: chatId,
    action: 'typing',
  }
  if (typeof threadId === 'number') payload.message_thread_id = threadId
  void callTelegram(token, 'sendChatAction', payload).catch(() => undefined)
}

export async function sendRenderedView(
  token: string,
  chatId: number,
  view: BotRenderedView,
  replyToMessageId?: number,
  threadId?: number,
): Promise<boolean> {
  const replyParams =
    typeof replyToMessageId === 'number'
      ? {
          message_id: replyToMessageId,
          allow_sending_without_reply: true,
        }
      : undefined

  if (view.photoUrl && view.text.length <= 1024) {
    const photoPayload: Record<string, unknown> = {
      chat_id: chatId,
      photo: view.photoUrl,
      caption: view.text,
      parse_mode: 'HTML',
      reply_markup: view.reply_markup,
    }
    if (typeof threadId === 'number') photoPayload.message_thread_id = threadId
    if (replyParams) photoPayload.reply_parameters = replyParams
    const photoRes = await callTelegram(token, 'sendPhoto', photoPayload)
    if (photoRes.ok) return true
    const photoErr = await photoRes.text().catch(() => '')
    console.warn('[AstroGate Bot] sendPhoto fallback to text:', chatId, photoRes.status, photoErr)
  }

  const payload: Record<string, unknown> = {
    chat_id: chatId,
    text: view.text,
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
    reply_markup: view.reply_markup,
  }
  if (typeof threadId === 'number') payload.message_thread_id = threadId
  if (replyParams) payload.reply_parameters = replyParams
  let res = await callTelegram(token, 'sendMessage', payload)
  if (res.status === 429) {
    const retryJson = (await res.json().catch(() => null)) as {
      parameters?: { retry_after?: number }
    } | null
    const waitSec = Math.min(3, Math.max(1, Number(retryJson?.parameters?.retry_after ?? 1)))
    await new Promise((r) => setTimeout(r, waitSec * 1000))
    res = await callTelegram(token, 'sendMessage', payload)
  }
  if (!res.ok && res.status === 400 && (typeof threadId === 'number' || replyParams)) {
    const firstErr = await res.text().catch(() => '')
    console.warn('[AstroGate Bot] sendMessage 400 retry without thread/reply:', chatId, firstErr)
    const fallbackPayload: Record<string, unknown> = {
      chat_id: chatId,
      text: view.text,
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      reply_markup: view.reply_markup,
    }
    res = await callTelegram(token, 'sendMessage', fallbackPayload)
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    console.error('[AstroGate Bot] sendMessage failed:', chatId, res.status, errText)
    return false
  }
  return true
}

export async function tryDeleteMessage(
  token: string,
  chatId: number,
  messageId: number,
): Promise<boolean> {
  try {
    const res = await callTelegram(token, 'deleteMessage', {
      chat_id: chatId,
      message_id: messageId,
    })
    return res.ok
  } catch {
    return false
  }
}

export async function editRenderedView(
  token: string,
  chatId: number,
  messageId: number,
  view: BotRenderedView,
  isPhoto = false,
  threadId?: number,
): Promise<void> {
  const wantsPhoto = Boolean(view.photoUrl && view.text.length <= 1024)

  if (isPhoto && wantsPhoto) {
    const res = await callTelegram(token, 'editMessageMedia', {
      chat_id: chatId,
      message_id: messageId,
      media: {
        type: 'photo',
        media: view.photoUrl,
        caption: view.text,
        parse_mode: 'HTML',
      },
      reply_markup: view.reply_markup,
    })
    if (!res.ok) {
      const body = await res.text().catch(() => '')
      if (!body.includes('message is not modified')) {
        await sendRenderedView(token, chatId, view, undefined, threadId)
      }
    }
    return
  }

  // Telegram does not allow converting text <-> photo in-place via editMessage*
  if (isPhoto !== wantsPhoto) {
    const sent = await sendRenderedView(token, chatId, view, undefined, threadId)
    if (sent) {
      await tryDeleteMessage(token, chatId, messageId)
    }
    return
  }

  const res = await callTelegram(token, 'editMessageText', {
    chat_id: chatId,
    message_id: messageId,
    text: view.text,
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
    reply_markup: view.reply_markup,
  })
  // Ignore harmless "message is not modified" responses from rapid double taps
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    if (!body.includes('message is not modified')) {
      // Fallback to sending fresh message if original was deleted or uneditable
      await sendRenderedView(token, chatId, view, undefined, threadId)
    }
  }
}

export function pulseCorsHeaders(
  origin: string | null,
  appBaseUrl?: string,
  requestOrigin?: string,
): Record<string, string> {
  const allowedOrigins = new Set<string>([
    'https://astrogate.pages.dev',
    'https://gate.astronuna.com',
  ])
  if (appBaseUrl && appBaseUrl.startsWith('https://')) {
    allowedOrigins.add(appBaseUrl.replace(/\/+$/, ''))
  }
  if (requestOrigin && requestOrigin.startsWith('https://')) {
    allowedOrigins.add(requestOrigin.replace(/\/+$/, ''))
  }
  let allowed = 'https://astrogate.pages.dev'
  if (origin && (allowedOrigins.has(origin) || /^https:\/\/[a-z0-9-]+\.astrogate\.pages\.dev$/.test(origin))) {
    allowed = origin
  }
  return {
    ...API_SECURITY_HEADERS,
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Telegram-Init-Data',
    Vary: 'Origin',
  }
}

export async function isPulseRateLimited(ip: string): Promise<boolean> {
  const now = Date.now()
  const last = pulseIpTimestamps.get(ip)
  if (last !== undefined && now - last < 5_000) {
    return true
  }
  if (!pulseIpTimestamps.has(ip) && pulseIpTimestamps.size >= 1024) {
    const oldest = pulseIpTimestamps.keys().next().value
    if (oldest) pulseIpTimestamps.delete(oldest)
  }
  pulseIpTimestamps.set(ip, now)
  try {
    const cacheStorage = (globalThis as { caches?: { open: (n: string) => Promise<Cache> } }).caches
    if (!cacheStorage) return false
    const cache = await cacheStorage.open('astrogate-pulse-rl-v1')
    const req = new Request(`https://rl.astrogate.internal/${encodeURIComponent(ip)}`)
    const hit = await cache.match(req)
    if (hit) return true
    await cache.put(
      req,
      new Response('1', { headers: { 'Cache-Control': 'public, max-age=5' } }),
    )
  } catch {
    return false
  }
  return false
}

export async function claimPulseTxOnce(txHash: string, env: Env): Promise<boolean> {
  if (seenPulseTxHashes.has(txHash)) return false
  seenPulseTxHashes.add(txHash)
  if (seenPulseTxHashes.size > 1024) {
    const oldest = seenPulseTxHashes.values().next().value
    if (oldest) seenPulseTxHashes.delete(oldest)
  }
  try {
    if (env.ASTRO_KV) {
      const kvKey = `pulse:tx:${txHash}`
      const hit = await env.ASTRO_KV.get(kvKey)
      if (hit) return false
      await env.ASTRO_KV.put(kvKey, '1', { expirationTtl: 3600 })
    }
  } catch {
    // Fallback to in-memory deduplication
  }
  return true
}
