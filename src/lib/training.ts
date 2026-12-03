import { NextResponse } from 'next/server'
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { query, queryOne, execute, transaction } from '@/lib/db'
import { ROLES, type RoleId } from '@/lib/roles'
import { deleteFile, storageConfigured } from '@/lib/storage'
import { isOwnStorageKey } from '@/lib/uploads'
import { TRAINING_TTL_HOURS, TRAINING_EMAIL_DOMAIN } from '@/lib/training-shared'

export { TRAINING_TTL_HOURS, TRAINING_EMAIL_DOMAIN, isTrainingEmail } from '@/lib/training-shared'

/**
 * The training sandbox.
 *
 * Training accounts (`users.is_training`) work in the same tables as everyone
 * else, but every record they create is flagged `is_training` by a database
 * trigger (migration 024). Two rules follow, and every query that reads
 * requisitions, purchase orders, suppliers or projects keeps them:
 *
 *   1. A trainee sees only training records; a real user never sees one.
 *   2. A training record never reaches a real person — no notification, no email.
 *
 * And everything a trainee creates is deleted TRAINING_TTL_HOURS after it was
 * created, by `purgeExpiredTraining`, which rides the existing dispatch run
 * rather than a cron of its own.
 */

/**
 * Is the training sandbox switched on for this deployment?
 *
 * Only when the trainer has set TRAINING_ACCESS_CODE: without it /training
 * would be an open door for anyone to upload files and wake the database.
 */
export function trainingEnabled(): boolean {
  return Boolean(process.env.TRAINING_ACCESS_CODE?.trim())
}

/* ============================================================
   Keeping the two worlds apart
   ============================================================ */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * For an API route addressed by id: a 404 if the record belongs to the other
 * world, otherwise null and the route carries on.
 *
 * Call it straight after the auth guard. A trainee who pastes a real
 * requisition's id — or a real user a training one — gets exactly what a
 * missing id gets, so the sandbox can neither read nor change real work.
 */
export async function worldMismatch(
  kind: 'request' | 'po',
  id: string,
  user: { isTraining: boolean }
): Promise<NextResponse | null> {
  if (!UUID.test(id)) return null // malformed: the route's own lookup answers
  const row = await queryOne<{ is_training: boolean }>(
    kind === 'request'
      ? `SELECT is_training FROM public.requests WHERE id = $1`
      : `SELECT is_training FROM public.purchase_orders WHERE id = $1`,
    [id]
  )
  if (row && row.is_training !== user.isTraining) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }
  return null
}

/* ============================================================
   Suppliers: one name space, two worlds
   ============================================================ */

/**
 * Make a supplier name free for real use.
 *
 * Supplier names are unique across the whole table, so a supplier a trainee
 * invented would otherwise block — or be handed back to — a real user adding
 * the same vendor, and the purge would then strip it from their real
 * requisition. A real user claiming the name promotes the training row to a
 * real supplier, which the purge never touches.
 *
 * Returns true if a training supplier of that name was promoted.
 */
export async function claimSupplierNameForRealUse(name: string): Promise<boolean> {
  const row = await queryOne<{ id: string }>(
    `UPDATE public.suppliers
        SET is_training = false, updated_at = now()
      WHERE lower(name) = lower($1) AND is_training
      RETURNING id`,
    [name]
  )
  return row !== null
}

/**
 * Clear a name for a supplier an administrator is about to create.
 *
 * The training row of that name is deleted outright when nothing pins it (its
 * training requisition lines simply lose the link); if a training invoice
 * still references it, it is promoted instead and the caller's insert reports
 * the name as taken, as it would for any real supplier.
 */
export async function releaseSupplierNameFromTraining(name: string): Promise<void> {
  const removed = await queryOne<{ id: string }>(
    `DELETE FROM public.suppliers s
      WHERE lower(s.name) = lower($1) AND s.is_training
        AND NOT EXISTS (SELECT 1 FROM public.supplier_invoices si WHERE si.supplier_id = s.id)
      RETURNING s.id`,
    [name]
  ).catch(() => null)
  if (!removed) await claimSupplierNameForRealUse(name)
}

