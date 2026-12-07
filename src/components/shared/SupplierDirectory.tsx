'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import DataView, { type DataColumn, type DataFacet } from '@/components/shared/DataView'
import { TableTray } from '@/components/shared/dashboard/kit'
import SupplierDirectoryDashboard from './SupplierDirectoryDashboard'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { formatDate, formatDateShort } from '@/lib/utils'
import { statMoney } from '@/components/shared/stat-presets'
import { Loader2, Mail, Pencil, Phone, Plus } from 'lucide-react'

export interface SupplierRow {
  id: string
  name: string
  category: string | null
  contact_name: string | null
  phone: string | null
  email: string | null
  address: string | null
  tin?: string | null
  notes?: string | null
  is_active: boolean
  created_at: string
  /** How many requisition lines have been placed against this supplier. */
  usage_count: number
  /** Value of the live requisition lines naming this supplier. */
  requisitioned?: number
}

type Draft = {
  name: string
  category: string
  contact_name: string
  phone: string
  email: string
  address: string
  tin: string
  notes: string
  is_active: boolean
}

const emptyDraft = (): Draft => ({
  name: '',
  category: '',
  contact_name: '',
  phone: '',
  email: '',
  address: '',
  tin: '',
  notes: '',
  is_active: true,
})

const toDraft = (s: SupplierRow): Draft => ({
  name: s.name,
  category: s.category ?? '',
  contact_name: s.contact_name ?? '',
  phone: s.phone ?? '',
  email: s.email ?? '',
  address: s.address ?? '',
  tin: s.tin ?? '',
  notes: s.notes ?? '',
  is_active: s.is_active,
})

const inputClass =
  'h-11 w-full rounded-lg border border-input bg-card px-3.5 text-base text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring sm:h-10 sm:text-sm'

function Field({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
        {required && <span className="ml-0.5 text-destructive">*</span>}
      </span>
      {children}
    </label>
  )
}

/**
 * The supplier directory.
 *
 * Supply Chain picks suppliers while pricing a requisition and needs their
 * contact details to do it. With `canManage` they also maintain the record —
 * create, correct, deactivate or remove a vendor — through the same table. The
 * page decides that from the role and training mode; training accounts browse
 * the real shared directory but never write to it.
 */
