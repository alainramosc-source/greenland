-- ============================================================================
-- Manufacturer Portal Least-Privilege RLS & Direct PO UPDATE Revocation
-- ============================================================================
-- 1. Grants international manufacturers (role = 'supplier') scoped READ access
--    to ONLY their own POs, PO items, SKU mappings, receptions, and manufacturer
--    documents (pi_confirmation, invoice, packing_list, certificate).
-- 2. REVOKES all direct client-side UPDATE access by suppliers on purchase_orders
--    (both RLS policy + BEFORE UPDATE trigger), forcing 100% of supplier edits
--    through POST /api/comercio-exterior/supplier-shipment (strict whitelist +
--    assigned-container lock + CAS concurrency).
-- 3. Scopes reception_documents & storage.objects (bucket reception-docs) so
--    suppliers can ONLY view/upload/replace their 4 document types on their own
--    POs (never BLs, Debit Notes, SWIFT payments, Pedimentos, or MVE records).
-- 4. Allows suppliers to confirm/update ONLY their own fiscal profile fields on
--    public.suppliers (blocking changes to user_id, type, is_active, email).

-- ----------------------------------------------------------------------------
-- 1. public.purchase_orders: Scoped SELECT + ZERO direct supplier UPDATE
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Suppliers can view their own purchase orders" ON public.purchase_orders;
CREATE POLICY "Suppliers can view their own purchase orders"
  ON public.purchase_orders
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.suppliers s
      WHERE s.id = purchase_orders.supplier_id
        AND s.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Suppliers can update their own purchase orders" ON public.purchase_orders;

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

-- ----------------------------------------------------------------------------
-- 2. public.purchase_order_items: Scoped SELECT on own POs
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Suppliers can view their own purchase order items" ON public.purchase_order_items;
CREATE POLICY "Suppliers can view their own purchase order items"
  ON public.purchase_order_items
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.purchase_orders po
      JOIN public.suppliers s ON s.id = po.supplier_id
      WHERE po.id = purchase_order_items.purchase_order_id
        AND s.user_id = auth.uid()
    )
  );

-- ----------------------------------------------------------------------------
-- 3. public.supplier_sku_mapping: Scoped SELECT on own supplier_id
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Suppliers can view their own sku mappings" ON public.supplier_sku_mapping;
CREATE POLICY "Suppliers can view their own sku mappings"
  ON public.supplier_sku_mapping
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.suppliers s
      WHERE s.id = supplier_sku_mapping.supplier_id
        AND s.user_id = auth.uid()
    )
  );

-- ----------------------------------------------------------------------------
-- 4. public.container_receptions: Scoped SELECT + draft-only INSERT for own POs
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Suppliers can view receptions of their own POs" ON public.container_receptions;
CREATE POLICY "Suppliers can view receptions of their own POs"
  ON public.container_receptions
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.purchase_orders po
      JOIN public.suppliers s ON s.id = po.supplier_id
      WHERE po.id = container_receptions.purchase_order_id
        AND s.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Suppliers can create draft reception for own POs" ON public.container_receptions;
CREATE POLICY "Suppliers can create draft reception for own POs"
  ON public.container_receptions
  FOR INSERT
  TO authenticated
  WITH CHECK (
    status = 'draft'
    AND EXISTS (
      SELECT 1
      FROM public.purchase_orders po
      JOIN public.suppliers s ON s.id = po.supplier_id
      WHERE po.id = container_receptions.purchase_order_id
        AND s.user_id = auth.uid()
    )
  );