/* ============================================================
   The purge
   ============================================================ */

export interface PurgeResult {
  requests: number
  purchaseOrders: number
  suppliers: number
  files: number
}

/**
 * Delete every training record older than TRAINING_TTL_HOURS.
 *
 * Called from `runDispatch`, which already runs under a cross-instance lease,
 * on the gated cron and on active users' polls — so this adds no wake-ups of
 * its own. The first query is a cheap existence check on a partial index; on
 * the common run, with nothing expired, that is all it costs.
 *
 * Order matters: files are collected before their rows go, requisitions go
 * before suppliers (a supplier invoice restricts its supplier's deletion), and
 * the requisition delete cascades to its lines, approvals, attachments,
 * invoices, presence and digest-queue rows.
 */
export async function purgeExpiredTraining(): Promise<PurgeResult | null> {
  return purgeTraining(TRAINING_TTL_HOURS)
}

/**
 * Delete training records older than `olderThanHours`; 0 clears the whole
 * sandbox (the trainer's "Reset sandbox"). Training accounts and the training
 * site are kept, ready for the next session.
 */
export async function purgeTraining(olderThanHours: number): Promise<PurgeResult | null> {
  const ttl = olderThanHours

  const due = await queryOne<{ due: boolean }>(
    `SELECT (
       EXISTS (SELECT 1 FROM public.requests
                WHERE is_training AND created_at < now() - make_interval(hours => $1))
    OR EXISTS (SELECT 1 FROM public.purchase_orders
                WHERE is_training AND created_at < now() - make_interval(hours => $1))
    OR EXISTS (SELECT 1 FROM public.suppliers
                WHERE is_training AND created_at < now() - make_interval(hours => $1))
     ) AS due`,
    [ttl]
  )
  if (!due?.due) return null

  // 1. The stored documents behind the rows about to go.
  const files = await query<{ key: string }>(
    `SELECT ra.file_url AS key
       FROM public.request_attachments ra
       JOIN public.requests r ON r.id = ra.request_id
      WHERE r.is_training AND r.created_at < now() - make_interval(hours => $1)
     UNION
     SELECT pa.file_url
       FROM public.po_attachments pa
       JOIN public.purchase_orders po ON po.id = pa.po_id
      WHERE po.is_training AND po.created_at < now() - make_interval(hours => $1)
     UNION
     SELECT po.file_path
       FROM public.purchase_orders po
      WHERE po.is_training AND po.file_path IS NOT NULL
        AND po.created_at < now() - make_interval(hours => $1)`,
    [ttl]
  )

  // 2. Purchase orders: those of expiring requisitions, and expired ones in
  //    their own right. Cascades to PO attachments, payments, comments, audit.
  const pos = await query<{ id: string }>(
    `DELETE FROM public.purchase_orders po
      WHERE po.is_training
        AND (po.created_at < now() - make_interval(hours => $1)
             OR po.request_id IN (SELECT id FROM public.requests
                                   WHERE is_training AND created_at < now() - make_interval(hours => $1)))
      RETURNING po.id`,
    [ttl]
  )

  // 3. Requisitions, and everything that cascades from them.
  const requests = await query<{ id: string }>(
    `DELETE FROM public.requests
      WHERE is_training AND created_at < now() - make_interval(hours => $1)
      RETURNING id`,
    [ttl]
  )

  // 4. Suppliers a trainee invented, once nothing still references them.
  const suppliers = await query<{ id: string }>(
    `DELETE FROM public.suppliers s
      WHERE s.is_training AND s.created_at < now() - make_interval(hours => $1)
        AND NOT EXISTS (SELECT 1 FROM public.supplier_invoices si WHERE si.supplier_id = s.id)
        AND NOT EXISTS (SELECT 1 FROM public.request_items ri WHERE ri.supplier_id = s.id)
        AND NOT EXISTS (SELECT 1 FROM public.purchase_orders po WHERE po.supplier_id = s.id)
      RETURNING s.id`,
    [ttl]
  ).catch(async () =>
    // `purchase_orders.supplier_id` arrived in migration 017; tolerate its absence.
    query<{ id: string }>(
      `DELETE FROM public.suppliers s
        WHERE s.is_training AND s.created_at < now() - make_interval(hours => $1)
          AND NOT EXISTS (SELECT 1 FROM public.supplier_invoices si WHERE si.supplier_id = s.id)
          AND NOT EXISTS (SELECT 1 FROM public.request_items ri WHERE ri.supplier_id = s.id)
        RETURNING s.id`,
      [ttl]
    )
  )

  // 5. The trainees' own inbox clutter: notifications, reminders and queued
  //    digest entries. Training accounts themselves stay, ready for the next class.
  await execute(
    `DELETE FROM public.notifications n
      USING public.users u
      WHERE u.id = n.user_id AND u.is_training
        AND n.created_at < now() - make_interval(hours => $1)`,
    [ttl]
  )
  await execute(
    `DELETE FROM public.reminders rm
      USING public.users u
      WHERE u.id = rm.user_id AND u.is_training
        AND rm.created_at < now() - make_interval(hours => $1)`,
    [ttl]
  )
  await execute(
    `DELETE FROM public.email_digest_queue q
      USING public.users u
      WHERE u.id = q.user_id AND u.is_training`
  ).catch(() => {
    // Migration 015 may be missing on an older database; nothing to clear then.
  })

  // 6. Files last: a failed delete leaves an orphaned object, never a row
  //    pointing at a missing file.
  let deletedFiles = 0
  if (storageConfigured()) {
    for (const { key } of files) {
      if (!key || !isOwnStorageKey(key)) continue
      try {
        await deleteFile(key)
        deletedFiles++
      } catch (err) {
        console.error(`Training purge: could not delete stored file "${key}":`, err)
      }
    }
  }

  return {
    requests: requests.length,
    purchaseOrders: pos.length,
    suppliers: suppliers.length,
    files: deletedFiles,
  }
}

