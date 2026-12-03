-- ============================================================
-- 024 — Training sandbox
--
-- New staff learn ProcureFlow by signing in as a shared training account for
-- any role (see /training). Everything those accounts create lives in the same
-- tables as real work but is flagged `is_training`, and:
--
--   * real users never see a training record, and trainees never see a real
--     one — every list, queue, detail page and API filters on the flag;
--   * training records never notify or email a real person;
--   * every training record is deleted 5 hours after it was created
--     (src/lib/training.ts, run from the existing dispatch — no new cron).
--
-- The flag on a record is derived in the database, not by application code:
-- a BEFORE INSERT trigger copies it from whoever created the record. No insert
-- path can forget it, and a client cannot set it.
--
-- Idempotent: safe to run more than once.
-- ============================================================

-- ── Who is a trainee ────────────────────────────────────────
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS is_training BOOLEAN NOT NULL DEFAULT false;

-- ── Which records belong to the sandbox ─────────────────────
ALTER TABLE public.requests        ADD COLUMN IF NOT EXISTS is_training BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.purchase_orders ADD COLUMN IF NOT EXISTS is_training BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.suppliers       ADD COLUMN IF NOT EXISTS is_training BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.projects        ADD COLUMN IF NOT EXISTS is_training BOOLEAN NOT NULL DEFAULT false;

-- The purge reads only training rows by age; partial indexes keep that read
-- tiny and leave the real tables' indexes untouched.
CREATE INDEX IF NOT EXISTS idx_requests_training_created
    ON public.requests (created_at) WHERE is_training;
CREATE INDEX IF NOT EXISTS idx_purchase_orders_training_created
    ON public.purchase_orders (created_at) WHERE is_training;
CREATE INDEX IF NOT EXISTS idx_suppliers_training_created
    ON public.suppliers (created_at) WHERE is_training;
CREATE INDEX IF NOT EXISTS idx_users_training
    ON public.users (id) WHERE is_training;

-- ── PO numbers: unique within a world, not across ───────────
-- A trainee typing PO-1001 must neither collide with nor reveal a real
-- PO-1001, nor block a real one for five hours. Real POs stay exactly as
-- unique among themselves as before.
ALTER TABLE public.purchase_orders DROP CONSTRAINT IF EXISTS purchase_orders_po_number_key;
CREATE UNIQUE INDEX IF NOT EXISTS idx_purchase_orders_po_number_world
    ON public.purchase_orders (po_number, is_training);

-- ── Supplier invoice numbers: same rule ─────────────────────
-- (supplier, invoice number) is unique so one invoice is never recorded twice.
-- A trainee practising on a real supplier must not block the real invoice.
-- The table arrived in migration 016; skip quietly where it is absent.
DO $$
BEGIN
  IF to_regclass('public.supplier_invoices') IS NOT NULL THEN
    ALTER TABLE public.supplier_invoices
        ADD COLUMN IF NOT EXISTS is_training BOOLEAN NOT NULL DEFAULT false;
    DROP INDEX IF EXISTS public.idx_supplier_invoices_unique_number;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_supplier_invoices_unique_number_world
        ON public.supplier_invoices (supplier_id, lower(btrim(invoice_number)), is_training);
  END IF;
END $$;

-- ── Derive the flag on insert ───────────────────────────────
-- Requests, suppliers and projects take it from their creator.
CREATE OR REPLACE FUNCTION public.set_training_from_creator()
RETURNS TRIGGER AS $$
BEGIN
    NEW.is_training := COALESCE(
        (SELECT u.is_training FROM public.users u WHERE u.id = NEW.created_by),
        false
    );
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- A purchase order follows its requisition, falling back to its creator for a
-- PO raised without one.
CREATE OR REPLACE FUNCTION public.set_training_for_purchase_order()
RETURNS TRIGGER AS $$
BEGIN
    NEW.is_training := COALESCE(
        (SELECT r.is_training FROM public.requests r WHERE r.id = NEW.request_id),
        (SELECT u.is_training FROM public.users u WHERE u.id = NEW.created_by),
        false
    );
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- A supplier invoice follows its requisition.
CREATE OR REPLACE FUNCTION public.set_training_from_request()
RETURNS TRIGGER AS $$
BEGIN
    NEW.is_training := COALESCE(
        (SELECT r.is_training FROM public.requests r WHERE r.id = NEW.request_id),
        false
    );
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$
BEGIN
  IF to_regclass('public.supplier_invoices') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS set_supplier_invoices_training ON public.supplier_invoices;
    CREATE TRIGGER set_supplier_invoices_training
        BEFORE INSERT ON public.supplier_invoices
        FOR EACH ROW EXECUTE FUNCTION public.set_training_from_request();
  END IF;
END $$;

DROP TRIGGER IF EXISTS set_requests_training ON public.requests;
CREATE TRIGGER set_requests_training
    BEFORE INSERT ON public.requests
    FOR EACH ROW EXECUTE FUNCTION public.set_training_from_creator();

DROP TRIGGER IF EXISTS set_suppliers_training ON public.suppliers;
CREATE TRIGGER set_suppliers_training
    BEFORE INSERT ON public.suppliers
    FOR EACH ROW EXECUTE FUNCTION public.set_training_from_creator();

DROP TRIGGER IF EXISTS set_projects_training ON public.projects;
CREATE TRIGGER set_projects_training
    BEFORE INSERT ON public.projects
    FOR EACH ROW EXECUTE FUNCTION public.set_training_from_creator();

DROP TRIGGER IF EXISTS set_purchase_orders_training ON public.purchase_orders;
CREATE TRIGGER set_purchase_orders_training
    BEFORE INSERT ON public.purchase_orders
    FOR EACH ROW EXECUTE FUNCTION public.set_training_for_purchase_order();

-- The flag never changes after insert: a requisition cannot be moved between
-- the sandbox and real work by an UPDATE.
CREATE OR REPLACE FUNCTION public.keep_training_flag()
RETURNS TRIGGER AS $$
BEGIN
    NEW.is_training := OLD.is_training;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS keep_requests_training ON public.requests;
CREATE TRIGGER keep_requests_training
    BEFORE UPDATE OF is_training ON public.requests
    FOR EACH ROW EXECUTE FUNCTION public.keep_training_flag();

DROP TRIGGER IF EXISTS keep_purchase_orders_training ON public.purchase_orders;
CREATE TRIGGER keep_purchase_orders_training
    BEFORE UPDATE OF is_training ON public.purchase_orders
    FOR EACH ROW EXECUTE FUNCTION public.keep_training_flag();