-- ----------------------------------------------------------------------------
-- 5. public.reception_documents: Scoped ONLY to manufacturer's 4 doc slots
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Suppliers can view own manufacturer docs" ON public.reception_documents;
CREATE POLICY "Suppliers can view own manufacturer docs"
  ON public.reception_documents
  FOR SELECT
  TO authenticated
  USING (
    file_type IN ('pi_confirmation', 'invoice', 'packing_list', 'certificate')
    AND EXISTS (
      SELECT 1
      FROM public.container_receptions cr
      JOIN public.purchase_orders po ON po.id = cr.purchase_order_id
      JOIN public.suppliers s ON s.id = po.supplier_id
      WHERE cr.id = reception_documents.reception_id
        AND s.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Suppliers can upload own manufacturer docs" ON public.reception_documents;
CREATE POLICY "Suppliers can upload own manufacturer docs"
  ON public.reception_documents
  FOR INSERT
  TO authenticated
  WITH CHECK (
    file_type IN ('pi_confirmation', 'invoice', 'packing_list', 'certificate')
    AND EXISTS (
      SELECT 1
      FROM public.container_receptions cr
      JOIN public.purchase_orders po ON po.id = cr.purchase_order_id
      JOIN public.suppliers s ON s.id = po.supplier_id
      WHERE cr.id = reception_documents.reception_id
        AND s.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Suppliers can replace own manufacturer docs" ON public.reception_documents;
CREATE POLICY "Suppliers can replace own manufacturer docs"
  ON public.reception_documents
  FOR DELETE
  TO authenticated
  USING (
    file_type IN ('pi_confirmation', 'invoice', 'packing_list', 'certificate')
    AND EXISTS (
      SELECT 1
      FROM public.container_receptions cr
      JOIN public.purchase_orders po ON po.id = cr.purchase_order_id
      JOIN public.suppliers s ON s.id = po.supplier_id
      WHERE cr.id = reception_documents.reception_id
        AND s.user_id = auth.uid()
    )
  );

-- ----------------------------------------------------------------------------
-- 6. storage.objects (bucket reception-docs): Scoped to own PO folders + 4 doc prefixes
--    IMPORTANT: Must qualify `storage.objects.name` because `public.suppliers` also has a `name` column!
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Suppliers manage own manufacturer files in reception-docs" ON storage.objects;
CREATE POLICY "Suppliers manage own manufacturer files in reception-docs"
  ON storage.objects
  FOR ALL
  TO authenticated
  USING (
    bucket_id = 'reception-docs'
    AND split_part(storage.objects.name, '/', array_length(string_to_array(storage.objects.name, '/'), 1)) ~ '^(pi_confirmation|invoice|packing_list|certificate)_'
    AND EXISTS (
      SELECT 1
      FROM public.container_receptions cr
      JOIN public.purchase_orders po ON po.id = cr.purchase_order_id
      JOIN public.suppliers s ON s.id = po.supplier_id
      WHERE cr.id::text = (storage.foldername(storage.objects.name))[1]
        AND s.user_id = auth.uid()
    )
  )
  WITH CHECK (
    bucket_id = 'reception-docs'
    AND split_part(storage.objects.name, '/', array_length(string_to_array(storage.objects.name, '/'), 1)) ~ '^(pi_confirmation|invoice|packing_list|certificate)_'
    AND EXISTS (
      SELECT 1
      FROM public.container_receptions cr
      JOIN public.purchase_orders po ON po.id = cr.purchase_order_id
      JOIN public.suppliers s ON s.id = po.supplier_id
      WHERE cr.id::text = (storage.foldername(storage.objects.name))[1]
        AND s.user_id = auth.uid()
    )
  );

-- ----------------------------------------------------------------------------
-- 7. public.suppliers: Allow supplier to confirm/update own fiscal profile ONLY
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Suppliers can update own fiscal profile" ON public.suppliers;
CREATE POLICY "Suppliers can update own fiscal profile"
  ON public.suppliers
  FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.enforce_supplier_self_profile_update_scope()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT p.role INTO v_role
  FROM public.profiles p
  WHERE p.id = v_uid;

  IF v_role = 'admin' THEN
    RETURN NEW;
  END IF;

  -- Non-admins (suppliers) may only update their fiscal/contact details and contract notes
  IF (to_jsonb(NEW) - ARRAY['company_name', 'name', 'tax_id', 'address', 'default_incoterm', 'contact_name', 'notes', 'updated_at'])
     IS DISTINCT FROM
     (to_jsonb(OLD) - ARRAY['company_name', 'name', 'tax_id', 'address', 'default_incoterm', 'contact_name', 'notes', 'updated_at']) THEN
    RAISE EXCEPTION 'Suppliers may only update their own fiscal profile and contract confirmation fields.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_supplier_self_profile_update_scope ON public.suppliers;
CREATE TRIGGER trg_enforce_supplier_self_profile_update_scope
  BEFORE UPDATE ON public.suppliers
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_supplier_self_profile_update_scope();
