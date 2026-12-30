import { lazy, Suspense, useEffect, useState } from 'react'
import { useLocation } from 'react-router'
import { TelegramLandingGate } from './components/TelegramLandingGate'
import { NETWORK_NAME } from './lib/network'
import {
  getTelegramInitDataRaw,
  initTelegramMiniApp,
  verifyTelegramSession,
} from './lib/telegram'

const MiniAppShell = lazy(() => import('./MiniAppShell'))
const TESTNET_SANDBOX_KEY = 'astrogate.testnet_sandbox.v1'

type GateState =
  | 'landing'
  | 'verifying'
  | 'verified'
  | 'sandbox'
  | 'expired'
  | 'network_error'

function isTestnetSandboxActive(): boolean {
  if (NETWORK_NAME === 'mainnet' || typeof window === 'undefined') return false
  try {
    if (window.sessionStorage.getItem(TESTNET_SANDBOX_KEY) === '1') return true
  } catch {
    // Ignore storage denial
  }
  if (
    import.meta.env.DEV &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
    new URLSearchParams(window.location.search).get('devMiniApp') === '1'
  ) {
    return true
  }
  return false
}

function resolveInitialGateState(): { gate: GateState; rawInitData: string } {
  const rawInitData = getTelegramInitDataRaw()
  if (rawInitData) {
    return { gate: 'verifying', rawInitData }
  }
  if (isTestnetSandboxActive()) {
    return { gate: 'sandbox', rawInitData: '' }
  }
  return { gate: 'landing', rawInitData: '' }
}

function TelegramBootLoader() {
  return (
    <div className="min-h-[100dvh] w-full flex flex-col items-center justify-center gap-3 bg-[#0B1433] text-[#F8FAFF] px-4">
      <div
        aria-hidden="true"
        className="h-9 w-9 animate-spin rounded-full border-2 border-[#A58BE0]/25 border-t-[#F5C928]"
      />
      <p className="text-sm font-medium text-[#C8CBE8]">
        Verifying Telegram session…
      </p>
    </div>
  )
}

export default function App() {
  const { pathname } = useLocation()
  const [initial] = useState(resolveInitialGateState)
  const [gate, setGate] = useState<GateState>(initial.gate)
  const [retryTick, setRetryTick] = useState(0)

  useEffect(() => {
    if (gate !== 'verifying' || !initial.rawInitData) return
    let cancelled = false
    const { cleanup } = initTelegramMiniApp()

    void verifyTelegramSession(initial.rawInitData).then((result) => {
      if (cancelled) return
      if (result.status === 'verified') {
        setGate('verified')
      } else if (result.status === 'rejected') {
        setGate('expired')
      } else {
        setGate('network_error')
      }
    })

    return () => {
      cancelled = true
      cleanup()
    }
  }, [gate, initial.rawInitData, retryTick])

  function handleEnterTestnetSandbox() {
    if (NETWORK_NAME === 'mainnet') return
    try {
      window.sessionStorage.setItem(TESTNET_SANDBOX_KEY, '1')
    } catch {
      // Ignore storage denial
    }
    setGate('sandbox')
  }

  if (gate === 'verified' || gate === 'sandbox') {
    return (
      <Suspense fallback={<TelegramBootLoader />}>
        <MiniAppShell sandboxMode={gate === 'sandbox'} />
      </Suspense>
    )
  }

  if (gate === 'verifying') {
    return <TelegramBootLoader />
  }

  if (gate === 'expired') {
    return (
      <TelegramLandingGate
        pathname={pathname}
        sessionNotice="expired"
        onEnterSandbox={NETWORK_NAME !== 'mainnet' ? handleEnterTestnetSandbox : undefined}
      />
    )
  }

  if (gate === 'network_error') {
    return (
      <TelegramLandingGate
        pathname={pathname}
        sessionNotice="network_error"
        onRetry={() => {
          setGate('verifying')
          setRetryTick((n) => n + 1)
        }}
        onEnterSandbox={NETWORK_NAME !== 'mainnet' ? handleEnterTestnetSandbox : undefined}
      />
    )
  }

  return (
    <TelegramLandingGate
      pathname={pathname}
      onEnterSandbox={NETWORK_NAME !== 'mainnet' ? handleEnterTestnetSandbox : undefined}
    />
  )
}
