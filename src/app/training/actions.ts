'use server'

import { cookies, headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { auth } from '@/lib/auth/server'
import { normalizeRole, dashboardPathForRole, type RoleId } from '@/lib/roles'
import { rateLimit } from '@/lib/rate-limit'
import {
  TRAINING_ACCESS_COOKIE,
  TRAINING_ROLES,
  TRAINING_TTL_HOURS,
  claimTrainingProfile,
  ensureTrainingProfiles,
  ensureTrainingProject,
  resetTrainingSandbox,
  seedTrainingSandbox,
  trainingAccessCodeMatches,
  trainingAccessToken,
  trainingEmail,
  trainingName,
  trainingPassword,
} from '@/lib/training'

export interface TrainingActionState {
  error?: string
  notice?: string
}

async function clientKey(): Promise<string> {
  const h = await headers()
  return h.get('x-forwarded-for')?.split(',')[0]?.trim() || h.get('x-real-ip') || 'unknown'
}

/** Has this browser already entered the trainer's access code? */
export async function hasTrainingAccess(): Promise<boolean> {
  const expected = trainingAccessToken()
  if (!expected) return false
  const jar = await cookies()
  return jar.get(TRAINING_ACCESS_COOKIE)?.value === expected
}

async function rememberAccess(): Promise<void> {
  const token = trainingAccessToken()
  if (!token) return
  const jar = await cookies()
  jar.set(TRAINING_ACCESS_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 12 * 60 * 60,
  })
}

/** Check the access code once; the browser then stays unlocked for 12 hours. */
export async function unlockTraining(
  _prev: TrainingActionState,
  formData: FormData
): Promise<TrainingActionState> {
  const limit = await rateLimit(`training-code:${await clientKey()}`, { max: 10, windowSeconds: 300 })
  if (!limit.ok) return { error: 'Too many attempts. Wait a few minutes and try again.' }

  const code = String(formData.get('code') ?? '')
  if (!trainingAccessCodeMatches(code)) {
    return { error: 'That access code is not right. Ask your trainer for the current code.' }
  }
  await rememberAccess()
  return { notice: 'Unlocked.' }
}

/**
 * Sign in as the training account for a role.
 *
 * The account is created on first use. Its password is derived on the server
 * (see `trainingPassword`) and never leaves it. The sandbox is seeded with
 * sample requisitions if it is empty.
 */
export async function startTrainingSession(
  _prev: TrainingActionState,
  formData: FormData
): Promise<TrainingActionState> {
  if (!(await hasTrainingAccess())) {
    return { error: 'Enter the training access code first.' }
  }

  const role = normalizeRole(String(formData.get('role') ?? '')) as RoleId | null
  if (!role || !TRAINING_ROLES.includes(role)) {
    return { error: 'Pick one of the listed roles.' }
  }

  const limit = await rateLimit(`training-start:${await clientKey()}`, { max: 30, windowSeconds: 300 })
  if (!limit.ok) return { error: 'Too many role switches. Wait a few minutes and try again.' }

  const email = trainingEmail(role)
  const password = trainingPassword(role)

  // The profile row must exist (flagged as training) before the session is
  // first resolved, or sign-in would provision an ordinary Engineer.
  let profiles: Awaited<ReturnType<typeof ensureTrainingProfiles>>
  try {
    profiles = await ensureTrainingProfiles()
    await ensureTrainingProject(profiles)
  } catch (err) {
    console.error('Training setup failed:', err)
    return { error: 'The training sandbox is not set up on this database yet (migration 024).' }
  }

  // Sign in; on first use for this role, create the account and try again.
  let authId: string | undefined
  let failure: string | undefined
  try {
    const first = await auth.signIn.email({ email, password })
    authId = first.data?.user?.id
    if (!authId) {
      const created = await auth.signUp.email({ email, password, name: trainingName(role) })
      if (created.error) failure = created.error.message
      authId = created.data?.user?.id
      // Sign-up may or may not start a session, depending on the auth settings.
      const again = await auth.signIn.email({ email, password })
      if (again.data?.user?.id) authId = again.data.user.id
      else if (again.error) failure = again.error.message
    }
  } catch (err) {
    failure = err instanceof Error ? err.message : String(err)
  }

  if (!authId) {
    console.error(`Training sign-in failed for ${role}:`, failure)
    return {
      error: `Could not sign in to the training account${failure ? `: ${failure}` : ''}. If email verification is required in Neon Auth, training accounts cannot sign in.`,
    }
  }

  await claimTrainingProfile(role, authId)

  try {
    await seedTrainingSandbox()
  } catch (err) {
    // A failed seed leaves an empty sandbox, which still works.
    console.error('Seeding the training sandbox failed:', err)
  }

  redirect(dashboardPathForRole(role))
}

/** Clear everything trainees have done and reload the samples. */
export async function resetSandbox(
  _prev: TrainingActionState,
  _formData: FormData
): Promise<TrainingActionState> {
  if (!(await hasTrainingAccess())) {
    return { error: 'Enter the training access code first.' }
  }
  const limit = await rateLimit(`training-reset:${await clientKey()}`, { max: 3, windowSeconds: 600 })
  if (!limit.ok) return { error: 'The sandbox was reset a moment ago. Try again in a few minutes.' }

  try {
    const seeded = await resetTrainingSandbox()
    return {
      notice: `Sandbox reset: ${seeded} sample requisitions loaded. Each lives ${TRAINING_TTL_HOURS} hours.`,
    }
  } catch (err) {
    console.error('Resetting the training sandbox failed:', err)
    return { error: 'Could not reset the sandbox. Try again shortly.' }
  }
}
