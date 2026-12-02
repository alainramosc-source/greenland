-- Agrega columna JSONB ambiente_data a purchase_orders para almacenar el Ambiente Operativo de Comercio Exterior
-- (Cumplimiento Regla 3.1.8 RGCE, Art. 81/81-A RLA, desglose de contenedores del Packing List, despachos y cartas)
ALTER TABLE public.purchase_orders
  ADD COLUMN IF NOT EXISTS ambiente_data jsonb DEFAULT '{}'::jsonb;

-- Permite que un proveedor/fabricante autenticado (role = 'supplier') consulte y actualice sus propias órdenes de compra asignadas a su supplier_id
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'purchase_orders'
      AND policyname = 'Suppliers can view their own purchase orders'
  ) THEN
    CREATE POLICY "Suppliers can view their own purchase orders"
      ON public.purchase_orders
      FOR SELECT
      USING (
        EXISTS (
          SELECT 1 FROM public.suppliers s
          WHERE s.id = purchase_orders.supplier_id
            AND s.user_id = auth.uid()
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'purchase_orders'
      AND policyname = 'Suppliers can update their own purchase orders'
  ) THEN
    CREATE POLICY "Suppliers can update their own purchase orders"
      ON public.purchase_orders
      FOR UPDATE
      USING (
        EXISTS (
          SELECT 1 FROM public.suppliers s
          WHERE s.id = purchase_orders.supplier_id
            AND s.user_id = auth.uid()
        )
      );
  END IF;
END $$;