/* ============================================================
   Training accounts and the training site
   ============================================================ */

/** Every role gets a training account, in workflow order. */
export const TRAINING_ROLES: RoleId[] = [
  'engineer',
  'project_lead',
  'supply_chain',
  'cost_control',
  'administrator',
  'finance',
  'super_user',
]

export function trainingEmail(role: RoleId): string {
  return `${role.replace(/_/g, '-')}@${TRAINING_EMAIL_DOMAIN}`
}

export function trainingName(role: RoleId): string {
  return `Training · ${ROLES[role].label}`
}

/**
 * The shared password of a role's training account.
 *
 * Derived from the auth cookie secret, so it exists only on the server, is
 * never shown or stored, and differs per deployment. Nobody signs in to a
 * training account by typing it: /training does it for them.
 */
export function trainingPassword(role: RoleId): string {
  const secret = process.env.NEON_AUTH_COOKIE_SECRET
  if (!secret) throw new Error('NEON_AUTH_COOKIE_SECRET is required for training accounts.')
  return `Trn-${createHmac('sha256', secret).update(`procureflow-training:${role}`).digest('base64url')}`
}

/** Constant-time check of the trainer's access code. */
export function trainingAccessCodeMatches(candidate: string): boolean {
  const code = process.env.TRAINING_ACCESS_CODE
  if (!code || !candidate) return false
  const a = createHmac('sha256', 'pf-training').update(candidate.trim()).digest()
  const b = createHmac('sha256', 'pf-training').update(code.trim()).digest()
  return timingSafeEqual(a, b)
}

/**
 * The value of the cookie that remembers a correct access code. It is bound to
 * the code itself, so changing TRAINING_ACCESS_CODE signs every browser out of
 * /training at once.
 */
export function trainingAccessToken(): string | null {
  const code = process.env.TRAINING_ACCESS_CODE
  const secret = process.env.NEON_AUTH_COOKIE_SECRET
  if (!code || !secret) return null
  return createHmac('sha256', secret).update(`training-access:${code.trim()}`).digest('base64url')
}

export const TRAINING_ACCESS_COOKIE = 'pf_training_access'

