/**
 * Training-sandbox facts that client components need too. Kept apart from
 * `lib/training.ts`, which is server-only (database, storage, secrets).
 */

/** How long a training record lives. */
export const TRAINING_TTL_HOURS = 5

/**
 * Training accounts' addresses. `.invalid` is reserved (RFC 2606) and can never
 * resolve, so mail to a trainee cannot be delivered even if every other guard
 * failed, and `sendEmail` drops it before trying.
 */
export const TRAINING_EMAIL_DOMAIN = 'training.procureflow.invalid'

export function isTrainingEmail(email: string | null | undefined): boolean {
  return typeof email === 'string' && email.trim().toLowerCase().endsWith(`@${TRAINING_EMAIL_DOMAIN}`)
}
