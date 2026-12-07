import { execute, queryOne } from '@/lib/db'
import type { Supplier } from '@/lib/types'
import { releaseSupplierNameFromTraining } from '@/lib/training'

/**
 * Supplier directory mutations, shared by the Administrator's panel and Supply
 * Chain's own directory.
 *
 * Validation, the training-name handover and duplicate handling live here so
 * both entry points write suppliers the same way. Reads stay with their pages:
 * the Administrator lists every record including training rows, while Supply
 * Chain sees the real directory.
 */

/** The free-text fields a supplier form may write, in form order. */
export const SUPPLIER_TEXT_FIELDS = [
  'name',
  'category',
  'contact_name',
  'phone',
  'email',
  'address',
  'tin',
  'notes',
] as const

type SupplierTextField = (typeof SUPPLIER_TEXT_FIELDS)[number]

/** An expected refusal, carrying the HTTP status the route should answer with. */
export class SupplierDirectoryError extends Error {
  constructor(
    message: string,
    readonly status = 400
  ) {
    super(message)
    this.name = 'SupplierDirectoryError'
  }
}

function readText(value: unknown): string | null {
  return typeof value === 'string' ? value.trim() || null : null
}

function asSupplierError(err: unknown): never {
  const code = (err as { code?: string } | null)?.code
  const message = err instanceof Error ? err.message : String(err)

  if (code === '23505' || message.includes('idx_suppliers_name_unique')) {
    throw new SupplierDirectoryError('A supplier with that name already exists', 409)
  }
  if (code === '23503' || message.includes('foreign key constraint')) {
    throw new SupplierDirectoryError('This supplier is used by existing records. Deactivate it instead of deleting.', 409)
  }
  throw err
}

/** Create a supplier. A matching training name is released to the real one. */
export async function createSupplier(input: Record<string, unknown>, createdBy: string | null): Promise<Supplier> {
  const name = readText(input.name)
  if (!name) throw new SupplierDirectoryError('A supplier name is required')

  // A training supplier of the same name must not block the real one.
  await releaseSupplierNameFromTraining(name)

  try {
    const supplier = await queryOne<Supplier>(
      `INSERT INTO public.suppliers (name, category, contact_name, phone, email, address, tin, notes, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [
        name,
        readText(input.category),
        readText(input.contact_name),
        readText(input.phone),
        readText(input.email),
        readText(input.address),
        readText(input.tin),
        readText(input.notes),
        createdBy,
      ]
    )
    if (!supplier) throw new SupplierDirectoryError('The supplier could not be created', 500)
    return supplier
  } catch (err) {
    asSupplierError(err)
  }
}

/**
 * Update a supplier, including activating or deactivating it.
 *
 * Only fields present in the body are written, so a caller that toggles
 * `is_active` alone cannot blank the contact details.
 */
export async function updateSupplier(id: string, body: Record<string, unknown>): Promise<Supplier> {
  const sets: string[] = []
  const values: unknown[] = []

  for (const field of SUPPLIER_TEXT_FIELDS) {
    if (body[field] === undefined) continue
    const raw = typeof body[field] === 'string' ? (body[field] as string).trim() : ''
    if (field === 'name' && !raw) throw new SupplierDirectoryError('A supplier name is required')
    values.push(field === 'name' ? raw : raw || null)
    sets.push(`${field} = $${values.length}`)
  }

  if (body.is_active !== undefined) {
    values.push(Boolean(body.is_active))
    sets.push(`is_active = $${values.length}`)
  }

  if (sets.length === 0) throw new SupplierDirectoryError('No editable fields supplied')

  values.push(id)

  try {
    const supplier = await queryOne<Supplier>(
      `UPDATE public.suppliers SET ${sets.join(', ')} WHERE id = $${values.length} RETURNING *`,
      values
    )
    if (!supplier) throw new SupplierDirectoryError('Supplier not found', 404)
    return supplier
  } catch (err) {
    asSupplierError(err)
  }
}

/**
 * Delete a supplier.
 *
 * Refused once requisition lines or invoices reference it, so historical
 * records keep showing who the material came from. Deactivate instead.
 */
export async function deleteSupplier(id: string): Promise<void> {
  const usage = await queryOne<{ lines: number; invoices: number }>(
    `SELECT (SELECT COUNT(*)::int FROM public.request_items WHERE supplier_id = $1) AS lines,
            (SELECT COUNT(*)::int FROM public.supplier_invoices WHERE supplier_id = $1) AS invoices`,
    [id]
  )

  if ((usage?.lines ?? 0) > 0) {
    throw new SupplierDirectoryError(
      `This supplier is used on ${usage?.lines} requisition line(s). Deactivate it instead of deleting.`,
      409
    )
  }
  if ((usage?.invoices ?? 0) > 0) {
    throw new SupplierDirectoryError(
      `This supplier has ${usage?.invoices} recorded invoice(s). Deactivate it instead of deleting.`,
      409
    )
  }

  try {
    await execute(`DELETE FROM public.suppliers WHERE id = $1`, [id])
  } catch (err) {
    asSupplierError(err)
  }
}

/** Narrow a caught value to the status a route should return. */
export function supplierErrorResponse(err: unknown): { message: string; status: number } {
  if (err instanceof SupplierDirectoryError) return { message: err.message, status: err.status }
  return { message: err instanceof Error ? err.message : String(err), status: 400 }
}

export type { SupplierTextField }
