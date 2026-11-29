-- Add Foreign Trade / Customs Classification fields to products table
-- origin_type: 'import' (requires tariff_fraction and igi_rate) or 'national' (exempt from customs fields)
-- tariff_fraction: Fracción Arancelaria + NICO (e.g. 9403.70.03.00)
-- igi_rate: % de Impuesto General de Importación (e.g. 25, 15, 0)
-- unit_cbm: Volumen unitario en m³ por pieza (opcional hasta validación de catálogo)

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS origin_type text DEFAULT 'import' CHECK (origin_type IN ('import', 'national')),
  ADD COLUMN IF NOT EXISTS tariff_fraction text,
  ADD COLUMN IF NOT EXISTS igi_rate numeric(6, 2),
  ADD COLUMN IF NOT EXISTS unit_cbm numeric(10, 4);