export default function SupplierDirectory({
  suppliers,
  canManage = false,
}: {
  suppliers: SupplierRow[]
  canManage?: boolean
}) {
  const router = useRouter()
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<SupplierRow | null>(null)
  const [draft, setDraft] = useState<Draft>(emptyDraft())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [announcement, setAnnouncement] = useState('')
  // The rows the table is actually showing, so the summary cards and charts
  // answer the question the user just asked with search and filters.
  const [visible, setVisible] = useState<SupplierRow[]>(suppliers)

  const open = creating || editing !== null

  const openCreate = () => {
    setDraft(emptyDraft())
    setError(null)
    setConfirmingDelete(false)
    setCreating(true)
  }

  const openEdit = (s: SupplierRow) => {
    setDraft(toDraft(s))
    setError(null)
    setConfirmingDelete(false)
    setEditing(s)
  }

  const close = () => {
    if (saving) return
    setCreating(false)
    setEditing(null)
    setConfirmingDelete(false)
    setError(null)
  }

  const save = async () => {
    if (!draft.name.trim()) {
      setError('A supplier name is required.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const res = await fetch(editing ? `/api/mintah/suppliers/${editing.id}` : '/api/mintah/suppliers', {
        method: editing ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      })
      const payload = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(payload.error ?? 'Could not save the supplier.')
        return
      }
      setAnnouncement(editing ? `${draft.name.trim()} updated.` : `${draft.name.trim()} added.`)
      setCreating(false)
      setEditing(null)
      setConfirmingDelete(false)
      router.refresh()
    } catch {
      setError('Network error — nothing was saved.')
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    if (!editing) return
    setSaving(true)
    setError(null)
    try {
      const res = await fetch(`/api/mintah/suppliers/${editing.id}`, { method: 'DELETE' })
      const payload = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(payload.error ?? 'Could not delete the supplier.')
        setConfirmingDelete(false)
        return
      }
      setAnnouncement(`${editing.name} deleted.`)
      setEditing(null)
      setConfirmingDelete(false)
      router.refresh()
    } catch {
      setError('Network error — the supplier was not deleted.')
    } finally {
      setSaving(false)
    }
  }

  const columns: DataColumn<SupplierRow>[] = [
    {
      id: 'name',
      label: 'Supplier',
      sortable: true,
      sortValue: (s) => s.name,
      cell: (s) => (
        <div className="min-w-0 max-w-[220px]">
          <Link
            href={`/mintah/suppliers/${s.id}`}
            className="block truncate text-sm font-medium text-foreground outline-none hover:underline focus-visible:underline"
            onClick={(e) => e.stopPropagation()}
          >
            {s.name}
          </Link>
          {s.contact_name && <p className="truncate text-xs text-muted-foreground">{s.contact_name}</p>}
        </div>
      ),
    },
    {
      id: 'category',
      label: 'Category',
      hideBelow: 'sm',
      sortable: true,
      sortValue: (s) => s.category ?? '',
      cell: (s) =>
        s.category ? (
          <span className="inline-flex items-center rounded-full border border-border bg-muted/50 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
            {s.category}
          </span>
        ) : (
          <span className="text-xs text-muted-foreground">—</span>
        ),
    },
    {
      id: 'contact',
      label: 'Contact',
      hideBelow: 'md',
      cell: (s) => (
        <div className="min-w-0 max-w-[190px] space-y-0.5">
          {s.phone && (
            <p className="flex items-center gap-1.5 truncate text-xs text-foreground">
              <Phone size={11} className="shrink-0 text-muted-foreground" />
              {s.phone}
            </p>
          )}
          {s.email && (
            <p className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
              <Mail size={11} className="shrink-0" />
              {s.email}
            </p>
          )}
          {!s.phone && !s.email && <span className="text-xs text-muted-foreground">—</span>}
        </div>
      ),
    },
    {
      id: 'usage_count',
      label: 'Lines supplied',
      align: 'right',
      hideBelow: 'lg',
      sortable: true,
      sortValue: (s) => s.usage_count,
      cell: (s) => <span className="tabular-nums text-sm text-foreground">{s.usage_count}</span>,
    },
    {
      id: 'requisitioned',
      label: 'Requisitioned',
      align: 'right',
      hideBelow: 'lg',
      sortable: true,
      sortValue: (s) => s.requisitioned ?? 0,
      cell: (s) =>
        s.requisitioned ? (
          <span className="tabular-nums text-sm text-foreground">{statMoney(s.requisitioned)}</span>
        ) : (
          <span className="text-xs text-muted-foreground">—</span>
        ),
    },
    {
      id: 'created_at',
      label: 'Added',
      hideBelow: 'sm',
      sortable: true,
      sortValue: (s) => s.created_at,
      cell: (s) => (
        <span className="whitespace-nowrap text-xs text-muted-foreground" title={formatDate(s.created_at)}>
          {formatDateShort(s.created_at)}
        </span>
      ),
    },
    {
      id: 'is_active',
      label: 'Status',
      sortable: true,
      sortValue: (s) => (s.is_active ? 1 : 0),
      cell: (s) =>
        s.is_active ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
            Active
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/50 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
            Inactive
          </span>
        ),
    },
  ]

  if (canManage) {
    columns.push({
      id: 'actions',
      label: '',
      align: 'right',
      cell: (s) => (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            openEdit(s)
          }}
          aria-label={`Edit ${s.name}`}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <Pencil size={14} />
        </button>
      ),
    })
  }

  const categories = Array.from(new Set(suppliers.map((s) => s.category).filter(Boolean))).sort() as string[]
  const facets: DataFacet<SupplierRow>[] = [
    {
      id: 'status',
      label: 'Status',
      options: [
        { value: 'active', label: 'Active' },
        { value: 'inactive', label: 'Inactive' },
      ],
      matches: (s, value) => (value === 'active' ? s.is_active : !s.is_active),
    },
    ...(categories.length > 1
      ? [
          {
            id: 'category',
            label: 'Category',
            options: categories.map((c) => ({ value: c, label: c })),
            matches: (s, value) => s.category === value,
          } satisfies DataFacet<SupplierRow>,
        ]
      : []),
  ]

  const statusPill = (s: SupplierRow) =>
    s.is_active ? (
      <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
        Active
      </span>
    ) : (
      <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-muted/50 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
        Inactive
      </span>
    )

  const editButton = (s: SupplierRow, className = '') => (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        openEdit(s)
      }}
      aria-label={`Edit ${s.name}`}
      className={`inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${className}`}
    >
      <Pencil size={14} />
    </button>
  )

  return (
    <>
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>

      <div className="space-y-4 sm:space-y-5">
        {/* With an empty directory the table's empty state says everything;
            four zeroed cards and two blank charts would only add noise. */}
        {suppliers.length > 0 && <SupplierDirectoryDashboard all={suppliers} visible={visible} />}

        <TableTray
          label="Supplier directory"
          info="Every card and chart above reflects what this list's search and filters leave. Open a supplier for its price history and invoices."
        >
          <DataView
            rows={suppliers}
            onVisibleRows={setVisible}
            getRowId={(s) => s.id}
            columns={columns}
            facets={facets}
            searchPlaceholder="Search suppliers…"
            searchText={(s) => [s.name, s.category, s.contact_name, s.phone, s.email, s.address, s.notes]}
            // A directory is looked up by name, not scanned by date — so this one
            // list stays alphabetical while the chronological tables lead with newest.
            defaultSort={{ id: 'name', dir: 'asc' }}
            defaultView="table"
            storageKey="supply-chain-suppliers"
            onRowClick={canManage ? openEdit : undefined}
            emptyTitle="No suppliers yet"
            emptyMessage={
              canManage
                ? 'Add the first vendor so it can be picked on a requisition.'
                : 'Suppliers appear here once Supply Chain or an Administrator adds one, or once one is created from a requisition.'
            }
            toolbarExtra={
              canManage ? (
                <Button type="button" size="sm" onClick={openCreate} className="shrink-0">
                  <Plus /> New supplier
                </Button>
              ) : undefined
            }
            renderCard={(s) => (
              <article className="surface flex h-full flex-col rounded-xl p-4 transition-colors hover:border-ring">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <Link
                      href={`/mintah/suppliers/${s.id}`}
                      onClick={(e) => e.stopPropagation()}
                      className="block truncate text-sm font-semibold text-foreground outline-none hover:underline focus-visible:underline"
                    >
                      {s.name}
                    </Link>
                    {s.category && <p className="mt-0.5 truncate text-xs text-muted-foreground">{s.category}</p>}
                  </div>
                  {statusPill(s)}
                </div>

                <div className="mt-3 space-y-1.5 text-xs text-muted-foreground">
                  {s.contact_name && <p className="truncate">{s.contact_name}</p>}
                  {s.phone && (
                    <p className="flex items-center gap-1.5">
                      <Phone size={13} className="shrink-0" />
                      <span className="truncate">{s.phone}</span>
                    </p>
                  )}
                  {s.email && (
                    <p className="flex items-center gap-1.5">
                      <Mail size={13} className="shrink-0" />
                      <span className="truncate">{s.email}</span>
                    </p>
                  )}
                  {!s.contact_name && !s.phone && !s.email && <p className="italic">No contact details yet</p>}
                </div>

                <div className="mt-auto flex items-end justify-between gap-3 pt-3">
                  <p className="text-[11px] tabular-nums text-muted-foreground">
                    {s.usage_count} line{s.usage_count === 1 ? '' : 's'}
                    {s.requisitioned ? ` · ${statMoney(s.requisitioned)}` : ''}
                  </p>
                  {canManage && editButton(s)}
                </div>
              </article>
            )}
          />
        </TableTray>
      </div>

      <Dialog open={open} onOpenChange={(next) => !next && close()}>
        <DialogContent className="sm:max-w-lg" showCloseButton={!saving}>
          <DialogHeader>
            <DialogTitle className="text-base">{editing ? 'Manage supplier' : 'New supplier'}</DialogTitle>
            <DialogDescription>
              {editing
                ? editing.name
                : 'Vendors added here appear in the requisition supplier picker and stay editable from this directory.'}
            </DialogDescription>
          </DialogHeader>

          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              if (!saving) void save()
            }}
          >
            {confirmingDelete && editing && (
              <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4">
                <p className="text-sm text-foreground">
                  Delete &ldquo;{editing.name}&rdquo;? A supplier already used on a requisition or invoice cannot be
                  deleted — deactivate it instead.
                </p>
                <div className="mt-3 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setConfirmingDelete(false)}
                    disabled={saving}
                  >
                    Cancel
                  </Button>
                  <Button type="button" variant="destructive" size="sm" onClick={remove} disabled={saving}>
                    {saving ? 'Deleting…' : 'Delete supplier'}
                  </Button>
                </div>
              </div>
            )}

            {error && (
              <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive">
                {error}
              </p>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Supplier name" required>
                <input
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  placeholder="e.g. Ashanti Steel Ltd"
                  autoFocus
                  className={inputClass}
                />
              </Field>
              <Field label="Category">
                <input
                  value={draft.category}
                  onChange={(e) => setDraft({ ...draft, category: e.target.value })}
                  placeholder="Steel, cement, haulage…"
                  className={inputClass}
                />
              </Field>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Contact person">
                <input
                  value={draft.contact_name}
                  onChange={(e) => setDraft({ ...draft, contact_name: e.target.value })}
                  className={inputClass}
                />
              </Field>
              <Field label="Phone">
                <input
                  type="tel"
                  value={draft.phone}
                  onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
                  placeholder="+233…"
                  className={inputClass}
                />
              </Field>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Email">
                <input
                  type="email"
                  value={draft.email}
                  onChange={(e) => setDraft({ ...draft, email: e.target.value })}
                  className={inputClass}
                />
              </Field>
              <Field label="TIN">
                <input
                  value={draft.tin}
                  onChange={(e) => setDraft({ ...draft, tin: e.target.value })}
                  placeholder="Tax identification number"
                  className={inputClass}
                />
              </Field>
            </div>

            <Field label="Address">
              <input
                value={draft.address}
                onChange={(e) => setDraft({ ...draft, address: e.target.value })}
                className={inputClass}
              />
            </Field>

            <Field label="Notes">
              <textarea
                value={draft.notes}
                onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                rows={3}
                className={`${inputClass} h-auto resize-none py-2.5`}
              />
            </Field>

            <label className="flex items-center justify-between gap-4 rounded-lg border border-border px-3.5 py-3">
              <span className="min-w-0">
                <span className="block text-sm font-medium text-foreground">Active</span>
                <span className="block text-xs text-muted-foreground">
                  Inactive suppliers stay on past requisitions but cannot be picked on new ones.
                </span>
              </span>
              <input
                type="checkbox"
                checked={draft.is_active}
                onChange={(e) => setDraft({ ...draft, is_active: e.target.checked })}
                className="h-5 w-5 shrink-0 accent-primary"
              />
            </label>

            <DialogFooter>
              {editing && !confirmingDelete && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setConfirmingDelete(true)}
                  disabled={saving}
                  className="sm:mr-auto"
                >
                  Delete
                </Button>
              )}
              <Button type="button" variant="outline" onClick={close} disabled={saving}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && !confirmingDelete ? (
                  <>
                    <Loader2 className="animate-spin" /> Saving…
                  </>
                ) : editing ? (
                  'Save changes'
                ) : (
                  'Add supplier'
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
