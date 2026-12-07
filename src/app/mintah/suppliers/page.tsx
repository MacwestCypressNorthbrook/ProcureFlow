import { requirePageRole } from '@/lib/auth-guard'
import { can } from '@/lib/roles'
import { query } from '@/lib/db'
import SupplierDirectory, { type SupplierRow } from '@/components/shared/SupplierDirectory'
import { PageContainer, SectionHeader } from '@/components/shared/ui-kit'
import { Info } from 'lucide-react'

export const dynamic = 'force-dynamic'

export default async function SupplyChainSuppliersPage() {
  const user = await requirePageRole('supply_chain')
  // Directory writes are shared procurement reference data. Training accounts
  // browse the same real directory but cannot change it for everyone.
  const canManage = !user.isTraining && can(user.role, 'admin:suppliers')

  let suppliers: SupplierRow[] = []

  try {
    // Line count comes along so Supply Chain can see who is actually used;
    // it is the one figure that tells a live supplier from a dormant record.
    suppliers = await query<SupplierRow>(
      `SELECT s.id, s.name, s.category, s.contact_name, s.phone, s.email, s.address,
              s.tin, s.notes, s.is_active, s.created_at,
              -- Usage counts only the viewer's own world, so sandbox
              -- requisitions never inflate a real supplier's figures.
              (SELECT COUNT(*)::int FROM public.request_items ri
                 JOIN public.requests r ON r.id = ri.request_id
                WHERE ri.supplier_id = s.id AND r.is_training = $1) AS usage_count,
              COALESCE((SELECT SUM(ri.line_total)
                          FROM public.request_items ri
                          JOIN public.requests r ON r.id = ri.request_id
                         WHERE ri.supplier_id = s.id
                           AND r.is_training = $1
                           AND r.status NOT IN ('draft', 'rejected', 'cancelled')), 0)::float8 AS requisitioned
         FROM public.suppliers s
        WHERE NOT s.is_training OR $1
        ORDER BY s.created_at DESC`,
      [user.isTraining]
    )
  } catch (err) {
    console.error('Failed to load suppliers from Neon:', err)
  }

  return (
    <PageContainer className="space-y-6">
      <section>
        <SectionHeader title="Suppliers" count={suppliers.length} />
        <p className="mb-3 flex items-start gap-2 rounded-lg border border-dashed border-border bg-muted/30 px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground">
          <Info size={14} className="mt-0.5 shrink-0" />
          <span>
            The supplier directory, for picking and contacting vendors while you price a requisition. Open a supplier to
            see what has been requisitioned from them and the prices paid.{' '}
            {canManage
              ? 'Add a vendor here, or edit one to correct its contact details or deactivate it. A supplier already used on requisitions can be deactivated but not deleted.'
              : 'This directory is read-only for training accounts; an Administrator or a Supply Chain colleague maintains it.'}
          </span>
        </p>
        <SupplierDirectory suppliers={suppliers} canManage={canManage} />
      </section>
    </PageContainer>
  )
}
