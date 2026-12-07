'use client'

import { useMemo, useState } from 'react'
import { BadgeCheck, Building2, PackageCheck, Wallet } from 'lucide-react'
import { StatGrid } from '@/components/shared/ui-kit'
import { statMoney } from '@/components/shared/stat-presets'
import {
  concentrationInsight,
  pct,
  Segmented,
  stableSlices,
} from '@/components/shared/dashboard/kit'
import { BreakdownDonut, Pareto } from '@/components/shared/dashboard/share-charts'
import type { SupplierRow } from './SupplierDirectory'

/**
 * The supplier directory at a glance.
 *
 * Everything here follows the table's search and filters, so a Supply Chain
 * user can answer "how much do we spend with this category?" without reading
 * the rows themselves. Reads only — editing lives in the table.
 */
export default function SupplierDirectoryDashboard({
  all,
  visible,
}: {
  /** Every supplier, for colours that stay put as the list is filtered. */
  all: SupplierRow[]
  /** The rows the table currently shows. */
  visible: SupplierRow[]
}) {
  const [measure, setMeasure] = useState<'spend' | 'lines'>('spend')
  const [dimension, setDimension] = useState<'category' | 'status'>('category')

  const model = useMemo(() => {
    const count = visible.length
    const active = visible.filter((s) => s.is_active).length
    const inUse = visible.filter((s) => (s.usage_count ?? 0) > 0 || (s.requisitioned ?? 0) > 0).length
    const lines = visible.reduce((sum, s) => sum + (s.usage_count ?? 0), 0)
    const value = visible.reduce((sum, s) => sum + (s.requisitioned ?? 0), 0)
    const complete = visible.filter((s) => Boolean(s.phone && s.email && s.tin)).length

    return { count, active, inUse, lines, value, complete }
  }, [visible])

  const slices = useMemo(
    () =>
      stableSlices(
        all,
        visible,
        dimension === 'category'
          ? (s) => s.category || 'Uncategorised'
          : (s) => (s.is_active ? 'Active' : 'Inactive'),
        () => 1
      ),
    [all, visible, dimension]
  )

  const ranked = useMemo(
    () =>
      visible.map((s) => ({
        label: s.name,
        value: measure === 'spend' ? (s.requisitioned ?? 0) : (s.usage_count ?? 0),
      })),
    [visible, measure]
  )

  const empty = model.count === 0

  return (
    <>
      <StatGrid
        stats={[
          {
            label: 'Suppliers',
            value: model.count.toLocaleString('en-GB'),
            icon: <Building2 size={18} />,
            tone: 'amber',
            compare: empty
              ? 'No vendors in this view'
              : `${model.active} active · ${model.count - model.active} inactive`,
          },
          {
            label: 'In use',
            value: model.inUse.toLocaleString('en-GB'),
            icon: <PackageCheck size={18} />,
            tone: 'indigo',
            share: empty ? undefined : model.inUse / model.count,
            compare: empty ? 'Nothing supplied yet' : `${model.count - model.inUse} never requisitioned`,
          },
          {
            label: 'Requisitioned',
            value: statMoney(model.value),
            icon: <Wallet size={18} />,
            tone: 'emerald',
            compare: `Across ${model.lines.toLocaleString('en-GB')} line${model.lines === 1 ? '' : 's'}`,
          },
          {
            label: 'Complete records',
            value: `${pct(model.complete, model.count)}%`,
            icon: <BadgeCheck size={18} />,
            tone: model.complete === model.count && model.count > 0 ? 'emerald' : 'blue',
            share: empty ? undefined : model.complete / model.count,
            compare: empty
              ? 'Add a supplier to begin'
              : `${model.count - model.complete} missing phone, email or TIN`,
          },
        ]}
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="min-w-0 lg:col-span-2">
          <Pareto
            label="Where the money goes"
            info="Suppliers ranked by what has been requisitioned from them, with the running total as a line. The fewer columns it takes to cross the dashed 80% line, the more the business leans on a handful of vendors."
            items={ranked}
            format={measure === 'spend' ? 'money' : 'count'}
            nounPlural="suppliers"
            action={
              <Segmented
                label="Measure"
                value={measure}
                onChange={setMeasure}
                options={[
                  { value: 'spend', label: 'Value' },
                  { value: 'lines', label: 'Lines' },
                ]}
              />
            }
          />
        </div>
        <BreakdownDonut
          label="Directory mix"
          info="Suppliers by category or status. The five largest groups keep their colour as you filter the table."
          measure="Suppliers"
          format="count"
          noun="supplier"
          slices={slices}
          insight={concentrationInsight(
            slices,
            dimension,
            dimension === 'category' ? 'categories' : 'statuses',
            'the directory'
          )}
          dimension={dimension}
          dimensions={[
            { value: 'category', label: 'Category' },
            { value: 'status', label: 'Status' },
          ]}
          onDimension={setDimension}
        />
      </div>
    </>
  )
}
