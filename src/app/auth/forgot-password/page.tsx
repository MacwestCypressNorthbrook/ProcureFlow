'use client'

import { useState, Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { authClient } from '@/lib/auth/client'
import { AuthShell } from '@/components/auth/AuthShell'
import { Button, buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ArrowRight, TickCircle } from '@/lib/icons'

function ForgotPasswordForm() {
  const searchParams = useSearchParams()
  const [email, setEmail] = useState(searchParams.get('email') ?? '')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [sent, setSent] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError('')

    try {
      const result = await authClient.requestPasswordReset({
        email: email.trim(),
        redirectTo: `${window.location.origin}/auth/reset-password`,
      })
      // A rate-limit is the one failure worth surfacing. Anything else (for
      // instance "no such user") is swallowed: the page must not reveal which
      // email addresses have accounts.
      if (result?.error?.status === 429) {
        setError(result.error.message || 'Too many attempts. Wait a few minutes and try again.')
        setLoading(false)
        return
      }
    } catch {
      // Network failure: let the person retry rather than claim the email went out.
      setError('Could not reach the server. Check your connection and try again.')
      setLoading(false)
      return
    }

    setSent(true)
    setLoading(false)
  }

  if (sent) {
    return (
      <div role="status">
        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
          <TickCircle size="22" variant="Bold" />
        </span>
        <h1 className="mt-5 text-2xl font-semibold tracking-tight text-foreground">Check your email</h1>
        <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
          If an account exists for <span className="font-medium text-foreground">{email.trim()}</span>, a link
          to reset your password is on its way. It can take a minute to arrive; check your spam folder too.
        </p>
        <div className="mt-8 space-y-3">
          <Link href="/auth/login" className={buttonVariants({ className: 'h-11 w-full' })}>
            Back to sign in
          </Link>
          <button
            type="button"
            onClick={() => setSent(false)}
            className="w-full text-center text-sm font-medium text-primary hover:underline"
          >
            Use a different email
          </button>
        </div>
      </div>
    )
  }

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight text-foreground">Forgot your password?</h1>
      <p className="mt-1.5 text-sm text-muted-foreground">
        Enter the email you sign in with and we&apos;ll send you a link to set a new one.
      </p>

      <form onSubmit={handleSubmit} className="mt-8 space-y-4">
        {error && (
          <div role="alert" className="animate-shake rounded-lg border border-destructive/20 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            {error}
          </div>
        )}

        <div className="space-y-2">
          <Label htmlFor="email" className="text-xs font-medium text-muted-foreground">Email address</Label>
          <Input
            id="email"
            type="email"
            placeholder="you@company.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="email"
            autoFocus
            className="h-11 rounded-lg"
          />
        </div>

        <Button type="submit" className="h-11 w-full gap-1.5 shadow-sm" disabled={loading}>
          {loading ? 'Sending link…' : 'Send reset link'}
          {!loading && <ArrowRight size="16" />}
        </Button>
      </form>

      <p className="mt-8 text-center text-sm text-muted-foreground">
        Remembered it?{' '}
        <Link href="/auth/login" className="font-medium text-primary hover:underline">
          Sign in
        </Link>
      </p>
    </>
  )
}

export default function ForgotPasswordPage() {
  return (
    <AuthShell headline="Locked out? Let's get you back in.">
      <Suspense>
        <ForgotPasswordForm />
      </Suspense>
    </AuthShell>
  )
}
