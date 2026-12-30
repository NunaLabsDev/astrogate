import { Link } from 'react-router'
import { BRAND } from '../lib/brand'

export function NotFoundPage() {
  return (
    <section className="liquid-glass-card rounded-2xl p-6 text-center">
      <p className="text-5xl" aria-hidden="true">
        {BRAND.emoji}
      </p>
      <h1 className="mt-3 text-2xl font-bold text-[#F8FAFF]">Page Not Found</h1>
      <p className="mt-2 text-sm text-[#A58BE0]/85">
        The destination you are looking for does not exist on {BRAND.name}. Return home or explore the live market.
      </p>
      <div className="mt-5 flex flex-wrap justify-center gap-3">
        <Link
          to="/"
          className="astro-cta-primary px-5 py-2 text-sm"
        >
          Back to Home
        </Link>
        <Link
          to="/market"
          className="inline-flex min-h-[44px] items-center rounded-2xl border border-[#A58BE0]/30 bg-[#172C69]/55 px-4 py-2 text-sm font-semibold text-[#F8FAFF] hover:border-[#A58BE0]/55 hover:bg-[#172C69]/80"
        >
          Explore Market
        </Link>
      </div>
    </section>
  )
}
