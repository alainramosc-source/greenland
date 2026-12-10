-- Hardens supplier permissions on public.purchase_orders:
-- Suppliers retain SELECT on their own assigned POs, but ALL direct client-side UPDATE access
-- (including raw `notes` overwrites that could tamper with internal customs/payment fields
-- like `clearanceByScope.pedimentoPaid`, `fundsSent`, `operationNumber`, or `mve`) is REVOKED.
--
-- Legitimate manufacturer updates (PO confirmation, Commercial Invoice, Packing List,
-- Containers) are routed exclusively through the authenticated server API:
--   POST /api/comercio-exterior/supplier-shipment
-- which enforces a strict field whitelist (HTTP 403 on any admin/payment field), verifies
-- PO ownership, and applies Compare-And-Swap (CAS) merging via service_role.

DROP POLICY IF EXISTS "Suppliers can update their own purchase orders" ON public.purchase_orders;

-- Defense-in-depth trigger: blocks ANY direct UPDATE on public.purchase_orders from a
-- non-admin JWT (including suppliers), even if a broad RLS policy is ever added later.
-- Admins (profiles.role = 'admin') and server-side service_role (auth.uid() IS NULL) pass.
CREATE OR REPLACE FUNCTION public.enforce_supplier_purchase_order_update_scope()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text;
BEGIN
  -- Allow server-side service_role (used by /api/comercio-exterior/supplier-shipment) and SQL editor
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT p.role INTO v_role
  FROM public.profiles p
  WHERE p.id = v_uid;

  -- Admins retain full update privileges
  IF v_role = 'admin' THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Direct updates to purchase_orders are restricted to admins; suppliers must use /api/comercio-exterior/supplier-shipment.'
    USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_supplier_po_update_scope ON public.purchase_orders;

CREATE TRIGGER trg_enforce_supplier_po_update_scope
  BEFORE UPDATE ON public.purchase_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_supplier_purchase_order_update_scope();
