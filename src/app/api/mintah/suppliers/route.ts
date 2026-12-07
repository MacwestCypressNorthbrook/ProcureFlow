import { NextResponse } from 'next/server'
import { requireCapability } from '@/lib/auth-guard'
import { createSupplier, supplierErrorResponse } from '@/lib/supplier-directory'

/**
 * Supply Chain's supplier directory write endpoint.
 *
 * Reading is the page itself; this creates a vendor from the directory form.
 * `admin:suppliers` is the shared capability, so the Administrator and Super
 * User may use it too, and training accounts are refused automatically.
 */
export async function POST(request: Request) {
  const guard = await requireCapability('admin:suppliers')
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
