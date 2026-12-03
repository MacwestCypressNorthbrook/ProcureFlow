import type { Metadata } from 'next'
import { getUserFromSession } from '@/lib/auth/server'
import { ROLES } from '@/lib/roles'
import { TRAINING_ROLES, TRAINING_TTL_HOURS, trainingEnabled } from '@/lib/training'
import { hasTrainingAccess } from './actions'
import TrainingClient from './TrainingClient'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Training sandbox · ProcureFlow',
}

/**
 * /training — pick a role and practise in the sandbox.
 *
 * Open to anyone holding the trainer's access code (TRAINING_ACCESS_CODE).
 * Without that variable set the page says the sandbox is off, so a deployment
 * never exposes it by accident.
 */
export default async function TrainingPage() {
  const configured = trainingEnabled()
  const [unlocked, current] = configured
    ? await Promise.all([hasTrainingAccess(), getUserFromSession().catch(() => null)])
    : [false, null]

  const roles = TRAINING_ROLES.map((id) => ({
    id,
    label: ROLES[id].label,
    description: ROLES[id].description,
    accent: ROLES[id].accent,
  }))

  return (
    <TrainingClient
      configured={configured}
      unlocked={unlocked}
      ttlHours={TRAINING_TTL_HOURS}
      roles={roles}
      currentTrainingRole={current?.isTraining ? current.role : null}
      signedInAsReal={Boolean(current && !current.isTraining)}
    />
  )
}
