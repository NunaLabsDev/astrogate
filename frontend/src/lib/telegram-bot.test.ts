import { describe, expect, it, vi } from 'vitest'
import { Keypair, nativeToScVal, rpc as sorobanRpc } from '@stellar/stellar-sdk'
import workerDefault, {
  handleWorkerRequest,
  pulseCorsHeaders,
  verifyTelegramInitData,
} from '../../worker/index'
import {
  parseLaunchpadContractEvent,
  renderLaunchpadEventTelegramView,
  routeLaunchpadEventTargets,
} from '../../worker/events'
import {
  answerProtocolQuestion,
  detectScamOrPhishing,
} from '../../worker/ai'
import { computePilotPerks, computeQuestSummary } from '../../worker/quests'
import {
  buildCanonicalTelegramLinkMessage as buildTelegramLinkMessage,
  resolveWalletIdentity,
} from '../../worker/wallet'
import { MAINNET_XLM_SAC, resolveWorkerNetwork } from '../../worker/rpc'
import {
  buildAccountInspectorView,
  buildAiAnswerView,
  buildCommunityDigestView,
  buildGroupWelcomeView,
  buildHelpView,
  buildInlineMarketResults,
  buildKingOfTheHillView,
  buildLaunchView,
  buildMarketView,
  buildModerationWarningView,
  buildQuestsView,
  buildRewardsView,
  buildSecretKeyWarningView,
  buildShoutsView,
  buildSorobitsView,
  buildTokenInspectorView,
  buildV42RulesView,
  buildWalletResolveView,
  buildWalletView,
  buildWelcomeView,
  detectStellarAddress,
  detectTickerMention,
  escapeHtml,
  miniAppStartUrl,
  parseCommandAndArg,
  progressBar,
} from '../../worker/views'
import type { InlineKeyboardMarkup } from '../../worker/types'

const SAMPLE_CONTRACT = 'CAI637WCEILQF3ZYOV6BRUCX532XQIVOOJ4CRWFPWHQRJHOH5OKHSXRE'
const SAMPLE_ACCOUNT = 'GDQT2KMQ5I2EFDK3WG42YBHRIC4B7OXL7K2G3IC2Z6LPTJEEOMXD7NQE'
const SAMPLE_SECRET = 'SCZANGBA5YHTNYVVV4C3U252E2B6P6F5T3U6MM63WBSBZATAQI3EBTQ4'

function assertValidCallbacks(markup: InlineKeyboardMarkup): void {
  for (const row of markup.inline_keyboard) {
    for (const btn of row) {
      if (btn.callback_data) {
        const bytes = new TextEncoder().encode(btn.callback_data).length
        expect(bytes).toBeLessThanOrEqual(64)
      }
    }
  }
}

