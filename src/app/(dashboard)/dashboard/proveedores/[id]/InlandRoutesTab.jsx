'use client';

import { useState, useEffect } from 'react';
import {
  Truck, Plus, Trash2, Save, CheckCircle, Loader2, Sparkles, Calculator, ExternalLink,
} from 'lucide-react';
import Link from 'next/link';
import { createClient } from '@/utils/supabase/client';
import {
  ORIGIN_PORT_OPTIONS,
  INLAND_MODALITY_OPTIONS,
  SUGGESTED_STARTER_ROUTES_SIN_IVA,
  extractInlandRoutesFromNotes,
  embedInlandRoutesInNotes,
  stripVatToSubtotal,
  computeInlandFiscalSummary,
  normalizeInlandRoute,
} from '@/lib/comercio-exterior/inland-freight.mjs';

const fmt = (n) =>
  Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function InlandRoutesTab({ supplier, onUpdated }) {
  const supabase = createClient();
  const [routes, setRoutes] = useState(() => extractInlandRoutesFromNotes(supplier?.notes));
  const [saving, setSaving] = useState(false);
  const [savedBanner, setSavedBanner] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [vatCalcInput, setVatCalcInput] = useState('');

  useEffect(() => {
    setRoutes(extractInlandRoutesFromNotes(supplier?.notes));
    setDirty(false);
  }, [supplier?.id, supplier?.notes]);

  const addRoute = () => {
    setRoutes((prev) => [
      ...prev,
      normalizeInlandRoute(
        {
          id: `route_${Date.now()}_${prev.length}`,
          originPort: 'Manzanillo (160)',
          originShort: 'MZN',
          destination: '',
          mode: 'FULL',
          amountSinIva: 0,
          ivaRate: 0.16,
          retentionRate: 0,
          tariffYear: '2026',
          active: true,
        },
        prev.length
      ),
    ]);
    setDirty(true);
  };

  const loadStarterRoutes = () => {
    const loaded = SUGGESTED_STARTER_ROUTES_SIN_IVA.map((r, idx) =>
      normalizeInlandRoute({ ...r, id: `starter_${Date.now()}_${idx}` }, idx)
    );
    setRoutes(loaded);
    setDirty(true);
  };

  const updateRoute = (idx, patch) => {
    setRoutes((prev) =>
      prev.map((r, i) => {
        if (i !== idx) return r;
        const next = { ...r, ...patch };
        if (patch.originPort) {
          const matched = ORIGIN_PORT_OPTIONS.find((o) => o.label === patch.originPort);
          next.originShort = matched?.shortLabel || String(patch.originPort).slice(0, 3).toUpperCase();
        }
        return next;
      })
    );
    setDirty(true);
  };

  const removeRoute = (idx) => {
    setRoutes((prev) => prev.filter((_, i) => i !== idx));
    setDirty(true);
  };

  const handleStripVatOnRow = (idx) => {
    setRoutes((prev) =>
      prev.map((r, i) =>
        i === idx ? { ...r, amountSinIva: stripVatToSubtotal(r.amountSinIva, 0.16) } : r
      )
    );
    setDirty(true);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const updatedNotes = embedInlandRoutesInNotes(supplier.notes, routes);
      const { data, error } = await supabase
        .from('suppliers')
        .update({ notes: updatedNotes })
        .eq('id', supplier.id)
        .select()
        .single();
      if (error) {
        alert('Error al guardar tarifario: ' + error.message);
      } else if (data) {
        onUpdated?.(data);
        setDirty(false);
        setSavedBanner(true);
        setTimeout(() => setSavedBanner(false), 3500);
      }
    } catch (err) {
      alert('Error al guardar tarifario: ' + (err?.message || err));
    } finally {
      setSaving(false);
    }
  };

  const vatPreviewSubtotal = stripVatToSubtotal(vatCalcInput, 0.16);
  const activeCount = routes.filter((r) => r.active !== false && Number(r.amountSinIva) > 0).length;

  return (
    <div className="space-y-4">
      {/* Header card */}
      <div className="bg-white/80 backdrop-blur-md border border-slate-200 shadow-sm rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-[#6a9a04]/10 text-[#6a9a04]">
              <Truck size={13} /> Tarifario Oficial SIN IVA
            </span>
            <span className="text-xs font-bold text-slate-500">
              {activeCount} ruta(s) activa(s) sincronizadas con Comercio Exterior
            </span>
          </div>
          <h3 className="text-base font-black text-slate-900 m-0">
            Rutas y Tarifas de Flete Terrestre — {supplier.company_name}
          </h3>
          <p className="text-xs text-slate-500 m-0">
            Captura el <strong>precio base SIN IVA</strong> (subtotal). Este importe alimenta directo el selector de Flete Terrestre en el{' '}
            <Link href="/dashboard/comercio-exterior" className="text-[#6a9a04] font-bold hover:underline inline-flex items-center gap-0.5">
              Cotizador Dual de Comercio Exterior <ExternalLink size={11} />
            </Link>{' '}
            bajo el enfoque de Costo Total Aterrizado sin IVA acreditable.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {routes.length === 0 && (
            <button
              type="button"
              onClick={loadStarterRoutes}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 cursor-pointer transition-all"
            >
              <Sparkles size={14} /> Precargar rutas base SIN IVA (MZN / LZC)
            </button>
          )}
          <button
            type="button"
            onClick={addRoute}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white border-none cursor-pointer transition-all"
          >
            <Plus size={14} /> Agregar Ruta
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black text-white border-none cursor-pointer transition-all shadow-sm disabled:opacity-50 ${
              dirty
                ? 'bg-[#6a9a04] hover:bg-[#5a8503] ring-2 ring-[#6a9a04]/30'
                : 'bg-[#6a9a04]/85 hover:bg-[#5a8503]'
            }`}
          >
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
            <span>{saving ? 'Guardando...' : dirty ? 'Guardar Tarifario *' : 'Guardar Tarifario'}</span>
          </button>
        </div>
      </div>

      {savedBanner && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2">
          <CheckCircle size={15} className="text-emerald-600" />
          <span>Tarifario guardado en Supabase. Ya está disponible en el Cotizador de Comercio Exterior.</span>
        </div>
      )}

      {/* Quick VAT Stripper Helper */}
      <div className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 text-slate-700">
          <Calculator size={15} className="text-[#6a9a04] shrink-0" />
          <span>
            <strong>¿Tu cotización trae IVA (16%) incluido?</strong> Conviértela a subtotal SIN IVA aquí o usa el botón{' '}
            <code className="px-1.5 py-0.5 bg-white border border-slate-200 rounded text-[11px] font-bold">÷1.16</code> en cada fila:
          </span>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="number"
            step="0.01"
            value={vatCalcInput}
            onChange={(e) => setVatCalcInput(e.target.value)}
            placeholder="Ej. 106720 (con IVA)"
            className="w-40 px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono text-slate-800 outline-none focus:ring-2 focus:ring-[#6a9a04]/30"
          />
          <span className="text-slate-400 font-bold">→</span>
          <span className="px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-mono font-black">
            SIN IVA: ${fmt(vatPreviewSubtotal)}
          </span>
        </div>
      </div>

      {/* Routes Table */}
      <div className="bg-white/80 backdrop-blur-md border border-slate-200 shadow-sm rounded-2xl overflow-hidden">
        {routes.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <Truck size={32} className="mx-auto text-slate-300" />
            <p className="text-sm font-bold text-slate-600 m-0">
              Aún no hay rutas de flete configuradas para {supplier.company_name}
            </p>
            <p className="text-xs text-slate-400 max-w-md mx-auto m-0">
              Agrega manualmente las rutas vigentes SIN IVA o precarga la plantilla base (Manzanillo / Lázaro Cárdenas → Saltillo, Tlalnepantla, Morelia) para ajustarla a tus tarifas reales.
            </p>
            <div className="flex items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={loadStarterRoutes}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 cursor-pointer"
              >
                <Sparkles size={14} /> Precargar rutas base SIN IVA
              </button>
              <button
                type="button"
                onClick={addRoute}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-[#6a9a04] hover:bg-[#5a8503] text-white border-none cursor-pointer"
              >
                <Plus size={14} /> Crear primera ruta
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold text-slate-500 uppercase tracking-wider">
                  <th className="py-3 px-3">Activa</th>
                  <th className="py-3 px-3">Puerto Origen</th>
                  <th className="py-3 px-3">Destino / Bodega</th>
                  <th className="py-3 px-3">Modalidad</th>
                  <th className="py-3 px-3">Tarifa SIN IVA (MXN)</th>
                  <th className="py-3 px-3">Ret. IVA</th>
                  <th className="py-3 px-3">Referencia Factura (Flujo)</th>
                  <th className="py-3 px-3">Vigencia</th>
                  <th className="py-3 px-3 text-right">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {routes.map((route, idx) => {
                  const fiscal = computeInlandFiscalSummary(
                    route.amountSinIva,
                    route.ivaRate ?? 0.16,
                    route.retentionRate ?? 0
                  );
                  return (
                    <tr
                      key={route.id || idx}
                      className={route.active === false ? 'bg-slate-50/70 opacity-60' : 'hover:bg-slate-50/50'}
                    >
                      <td className="py-2.5 px-3 text-center">
                        <input
                          type="checkbox"
                          checked={route.active !== false}
                          onChange={(e) => updateRoute(idx, { active: e.target.checked })}
                          className="w-4 h-4 accent-[#6a9a04] cursor-pointer"
                        />
                      </td>
                      <td className="py-2.5 px-3">
                        <select
                          value={route.originPort}
                          onChange={(e) => updateRoute(idx, { originPort: e.target.value })}
                          className="px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800"
                        >
                          {ORIGIN_PORT_OPTIONS.map((o) => (
                            <option key={o.code} value={o.label}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2.5 px-3">
                        <input
                          type="text"
                          value={route.destination}
                          onChange={(e) => updateRoute(idx, { destination: e.target.value })}
                          placeholder="Ej. Saltillo, Tlalnepantla, Morelia"
                          className="w-36 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-900"
                        />
                      </td>
                      <td className="py-2.5 px-3">
                        <select
                          value={route.mode}
                          onChange={(e) => updateRoute(idx, { mode: e.target.value })}
                          className="px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-800"
                        >
                          {INLAND_MODALITY_OPTIONS.map((m) => (
                            <option key={m.value} value={m.value}>
                              {m.value}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={route.amountSinIva}
                            onChange={(e) =>
                              updateRoute(idx, {
                                amountSinIva: e.target.value === '' ? 0 : Number(e.target.value),
                              })
                            }
                            className="w-28 px-2 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50/40 font-mono font-black text-xs text-slate-900 text-right"
                          />
                          <button
                            type="button"
                            onClick={() => handleStripVatOnRow(idx)}
                            title="Si capturaste un monto CON IVA (16%), haz clic aquí para quitarle el IVA (÷ 1.16)"
                            className="px-1.5 py-1 rounded-md bg-slate-100 hover:bg-amber-100 text-slate-600 hover:text-amber-900 border border-slate-200 text-[10px] font-bold cursor-pointer"
                          >
                            ÷1.16
                          </button>
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <select
                          value={String(route.retentionRate ?? 0)}
                          onChange={(e) => updateRoute(idx, { retentionRate: Number(e.target.value) })}
                          className="px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px] font-semibold text-slate-700"
                        >
                          <option value="0">0% Servicio logístico (GLO)</option>
                          <option value="0.04">4% Autotransp. federal</option>
                        </select>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                        <div>
                          +IVA: <strong className="text-slate-800">${fmt(fiscal.ivaMxn)}</strong>
                          {fiscal.retentionMxn > 0 && (
                            <span className="text-amber-700 ml-1.5">
                              -Ret: ${fmt(fiscal.retentionMxn)}
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-emerald-700 font-bold">
                          Neto pagar: ${fmt(fiscal.netPayableToCarrierMxn)}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <input
                          type="text"
                          value={route.tariffYear || '2026'}
                          onChange={(e) => updateRoute(idx, { tariffYear: e.target.value })}
                          className="w-16 px-2 py-1.5 rounded-lg border border-slate-300 bg-white font-mono text-xs text-center"
                        />
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => removeRoute(idx)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 bg-transparent border-none cursor-pointer"
                          title="Eliminar ruta"
                        >
                          <Trash2 size={15} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
