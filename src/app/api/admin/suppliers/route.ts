import { query } from '@/lib/db'
import { requireManagementRole } from '@/lib/auth-guard'
import { NextResponse } from 'next/server'
import type { Supplier } from '@/lib/types'
import { createSupplier, supplierErrorResponse } from '@/lib/supplier-directory'

/** List every supplier, including deactivated ones, with usage counts. */
export async function GET() {
  const guard = await requireManagementRole('administrator')
  if (guard.error) return guard.error

  const suppliers = await query<Supplier & { usage_count: number }>(
    `SELECT s.*, COUNT(ri.id)::int AS usage_count
       FROM public.suppliers s
       LEFT JOIN public.request_items ri ON ri.supplier_id = s.id
      GROUP BY s.id
      ORDER BY s.is_active DESC, s.name ASC`
  )

  return NextResponse.json({ data: suppliers })
}

/** Create a supplier from the admin directory. */
export async function POST(request: Request) {
  const guard = await requireManagementRole('administrator')
  if (guard.error) return guard.error

  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
  }

  try {
    const supplier = await createSupplier(body, guard.user.id)
    return NextResponse.json({ data: supplier }, { status: 201 })
  } catch (err) {
    const { message, status } = supplierErrorResponse(err)
    return NextResponse.json({ error: message }, { status })
  }
}
