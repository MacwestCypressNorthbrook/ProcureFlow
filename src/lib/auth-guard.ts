import { getUserFromSession, type ResolvedUser } from '@/lib/auth/server'
import { NextResponse } from 'next/server'
import { redirect } from 'next/navigation'
import {
  dashboardPathForRole,
  isElevated,
  roleSatisfies,
  can,
  type Capability,
} from '@/lib/roles'

export { isElevated, roleSatisfies }

/**
 * Page-level authorization for a role-scoped route segment.
 *
 * The proxy only establishes *authentication*; this is what stops someone
 * typing another team's dashboard into the address bar with a valid session.
 * An unauthorized user is sent to their own dashboard rather than shown an
 * error, since there is always somewhere legitimate for them to be.
 */
export async function requirePageRole(...allowedRoles: string[]): Promise<ResolvedUser> {
  const user = await getUserFromSession()
  if (!user) redirect('/auth/login')
  if (!roleSatisfies(user.role, allowedRoles)) redirect(dashboardPathForRole(user.role))
  return user
}

/** Page-level guard expressed as a workflow capability. */
export async function requirePageCapability(capability: Capability): Promise<ResolvedUser> {
  const user = await getUserFromSession()
  if (!user) redirect('/auth/login')
  if (!can(user.role, capability)) redirect(dashboardPathForRole(user.role))
  if (user.isTraining && isManagementCapability(capability)) redirect(dashboardPathForRole(user.role))
  return user
}

type GuardResult =
  | { user: ResolvedUser; error?: never }
  | { user?: never; error: NextResponse }

/**
 * Training accounts run the procurement workflow, never the system.
 *
 * A training Super User or Administrator can practise approving and raising
 * purchase orders, but people, roles, settings, email, project sites and the
 * supplier directory are real shared data: changing them from the sandbox
 * would change them for everyone.
 */
function isManagementCapability(capability: Capability): boolean {
  return capability.startsWith('admin:') && capability !== 'admin:manage'
}

function forbidTraining(): GuardResult {
  return {
    error: NextResponse.json(
      { error: 'Not available in training mode. System settings, people and reference data are read-only for training accounts.' },
      { status: 403 }
    ),
  }
}

function forbid(role: string): GuardResult {
  return {
    error: NextResponse.json(
      { error: `Forbidden — your role (${role}) cannot perform this action.` },
      { status: 403 }
    ),
  }
}

/** API guard: the caller must hold one of the listed roles. */
export async function requireRole(...allowedRoles: string[]): Promise<GuardResult> {
  const user = await getUserFromSession()
  if (!user) {
    return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  }
  if (!roleSatisfies(user.role, allowedRoles)) return forbid(user.role)
  return { user }
}

/**
 * API guard expressed as a workflow capability.
 *
 * Preferred over `requireRole` for anything that moves a requisition or
 * purchase order along, so the permitted roles are defined once in
 * `lib/roles.ts` rather than restated at each route.
 */
export async function requireCapability(capability: Capability): Promise<GuardResult> {
  const user = await getUserFromSession()
  if (!user) {
    return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  }
  if (!can(user.role, capability)) return forbid(user.role)
  if (user.isTraining && isManagementCapability(capability)) return forbidTraining()
  return { user }
}

/**
 * API guard for system management (`/api/admin/**`): a role check that also
 * refuses training accounts, whatever their role.
 */
export async function requireManagementRole(...allowedRoles: string[]): Promise<GuardResult> {
  const guard = await requireRole(...allowedRoles)
  if (guard.error) return guard
  if (guard.user.isTraining) return forbidTraining()
  return guard
}
