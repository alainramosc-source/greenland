import { redirect } from 'next/navigation';
import { createClient as createSupabaseAdmin } from '@supabase/supabase-js';
import { createClient } from '@/utils/supabase/server';
import ImportCostingForm from './ImportCostingForm';
import { extractProductCustoms } from '@/lib/comercio-exterior/product-customs.mjs';

export const dynamic = 'force-dynamic';

export default async function ForeignTradePage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: profile } = await supabase.from('profiles')
    .select('role, sub_role, is_active').eq('id', user.id).single();
  if (!profile?.is_active || profile.role !== 'admin'
    || !['super_admin', 'accountant'].includes(profile.sub_role)) redirect('/dashboard');

  const rawProducts = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase.from('products')
      .select('*').eq('is_active', true).order('sku').order('id')
      .range(offset, offset + pageSize - 1);
    if (error || !data) {
      return <p role="alert" className="p-6">No se pudo cargar el catálogo. Recarga la página para reintentar.</p>;
    }
    rawProducts.push(...data);
    if (data.length < pageSize) break;
  }

  const [
    { data: skuMappings },
    { data: rawManufacturers },
    { data: rawServiceSuppliers },
    { data: fiscalProfile },
    { data: rawPurchaseOrders },
    { data: rawReceptions },
  ] = await Promise.all([
    supabase
      .from('supplier_sku_mapping')
      .select('product_id, supplier_id, supplier_sku, unit_price_usd'),
    supabase
      .from('suppliers')
      .select('*')
      .eq('type', 'manufacturer')
      .eq('is_active', true)
      .order('short_name'),
    supabase
      .from('suppliers')
      .select('id, company_name, short_name, name, service_types, notes, is_active')
      .or('type.eq.service,type.is.null')
      .eq('is_active', true)
      .order('company_name'),
    supabase
      .from('distributor_profiles')
      .select('legal_name, full_name, rfc, fiscal_address')
      .eq('user_id', user.id)
      .maybeSingle(),
    supabase
      .from('purchase_orders')
      .select('*, items:purchase_order_items(id, product_id, quantity, unit_price_usd, products(name, sku))')
      .order('created_at', { ascending: false }),
    supabase
      .from('container_receptions')
      .select('id, purchase_order_id, operation_number, customs_broker_ref, bl_number, notes, status, docs:reception_documents(*)')
      .order('created_at', { ascending: false }),
  ]);

  const mappingByProduct = new Map(
    (skuMappings || []).map((m) => [m.product_id, m])
  );

  const products = rawProducts.map((p) => {
    const customs = extractProductCustoms(p);
    const mapping = mappingByProduct.get(p.id);
    return {
      ...p,
      origin_type: customs.origin_type,
      tariff_fraction: customs.tariff_fraction,
      igi_rate: customs.igi_rate,
      unit_cbm: customs.unit_cbm,
      supplier_id: mapping?.supplier_id || null,
      supplier_sku: mapping?.supplier_sku || '',
      fob_price_usd: mapping?.unit_price_usd != null ? String(mapping.unit_price_usd) : '',
    };
  });

  const manufacturers = (rawManufacturers || []).map((m) => ({
    id: m.id,
    shortName: m.short_name || m.company_name || m.name || '',
    name: m.company_name || m.name || m.short_name || '',
    taxId: m.tax_id || m.rfc || '',
    zipCode: m.postal_code || m.zip_code || '',
    address: m.address || '',
    defaultIncoterm: m.default_incoterm || 'FOB',
    notes: m.notes || '',
  }));

  const formatFiscalAddress = (fa) => {
    if (!fa || typeof fa !== 'object') return '';
    return [
      fa.street,
      fa.exterior_num ? `No. Ext. ${fa.exterior_num}` : '',
      fa.interior_num ? `No. Int. ${fa.interior_num}` : '',
      fa.colonia ? `COL. ${fa.colonia}` : '',
      fa.city,
      fa.zip_code ? `C.P. ${fa.zip_code}` : '',
      fa.state,
    ]
      .filter(Boolean)
      .join(', ');
  };

  const baseFiscalProfile = fiscalProfile?.rfc
    ? {
        name: fiscalProfile.legal_name || fiscalProfile.full_name || '',
        rfc: fiscalProfile.rfc || '',
        address: formatFiscalAddress(fiscalProfile.fiscal_address),
      }
    : {
        name: 'GREENLAND PRODUCTS S.A. DE C.V.',
        rfc: 'GPR230911971',
        address:
          'BLVD. VITO ALESSIO ROBLES 3550 INT 9, COL. NAZARIO S ORTIZ GARZA, SALTILLO, C.P. 25100, COAHUILA',
      };

  // Load persisted cloud Importer Profile & Shared Costing Exercises (visible to all Foreign Trade admins)
  let cloudImporterProfile = null;
  let cloudSavedScenarios = [];
  try {
    const storageClient =
      process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
        ? createSupabaseAdmin(
            process.env.NEXT_PUBLIC_SUPABASE_URL,
            process.env.SUPABASE_SERVICE_ROLE_KEY
          )
        : supabase;
    const [{ data: profileBlob }, { data: scenariosBlob }] = await Promise.all([
      storageClient.storage
        .from('reception-docs')
        .download('system/importer-fiscal-profile-v1.json'),
      storageClient.storage
        .from('reception-docs')
        .download('system/costing-scenarios-v1.json'),
    ]);
    if (profileBlob) {
      const parsedCloud = JSON.parse(await profileBlob.text());
      if (parsedCloud && typeof parsedCloud === 'object') {
        cloudImporterProfile = parsedCloud;
      }
    }
    if (scenariosBlob) {
      const parsedSc = JSON.parse(await scenariosBlob.text());
      if (Array.isArray(parsedSc)) {
        cloudSavedScenarios = parsedSc;
      } else if (Array.isArray(parsedSc?.scenarios)) {
        cloudSavedScenarios = parsedSc.scenarios;
      }
    }
  } catch {
    // Fallback cleanly to baseFiscalProfile / localStorage if not yet stored in cloud
  }

  const importerFiscalProfile = cloudImporterProfile
    ? { ...baseFiscalProfile, ...cloudImporterProfile, _fromCloud: true }
    : baseFiscalProfile;

  return (
    <ImportCostingForm
      products={products}
      manufacturers={manufacturers}
      serviceSuppliers={rawServiceSuppliers || []}
      importerFiscalProfile={importerFiscalProfile}
      purchaseOrders={rawPurchaseOrders || []}
      receptions={rawReceptions || []}
      initialSavedScenarios={cloudSavedScenarios}
    />
  );
}
