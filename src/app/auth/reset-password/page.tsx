'use client'

import { useState, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { authClient } from '@/lib/auth/client'
import { AuthShell } from '@/components/auth/AuthShell'
import { Button, buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ArrowRight, Eye, EyeSlash, TickCircle, Warning2 } from '@/lib/icons'

// Better Auth's default minimum. The server enforces it either way; checking
// here just saves a round trip.
const MIN_PASSWORD_LENGTH = 8

function InvalidLink() {
  return (
    <div role="alert">
      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-destructive/10 text-destructive">
        <Warning2 size="22" variant="Bold" />
      </span>
      <h1 className="mt-5 text-2xl font-semibold tracking-tight text-foreground">This link has expired</h1>
      <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
        Password reset links work once and only for a short time. Request a new one and use the most
        recent email.
      </p>
      <Link href="/auth/forgot-password" className={buttonVariants({ className: 'mt-8 h-11 w-full' })}>
        Request a new link
      </Link>
    </div>
  )
}

function ResetPasswordForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  // On a bad or expired token the auth server redirects here with ?error=INVALID_TOKEN.
  const token = searchParams.get('token')
  const linkError = searchParams.get('error')

  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [tokenRejected, setTokenRejected] = useState(false)
  const [done, setDone] = useState(false)

  if (done || searchParams.get('done')) {
    return (
      <div role="status">
        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
          <TickCircle size="22" variant="Bold" />
        </span>
        <h1 className="mt-5 text-2xl font-semibold tracking-tight text-foreground">Password updated</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">Sign in with your new password to continue.</p>
        <Link href="/auth/login" className={buttonVariants({ className: 'mt-8 h-11 w-full gap-1.5' })}>
          Sign in <ArrowRight size="16" />
        </Link>
      </div>
    )
  }

  if (!token || linkError || tokenRejected) return <InvalidLink />

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')

    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Use at least ${MIN_PASSWORD_LENGTH} characters.`)
      return
    }
    if (password !== confirm) {
      setError('The two passwords do not match.')
      return
    }

    setLoading(true)
    try {
      const result = await authClient.resetPassword({ newPassword: password, token })
      if (result?.error) {
        if (/token/i.test(result.error.code ?? '') || /token/i.test(result.error.message ?? '')) {
          setTokenRejected(true)
          return
        }
        throw result.error
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not reset your password. Try again.')
      setLoading(false)
      return
    }

    setDone(true)
    setLoading(false)
    // Drop the spent token from the address bar and history.
    router.replace('/auth/reset-password?done=1')
  }

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight text-foreground">Set a new password</h1>
      <p className="mt-1.5 text-sm text-muted-foreground">
        Choose a password of at least {MIN_PASSWORD_LENGTH} characters.
      </p>

      <form onSubmit={handleSubmit} className="mt-8 space-y-4">
        {error && (
          <div role="alert" className="animate-shake rounded-lg border border-destructive/20 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            {error}
          </div>
        )}

        <div className="space-y-2">
          <Label htmlFor="password" className="text-xs font-medium text-muted-foreground">New password</Label>
          <div className="relative">
            <Input
              id="password"
              type={showPw ? 'text' : 'password'}
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={MIN_PASSWORD_LENGTH}
              autoComplete="new-password"
              autoFocus
              className="h-11 rounded-lg pr-11"
            />
            <button
              type="button"
              onClick={() => setShowPw((v) => !v)}
              aria-label={showPw ? 'Hide password' : 'Show password'}
              className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              {showPw ? <EyeSlash size="17" /> : <Eye size="17" />}
            </button>
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="confirm" className="text-xs font-medium text-muted-foreground">Confirm new password</Label>
          <Input
            id="confirm"
            type={showPw ? 'text' : 'password'}
            placeholder="••••••••"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            required
            autoComplete="new-password"
            className="h-11 rounded-lg"
          />
        </div>

        <Button type="submit" className="h-11 w-full gap-1.5 shadow-sm" disabled={loading}>
          {loading ? 'Updating…' : 'Update password'}
          {!loading && <ArrowRight size="16" />}
        </Button>
      </form>
    </>
  )
}

export default function ResetPasswordPage() {
  return (
    <AuthShell headline="One step and you're back in.">
      <Suspense>
        <ResetPasswordForm />
      </Suspense>
    </AuthShell>
  )
}
