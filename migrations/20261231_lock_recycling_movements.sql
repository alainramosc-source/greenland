-- ============================================================================
-- Bloquear edición de movimientos de reciclaje y restringir eliminación
-- exclusivamente a super_admin (tanto en reciclaje como en caja vinculada).
-- ============================================================================

-- 1. Eliminar políticas de UPDATE en compras y ventas de reciclaje
--    (una vez registrada una compra/venta no puede editarse para evitar desfases con Caja)
DROP POLICY IF EXISTS recycling_purchases_update_ops_admin ON public.recycling_purchases;
DROP POLICY IF EXISTS recycling_sales_update_ops_admin ON public.recycling_sales;

-- 2. Restringir DELETE en compras y ventas de reciclaje SOLO a super_admin
DROP POLICY IF EXISTS recycling_purchases_delete_super_admin ON public.recycling_purchases;
CREATE POLICY recycling_purchases_delete_super_admin
  ON public.recycling_purchases
  FOR DELETE
  TO authenticated
  USING (public.has_admin_sub_role(ARRAY['super_admin']));

DROP POLICY IF EXISTS recycling_sales_delete_super_admin ON public.recycling_sales;
CREATE POLICY recycling_sales_delete_super_admin
  ON public.recycling_sales
  FOR DELETE
  TO authenticated
  USING (public.has_admin_sub_role(ARRAY['super_admin']));

-- 3. Actualizar política de DELETE en cash_movements para que movimientos de reciclaje
--    solo puedan ser eliminados por super_admin (mantiene borrado de egresos no aprobados igual)
DROP POLICY IF EXISTS "Admins can delete cash_movements" ON public.cash_movements;
CREATE POLICY "Admins can delete cash_movements"
  ON public.cash_movements
  FOR DELETE
  TO authenticated
  USING (
    (
      public.has_admin_sub_role(ARRAY['super_admin', 'admin', 'warehouse_admin'])
      AND COALESCE(approval_status, 'pending_signatures') != 'approved'
      AND COALESCE(reference_type, 'manual') NOT IN ('recycling_purchase', 'recycling_sale')
    )
    OR (
      public.has_admin_sub_role(ARRAY['super_admin'])
      AND reference_type IN ('recycling_purchase', 'recycling_sale')
    )
  );