/**
 * Make sure every role has its training profile in `public.users`.
 *
 * A role nobody has entered yet holds a `pending:` placeholder auth id, which
 * keeps it out of notification lists; `claimTrainingProfile` swaps in the real
 * Neon Auth id on first sign-in. Returns the profile id for each role.
 */
export async function ensureTrainingProfiles(): Promise<Record<RoleId, string>> {
  const rows = await query<{ id: string; role: RoleId }>(
    `INSERT INTO public.users (auth_id, email, name, role, is_training, is_active)
     SELECT 'pending:training:' || r.role, r.email, r.name, r.role, true, true
       FROM unnest($1::text[], $2::text[], $3::text[]) AS r(role, email, name)
     ON CONFLICT (email) DO UPDATE
       SET role = EXCLUDED.role, name = EXCLUDED.name, is_training = true, is_active = true
     RETURNING id, role`,
    [
      TRAINING_ROLES,
      TRAINING_ROLES.map(trainingEmail),
      TRAINING_ROLES.map(trainingName),
    ]
  )
  return Object.fromEntries(rows.map((r) => [r.role, r.id])) as Record<RoleId, string>
}

/** Bind a role's training profile to the Neon Auth account that just signed in. */
export async function claimTrainingProfile(role: RoleId, authId: string): Promise<void> {
  await execute(
    `UPDATE public.users
        SET auth_id = $2, is_training = true, is_active = true, role = $3, updated_at = now()
      WHERE lower(email) = lower($1)`,
    [trainingEmail(role), authId, role]
  )
}

const TRAINING_PROJECT_CODE = 'PF-TRAINING-SANDBOX'

/**
 * The training site, with every training account assigned to it. Created by a
 * training account, so the trigger flags it `is_training` and real lists never
 * show it. Kept across purges.
 */
export async function ensureTrainingProject(profiles: Record<RoleId, string>): Promise<string> {
  await execute(
    `INSERT INTO public.projects (name, code, site_location, client, description, status, created_by)
     VALUES ('Training Site (sandbox)', $1, 'Sandbox', 'ProcureFlow training',
             'Practice site for training sessions. Requisitions here are deleted 5 hours after they are raised.',
             'active', $2)
     ON CONFLICT (code) DO NOTHING`,
    [TRAINING_PROJECT_CODE, profiles.engineer]
  )
  const project = await queryOne<{ id: string }>(
    `SELECT id FROM public.projects WHERE code = $1 AND is_training`,
    [TRAINING_PROJECT_CODE]
  )
  if (!project) {
    throw new Error(`Project code ${TRAINING_PROJECT_CODE} is taken by a real project; the training site cannot be created.`)
  }
  await execute(
    `INSERT INTO public.project_members (project_id, user_id)
     SELECT $1, unnest($2::uuid[])
     ON CONFLICT DO NOTHING`,
    [project.id, Object.values(profiles)]
  )
  return project.id
}

/* ============================================================
   Sample data
   ============================================================ */

interface SeedLine {
  description: string
  quantity: number
  unit: string
  unitPrice: number
  supplier?: number // index into SEED_SUPPLIERS
  category?: 'material' | 'labour' | 'other'
}

interface SeedRequisition {
  purpose: string
  status: string
  lines: SeedLine[]
  /** The trail, in order: [stage, action, role, comment]. */
  trail: Array<[string, string, RoleId, string | null]>
  sentBackTo?: string
  returnTo?: string
  urgent?: string
  /** Attach an approved PO for Finance to pay. */
  withPo?: boolean
}

const SEED_SUPPLIERS = [
  { name: 'Sandbox Cement & Blocks', category: 'Building materials', contact: 'Ama Mensah', phone: '020 000 0001' },
  { name: 'Sandbox Steel & Iron', category: 'Steel', contact: 'Kofi Boateng', phone: '020 000 0002' },
  { name: 'Sandbox Hardware Centre', category: 'Hardware', contact: 'Efua Owusu', phone: '020 000 0003' },
]

