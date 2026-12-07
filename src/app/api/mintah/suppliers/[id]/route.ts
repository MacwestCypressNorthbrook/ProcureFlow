import { NextResponse } from 'next/server'
import { requireCapability } from '@/lib/auth-guard'
import { deleteSupplier, supplierErrorResponse, updateSupplier } from '@/lib/supplier-directory'

/** Edit or remove a supplier from Supply Chain's own directory. */

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireCapability('admin:suppliers')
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

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireCapability('admin:suppliers')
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
