import { Component, type ErrorInfo, type ReactNode } from 'react'

type Props = {
  children: ReactNode
  fallback?: ReactNode | ((error: Error, retry: () => void) => ReactNode)
}

export function PageErrorFallback({
  error,
  onRetry,
}: {
  error?: Error | null
  onRetry?: () => void
}) {
  return (
    <section className="rounded-2xl border border-rose-500/40 bg-rose-950/30 p-6 text-[#F8FAFF]">
      <h1 className="text-xl font-bold text-rose-200">
        Unable to display this view
      </h1>
      <p className="mt-2 text-sm text-[#A58BE0]/90">
        Your funds remain safe on-chain. An unexpected error occurred while rendering this page.
      </p>
      {error?.message ? (
        <p className="mt-2 break-words font-mono text-xs text-rose-300/85">
          {error.message}
        </p>
      ) : null}
      <div className="mt-4 flex flex-wrap gap-2">
        {onRetry ? (
          <button
            type="button"
            onClick={onRetry}
            className="astro-cta-primary px-4 py-2 text-sm"
          >
            Retry view
          </button>
        ) : null}
        <a
          href="/"
          className="inline-flex min-h-[44px] items-center rounded-2xl border border-[#A58BE0]/30 bg-[#172C69]/55 px-4 py-2 text-sm font-semibold text-[#F8FAFF] hover:border-[#A58BE0]/55 hover:bg-[#172C69]/80"
        >
          Return Home
        </a>
      </div>
    </section>
  )
}

type State = {
  error: Error | null
}

/**
 * Corta un crash de render para que un fallo de un componente no deje la
 * página en blanco. Los errores de eventos/async se manejan con toasts.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[AstroGate] Render error:', error, info.componentStack)
  }

  render() {
    if (this.state.error) {
      if (typeof this.props.fallback === 'function') {
        return this.props.fallback(this.state.error, () => this.setState({ error: null }))
      }
      return (
        this.props.fallback ?? (
          <div className="flex min-h-screen items-center justify-center bg-[#0B1433] p-4 text-[#F8FAFF]">
            <div
              role="alert"
              className="w-full max-w-md rounded-2xl border border-rose-500/40 bg-rose-950/30 p-5"
            >
              <h1 className="text-lg font-semibold text-rose-200">
                Something went wrong
              </h1>
              <p className="mt-2 text-sm text-[#A58BE0]/85">
                Your funds remain safe on-chain. You can retry rendering this
                view or reload the page.
              </p>
              <p className="mt-2 break-words font-mono text-xs text-rose-300/80">
                {this.state.error.message}
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => this.setState({ error: null })}
                  className="astro-cta-primary px-4 py-2 text-sm"
                >
                  Retry
                </button>
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="min-h-[44px] rounded-2xl border border-[#A58BE0]/30 bg-[#172C69]/55 px-4 py-2 text-sm font-semibold text-[#F8FAFF] hover:border-[#A58BE0]/55 hover:bg-[#172C69]/80"
                >
                  Reload page
                </button>
              </div>
            </div>
          </div>
        )
      )
    }

    return this.props.children
  }
}