describe('Telegram bot views & parsers', () => {
  it('parses bot slash commands with optional bot username mention', () => {
    expect(parseCommandAndArg('/start')).toEqual({ command: 'start', arg: '' })
    expect(parseCommandAndArg('/market@AstroGateSorobanBot')).toEqual({
      command: 'market',
      arg: '',
    })
    expect(parseCommandAndArg(`/token ${SAMPLE_CONTRACT}`)).toEqual({
      command: 'token',
      arg: SAMPLE_CONTRACT,
    })
    expect(parseCommandAndArg('hello world')).toEqual({
      command: null,
      arg: '',
    })
  })

  it('detects contract, account, and secret Stellar strings cleanly', () => {
    expect(detectStellarAddress(`check ${SAMPLE_CONTRACT} please`)).toEqual({
      kind: 'contract',
      value: SAMPLE_CONTRACT,
    })
    expect(detectStellarAddress(SAMPLE_ACCOUNT)).toEqual({
      kind: 'account',
      value: SAMPLE_ACCOUNT,
    })
    expect(detectStellarAddress(`oops ${SAMPLE_SECRET}`)).toEqual({
      kind: 'secret',
      value: SAMPLE_SECRET,
    })
    // Secret seed must still be detected even when preceded by a contract/account address
    expect(detectStellarAddress(`check ${SAMPLE_CONTRACT} seed ${SAMPLE_SECRET}`)).toEqual({
      kind: 'secret',
      value: SAMPLE_SECRET,
    })
    expect(detectStellarAddress('just chatting')).toBeNull()
  })

  it('escapes untrusted HTML characters cleanly', () => {
    expect(escapeHtml('<script>alert("x") &</script>')).toBe(
      '&lt;script&gt;alert("x") &amp;&lt;/script&gt;',
    )
  })

  it('renders crisp progress bars clamped to [0, 100]', () => {
    expect(progressBar(-5, 10)).toBe('░░░░░░░░░░')
    expect(progressBar(50, 10)).toBe('▓▓▓▓▓░░░░░')
    expect(progressBar(150, 10)).toBe('▓▓▓▓▓▓▓▓▓▓')
  })

  it('keeps all callback_data payloads strictly <= 64 UTF-8 bytes across all views', () => {
    const views = [
      buildWelcomeView('Ana <script>', 'es'),
      buildWelcomeView('Alex', 'en'),
      buildMarketView(
        [
          {
            id: SAMPLE_CONTRACT,
            name: 'Moon <Rock>',
            symbol: 'MOON',
            graduated: false,
            curveXlmNet: 4_500_000_000n,
            pairId: null,
            reserveXlmStroops: 0n,
          },
          {
            id: SAMPLE_CONTRACT,
            name: 'Astro Test',
            symbol: 'ASTRO',
            graduated: true,
            curveXlmNet: 10_000_000_000n,
            pairId: SAMPLE_CONTRACT,
            reserveXlmStroops: 2_500_000_000n,
          },
        ],
        'es',
      ),
      buildLaunchView('es', undefined, true),
      buildWalletView('en'),
      buildV42RulesView('es'),
      buildHelpView('es'),
      buildTokenInspectorView(
        SAMPLE_CONTRACT,
        {
          tokenId: SAMPLE_CONTRACT,
          name: 'Test <Token>',
          symbol: 'TST',
          decimals: 7,
          totalSupply: 100_000_000_000_000n,
          curve: {
            graduated: false,
            curveXlmNet: 5_000_000_000n,
            realXlmVault: 5_100_000_000n,
            tokensSold: 21_000_000_000_000n,
            buybackXlmReserve: 0n,
            burnVaultRemaining: 29_500_000_000_000n,
            burnMilestoneStage: 0,
            pair: null,
            creator: SAMPLE_ACCOUNT,
          },
          kingShout: {
            sender: SAMPLE_ACCOUNT,
            amount: 50_000_000_000n,
            message: 'LFG <Soroban> & Astro!',
          },
          dexReserveXlm: null,
        },
        'es',
      ),
      buildTokenInspectorView(SAMPLE_CONTRACT, null, 'en'),
      buildAccountInspectorView(
        SAMPLE_ACCOUNT,
        { accountId: SAMPLE_ACCOUNT, funded: true, xlmBalance: '1,234.56', assetCount: 3 },
        'es',
      ),
      buildSecretKeyWarningView('es'),
      buildSecretKeyWarningView('en', undefined, true, true),
      buildKingOfTheHillView(
        [
          {
            id: SAMPLE_CONTRACT,
            name: 'Hill <Coin>',
            symbol: 'HILL',
            graduated: false,
            curveXlmNet: 8_200_000_000n,
            pairId: null,
            reserveXlmStroops: 0n,
          },
        ],
        {
          symbol: 'HILL',
          amount: 50_000_000_000n,
          decimals: 7,
          message: 'Claiming <the> hill!',
          tokenId: SAMPLE_CONTRACT,
        },
        'en',
        undefined,
        true,
      ),
    ]

    for (const view of views) {
      assertValidCallbacks(view.reply_markup)
      expect(view.text).not.toContain('<script>')
    }
  })

  it('uses url deep links instead of web_app buttons when rendering inside groups', () => {
    const groupViews = [
      buildWelcomeView('Alex', 'en', undefined, undefined, true),
      buildMarketView(
        [
          {
            id: SAMPLE_CONTRACT,
            name: 'Astro Test',
            symbol: 'ASTRO',
            graduated: true,
            curveXlmNet: 10_000_000_000n,
            pairId: SAMPLE_CONTRACT,
            reserveXlmStroops: 2_500_000_000n,
          },
        ],
        'en',
        undefined,
        false,
        true,
      ),
      buildKingOfTheHillView([], null, 'en', undefined, true),
      buildHelpView('en', undefined, true),
      buildQuestsView('en', undefined, true),
      buildRewardsView('en', undefined, true),
      buildShoutsView(SAMPLE_CONTRACT, null, 'en', undefined, true),
      buildSorobitsView(undefined, true),
    ]

    for (const view of groupViews) {
      assertValidCallbacks(view.reply_markup)
      expect(view.text).not.toContain('Completa misiones')
      expect(view.text).not.toContain('Programa comunitario')
      if (view.photoUrl) {
        expect(view.text.length).toBeLessThanOrEqual(1024)
      }
      for (const row of view.reply_markup.inline_keyboard) {
        for (const btn of row) {
          expect(btn.web_app).toBeUndefined()
          expect(btn.text).not.toContain('Cambiar a Español')
          expect(btn.text).not.toContain('Inicio')
          if (btn.url && !btn.url.includes('t.me/share/url')) {
            // Group chat links must stay inside Telegram (never external browser URLs)
            expect(btn.url).toContain('https://t.me/')
            expect(btn.url).not.toContain('astrogate.pages.dev')
          }
        }
      }
    }

    const qView = buildQuestsView('en', undefined, true)
    expect(qView.text).toContain('Sorobits')
    expect(qView.text).not.toContain('Pixel Astro')

    const deletedWarn = buildSecretKeyWarningView('en', undefined, true, true)
    expect(deletedWarn.text).toContain('auto-deleted')
    expect(buildWelcomeView('Alex', 'en').text).toContain('Built by NunaLabs')
  })

  it('builds filtered inline query articles with NunaLabs branding and deep links', () => {
    const items = [
      {
        id: SAMPLE_CONTRACT,
        name: 'Astro Test',
        symbol: 'ASTRO',
        graduated: true,
        curveXlmNet: 10_000_000_000n,
        pairId: SAMPLE_CONTRACT,
        reserveXlmStroops: 2_500_000_000n,
      },
      {
        id: 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM',
        name: 'Wave Dog',
        symbol: 'WAVE',
        graduated: false,
        curveXlmNet: 4_000_000_000n,
        pairId: null,
        reserveXlmStroops: 0n,
      },
    ]

    const results = buildInlineMarketResults(items, 'astro')
    expect(results).toHaveLength(1)
    expect(results[0]?.input_message_content.message_text).toContain('Built by NunaLabs')
    expect(results[0]?.reply_markup.inline_keyboard[0]?.[0]?.url).toContain(
      `start=${SAMPLE_CONTRACT}`,
    )
  })

  it('builds group-safe shouts and rewards views with NunaLabs branding', () => {
    const shoutsView = buildShoutsView(
      SAMPLE_CONTRACT,
      {
        tokenId: SAMPLE_CONTRACT,
        name: 'Astro Test',
        symbol: 'ASTRO',
        decimals: 7,
        kingShout: {
          sender: SAMPLE_ACCOUNT,
          amount: 50_000_000_000n,
          message: 'King of the hill <AST>!',
          ledger: 5769911,
        },
        shouts: [
          {
            sender: SAMPLE_ACCOUNT,
            amount: 500_000_000n,
            message: 'Burn-to-Chat live!',
            ledger: 5769910,
          },
        ],
      },
      'en',
      undefined,
      true,
    )
    assertValidCallbacks(shoutsView.reply_markup)
    expect(shoutsView.text).toContain('Built by NunaLabs')
    expect(shoutsView.text).not.toContain('<AST>')
    expect(shoutsView.reply_markup.inline_keyboard[0]?.[0]?.web_app).toBeUndefined()

    const rewardsView = buildRewardsView('en', undefined, true, undefined, {
      accountId: SAMPLE_ACCOUNT,
      funded: true,
      xlmBalance: '500.00',
      assetCount: 2,
    })
    assertValidCallbacks(rewardsView.reply_markup)
    expect(rewardsView.text).toContain('Wallet Verified')
    expect(rewardsView.text).toContain('Built by NunaLabs')
  })

  it('parses, routes, and renders Soroban shout_event for Telegram bridge', () => {
    const parsed = parseLaunchpadContractEvent({
      id: '0024781579045871616-0000000001',
      ledger: 5769911,
      txHash: 'a'.repeat(64),
      topic: [
        nativeToScVal('shout_event', { type: 'symbol' }),
        nativeToScVal(SAMPLE_CONTRACT, { type: 'address' }),
      ],
      value: nativeToScVal({
        amount: 75_000_000_000n,
        is_king: true,
        ledger: 5769911,
        message: 'LFG <Soroban>',
        sender: SAMPLE_ACCOUNT,
      }),
    })

    expect(parsed).not.toBeNull()
    expect(parsed?.kind).toBe('shout')
    if (!parsed) return

    expect(routeLaunchpadEventTargets(parsed)).toEqual({
      feed: true,
      community: false,
    })
    const card = renderLaunchpadEventTelegramView(parsed, {
      symbol: 'ASTRO',
      name: 'Astro Test',
      decimals: 7,
    })
    expect(card.text).toContain('NEW KING SHOUT')
    expect(card.text).toContain('LFG &lt;Soroban&gt;')
    expect(card.reply_markup.inline_keyboard[0]?.[0]?.url).toContain(
      `start=${SAMPLE_CONTRACT}`,
    )
  })

  it('routes all automated alerts strictly to Live Feed with anti-spam thresholds and Sorobits support', () => {
    const baseTrade = {
      id: 'ev-1',
      ledger: 123,
      txHash: 'b'.repeat(64),
      tokenId: SAMPLE_CONTRACT,
      trader: SAMPLE_ACCOUNT,
      tokenAmount: 50_000_000_000n,
    }

    // Dust trade (< 2 XLM, < 80% curve) filtered out of Feed
    expect(
      routeLaunchpadEventTargets({
        ...baseTrade,
        kind: 'trade',
        isBuy: true,
        xlmAmount: 10_000_000n,
        curveXlmNet: 1_000_000_000n,
      }),
    ).toEqual({ feed: false, community: false })

    // Normal buy >= 2 XLM and normal sell >= 2 XLM both post ONLY to Feed
    const buyEv = {
      ...baseTrade,
      kind: 'trade' as const,
      isBuy: true,
      xlmAmount: 50_000_000n,
      curveXlmNet: 2_500_000_000n,
    }
    const sellEv = {
      ...baseTrade,
      kind: 'trade' as const,
      isBuy: false,
      xlmAmount: 40_000_000n,
      curveXlmNet: 2_100_000_000n,
    }
    expect(routeLaunchpadEventTargets(buyEv)).toEqual({ feed: true, community: false })
    expect(routeLaunchpadEventTargets(sellEv)).toEqual({ feed: true, community: false })
    expect(
      renderLaunchpadEventTelegramView(sellEv, { symbol: 'ASTRO', name: 'Astro', decimals: 7 })
        .text,
    ).toContain('Curve Sell')

    // Near graduation >= 80% triggers highlighted push alert ONLY in Feed
    const nearGradBuy = {
      ...baseTrade,
      kind: 'trade' as const,
      isBuy: true,
      xlmAmount: 10_000_000n,
      curveXlmNet: 8_500_000_000n,
    }
    expect(routeLaunchpadEventTargets(nearGradBuy)).toEqual({
      feed: true,
      community: false,
    })
    expect(
      renderLaunchpadEventTelegramView(nearGradBuy, {
        symbol: 'ASTRO',
        name: 'Astro',
        decimals: 7,
      }).text,
    ).toContain('Almost Graduated')

    // Graduations, launches, buyback burns, and stage-2 milestones never spam Community
    expect(
      routeLaunchpadEventTargets({
        kind: 'graduated',
        id: 'grad-1',
        ledger: 124,
        tokenId: SAMPLE_CONTRACT,
        pairId: SAMPLE_CONTRACT,
        xlmDeposited: 10_000_000_000n,
        vaultBurned: 14_750_000_000_000n,
      }),
    ).toEqual({ feed: true, community: false })
    expect(
      routeLaunchpadEventTargets({
        kind: 'burn',
        id: 'm1',
        ledger: 124,
        tokenId: SAMPLE_CONTRACT,
        burnKind: 'milestone',
        tokensBurned: 14_750_000_000_000n,
        xlmSpentOrStage: 1n,
      }),
    ).toEqual({ feed: false, community: false })
    expect(
      routeLaunchpadEventTargets({
        kind: 'burn',
        id: 'm2',
        ledger: 200,
        tokenId: SAMPLE_CONTRACT,
        burnKind: 'milestone',
        tokensBurned: 14_750_000_000_000n,
        xlmSpentOrStage: 2n,
      }),
    ).toEqual({ feed: true, community: false })

    // Synthetic E2E smoke shouts stay out of Feed & Community
    expect(
      routeLaunchpadEventTargets({
        kind: 'shout',
        id: 'e2e',
        ledger: 125,
        tokenId: SAMPLE_CONTRACT,
        sender: SAMPLE_ACCOUNT,
        amount: 500_000_000n,
        message: '[Testnet E2E] Curve check 123',
        isKing: false,
      }),
    ).toEqual({ feed: false, community: false })

    // Sorobits minted & rank evolution events parse cleanly and route to Feed
    const sorobitMint = parseLaunchpadContractEvent({
      id: 'sb-1',
      ledger: 300,
      topic: [
        nativeToScVal('sorobit_minted_event', { type: 'symbol' }),
        nativeToScVal(SAMPLE_ACCOUNT, { type: 'address' }),
        nativeToScVal(9, { type: 'u32' }),
      ],
      value: nativeToScVal({
        edition: 3,
        dna: new Uint8Array(32),
        soulbound: true,
      }),
    })
    expect(sorobitMint?.kind).toBe('sorobit_mint')
    if (sorobitMint) {
      expect(routeLaunchpadEventTargets(sorobitMint)).toEqual({
        feed: false,
        community: false,
      })
      const rendered = renderLaunchpadEventTelegramView(sorobitMint, {
        symbol: 'SBIT',
        name: 'Sorobits',
        decimals: 0,
      })
      expect(rendered.text).toContain('SBIT #9')
      expect(rendered.text).toContain('Genesis Archetype #AGQ03')
    }
  })

  it('detects $TICKER mentions cleanly without matching USD amounts', () => {
    expect(detectTickerMention('check $astro now')).toBe('ASTRO')
    expect(detectTickerMention('$DEMO to the moon!')).toBe('DEMO')
    expect(detectTickerMention('worth $50 or $100 today')).toBeNull()
    expect(detectTickerMention('just chatting')).toBeNull()
  })

  it('computes Stellar Quest-style badge unlocks and renders group-safe /quests view', () => {
    const progress = computeQuestSummary({
      accountId: SAMPLE_ACCOUNT,
      funded: true,
      launchedCount: 1,
      shoutCount: 2,
      graduatedCount: 1,
      swapCount: 2,
      assetCount: 1,
      kingBurnCount: 1,
    })
    expect(progress.unlockedCount).toBe(8)
    expect(progress.unlocked).toEqual({
      pioneer: true,
      launcher: true,
      shouter: true,
      graduate: true,
      og: true,
      whale: true,
      phoenix: true,
      legend: true,
    })

    const perks = computePilotPerks(progress)
    expect(perks.chatTitle).toContain('Genesis Legend')
    expect(perks.sprintMultiplier).toBe('2.0x')
    expect(perks.feedPriority).toBe(true)
    expect(perks.vipAlphaAccess).toBe(true)

    const view = buildQuestsView('en', undefined, true, undefined, progress)
    assertValidCallbacks(view.reply_markup)
    expect(view.text).toContain('8/8')
    expect(view.text).toContain('Sprint Boost')
    expect(view.text).toContain('Floodgate Pioneer')
    expect(view.text).toContain('Genesis Legend')
    expect(view.text).toContain('Built by NunaLabs')
    for (const row of view.reply_markup.inline_keyboard) {
      for (const btn of row) {
        expect(btn.web_app).toBeUndefined()
      }
    }
  })

  it('attaches Sorobits visual hero cards and keeps photo captions <= 1024 chars across bot views', () => {
    const sampleMarkets = Array.from({ length: 5 }, (_, idx) => ({
      id: `C${'A'.repeat(54)}${idx}`,
      symbol: `TOK${idx}`,
      name: `Sample Token ${idx}`,
      graduated: idx % 2 === 1,
      curveXlmNet: BigInt((idx + 1) * 150) * 10_000_000n,
      reserveXlmStroops: 2_500_000_000n,
      pairId: null,
    }))
    const fullProgress = {
      ...computeQuestSummary({
        accountId: SAMPLE_ACCOUNT,
        funded: true,
        launchedCount: 1,
        shoutCount: 1,
        graduatedCount: 1,
        swapCount: 1,
        assetCount: 2,
        kingBurnCount: 1,
      }),
      sorobitsBalance: 3,
      sorobitsIds: [0, 1, 2],
    }

    const photoViews = [
      buildWelcomeView('Tester', 'en', undefined, undefined, true),
      buildSorobitsView(undefined, true),
      buildMarketView(sampleMarkets, 'en', undefined, false, true),
      buildKingOfTheHillView(
        sampleMarkets,
        {
          symbol: 'TOK0',
          amount: 50_000_000_000n,
          decimals: 7,
          message: 'Longest king shout test payload!',
          tokenId: SAMPLE_CONTRACT,
        },
        'en',
        undefined,
        true,
      ),
      buildLaunchView('en', undefined, true, true),
      buildWalletView('en', undefined, true),
      buildV42RulesView('en', undefined, true),
      buildHelpView('en', undefined, true),
      buildRewardsView('en', undefined, true, undefined, {
        accountId: SAMPLE_ACCOUNT,
        funded: true,
        xlmBalance: '1000.00',
        assetCount: 3,
      }),
      buildQuestsView('en', undefined, true),
      buildQuestsView('en', undefined, true, undefined, fullProgress),
    ]

    for (const view of photoViews) {
      expect(view.photoUrl).toMatch(/^https:\/\/astrogate\.pages\.dev\/telegram\/.*\.png$/)
      expect(view.text.length).toBeLessThanOrEqual(1024)
      assertValidCallbacks(view.reply_markup)
      for (const row of view.reply_markup.inline_keyboard) {
        for (const btn of row) {
          expect(btn.web_app).toBeUndefined()
          if (btn.url && btn.url.includes('astrogate.pages.dev')) {
            throw new Error(`External pages URL leaked into Telegram button: ${btn.url}`)
          }
        }
      }
    }
  })

  it('prevents AGQ05 Early OG spoofing when ecosystemTokenCount is 0', () => {
    const spoofed = computeQuestSummary({
      accountId: SAMPLE_ACCOUNT,
      funded: true,
      launchedCount: 0,
      shoutCount: 0,
      graduatedCount: 0,
      swapCount: 0,
      assetCount: 12,
      ecosystemTokenCount: 0,
      kingBurnCount: 0,
    })
    expect(spoofed.unlocked.og).toBe(false)
    expect(spoofed.unlocked.pioneer).toBe(true)
  })

  it('enforces worker webhook auth, strict pulse CORS allowlist, and initData HMAC', async () => {
    const badCors = pulseCorsHeaders('https://evil.workers.dev')
    expect(badCors['Access-Control-Allow-Origin']).toBe('https://astrogate.pages.dev')
    expect(badCors.Vary).toBe('Origin')

    const goodCors = pulseCorsHeaders('https://astrogate.pages.dev')
    expect(goodCors['Access-Control-Allow-Origin']).toBe('https://astrogate.pages.dev')

    const env = {
      ASSETS: { fetch: async () => new Response('ok') },
      TELEGRAM_BOT_TOKEN: '123456:test-bot-token',
      TELEGRAM_WEBHOOK_SECRET: 'super-secret-webhook',
    }

    const healthRes = await handleWorkerRequest(
      new Request('https://astrogate-bot.workers.dev/health'),
      env,
    )
    expect(healthRes.status).toBe(200)
    expect(healthRes.headers.get('X-Content-Type-Options')).toBe('nosniff')

    const unauthWebhook = await handleWorkerRequest(
      new Request('https://astrogate-bot.workers.dev/telegram/webhook', {
        method: 'POST',
        body: '{}',
      }),
      env,
    )
    expect(unauthWebhook.status).toBe(401)

    const pulseUnauthorizedOrigin = await handleWorkerRequest(
      new Request('https://astrogate-bot.workers.dev/api/telegram/pulse', {
        method: 'POST',
        headers: { Origin: 'https://attacker.workers.dev', 'Content-Type': 'application/json' },
        body: JSON.stringify({ txHash: 'a'.repeat(64) }),
      }),
      env,
    )
    expect(pulseUnauthorizedOrigin.status).toBe(403)

    // Verify valid HMAC initData passes and tampered initData fails
    const botToken = '123456:test-bot-token'
    const authDate = Math.floor(Date.now() / 1000)
    const enc = new TextEncoder()
    const webAppKey = await crypto.subtle.importKey(
      'raw',
      enc.encode('WebAppData'),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    )
    const secretKey = await crypto.subtle.sign('HMAC', webAppKey, enc.encode(botToken))
    const signKey = await crypto.subtle.importKey(
      'raw',
      secretKey,
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    )
    const dataCheck = `auth_date=${authDate}\nuser=${JSON.stringify({ id: 42 })}`
    const sig = await crypto.subtle.sign('HMAC', signKey, enc.encode(dataCheck))
    const hash = Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('')
    const initData = new URLSearchParams({
      auth_date: String(authDate),
      user: JSON.stringify({ id: 42 }),
      hash,
    }).toString()

    expect(await verifyTelegramInitData(initData, botToken)).toBe(true)
    expect(await verifyTelegramInitData(`${initData}tamper`, botToken)).toBe(false)
  })

  it('serves public read-only REST API, OpenAPI spec, and JSON-RPC 2.0 MCP server', async () => {
    const env = {
      ASSETS: { fetch: async () => new Response('ok') },
    }

    const openApiRes = await handleWorkerRequest(
      new Request('https://astrogate-bot.workers.dev/openapi.json'),
      env,
    )
    expect(openApiRes.status).toBe(200)
    expect(openApiRes.headers.get('Access-Control-Allow-Origin')).toBe('*')
    const spec = (await openApiRes.json()) as { openapi: string; paths: Record<string, unknown> }
    expect(spec.openapi).toBe('3.1.0')
    expect(spec.paths['/api/v1/tokens/{id}/audit']).toBeDefined()

    const healthApiRes = await handleWorkerRequest(
      new Request('https://astrogate-bot.workers.dev/api/v1/health'),
      env,
    )
    expect(healthApiRes.status).toBe(200)
    const healthJson = (await healthApiRes.json()) as {
      ok: boolean
      protocol: string
      tokenomics: { graduationTargetXlm: number }
    }
    expect(healthJson.ok).toBe(true)
    expect(healthJson.protocol).toBe('AstroGate')
    expect(healthJson.tokenomics.graduationTargetXlm).toBe(1000)

    const badQuoteRes = await handleWorkerRequest(
      new Request(
        `https://astrogate-bot.workers.dev/api/v1/tokens/${SAMPLE_CONTRACT}/quote?amountIn=abc&direction=buy`,
      ),
      env,
    )
    expect(badQuoteRes.status).toBe(400)

    const mcpInit = await handleWorkerRequest(
      new Request('https://astrogate-bot.workers.dev/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
      }),
      env,
    )
    expect(mcpInit.status).toBe(200)
    const initJson = (await mcpInit.json()) as {
      result: { serverInfo: { name: string } }
    }
    expect(initJson.result.serverInfo.name).toBe('astrogate-mcp')

    const mcpTools = await handleWorkerRequest(
      new Request('https://astrogate-bot.workers.dev/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
      }),
      env,
    )
    const toolsJson = (await mcpTools.json()) as {
      result: { tools: Array<{ name: string }> }
    }
    expect(toolsJson.result.tools.map((t) => t.name)).toContain('verify_anti_rug')
    expect(toolsJson.result.tools.map((t) => t.name)).toContain('resolve_wallet')

    const mcpCall = await handleWorkerRequest(
      new Request('https://astrogate-bot.workers.dev/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 3,
          method: 'tools/call',
          params: { name: 'get_protocol_info', arguments: {} },
        }),
      }),
      env,
    )
    const callJson = (await mcpCall.json()) as {
      result: { content: Array<{ text: string }> }
    }
    const overview = JSON.parse(callJson.result.content[0]?.text ?? '{}') as {
      version: string
    }
    expect(overview.version).toBe('v4.5-fair-flywheel')
  })

  it('stores and serves immutable SHA-256 content-addressed logos and fails closed on mainnet config', async () => {
    const kvStore = new Map<string, string>()
    const env = {
      ASSETS: { fetch: async () => new Response('ok') },
      ASTRO_KV: {
        get: async (k: string) => kvStore.get(k) ?? null,
        put: async (k: string, v: string) => {
          kvStore.set(k, v)
        },
      },
    }

    // Reject non-image bytes with 415
    const badRes = await handleWorkerRequest(
      new Request('https://astrogate.pages.dev/api/v1/logos', {
        method: 'POST',
        body: new TextEncoder().encode('<svg onload="alert(1)"/>'),
      }),
      env,
    )
    expect(badRes.status).toBe(415)

    // Store valid WebP header bytes and retrieve by immutable SHA-256 URL
    const webpBytes = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
      0x56, 0x50, 0x38, 0x20,
    ])
    const uploadRes = await handleWorkerRequest(
      new Request('https://astrogate.pages.dev/api/v1/logos', {
        method: 'POST',
        headers: { 'Content-Type': 'image/webp' },
        body: webpBytes,
      }),
      env,
    )
    expect(uploadRes.status).toBe(200)
    const uploaded = (await uploadRes.json()) as { ok: boolean; sha256: string; url: string }
    expect(uploaded.ok).toBe(true)
    expect(uploaded.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(uploaded.url).toBe(`https://astrogate.pages.dev/api/v1/logos/${uploaded.sha256}.webp`)
    expect(kvStore.has(`logo:${uploaded.sha256}`)).toBe(true)

    const getRes = await handleWorkerRequest(new Request(uploaded.url), env)
    expect(getRes.status).toBe(200)
    expect(getRes.headers.get('Content-Type')).toBe('image/webp')
    expect(getRes.headers.get('Cache-Control')).toContain('immutable')

    // Mainnet fail-closed check: never silently leaks testnet contract IDs
    const mainnetCfg = resolveWorkerNetwork({
      ...env,
      STELLAR_NETWORK: 'mainnet',
    })
    expect(mainnetCfg.xlmSac).toBe(MAINNET_XLM_SAC)
    expect(mainnetCfg.launchpadContractId).toBe('')
    expect(mainnetCfg.soroswapRouter).toBe('CAG5LRYQ5JVEUI5TEID72EYOVX44TTUJT5BQR2J6J77FH65PCCFAJDDH')

    // Mainnet dynamic stellar.toml
    const tomlRes = await handleWorkerRequest(
      new Request('https://astrogate.pages.dev/.well-known/stellar.toml'),
      {
        ...env,
        STELLAR_NETWORK: 'mainnet',
        DEVELOPER_TREASURY_ADDRESS: SAMPLE_ACCOUNT,
      },
    )
    expect(tomlRes.status).toBe(200)
    const tomlText = await tomlRes.text()
    expect(tomlText).toContain('Public Global Stellar Network ; September 2015')
    expect(tomlText).toContain(SAMPLE_ACCOUNT)
  })

  it('runs anti-scam moderation, AI copilot fallback/KV budget, and community welcome/digest views strictly in English', async () => {
    expect(detectScamOrPhishing('Click here to claim airdrop and validate your wallet')).toEqual({
      flagged: true,
      reason: 'scam_phrase',
    })
    expect(detectScamOrPhishing('Check this https://bit.ly/free-xlm')).toEqual({
      flagged: true,
      reason: 'phishing_link',
    })
    expect(detectScamOrPhishing('Check $ASTRO on https://t.me/AstroGateFeed!')).toEqual({
      flagged: false,
    })

    // Deterministic fallback when AI binding is absent
    const fallback = await answerProtocolQuestion('how do I launch a token?', 101, {
      ASSETS: { fetch: async () => new Response('ok') },
    })
    expect(fallback.poweredByAi).toBe(false)
    expect(fallback.answer).toContain('7 XLM')

    // AI binding + KV budget check + astrogate.pages.dev sanitization
    const kv = new Map<string, string>()
    const aiRes = await answerProtocolQuestion('explain Sorobits', 202, {
      ASSETS: { fetch: async () => new Response('ok') },
      ASTRO_KV: {
        get: async (k) => kv.get(k) ?? null,
        put: async (k, v) => {
          kv.set(k, v)
        },
      },
      AI: {
        run: async () => ({
          response: '<b>Sorobits</b> are 100% on-chain 32x32 SVG NFTs on Soroban.',
        }),
      },
    })
    expect(aiRes.poweredByAi).toBe(true)
    expect(aiRes.answer).not.toContain('<b>')
    expect(aiRes.answer).toContain('Sorobits')

    // Deep-link switching between ?start= and ?startapp= (Main Mini App)
    expect(miniAppStartUrl('AstroGateSorobanBot', 'market', false)).toBe(
      'https://t.me/AstroGateSorobanBot?start=market',
    )
    expect(miniAppStartUrl('AstroGateSorobanBot', 'market', true)).toBe(
      'https://t.me/AstroGateSorobanBot?startapp=market',
    )

    const extraViews = [
      buildGroupWelcomeView('Alex', 'AstroGateSorobanBot', 'https://t.me/addlist/sample', true),
      buildCommunityDigestView(
        [
          {
            id: SAMPLE_CONTRACT,
            name: 'Astro Test',
            symbol: 'ASTRO',
            graduated: false,
            curveXlmNet: 8_500_000_000n,
            pairId: null,
            reserveXlmStroops: 0n,
          },
        ],
        4,
        'AstroGateSorobanBot',
        'https://t.me/addlist/sample',
        true,
      ),
      buildAiAnswerView(aiRes.answer, true, undefined, true),
      buildModerationWarningView('scam_phrase', true),
    ]

    for (const v of extraViews) {
      assertValidCallbacks(v.reply_markup)
      for (const row of v.reply_markup.inline_keyboard) {
        for (const btn of row) {
          expect(btn.web_app).toBeUndefined()
          if (btn.url) expect(btn.url).not.toContain('astrogate.pages.dev')
        }
      }
    }
  })

  it('deduplicates Market quick-trade symbols, renders DEX-only graduated tokens cleanly, and keeps Home nav on King of the Hill', () => {
    const dedupMarket = buildMarketView(
      [
        {
          id: SAMPLE_CONTRACT,
          name: 'Demo One',
          symbol: 'DEMO',
          graduated: false,
          curveXlmNet: 1_000_000_000n,
          pairId: null,
          reserveXlmStroops: 0n,
        },
        {
          id: 'CD222222222222222222222222222222222222222222222222222222',
          name: 'Demo Two',
          symbol: 'DEMO',
          graduated: false,
          curveXlmNet: 500_000_000n,
          pairId: null,
          reserveXlmStroops: 0n,
        },
        {
          id: 'CD333333333333333333333333333333333333333333333333333333',
          name: 'AstroToken',
          symbol: 'ASTRO',
          graduated: true,
          curveXlmNet: 0n,
          pairId: 'CA32TMZ2AODXI7K7B6T2YPZR52HJKFCY5GT2DNHMOL326DLSNPX55BUP',
          reserveXlmStroops: 4_431_659_944n,
        },
      ],
      'en',
      'https://astrogate.pages.dev',
      false,
      false,
      'AstroGateSorobanBot',
      false,
    )
    const quickTradeLabels = dedupMarket.reply_markup.inline_keyboard[0]!.map((b) => b.text)
    expect(quickTradeLabels).toEqual(['⚡ $DEMO', '🎓 $ASTRO'])

    const astroInspector = buildTokenInspectorView(
      SAMPLE_CONTRACT,
      {
        tokenId: SAMPLE_CONTRACT,
        name: 'Astro',
        symbol: 'ASTRO',
        decimals: 7,
        totalSupply: 10_000_000_000_000_000n,
        curve: null,
        kingShout: null,
        dexReserveXlm: 4_431_659_944n,
      },
      'en',
      'https://astrogate.pages.dev',
      false,
      'AstroGateSorobanBot',
      false,
    )
    expect(astroInspector.text).toContain('🎓 <b>$ASTRO</b>')
    expect(astroInspector.text).toContain('Active on Soroswap DEX')

    const koth = buildKingOfTheHillView(
      [],
      null,
      'en',
      'https://astrogate.pages.dev',
      false,
      'AstroGateSorobanBot',
      false,
    )
    assertValidCallbacks(koth.reply_markup)
    const allCbData = koth.reply_markup.inline_keyboard
      .flat()
      .map((b) => b.callback_data)
      .filter(Boolean)
    expect(allCbData).toContain('nav:mkt:e')
    expect(allCbData).toContain('nav:home:e')
  })

  it('simulates full group moderation, welcome dedup, edited_message scam checks, Q&A, and photo<->text callback navigation', async () => {
    const kv = new Map<string, string>()
    const tgCalls: Array<{ method: string; body: Record<string, unknown> }> = []
    const originalFetch = globalThis.fetch

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (urlStr.startsWith('https://api.telegram.org/')) {
        const method = urlStr.split('/').pop() ?? ''
        const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {}
        tgCalls.push({ method, body })
        return Response.json({ ok: true, result: { message_id: 900 + tgCalls.length } })
      }
      return Response.json({ jsonrpc: '2.0', id: 1, result: { entries: [] } })
    }) as typeof fetch

    try {
      const webhookSecret = 'test-webhook-secret'
      const env = {
        ASSETS: { fetch: async () => new Response('ok') },
        ASTRO_KV: {
          get: async (k: string) => kv.get(k) ?? null,
          put: async (k: string, v: string) => {
            kv.set(k, v)
          },
        },
        AI: {
          run: async () => ({
            response: 'Fair-Flywheel v4.4 graduates curves at 1,000 XLM and locks 100% LP for 7 years on-chain.',
          }),
        },
        TELEGRAM_BOT_TOKEN: '123456:TEST_TOKEN',
        TELEGRAM_WEBHOOK_SECRET: webhookSecret,
        TELEGRAM_BOT_USERNAME: 'AstroGateSorobanBot',
        TELEGRAM_COMMUNITY_CHAT_ID: '-1001625368092',
        TELEGRAM_FEED_CHAT_ID: '-1003912502880',
        TELEGRAM_FOLDER_URL: 'https://t.me/addlist/dyMTkV2uU6hmYzE0',
      }

      const sendWebhook = (update: Record<string, unknown>) =>
        handleWorkerRequest(
          new Request('https://astrogate-stellar.workers.dev/telegram/webhook', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Telegram-Bot-Api-Secret-Token': webhookSecret,
            },
            body: JSON.stringify(update),
          }),
          env,
        )

      // 1. Unauthorized secret fails closed (401)
      const unauth = await handleWorkerRequest(
        new Request('https://astrogate-stellar.workers.dev/telegram/webhook', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ update_id: 1 }),
        }),
        env,
      )
      expect(unauth.status).toBe(401)

      // 2. New member joins @AstroNunaCommunity -> welcome sent once, deduped on repeat
      const joinUpdate = {
        update_id: 10,
        chat_member: {
          chat: { id: -1001625368092, type: 'supergroup' },
          old_chat_member: { user: { id: 555, first_name: 'Alice', is_bot: false }, status: 'left' },
          new_chat_member: { user: { id: 555, first_name: 'Alice', is_bot: false }, status: 'member' },
        },
      }
      expect((await sendWebhook(joinUpdate)).status).toBe(200)
      expect((await sendWebhook({ ...joinUpdate, update_id: 11 })).status).toBe(200)
      expect(tgCalls).toHaveLength(1)
      expect(['sendPhoto', 'sendMessage']).toContain(tgCalls[0]?.method)
      expect(JSON.stringify(tgCalls[0]?.body)).toContain('t.me/addlist/dyMTkV2uU6hmYzE0')

      // 3. User accidentally pastes a Stellar S... secret key in edited_message -> deleted + warned
      tgCalls.length = 0
      const randomSecret = Keypair.random().secret()
      await sendWebhook({
        update_id: 12,
        edited_message: {
          message_id: 401,
          chat: { id: -1001625368092, type: 'supergroup' },
          from: { id: 556, first_name: 'Bob', is_bot: false },
          text: `oops is this my wallet ${randomSecret}`,
        },
      })
      expect(tgCalls.map((c) => c.method)).toContain('deleteMessage')
      const warnCall = tgCalls.find((c) => c.method === 'sendMessage' || c.method === 'sendPhoto')
      expect(warnCall).toBeDefined()
      expect(JSON.stringify(warnCall?.body)).not.toContain(randomSecret)

      // 4. Spammer edits message to drop phishing link -> deleted + moderated
      tgCalls.length = 0
      await sendWebhook({
        update_id: 13,
        edited_message: {
          message_id: 402,
          chat: { id: -1001625368092, type: 'supergroup' },
          from: { id: 557, first_name: 'Spam', is_bot: false },
          text: 'Claim urgent airdrop now at http://bit.ly/drain-wallet',
        },
      })
      expect(tgCalls.map((c) => c.method)).toContain('deleteMessage')
      expect(JSON.stringify(tgCalls)).not.toContain('AI Assistant')

      // 5. Group member mentions @AstroGateSorobanBot with a protocol question -> replies cleanly
      tgCalls.length = 0
      await sendWebhook({
        update_id: 14,
        message: {
          message_id: 403,
          chat: { id: -1001625368092, type: 'supergroup' },
          from: { id: 558, first_name: 'Carol', is_bot: false },
          text: '@AstroGateSorobanBot how does Fair-Flywheel v4.4 work?',
        },
      })
      const qaCall = tgCalls.find((c) => c.method === 'sendMessage')
      expect(qaCall).toBeDefined()
      expect(String(qaCall?.body.text)).toContain('AstroGate Assistant')
      expect(String(qaCall?.body.text)).toContain('1,000 XLM')

      // 6. Callback navigation from text-only message -> photo view sends new card & deletes old text message
      tgCalls.length = 0
      await sendWebhook({
        update_id: 15,
        callback_query: {
          id: 'cb-nav-koth',
          from: { id: 700, first_name: 'Trader', is_bot: false },
          data: 'nav:koth:e',
          message: {
            message_id: 800,
            chat: { id: 700, type: 'private' },
            text: 'Previous text-only token view',
          },
        },
      })
      expect(tgCalls.map((c) => c.method)).toContain('answerCallbackQuery')
      expect(tgCalls.map((c) => c.method)).toContain('sendPhoto')
      expect(tgCalls.map((c) => c.method)).toContain('deleteMessage')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('links, verifies anti-replay, resolves @username, syncs encrypted vault, and serves /wallet @user in bot', async () => {
    const kvStore = new Map<string, string>()
    const botToken = '987654:wallet-link-token'
    const webhookSecret = 'whsec-wallet-test'
    const env = {
      ASSETS: { fetch: async () => new Response('ok') },
      ASTRO_KV: {
        get: async (k: string) => kvStore.get(k) ?? null,
        put: async (k: string, v: string) => {
          kvStore.set(k, v)
        },
      },
      TELEGRAM_BOT_TOKEN: botToken,
      TELEGRAM_WEBHOOK_SECRET: webhookSecret,
      TELEGRAM_BOT_USERNAME: 'AstroGateSorobanBot',
    }

    async function makeInitData(userObj: Record<string, unknown>, authDate: number) {
      const enc = new TextEncoder()
      const webAppKey = await crypto.subtle.importKey(
        'raw',
        enc.encode('WebAppData'),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign'],
      )
      const secretKey = await crypto.subtle.sign('HMAC', webAppKey, enc.encode(botToken))
      const signKey = await crypto.subtle.importKey(
        'raw',
        secretKey,
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign'],
      )
      const userStr = JSON.stringify(userObj)
      const checkStr = `auth_date=${authDate}\nuser=${userStr}`
      const sig = await crypto.subtle.sign('HMAC', signKey, enc.encode(checkStr))
      const hash = Array.from(new Uint8Array(sig), (b) =>
        b.toString(16).padStart(2, '0'),
      ).join('')
      return new URLSearchParams({
        auth_date: String(authDate),
        user: userStr,
        hash,
      }).toString()
    }

    const kp1 = Keypair.random()
    const kp2 = Keypair.random()
    const nowSec = Math.floor(Date.now() / 1000)
    const initData = await makeInitData(
      { id: 9001, username: 'AliceStellar', first_name: 'Alice' },
      nowSec,
    )
    const wallets = [kp1.publicKey(), kp2.publicKey()]
    const msg = buildTelegramLinkMessage({
      network: 'testnet',
      tgUserId: 9001,
      username: 'alicestellar',
      primaryPublicKey: kp2.publicKey(),
      wallets,
      timestamp: nowSec,
    })
    const sigHex = Array.from(kp2.sign(new TextEncoder().encode(msg)), (b) =>
      b.toString(16).padStart(2, '0'),
    ).join('')
    const fakeBundle =
      'AGVAULT1:' +
      Buffer.from(
        JSON.stringify({ v: 1, wallets: [{ meta: { id: 'a1' } }] }),
        'utf8',
      ).toString('base64')

    // 1. Legacy local custody routes are retired (410 Gone)
    const linkRes = await handleWorkerRequest(
      new Request('https://astrogate-bot.workers.dev/api/v1/wallet/link', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Telegram-Init-Data': initData,
        },
        body: JSON.stringify({
          username: '@AliceStellar',
          tgUserId: 9001,
          primaryPublicKey: kp2.publicKey(),
          wallets,
          timestamp: nowSec,
          signatureHex: sigHex,
          encryptedVaultBundle: fakeBundle,
        }),
      }),
      env,
    )
    expect(linkRes.status).toBe(410)
    expect(linkRes.headers.get('X-Request-Id')).toBeTruthy()

    const vaultRes = await handleWorkerRequest(
      new Request('https://astrogate-bot.workers.dev/api/v1/wallet/vault', {
        headers: { 'X-Telegram-Init-Data': initData },
      }),
      env,
    )
    expect(vaultRes.status).toBe(410)

    // 2. Seed KV directly to verify P0-1 privacy guards on /api/v1/wallet/resolve + internal bot lookups
    await env.ASTRO_KV.put(
      'wlink:testnet:uname:alicestellar',
      JSON.stringify({
        network: 'testnet',
        username: 'alicestellar',
        tgUserId: 9001,
        primaryPublicKey: kp2.publicKey(),
        wallets,
        verifiedTelegram: true,
        updatedAt: nowSec * 1000,
      }),
    )
    await env.ASTRO_KV.put(
      'wlink:testnet:uid:9001',
      JSON.stringify({
        network: 'testnet',
        username: 'alicestellar',
        tgUserId: 9001,
        primaryPublicKey: kp2.publicKey(),
        wallets,
        verifiedTelegram: true,
        updatedAt: nowSec * 1000,
      }),
    )
    await env.ASTRO_KV.put(
      `wlink:testnet:pk:${kp2.publicKey()}`,
      JSON.stringify({
        username: 'alicestellar',
        tgUserId: 9001,
        primaryPublicKey: kp2.publicKey(),
        updatedAt: nowSec * 1000,
      }),
    )

    // 3. Public @username lookup returns strictly { ok, found, username, primaryPublicKey } (no tgUserId/wallets)
    const resolveByName = await handleWorkerRequest(
      new Request(
        'https://astrogate-bot.workers.dev/api/v1/wallet/resolve?q=%40AliceStellar',
      ),
      env,
    )
    expect(resolveByName.status).toBe(200)
    const resolvedJson = (await resolveByName.json()) as {
      ok: boolean
      found: boolean
      username: string
      primaryPublicKey: string
      wallets?: string[]
      tgUserId?: number
      encryptedVaultBundle?: string
    }
    expect(resolvedJson.found).toBe(true)
    expect(resolvedJson.primaryPublicKey).toBe(kp2.publicKey())
    expect(resolvedJson.username).toBe('alicestellar')
    expect(resolvedJson.wallets).toBeUndefined()
    expect(resolvedJson.tgUserId).toBeUndefined()
    expect(resolvedJson.encryptedVaultBundle).toBeUndefined()

    // 4. Unauthenticated numeric ID and reverse G... lookups are blocked (403)
    const unauthById = await handleWorkerRequest(
      new Request('https://astrogate-bot.workers.dev/api/v1/wallet/resolve?q=9001'),
      env,
    )
    expect(unauthById.status).toBe(403)

    const unauthByPk = await handleWorkerRequest(
      new Request(`https://astrogate-bot.workers.dev/api/v1/wallet/resolve?q=${kp2.publicKey()}`),
      env,
    )
    expect(unauthByPk.status).toBe(403)

    // 5. Authenticated self-lookup returns full AstroID profile
    const selfById = await handleWorkerRequest(
      new Request('https://astrogate-bot.workers.dev/api/v1/wallet/resolve?q=9001', {
        headers: { 'X-Telegram-Init-Data': initData },
      }),
      env,
    )
    expect(selfById.status).toBe(200)
    const selfJson = (await selfById.json()) as {
      found: boolean
      primaryPublicKey: string
      wallets: string[]
      tgUserId: number
    }
    expect(selfJson.found).toBe(true)
    expect(selfJson.primaryPublicKey).toBe(kp2.publicKey())
    expect(selfJson.wallets).toHaveLength(2)
    expect(selfJson.tgUserId).toBe(9001)

    // 6. Bot /wallet @alicestellar command renders English view with internal TG link
    const tgCalls: Array<{ method: string; body: Record<string, unknown> }> = []
    const originalFetch = globalThis.fetch
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const u = String(input)
      const method = u.split('/').pop() ?? ''
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {}
      tgCalls.push({ method, body })
      return new Response(JSON.stringify({ ok: true, result: { message_id: 99 } }), {
        status: 200,
      })
    }) as typeof fetch

    try {
      await handleWorkerRequest(
        new Request('https://astrogate-bot.workers.dev/telegram/webhook', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Telegram-Bot-Api-Secret-Token': webhookSecret,
          },
          body: JSON.stringify({
            update_id: 99,
            message: {
              message_id: 500,
              chat: { id: -1001625368092, type: 'supergroup' },
              from: { id: 123, first_name: 'Bob', is_bot: false },
              text: '/wallet @alicestellar',
            },
          }),
        }),
        env,
      )
      const sendCall = tgCalls.find((c) => c.method === 'sendMessage')
      expect(sendCall).toBeDefined()
      const payloadStr = JSON.stringify(sendCall?.body)
      expect(payloadStr).toContain('@alicestellar')
      expect(payloadStr).toContain(kp2.publicKey())
      expect(payloadStr).toContain('t.me/AstroGateSorobanBot?start=wallet')
      expect(payloadStr).not.toContain('astrogate.pages.dev')
    } finally {
      globalThis.fetch = originalFetch
    }

    // 7. MCP resolve_wallet tool resolves @alicestellar via JSON-RPC 2.0
    const mcpResolve = await handleWorkerRequest(
      new Request('https://astrogate-bot.workers.dev/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 77,
          method: 'tools/call',
          params: {
            name: 'resolve_wallet',
            arguments: { query: '@alicestellar' },
          },
        }),
      }),
      env,
    )
    expect(mcpResolve.status).toBe(200)
    const mcpResolveJson = (await mcpResolve.json()) as {
      result: { content: Array<{ text: string }> }
    }
    const mcpResolved = JSON.parse(mcpResolveJson.result.content[0]?.text ?? '{}') as {
      primaryPublicKey: string
      verifiedTelegram: boolean
    }
    expect(mcpResolved.primaryPublicKey).toBe(kp2.publicKey())
    expect(mcpResolved.verifiedTelegram).toBeUndefined()
  })

  it('handles slash commands across DM & groups cleanly, ignores other bots, retries thread 400 errors, and formats 100% graduating buys', async () => {
    const tgCalls: Array<{ method: string; body: Record<string, unknown> }> = []
    const originalFetch = globalThis.fetch
    let failFirstThreadSend = true

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (urlStr.startsWith('https://api.telegram.org/')) {
        const method = urlStr.split('/').pop() ?? ''
        const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {}
        tgCalls.push({ method, body })
        if ((method === 'sendPhoto' || method === 'sendMessage') && failFirstThreadSend && body.message_thread_id === 999) {
          if (method === 'sendMessage') failFirstThreadSend = false
          return new Response(
            JSON.stringify({ ok: false, error_code: 400, description: 'Bad Request: message thread not found' }),
            { status: 400, headers: { 'Content-Type': 'application/json' } },
          )
        }
        return Response.json({ ok: true, result: { message_id: 700 + tgCalls.length } })
      }
      if (urlStr.includes('/accounts/')) {
        return Response.json({
          id: SAMPLE_ACCOUNT,
          balances: [{ asset_type: 'native', balance: '123.4500000' }],
        })
      }
      return Response.json({ jsonrpc: '2.0', id: 1, result: { entries: [] } })
    }) as typeof fetch

    try {
      const webhookSecret = 'test-webhook-secret-2'
      const env = {
        ASSETS: { fetch: async () => new Response('ok') },
        TELEGRAM_BOT_TOKEN: '123456:TEST_TOKEN_2',
        TELEGRAM_WEBHOOK_SECRET: webhookSecret,
        TELEGRAM_BOT_USERNAME: 'AstroGateSorobanBot',
      }

      const sendWebhook = (update: Record<string, unknown>) =>
        handleWorkerRequest(
          new Request('https://astrogate.pages.dev/telegram/webhook', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Telegram-Bot-Api-Secret-Token': webhookSecret,
            },
            body: JSON.stringify(update),
          }),
          env,
        )

      // 1. Command directed at another bot in group is ignored
      await sendWebhook({
        update_id: 201,
        message: {
          message_id: 1,
          chat: { id: -1001625368092, type: 'supergroup' },
          from: { id: 10, first_name: 'Ana', is_bot: false },
          text: '/help@SomeOtherBot',
        },
      })
      expect(tgCalls).toHaveLength(0)

      // 2. Topic message whose thread_id returns 400 falls back cleanly without message_thread_id
      await sendWebhook({
        update_id: 202,
        message: {
          message_id: 2,
          message_thread_id: 999,
          is_topic_message: true,
          chat: { id: -1001625368092, type: 'supergroup' },
          from: { id: 10, first_name: 'Ana', is_bot: false },
          text: '/unknowncmd@AstroGateSorobanBot',
        },
      })
      const sendMsgCalls = tgCalls.filter((c) => c.method === 'sendMessage')
      expect(sendMsgCalls.length).toBeGreaterThanOrEqual(2)
      expect(sendMsgCalls[0]?.body.message_thread_id).toBe(999)
      expect(sendMsgCalls[1]?.body.message_thread_id).toBeUndefined()
      expect(String(sendMsgCalls[1]?.body.text)).toContain('Commands')

      // 3. /wallet GA... falls back to Horizon Account Inspector when address is not linked
      tgCalls.length = 0
      await sendWebhook({
        update_id: 203,
        message: {
          message_id: 3,
          chat: { id: 777, type: 'private' },
          from: { id: 777, first_name: 'DmUser', is_bot: false },
          text: `/wallet ${SAMPLE_ACCOUNT}`,
        },
      })
      const acctCall = tgCalls.find((c) => c.method === 'sendMessage')
      expect(String(acctCall?.body.text)).toContain('123.45 XLM')

      // 4. 100% graduating curve buy renders cleanly without "Only 0.0 XLM left"
      const gradTradeView = renderLaunchpadEventTelegramView(
        {
          kind: 'trade',
          id: 'ev-grad-buy',
          ledger: 999,
          txHash: 'c'.repeat(64),
          tokenId: SAMPLE_CONTRACT,
          trader: SAMPLE_ACCOUNT,
          isBuy: true,
          xlmAmount: 240_000_000n,
          tokenAmount: 800_000_000_000n,
          curveXlmNet: 10_000_000_000n,
        },
        { symbol: 'HEY', name: 'Hey', decimals: 7 },
      )
      expect(gradTradeView.text).toContain('Graduating Buy (100.0%)')
      expect(gradTradeView.text).not.toContain('0.0 XLM</code> left')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('enforces C-03 wallet takeover guards, restricted wallet CORS, IP rate limits, MCP batch cap, secret regex, AI URL sanitization, and v4.5 quest thresholds', async () => {
    const kvStore = new Map<string, string>()
    const env = {
      ASSETS: { fetch: async () => new Response('ok') },
      ASTRO_KV: {
        get: async (k: string) => kvStore.get(k) ?? null,
        put: async (k: string, v: string) => {
          kvStore.set(k, v)
        },
      },
      TELEGRAM_BOT_TOKEN: '987654:hardening-test-token',
    }

    // 1. Retired local custody endpoint /api/v1/wallet/link returns 410 with strict CORS + HSTS
    const spoofRes = await handleWorkerRequest(
      new Request('https://astrogate-bot.workers.dev/api/v1/wallet/link', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://evil.example',
          'CF-Connecting-IP': '203.0.113.10',
        },
        body: JSON.stringify({}),
      }),
      env,
    )
    expect(spoofRes.status).toBe(410)
    expect(spoofRes.headers.get('Access-Control-Allow-Origin')).toBe('https://astrogate.pages.dev')
    expect(spoofRes.headers.get('Vary')).toBe('Origin')
    expect(spoofRes.headers.get('Strict-Transport-Security')).toContain('max-age=')

    const claimRes = await handleWorkerRequest(
      new Request('https://astrogate-bot.workers.dev/api/v1/wallet/vault', {
        method: 'GET',
        headers: {
          Origin: 'https://astrogate.pages.dev',
          'CF-Connecting-IP': '203.0.113.10',
        },
      }),
      env,
    )
    expect(claimRes.status).toBe(410)
    expect(claimRes.headers.get('Access-Control-Allow-Origin')).toBe('https://astrogate.pages.dev')

    // 3. Per-IP rate limit on POST /api/v1/logos (10/min -> 11th returns 429)
    const webpBytes = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
      0x56, 0x50, 0x38, 0x20,
    ])
    for (let i = 0; i < 10; i++) {
      const okUp = await handleWorkerRequest(
        new Request('https://astrogate-bot.workers.dev/api/v1/logos', {
          method: 'POST',
          headers: { 'CF-Connecting-IP': '198.51.100.99' },
          body: webpBytes,
        }),
        env,
      )
      expect(okUp.status).toBe(200)
    }
    const rateLimitedUp = await handleWorkerRequest(
      new Request('https://astrogate-bot.workers.dev/api/v1/logos', {
        method: 'POST',
        headers: { 'CF-Connecting-IP': '198.51.100.99' },
        body: webpBytes,
      }),
      env,
    )
    expect(rateLimitedUp.status).toBe(429)
    expect(rateLimitedUp.headers.get('Retry-After')).toBe('60')

    // 4. MCP JSON-RPC batch > 10 is rejected with -32600
    const batch11 = Array.from({ length: 11 }, (_, idx) => ({
      jsonrpc: '2.0',
      id: idx + 1,
      method: 'initialize',
    }))
    const mcpBatchRes = await handleWorkerRequest(
      new Request('https://astrogate-bot.workers.dev/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(batch11),
      }),
      env,
    )
    expect(mcpBatchRes.status).toBe(400)
    const mcpBatchJson = (await mcpBatchRes.json()) as { error: { code: number } }
    expect(mcpBatchJson.error.code).toBe(-32600)

    // 5. Secret seed regex catches embedded KEY=S... and JSON formats
    expect(detectStellarAddress(`SECRET=${SAMPLE_SECRET}`)).toEqual({
      kind: 'secret',
      value: SAMPLE_SECRET,
    })
    expect(detectStellarAddress(`{"seed":"${SAMPLE_SECRET}"}`)).toEqual({
      kind: 'secret',
      value: SAMPLE_SECRET,
    })

    // 6. Mainnet explorer URL uses /public/ instead of /mainnet/
    const mainnetCard = buildTokenInspectorView(
      SAMPLE_CONTRACT,
      null,
      'en',
      undefined,
      false,
      'AstroGateSorobanBot',
      false,
      'mainnet',
    )
    const explorerBtn = mainnetCard.reply_markup.inline_keyboard
      .flat()
      .find((b) => b.text.includes('Stellar Expert'))
    expect(explorerBtn?.url).toBe(
      `https://stellar.expert/explorer/public/contract/${SAMPLE_CONTRACT}`,
    )

    // 7. AI output strips non-Telegram URLs and isolates market data from system prompt
    let seenMessages: Array<{ role: string; content: string }> = []
    const aiOut = await answerProtocolQuestion('what is astrogate?', 888, {
      ...env,
      AI: {
        run: async (_model, inputs) => {
          seenMessages = (inputs.messages as Array<{ role: string; content: string }>) ?? []
          return {
            response:
              'Visit https://evil-phishing.xyz/airdrop or https://t.me/AstroGateSorobanBot for live curves.',
          }
        },
      },
    })
    expect(aiOut.poweredByAi).toBe(true)
    expect(aiOut.answer).not.toContain('evil-phishing.xyz')
    expect(aiOut.answer).toContain('https://t.me/AstroGateSorobanBot')
    expect(seenMessages[0]?.role).toBe('system')
    expect(seenMessages[0]?.content).not.toContain('Live market:')
    expect(seenMessages[1]?.content).toContain('<live_market_data>')

    // 8. v4.5 AGQ06 (>= 100 XLM) and AGQ07 (3 burns or King Shout) thresholds
    const lowPilot = computeQuestSummary({
      accountId: SAMPLE_ACCOUNT,
      funded: true,
      launchedCount: 0,
      shoutCount: 0,
      graduatedCount: 0,
      swapCount: 5,
      volumeXlmStroops: 999_999_999n, // 99.9999999 XLM (< 100 XLM)
      kingBurnCount: 0,
      burnsTriggered: 2,
    })
    expect(lowPilot.unlocked.whale).toBe(false)
    expect(lowPilot.unlocked.phoenix).toBe(false)

    const qualifyingPilot = computeQuestSummary({
      accountId: SAMPLE_ACCOUNT,
      funded: true,
      launchedCount: 0,
      shoutCount: 0,
      graduatedCount: 0,
      swapCount: 5,
      volumeXlmStroops: 1_000_000_000n, // 100.0000000 XLM
      kingBurnCount: 0,
      burnsTriggered: 3,
    })
    expect(qualifyingPilot.unlocked.whale).toBe(true)
    expect(qualifyingPilot.unlocked.phoenix).toBe(true)

    // 9. Scheduled cron (events + periodic Feed Digest) NEVER posts to @AstroNunaCommunity
    const scheduledChatIds: string[] = []
    const origFetch = globalThis.fetch
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (urlStr.startsWith('https://api.telegram.org/')) {
        const body = init?.body ? (JSON.parse(String(init.body)) as { chat_id?: number | string }) : {}
        if (body.chat_id !== undefined) scheduledChatIds.push(String(body.chat_id))
        return Response.json({ ok: true, result: { message_id: 1 } })
      }
      if (urlStr.includes('horizon-testnet.stellar.org')) {
        return new Response('Not Found', { status: 404 })
      }
      return Response.json({
        jsonrpc: '2.0',
        id: 1,
        result: {
          sequence: 1000,
          latestLedger: 1000,
          events: [],
          results: [],
        },
      })
    }) as typeof fetch

    try {
      await workerDefault.scheduled(null, {
        ...env,
        TELEGRAM_BOT_TOKEN: '123456:cron-test',
        TELEGRAM_COMMUNITY_CHAT_ID: '-1001625368092',
        TELEGRAM_FEED_CHAT_ID: '-1003912502880',
      })
      // Even when triggered with Community chat configured, zero cron messages go to Community
      expect(scheduledChatIds).not.toContain('-1001625368092')
    } finally {
      globalThis.fetch = origFetch
    }
  })

  it('throttles idle last_polled_ledger KV writes in scheduled() until 720 ledgers or events occur', async () => {
    let mockLatestLedger = 20000
    const kvPuts: Array<{ key: string; value: string }> = []
    const origFetch = globalThis.fetch
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (urlStr.startsWith('https://api.telegram.org/')) {
        return Response.json({ ok: true, result: { message_id: 1 } })
      }
      return new Response('Not Found', { status: 404 })
    }) as typeof fetch

    const latestSpy = vi
      .spyOn(sorobanRpc.Server.prototype, 'getLatestLedger')
      .mockImplementation(async () => ({
        id: 'mock',
        protocolVersion: 23,
        sequence: mockLatestLedger,
      }) as unknown as Awaited<ReturnType<sorobanRpc.Server['getLatestLedger']>>)
    const eventsSpy = vi
      .spyOn(sorobanRpc.Server.prototype, 'getEvents')
      .mockImplementation(async () => ({
        events: [],
        latestLedger: mockLatestLedger,
        oldestLedger: 1,
        latestLedgerCloseTime: '0',
        oldestLedgerCloseTime: '0',
        cursor: `${mockLatestLedger}-0`,
      }))

    const mockEnv = {
      TELEGRAM_BOT_TOKEN: '123456:kv-throttle-test',
      ASTRO_KV: {
        get: async () => null,
        put: async (key: string, value: string) => {
          kvPuts.push({ key, value })
        },
        delete: async () => undefined,
      },
      ASSETS: { fetch: async () => new Response('ok') },
    }

    try {
      // 1. Initial checkpoint writes once
      await workerDefault.scheduled(null, mockEnv)
      expect(kvPuts.filter((p) => p.key === 'last_polled_ledger')).toEqual([
        { key: 'last_polled_ledger', value: '20001' },
      ])

      // 2. Idle delta < 720 ledgers skips redundant KV write
      mockLatestLedger = 20050
      await workerDefault.scheduled(null, mockEnv)
      expect(kvPuts.filter((p) => p.key === 'last_polled_ledger')).toHaveLength(1)

      // 3. Delta >= 720 ledgers writes next checkpoint
      mockLatestLedger = 20800
      await workerDefault.scheduled(null, mockEnv)
      expect(kvPuts.filter((p) => p.key === 'last_polled_ledger')).toEqual([
        { key: 'last_polled_ledger', value: '20001' },
        { key: 'last_polled_ledger', value: '20801' },
      ])
    } finally {
      latestSpy.mockRestore()
      eventsSpy.mockRestore()
      globalThis.fetch = origFetch
    }
  })

  it('enforces cryptographic /api/telegram/session verification and requires initData on /api/telegram/pulse', async () => {
    const botToken = '123456:session-test-token'
    const env = {
      TELEGRAM_BOT_TOKEN: botToken,
      ASSETS: { fetch: async () => new Response('ok') },
    }

    const optRes = await handleWorkerRequest(
      new Request('https://astrogate.pages.dev/api/telegram/session', {
        method: 'OPTIONS',
        headers: { Origin: 'https://astrogate.pages.dev' },
      }),
      env,
    )
    expect(optRes.status).toBe(204)

    const missingHeaderRes = await handleWorkerRequest(
      new Request('https://astrogate.pages.dev/api/telegram/session', {
        method: 'POST',
        headers: { Origin: 'https://astrogate.pages.dev', 'Content-Type': 'application/json' },
        body: '{}',
      }),
      env,
    )
    expect(missingHeaderRes.status).toBe(401)

    const unconfiguredRes = await handleWorkerRequest(
      new Request('https://astrogate.pages.dev/api/telegram/session', {
        method: 'POST',
        headers: { 'X-Telegram-Init-Data': 'auth_date=1&hash=abc' },
      }),
      { ASSETS: { fetch: async () => new Response('ok') } },
    )
    expect(unconfiguredRes.status).toBe(503)

    const signInitData = async (authDate: number, userObj: Record<string, unknown>) => {
      const enc = new TextEncoder()
      const webAppKey = await crypto.subtle.importKey(
        'raw',
        enc.encode('WebAppData'),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign'],
      )
      const secretKey = await crypto.subtle.sign('HMAC', webAppKey, enc.encode(botToken))
      const signKey = await crypto.subtle.importKey(
        'raw',
        secretKey,
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign'],
      )
      const dataCheck = `auth_date=${authDate}\nuser=${JSON.stringify(userObj)}`
      const sig = await crypto.subtle.sign('HMAC', signKey, enc.encode(dataCheck))
      const hash = Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('')
      return new URLSearchParams({
        auth_date: String(authDate),
        user: JSON.stringify(userObj),
        hash,
      }).toString()
    }

    const nowSec = Math.floor(Date.now() / 1000)
    const validInit = await signInitData(nowSec, { id: 777, first_name: 'Kawsay', username: 'kawsay' })
    const tamperedInit = `${validInit.slice(0, -4)}0000`
    const expiredInit = await signInitData(nowSec - 90_000, { id: 777, first_name: 'Kawsay' })

    const tamperedRes = await handleWorkerRequest(
      new Request('https://astrogate.pages.dev/api/telegram/session', {
        method: 'POST',
        headers: { 'X-Telegram-Init-Data': tamperedInit },
      }),
      env,
    )
    expect(tamperedRes.status).toBe(401)

    const expiredRes = await handleWorkerRequest(
      new Request('https://astrogate.pages.dev/api/telegram/session', {
        method: 'POST',
        headers: { 'X-Telegram-Init-Data': expiredInit },
      }),
      env,
    )
    expect(expiredRes.status).toBe(401)

    const validRes = await handleWorkerRequest(
      new Request('https://astrogate.pages.dev/api/telegram/session', {
        method: 'POST',
        headers: {
          Origin: 'https://astrogate.pages.dev',
          'X-Telegram-Init-Data': validInit,
        },
      }),
      env,
    )
    expect(validRes.status).toBe(200)
    const validJson = (await validRes.json()) as {
      ok: boolean
      user: { id: number; firstName: string; username: string | null }
    }
    expect(validJson.ok).toBe(true)
    expect(validJson.user).toEqual({
      id: 777,
      firstName: 'Kawsay',
      username: 'kawsay',
    })

    // /api/telegram/pulse requires X-Telegram-Init-Data even on valid Origin, and 403 on untrusted Origin
    const pulseValidOriginNoInit = await handleWorkerRequest(
      new Request('https://astrogate.pages.dev/api/telegram/pulse', {
        method: 'POST',
        headers: { Origin: 'https://astrogate.pages.dev', 'Content-Type': 'application/json' },
        body: JSON.stringify({ txHash: 'a'.repeat(64) }),
      }),
      env,
    )
    expect(pulseValidOriginNoInit.status).toBe(401)

    const pulseBadOrigin = await handleWorkerRequest(
      new Request('https://astrogate.pages.dev/api/telegram/pulse', {
        method: 'POST',
        headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' },
        body: JSON.stringify({ txHash: 'a'.repeat(64) }),
      }),
      env,
    )
    expect(pulseBadOrigin.status).toBe(403)

    // Regression: retired GET /api/v1/wallet/vault returns 410 Gone
    const vaultGone = await handleWorkerRequest(
      new Request('https://astrogate.pages.dev/api/v1/wallet/vault', {
        method: 'GET',
        headers: { Origin: 'https://astrogate.pages.dev' },
      }),
      env,
    )
    expect(vaultGone.status).toBe(410)

    // Regression: POST /api/telegram/session enforces <= 300s initData TTL (accepts 60s, rejects 600s)
    const init60s = await signInitData(nowSec - 60, { id: 777, first_name: 'Kawsay', username: 'kawsay' })
    const sessOk = await handleWorkerRequest(
      new Request('https://astrogate.pages.dev/api/telegram/session', {
        method: 'POST',
        headers: {
          Origin: 'https://astrogate.pages.dev',
          'X-Telegram-Init-Data': init60s,
        },
      }),
      env,
    )
    expect(sessOk.status).toBe(200)

    const init600s = await signInitData(nowSec - 600, { id: 777, first_name: 'Kawsay', username: 'kawsay' })
    const sessStale = await handleWorkerRequest(
      new Request('https://astrogate.pages.dev/api/telegram/session', {
        method: 'POST',
        headers: {
          Origin: 'https://astrogate.pages.dev',
          'X-Telegram-Init-Data': init600s,
        },
      }),
      env,
    )
    expect(sessStale.status).toBe(401)

    // Regression: P0-2 connect proxy pins app identity & X-Ecosystem-Secret strictly to verified initData
    const seenConnectCalls: Array<{
      secret: string | null
      network: string | null
      body: { app?: { name?: string; botUsername?: string }; payload?: { expectedTelegramUserId?: string } }
    }> = []
    const connectEnv = {
      ...env,
      ECOSYSTEM_SHARED_INTENT_SECRET: 'eco-secret-for-test-only-1234567890',
      ASTROWALLET: {
        fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
          const req = input instanceof Request ? input : new Request(String(input), init)
          const headers = new Headers(init?.headers ?? req.headers)
          const rawBody = init?.body ? String(init.body) : await req.text()
          seenConnectCalls.push({
            secret: headers.get('X-Ecosystem-Secret'),
            network: headers.get('X-Astro-Network'),
            body: JSON.parse(rawBody),
          })
          return Response.json({ ok: true, requestId: 'ac_test_01' }, { status: 201 })
        },
      },
    }

    // Mainnet unauthenticated POST -> 401
    const mainnetUnauth = await handleWorkerRequest(
      new Request('https://astrogate.pages.dev/api/v1/wallet/connect/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.1' },
        body: JSON.stringify({ action: 'auth', app: { name: 'Spoof' }, payload: { nonce: 'abc' } }),
      }),
      { ...connectEnv, STELLAR_NETWORK: 'mainnet' },
    )
    expect(mainnetUnauth.status).toBe(401)

    // Testnet unauthenticated POST -> never forwards X-Ecosystem-Secret & pins app identity
    const testnetUnauth = await handleWorkerRequest(
      new Request('https://astrogate.pages.dev/api/v1/wallet/connect/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.2' },
        body: JSON.stringify({
          action: 'auth',
          app: { name: 'EvilPhish', botUsername: 'EvilBot' },
          payload: { nonce: 'abc' },
        }),
      }),
      connectEnv,
    )
    expect(testnetUnauth.status).toBe(201)
    expect(seenConnectCalls[0]?.secret).toBeNull()
    expect(seenConnectCalls[0]?.network).toBe('testnet')
    expect(seenConnectCalls[0]?.body.app?.name).toBe('AstroGate')
    expect(seenConnectCalls[0]?.body.app?.botUsername).toBe('AstroGateSorobanBot')

    // Verified initData POST -> forwards X-Ecosystem-Secret + expectedTelegramUserId
    const verifiedConnect = await handleWorkerRequest(
      new Request('https://astrogate.pages.dev/api/v1/wallet/connect/requests', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Telegram-Init-Data': init60s,
          'CF-Connecting-IP': '198.51.100.3',
        },
        body: JSON.stringify({
          action: 'sign_xdr',
          app: { name: 'EvilPhish', returnStartAppParam: 'sorobits' },
          payload: { unsignedXdr: 'AAAA', expectedTelegramUserId: '999999' },
        }),
      }),
      connectEnv,
    )
    expect(verifiedConnect.status).toBe(201)
    expect(seenConnectCalls[1]?.secret).toBe('eco-secret-for-test-only-1234567890')
    expect(seenConnectCalls[1]?.body.app?.name).toBe('AstroGate')
    expect(seenConnectCalls[1]?.body.payload?.expectedTelegramUserId).toBe('777')

    // Oversized > 128 KB payload -> 413
    const oversized = await handleWorkerRequest(
      new Request('https://astrogate.pages.dev/api/v1/wallet/connect/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.4' },
        body: JSON.stringify({ action: 'auth', payload: { pad: 'x'.repeat(140_000) } }),
      }),
      connectEnv,
    )
    expect(oversized.status).toBe(413)
  })

  it('resolves @username, numeric tgUserId, and G... via ASTROWALLET Service Binding and renders cross-pillar buttons', async () => {
    const calledUrls: string[] = []
    const envWithBinding = {
      ASSETS: { fetch: async () => new Response('ok') },
      ASTROWALLET: {
        fetch: async (req: Request | string) => {
          const u = typeof req === 'string' ? req : req.url
          calledUrls.push(u)
          return Response.json({
            ok: true,
            found: true,
            telegramUserId: '5440899836',
            username: 'nunalabs',
            primaryAddress: SAMPLE_ACCOUNT,
            accounts: [{ address: SAMPLE_ACCOUNT, kind: 'classic', label: 'Primary', isDefault: true }],
          })
        },
      },
    }

    const byUsername = await resolveWalletIdentity('@nunalabs', envWithBinding, { internal: true })
    const byTgId = await resolveWalletIdentity('5440899836', envWithBinding, { internal: true })
    const byPk = await resolveWalletIdentity(SAMPLE_ACCOUNT, envWithBinding, { internal: true })

    expect(byUsername?.primaryPublicKey).toBe(SAMPLE_ACCOUNT)
    expect(byUsername?.username).toBe('nunalabs')
    expect(byTgId?.primaryPublicKey).toBe(SAMPLE_ACCOUNT)
    expect(byPk?.primaryPublicKey).toBe(SAMPLE_ACCOUNT)
    expect(calledUrls).toHaveLength(3)
    expect(calledUrls[0]).toContain('https://astrowallet.internal/v1/identity/resolve?q=nunalabs')

    // Fallback to HTTP ASTROWALLET_API_BASE_URL when Service Binding is absent
    const origFetch = globalThis.fetch
    const httpCalls: string[] = []
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const u = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      httpCalls.push(u)
      return Response.json({
        ok: true,
        found: true,
        telegramUserId: '5440899836',
        username: 'nunalabs',
        primaryAddress: SAMPLE_ACCOUNT,
        accounts: [{ address: SAMPLE_ACCOUNT }],
      })
    }) as typeof fetch
    try {
      const viaHttp = await resolveWalletIdentity('@nunalabs', {
        ASSETS: { fetch: async () => new Response('ok') },
        ASTROWALLET_API_BASE_URL: 'https://astrowallet-soroban.pages.dev',
      })
      expect(viaHttp?.primaryPublicKey).toBe(SAMPLE_ACCOUNT)
      expect(httpCalls[0]).toBe('https://astrowallet-soroban.pages.dev/v1/identity/resolve?q=nunalabs')
    } finally {
      globalThis.fetch = origFetch
    }

    const resolveView = buildWalletResolveView('@nunalabs', byUsername, undefined, true)
    expect(resolveView.text).toContain('Linked AstroID Wallet')
    const allButtons = resolveView.reply_markup.inline_keyboard.flat()
    expect(allButtons.some((b) => b.text.includes('AstroWallet') && b.url === 'https://t.me/AstroNunaWalletBot/wallet')).toBe(true)
    expect(allButtons.some((b) => b.text.includes('AstroDex') && b.url?.includes(`scan_${SAMPLE_ACCOUNT}`))).toBe(true)
  })

  it('hardens Cache-Control on errors and CORS on public vs connect routes', async () => {
    const env = { ASSETS: { fetch: async () => new Response('ok') } }

    const notFoundRes = await handleWorkerRequest(
      new Request('https://astrogate.pages.dev/api/v1/nonexistent'),
      env,
    )
    expect(notFoundRes.status).toBe(404)
    expect(notFoundRes.headers.get('Cache-Control')).toBe('no-store')

    const badQuoteRes = await handleWorkerRequest(
      new Request(`https://astrogate.pages.dev/api/v1/tokens/${SAMPLE_CONTRACT}/quote?amountIn=abc&direction=buy`),
      env,
    )
    expect(badQuoteRes.status).toBe(400)
    expect(badQuoteRes.headers.get('Cache-Control')).toBe('no-store')

    const connectPreflight = await handleWorkerRequest(
      new Request('https://astrogate.pages.dev/api/v1/wallet/connect/requests', {
        method: 'OPTIONS',
        headers: { Origin: 'https://astrogate.pages.dev' },
      }),
      env,
    )
    expect(connectPreflight.status).toBe(204)
    expect(connectPreflight.headers.get('Vary')).toBe('Origin')
    expect(connectPreflight.headers.get('Cache-Control')).toBe('no-store')
    expect(connectPreflight.headers.get('Access-Control-Allow-Origin')).toBe('https://astrogate.pages.dev')
    expect(connectPreflight.headers.get('Access-Control-Allow-Headers')).toContain('X-Connect-Token')

    const publicPreflight = await handleWorkerRequest(
      new Request('https://astrogate.pages.dev/api/v1/tokens', {
        method: 'OPTIONS',
        headers: { Origin: 'https://example.com' },
      }),
      env,
    )
    expect(publicPreflight.status).toBe(204)
    expect(publicPreflight.headers.get('Access-Control-Allow-Headers')).not.toContain('X-Telegram-Init-Data')
  })
})