const SEED_REQUISITIONS: SeedRequisition[] = [
  {
    purpose: 'Cement and sand for block work, Block C',
    status: 'pending_lead',
    lines: [
      { description: 'Portland cement, 50 kg bags', quantity: 120, unit: 'bags', unitPrice: 0 },
      { description: 'Sharp sand', quantity: 4, unit: 'trips', unitPrice: 0 },
    ],
    trail: [['requester', 'submitted', 'engineer', '2 lines.']],
  },
  {
    purpose: 'Scaffolding crew, east elevation (3 days)',
    status: 'pending_lead',
    lines: [{ description: 'Scaffolding gang, daily rate', quantity: 3, unit: 'days', unitPrice: 850, category: 'labour' }],
    trail: [['requester', 'submitted', 'engineer', '1 line.']],
  },
  {
    purpose: 'Reinforcement steel for ground-floor slab',
    status: 'pending_supply_chain',
    lines: [
      { description: 'Y12 high-yield rebar, 12 m', quantity: 180, unit: 'lengths', unitPrice: 0 },
      { description: 'Binding wire, 20 kg roll', quantity: 6, unit: 'rolls', unitPrice: 0 },
    ],
    trail: [
      ['requester', 'submitted', 'engineer', '2 lines.'],
      ['lead', 'approved', 'project_lead', 'Needed before the slab pour on Friday.'],
    ],
  },
  {
    purpose: 'Plumbing fittings, Block A washrooms',
    status: 'pending_cost_control',
    lines: [
      { description: 'PVC pipe 1/2", 6 m', quantity: 40, unit: 'lengths', unitPrice: 38, supplier: 2 },
      { description: 'Elbow joints 1/2"', quantity: 60, unit: 'pcs', unitPrice: 4.5, supplier: 2 },
      { description: 'Ball valves 1/2"', quantity: 12, unit: 'pcs', unitPrice: 55, supplier: 2 },
    ],
    trail: [
      ['requester', 'submitted', 'engineer', '3 lines.'],
      ['lead', 'approved', 'project_lead', null],
      ['supply_chain', 'approved', 'supply_chain', 'Priced from the Sandbox Hardware Centre quote.'],
    ],
  },
  {
    purpose: 'Roofing sheets and nails, site store',
    status: 'pending_admin',
    lines: [
      { description: 'Aluminium roofing sheet, 0.45 mm', quantity: 90, unit: 'sheets', unitPrice: 165, supplier: 2 },
      { description: 'Roofing nails, 5 kg', quantity: 8, unit: 'boxes', unitPrice: 120, supplier: 2 },
    ],
    trail: [
      ['requester', 'submitted', 'engineer', '2 lines.'],
      ['lead', 'approved', 'project_lead', null],
      ['supply_chain', 'approved', 'supply_chain', null],
      ['cost_control', 'approved', 'cost_control', 'Rates match the last order.'],
    ],
  },
  {
    purpose: 'Electrical cable for site lighting',
    status: 'sent_back',
    sentBackTo: 'requester',
    returnTo: 'lead',
    lines: [{ description: 'Twin-and-earth cable 1.5 mm, 100 m', quantity: 3, unit: 'rolls', unitPrice: 0 }],
    trail: [
      ['requester', 'submitted', 'engineer', '1 line.'],
      ['lead', 'sent_back', 'project_lead', 'Lighting circuits need 2.5 mm cable. Please correct the size and resubmit.'],
    ],
  },
  {
    purpose: 'PPE for new labourers',
    status: 'completed',
    withPo: true,
    lines: [
      { description: 'Safety helmets', quantity: 25, unit: 'pcs', unitPrice: 45, supplier: 2 },
      { description: 'Hi-vis vests', quantity: 25, unit: 'pcs', unitPrice: 30, supplier: 2 },
    ],
    trail: [
      ['requester', 'submitted', 'engineer', '2 lines.'],
      ['lead', 'approved', 'project_lead', null],
      ['supply_chain', 'approved', 'supply_chain', null],
      ['cost_control', 'approved', 'cost_control', null],
      ['admin', 'po_created', 'administrator', 'Purchase order raised and requisition closed.'],
    ],
  },
]

/**
 * Fill an empty sandbox with requisitions at every stage, so each role has
 * something in its queue the moment a trainee arrives. Does nothing while any
 * training requisition still exists.
 */
