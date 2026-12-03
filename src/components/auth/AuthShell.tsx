import Link from 'next/link'
import ThemeToggle from '@/components/layout/ThemeToggle'
import { ArrowLeft, Lock1 } from '@/lib/icons'

export function BrandMark({ className = '' }: { className?: string }) {
  return (
    <span className={`flex h-9 w-9 items-center justify-center rounded-[10px] ${className}`}>
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden>
        <path d="M4 7.5 12 3l8 4.5v9L12 21l-8-4.5v-9Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
        <path d="m8 9.7 4 2.3 4-2.3M12 12v4.6" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      </svg>
    </span>
  )
}

/**
 * Two-column frame for the account-recovery pages: brand panel on the left
 * (large screens only), form on the right. Matches the login and sign-up look.
 */
export function AuthShell({
  headline,
  children,
}: {
  headline: string
  children: React.ReactNode
}) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      {/* ── Brand panel ── */}
      <div className="relative hidden overflow-hidden bg-foreground p-12 text-background lg:flex lg:flex-col lg:justify-between">
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage: 'radial-gradient(currentColor 1px, transparent 1px)',
            backgroundSize: '24px 24px',
          }}
          aria-hidden
        />
        <div className="pointer-events-none absolute -left-20 top-1/3 h-80 w-80 rounded-full bg-primary/40 blur-[120px]" aria-hidden />

        <Link href="/" className="relative flex w-fit items-center gap-2.5">
          <BrandMark className="bg-background text-foreground" />
          <span className="text-[17px] font-semibold tracking-[-0.02em]">ProcureFlow</span>
        </Link>

        <div className="relative max-w-md">
          <h2 className="text-balance text-3xl font-semibold leading-tight tracking-[-0.03em]">{headline}</h2>
          <div className="mt-8 flex items-start gap-3 rounded-2xl border border-background/10 bg-background/[0.06] p-5 text-sm text-background/70 backdrop-blur-sm">
            <Lock1 size="18" variant="Bold" className="mt-0.5 shrink-0" />
            <p className="leading-relaxed">
              Reset links are single-use and expire after a short time. Your role and project
              assignments stay exactly as they were.
            </p>
          </div>
        </div>

        <p className="relative text-xs text-background/40">
          © {new Date().getFullYear()} ProcureFlow · Built for teams that move money carefully.
        </p>
      </div>

      {/* ── Form panel ── */}
      <div className="relative flex items-center justify-center px-5 py-10 sm:px-8">
        <div className="absolute right-5 top-5 flex items-center gap-1">
          <Link
            href="/auth/login"
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <ArrowLeft size="15" /> Sign in
          </Link>
          <ThemeToggle />
        </div>

        <div className="w-full max-w-sm animate-slide-up">
          <Link href="/" className="mb-8 flex items-center gap-2.5 lg:hidden">
            <BrandMark className="bg-foreground text-background" />
            <span className="text-[17px] font-semibold tracking-[-0.02em]">ProcureFlow</span>
          </Link>
          {children}
        </div>
      </div>
    </div>
  )
}
