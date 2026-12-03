'use client'

import { useActionState, useState } from 'react'
import Link from 'next/link'
import { BrandMark } from '@/components/auth/AuthShell'
import ThemeToggle from '@/components/layout/ThemeToggle'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ArrowLeft, ArrowRight, Clock, Lock1, TickCircle, Warning2 } from '@/lib/icons'
import {
  resetSandbox,
  startTrainingSession,
  unlockTraining,
  type TrainingActionState,
} from './actions'

interface RoleCard {
  id: string
  label: string
  description: string
  accent: string
}

const initial: TrainingActionState = {}

function Alert({ state }: { state: TrainingActionState }) {
  if (state.error) {
    return (
      <div role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive/10 px-4 py-3 text-sm text-destructive">
        <Warning2 size="16" className="mt-0.5 shrink-0" />
        <span>{state.error}</span>
      </div>
    )
  }
  if (state.notice) {
    return (
      <div role="status" className="flex items-start gap-2 rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-400">
        <TickCircle size="16" className="mt-0.5 shrink-0" />
        <span>{state.notice}</span>
      </div>
    )
  }
  return null
}

function UnlockForm() {
  const [state, action, pending] = useActionState(unlockTraining, initial)
  return (
    <form action={action} className="mx-auto mt-10 max-w-sm space-y-4">
      <Alert state={state} />
      <div className="space-y-2">
        <Label htmlFor="code" className="text-xs font-medium text-muted-foreground">Training access code</Label>
        <Input
          id="code"
          name="code"
          type="password"
          autoComplete="off"
          required
          autoFocus
          placeholder="From your trainer"
          className="h-11 rounded-lg"
        />
      </div>
      <Button type="submit" className="h-11 w-full gap-1.5" disabled={pending}>
        {pending ? 'Checking…' : 'Unlock the sandbox'}
        {!pending && <ArrowRight size="16" />}
      </Button>
    </form>
  )
}

function RolePicker({ roles, currentRole }: { roles: RoleCard[]; currentRole: string | null }) {
  const [state, action, pending] = useActionState(startTrainingSession, initial)
  const [chosen, setChosen] = useState<string | null>(null)

  return (
    <div className="mt-10 space-y-4">
      <Alert state={state} />
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {roles.map((role) => {
          const busy = pending && chosen === role.id
          const isCurrent = currentRole === role.id
          return (
            <li key={role.id}>
              <form
                action={action}
                onSubmit={() => setChosen(role.id)}
                className="flex h-full flex-col rounded-2xl border border-border bg-card p-5 shadow-sm transition-colors hover:border-primary/40"
              >
                <input type="hidden" name="role" value={role.id} />
                <span className={`w-fit rounded-full px-2.5 py-1 text-xs font-medium ${role.accent}`}>{role.label}</span>
                <p className="mt-3 flex-1 text-sm leading-relaxed text-muted-foreground">{role.description}</p>
                <Button
                  type="submit"
                  variant={isCurrent ? 'outline' : 'default'}
                  className="mt-5 h-10 w-full gap-1.5"
                  disabled={pending}
                >
                  {busy ? 'Signing in…' : isCurrent ? `Back to ${role.label}` : `Practise as ${role.label}`}
                  {!busy && <ArrowRight size="16" />}
                </Button>
              </form>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function ResetForm() {
  const [state, action, pending] = useActionState(resetSandbox, initial)
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!window.confirm('Delete everything trainees have done and reload the sample requisitions?')) e.preventDefault()
      }}
      className="space-y-3"
    >
      <Alert state={state} />
      <Button type="submit" variant="outline" className="h-10 gap-1.5" disabled={pending}>
        {pending ? 'Resetting…' : 'Reset sandbox'}
      </Button>
    </form>
  )
}

export default function TrainingClient({
  configured,
  unlocked,
  ttlHours,
  roles,
  currentTrainingRole,
  signedInAsReal,
}: {
  configured: boolean
  unlocked: boolean
  ttlHours: number
  roles: RoleCard[]
  currentTrainingRole: string | null
  signedInAsReal: boolean
}) {
  return (
    <div className="min-h-screen bg-background">
      <header className="flex items-center justify-between px-5 py-5 sm:px-8">
        <Link href="/" className="flex items-center gap-2.5">
          <BrandMark className="bg-foreground text-background" />
          <span className="text-[17px] font-semibold tracking-[-0.02em]">ProcureFlow</span>
        </Link>
        <div className="flex items-center gap-1">
          <Link
            href="/auth/login"
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <ArrowLeft size="15" /> Sign in
          </Link>
          <ThemeToggle />
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-5 pb-16 pt-6 sm:px-8 animate-slide-up">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-700 dark:text-amber-400">
          <Clock size="13" /> Training sandbox
        </span>
        <h1 className="mt-4 text-3xl font-semibold tracking-tight text-foreground text-balance">
          Learn ProcureFlow by doing it.
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground">
          Pick a role and work the real screens on practice requisitions. Raise one as the Engineer, then switch
          role to approve it, price it, audit it and close it. Nothing here reaches real requisitions, real people
          or anyone&apos;s inbox, and everything created in the sandbox is deleted {ttlHours} hours after it was made.
        </p>

        {!configured && (
          <div className="mt-10 flex max-w-xl items-start gap-3 rounded-2xl border border-border bg-muted/40 p-5 text-sm text-muted-foreground">
            <Lock1 size="18" className="mt-0.5 shrink-0" />
            <p>
              The training sandbox is not switched on for this workspace. An administrator enables it by setting
              <code className="mx-1 rounded bg-muted px-1.5 py-0.5 font-mono text-xs">TRAINING_ACCESS_CODE</code>
              and sharing the code with the class.
            </p>
          </div>
        )}

        {configured && !unlocked && <UnlockForm />}

        {configured && unlocked && (
          <>
            {signedInAsReal && (
              <p className="mt-8 flex max-w-2xl items-start gap-2 rounded-lg border border-amber-500/20 bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-300">
                <Warning2 size="16" className="mt-0.5 shrink-0" />
                You are signed in with your own account. Choosing a role signs you out of it and into the
                training account; sign in again afterwards to get back to real work.
              </p>
            )}
            <RolePicker roles={roles} currentRole={currentTrainingRole} />

            <section className="mt-12 grid gap-6 border-t border-border pt-8 md:grid-cols-[1fr_auto] md:items-start">
              <div className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
                <h2 className="text-base font-semibold text-foreground">For trainers</h2>
                <p className="mt-2">
                  Each role is one shared account, so a class working the same role sees the same queue. The sandbox
                  starts with sample requisitions at every stage. Reset it between sessions to clear what trainees
                  did and reload the samples. Training accounts cannot change people, settings, project sites or the
                  supplier directory.
                </p>
              </div>
              <ResetForm />
            </section>
          </>
        )}
      </main>
    </div>
  )
}