export async function seedTrainingSandbox(): Promise<number> {
  const profiles = await ensureTrainingProfiles()
  const projectId = await ensureTrainingProject(profiles)

  const existing = await queryOne<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM public.requests WHERE is_training`
  )
  if ((existing?.n ?? 0) > 0) return 0

  // Suppliers, created by the training Supply Chain account so they are flagged.
  await execute(
    `INSERT INTO public.suppliers (name, category, contact_name, phone, created_by)
     SELECT s.name, s.category, s.contact, s.phone, $4
       FROM unnest($1::text[], $2::text[], $3::text[], $5::text[]) AS s(name, category, contact, phone)
     ON CONFLICT DO NOTHING`,
    [
      SEED_SUPPLIERS.map((s) => s.name),
      SEED_SUPPLIERS.map((s) => s.category),
      SEED_SUPPLIERS.map((s) => s.contact),
      profiles.supply_chain,
      SEED_SUPPLIERS.map((s) => s.phone),
    ]
  )
  const supplierRows = await query<{ id: string; name: string }>(
    `SELECT id, name FROM public.suppliers WHERE lower(name) = ANY($1::text[])`,
    [SEED_SUPPLIERS.map((s) => s.name.toLowerCase())]
  )
  const supplierId = (i: number | undefined) =>
    i === undefined ? null : supplierRows.find((r) => r.name.toLowerCase() === SEED_SUPPLIERS[i].name.toLowerCase())?.id ?? null

  const statements: Array<[string, unknown[]]> = []
  const stamp = Date.now().toString().slice(-6)

  SEED_REQUISITIONS.forEach((seed, index) => {
    const requestId = randomUUID()
    const total = seed.lines.reduce((sum, l) => sum + l.quantity * l.unitPrice, 0)
    const quantity = seed.lines.reduce((sum, l) => sum + l.quantity, 0)

    statements.push([
      `INSERT INTO public.requests
         (id, purpose, project_id, estimated_quantity, total_amount, currency, created_by, status,
          sent_back_to, return_to_stage, sent_back_by, sent_back_at)
       VALUES ($1, $2, $3, $4, $5, 'GHS', $6, $7, $8::text, $9::text,
               CASE WHEN $8::text IS NULL THEN NULL ELSE $10::uuid END,
               CASE WHEN $8::text IS NULL THEN NULL ELSE now() END)`,
      [requestId, seed.purpose, projectId, quantity, total, profiles.engineer, seed.status,
       seed.sentBackTo ?? null, seed.returnTo ?? null, profiles.project_lead],
    ])

    seed.lines.forEach((line, position) => {
      statements.push([
        `INSERT INTO public.request_items
           (request_id, position, description, quantity, unit, unit_price, supplier_id, category)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [requestId, position, line.description, line.quantity, line.unit, line.unitPrice,
         supplierId(line.supplier), line.category ?? 'material'],
      ])
    })

    let poId: string | null = null
    if (seed.withPo) {
      poId = randomUUID()
      const vendor = SEED_SUPPLIERS[seed.lines[0].supplier ?? 0].name
      statements.push([
        `INSERT INTO public.purchase_orders
           (id, po_number, request_id, purpose, vendor_name, total_amount, status, created_by, approved_by, approved_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'approved', $7, $7, now())`,
        [poId, `TRN-${stamp}-${index + 1}`, requestId, seed.purpose, vendor, total, profiles.administrator],
      ])
    }

    // The history, a minute apart, so the trail reads in order.
    seed.trail.forEach(([stage, action, role, comment], step) => {
      statements.push([
        `INSERT INTO public.request_approvals (request_id, po_id, stage, action, performed_by, comment, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, now() - make_interval(mins => $7))`,
        [requestId, action === 'po_created' ? poId : null, stage, action, profiles[role], comment,
         (seed.trail.length - step) * 7],
      ])
    })
  })

  await transaction(statements)
  return SEED_REQUISITIONS.length
}

/** Clear the whole sandbox now and start again from the samples. */
export async function resetTrainingSandbox(): Promise<number> {
  await purgeTraining(0)
  return seedTrainingSandbox()
}
