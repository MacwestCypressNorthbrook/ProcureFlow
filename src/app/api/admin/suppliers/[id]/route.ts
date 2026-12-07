import { requireManagementRole } from '@/lib/auth-guard'
import { NextResponse } from 'next/server'
import { deleteSupplier, supplierErrorResponse, updateSupplier } from '@/lib/supplier-directory'

/** Update a supplier, including activating or deactivating it. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireManagementRole('administrator')
  if (guard.error) return guard.error

  const { id } = await params

  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
  }

  try {
    const supplier = await updateSupplier(id, body)
    return NextResponse.json({ data: supplier })
  } catch (err) {
    const { message, status } = supplierErrorResponse(err)
    return NextResponse.json({ error: message }, { status })
  }
}

/**
 * Delete a supplier.
 *
 * Refused once requisition lines or invoices reference it, so history keeps
 * showing who the material was sourced from. Deactivate instead.
 */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireManagementRole('administrator')
  if (guard.error) return guard.error

  const { id } = await params

  try {
    await deleteSupplier(id)
    return NextResponse.json({ success: true })
  } catch (err) {
    const { message, status } = supplierErrorResponse(err)
    return NextResponse.json({ error: message }, { status })
  }
}
