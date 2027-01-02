'use client';
import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FlaskConical,
  Layers,
  Lock,
  PackageSearch,
  Scale,
  Unlink,
} from 'lucide-react';
import {
  auditFiscalProductsAgainstCustoms,
  createSyntheticFiscalProductsAuditData,
} from '@/lib/fiscal-products-audit.mjs';

const fmtInt = (val) => Number(val ?? 0).toLocaleString('es-MX', { maximumFractionDigits: 0 });
const fmtUnitMap = (obj = {}) => {
  const entries = Object.entries(obj).filter(([, v]) => Number(v) > 0);
  if (entries.length === 0) return '0';
  return entries.map(([u, v]) => `${fmtInt(v)} ${u}`).join(' · ');
};

export default function AuditoriaProductosFiscalesView({
  products = null,
  customsPools = null,
  productsIncomplete = false,
  customsIncomplete = false,
}) {
  const syntheticSeed = useMemo(() => createSyntheticFiscalProductsAuditData(), []);
  const isSynthetic = !Array.isArray(products) || !Array.isArray(customsPools);
  const [activeBucket, setActiveBucket] = useState('imported_incomplete'); // 'imported_incomplete' | 'unmatched_sku' | 'shared_families' | 'unit_discrepancies' | 'national'
  const [search, setSearch] = useState('');

  const audit = useMemo(
    () =>
      auditFiscalProductsAgainstCustoms({
        products: isSynthetic ? syntheticSeed.products : products,
        customsPools: isSynthetic ? syntheticSeed.customsPools : customsPools,
        productsIncomplete: isSynthetic ? false : productsIncomplete,
        customsIncomplete: isSynthetic ? false : customsIncomplete,
      }),
    [isSynthetic, syntheticSeed, products, customsPools, productsIncomplete, customsIncomplete]
  );

  const q = search.trim().toUpperCase();
  const matchesQuery = (...fields) =>
    !q || fields.some((f) => String(f || '').toUpperCase().includes(q));

  const cards = [
    {
      key: 'imported_incomplete',
      label: 'Importados sin ficha SAT',
      count: audit.counts.importedIncompleteSat,
      sub: `${audit.counts.importedIncompleteWithStock} con saldo documental > 0`,
      tone: 'border-rose-200 bg-rose-50/50 text-rose-900',
    },
    {
      key: 'unmatched_sku',
      label: 'SKUs sin correspondencia',
      count: audit.counts.unmatchedCustomsSkus,
      sub: 'En pedimentos pero ausentes en catálogo',
      tone: 'border-amber-200 bg-amber-50/50 text-amber-950',
    },
    {
      key: 'shared_families',
      label: 'Familias compartidas',
      count: audit.counts.sharedFamilies,
      sub: 'Saldo único compartido sin duplicar',
      tone: 'border-purple-200 bg-purple-50/50 text-purple-950',
    },
    {
      key: 'unit_discrepancies',
      label: 'Discrepancias de unidad',
      count: audit.counts.unitDiscrepancies,
      sub: 'Unidad pedimento vs Unidad SAT',
      tone: 'border-orange-200 bg-orange-50/50 text-orange-950',
    },
    {
      key: 'national',
      label: 'Nacionales sin pedimento',
      count: audit.counts.nationalNoPedimento,
      sub:
        audit.counts.nationalWithCustomsConflict > 0
          ? `${audit.counts.nationalWithCustomsConflict} con conflicto documental`
          : 'Sin requerimiento aduanero',
      tone: 'border-emerald-200 bg-emerald-50/50 text-emerald-950',
    },
  ];

  return (
    <div className="space-y-4">
      {/* Strict Zero-Inference Policy Banner */}
      <div className="p-3.5 rounded-2xl bg-indigo-50 border border-indigo-200 text-indigo-950 text-xs flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2">
          <PackageSearch className="w-4 h-4 text-indigo-700 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-black">Auditoría Masiva de Productos Fiscales vs Pedimentos</span>
              {isSynthetic && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-900 text-white text-[10px] font-black">
                  <FlaskConical className="w-3 h-3" /> Vista sintética (contrato en coordinación)
                </span>
              )}
            </div>
            <p className="text-[11px] text-indigo-900">
              Diagnóstico masivo de solo lectura. <strong>Nunca infiere ni rellena automáticamente</strong> claves SAT, tasas de IVA, unidades ni procedencia sin respaldo documental.
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-indigo-200 text-[10px] font-extrabold">
          <Lock className="w-3 h-3" /> Sin inferencia automática
        </span>
      </div>

      {audit.incomplete && (
        <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold">
          Auditoría incompleta (no definitiva): falló la lectura completa de páginas del catálogo de productos o del corte documental.
        </div>
      )}

      {/* 5 Audit Category Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
        {cards.map((c) => {
          const active = activeBucket === c.key;
          return (
            <button
              key={c.key}
              type="button"
              aria-pressed={active}
              onClick={() => setActiveBucket(c.key)}
              className={`text-left p-3 rounded-xl border transition-all cursor-pointer space-y-1 ${
                active ? 'bg-slate-900 text-white border-slate-900 shadow-sm' : c.tone
              }`}
            >
              <p className={`text-[10px] font-extrabold uppercase tracking-wider ${active ? 'text-slate-300' : 'opacity-80'}`}>
                {c.label}
              </p>
              <p className="text-xl font-black font-mono">{fmtInt(c.count)}</p>
              <p className={`text-[10px] ${active ? 'text-slate-300' : 'opacity-80'}`}>{c.sub}</p>
            </button>
          );
        })}
      </div>

      {/* Search */}
      <div className="flex items-center justify-between gap-2">
        <input
          type="search"
          aria-label="Buscar en auditoría fiscal de productos"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por SKU, nombre, familia o pedimento..."
          className="w-full max-w-md px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-mono"
        />
      </div>

      {/* Active Audit Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
        {activeBucket === 'imported_incomplete' && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold uppercase text-slate-500">
                  <th className="p-2.5">SKU / Producto</th>
                  <th className="p-2.5">Saldo Documental</th>
                  <th className="p-2.5">Campos SAT Faltantes</th>
                  <th className="p-2.5">Diagnóstico</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {audit.importedIncompleteSat
                  .filter((r) => matchesQuery(r.sku, r.name, r.reason))
                  .map((r) => (
                    <tr key={r.sku}>
                      <td className="p-2.5">
                        <p className="font-mono font-black text-slate-900">{r.sku}</p>
                        <p className="text-[11px] text-slate-600">{r.name || '—'}</p>
                      </td>
                      <td className="p-2.5 font-mono font-bold text-slate-800">
                        {fmtUnitMap(r.availableByUnit)}
                      </td>
                      <td className="p-2.5">
                        <div className="flex flex-wrap gap-1">
                          {r.missingFields.map((f) => (
                            <span
                              key={f}
                              className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-bold"
                            >
                              {f}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="p-2.5 text-[11px] text-rose-900 font-semibold">{r.reason}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}

        {activeBucket === 'unmatched_sku' && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold uppercase text-slate-500">
                  <th className="p-2.5">SKU en Pedimentos</th>
                  <th className="p-2.5">Partidas</th>
                  <th className="p-2.5">Saldo Disponible</th>
                  <th className="p-2.5">Pedimentos Muestra</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {audit.unmatchedCustomsSkus
                  .filter((r) => matchesQuery(r.sku, r.samplePedimentos.join(' ')))
                  .map((r) => (
                    <tr key={r.sku}>
                      <td className="p-2.5 font-mono font-black text-amber-950 flex items-center gap-1.5">
                        <Unlink className="w-3.5 h-3.5 text-amber-600" /> {r.sku}
                      </td>
                      <td className="p-2.5 font-mono">{r.poolsCount}</td>
                      <td className="p-2.5 font-mono font-bold">{fmtUnitMap(r.availableByUnit)}</td>
                      <td className="p-2.5 font-mono text-[10px] text-slate-600">
                        {r.samplePedimentos.join(' · ')}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}

        {activeBucket === 'shared_families' && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold uppercase text-slate-500">
                  <th className="p-2.5">Pedimento / Familia</th>
                  <th className="p-2.5">Saldo Único Compartido</th>
                  <th className="p-2.5">Variantes y Estatus Fiscal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {audit.sharedFamilies
                  .filter((f) =>
                    matchesQuery(f.code, f.pedimentoFormatted, f.variants.map((v) => v.sku).join(' '))
                  )
                  .map((f) => (
                    <tr key={f.id}>
                      <td className="p-2.5">
                        <p className="font-mono font-black text-slate-900 whitespace-pre">{f.pedimentoFormatted}</p>
                        <p className="text-[11px] font-mono text-purple-900 font-bold flex items-center gap-1">
                          <Layers className="w-3 h-3" /> {f.code} ({f.variantCount} variantes)
                        </p>
                      </td>
                      <td className="p-2.5 font-mono font-black text-slate-900">
                        {fmtInt(f.sharedAvailable)} {f.unit}
                        <span className="block text-[10px] font-sans font-normal text-slate-500">
                          Inicial: {fmtInt(f.sharedInitial)} {f.unit} (sin multiplicar)
                        </span>
                      </td>
                      <td className="p-2.5">
                        <div className="flex flex-wrap gap-1">
                          {f.variants.map((v) => (
                            <span
                              key={v.sku}
                              className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border ${
                                v.status === 'ready'
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : v.status === 'incomplete'
                                  ? 'bg-rose-50 text-rose-800 border-rose-200'
                                  : 'bg-amber-50 text-amber-900 border-amber-200'
                              }`}
                            >
                              {v.sku} ·{' '}
                              {v.status === 'ready'
                                ? 'OK'
                                : v.status === 'incomplete'
                                ? 'SAT incompleto'
                                : 'Sin alta catálogo'}
                            </span>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}

        {activeBucket === 'unit_discrepancies' && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold uppercase text-slate-500">
                  <th className="p-2.5">SKU / Producto</th>
                  <th className="p-2.5">Unidad Pedimento</th>
                  <th className="p-2.5">Unidad SAT Ficha</th>
                  <th className="p-2.5">Observación</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {audit.unitDiscrepancies
                  .filter((d) => matchesQuery(d.sku, d.name, d.documentaryUnit, d.productUnitKey))
                  .map((d) => (
                    <tr key={d.id}>
                      <td className="p-2.5">
                        <p className="font-mono font-black text-slate-900">{d.sku}</p>
                        <p className="text-[11px] text-slate-600">{d.name || '—'}</p>
                      </td>
                      <td className="p-2.5 font-mono font-black text-orange-900">{d.documentaryUnit}</td>
                      <td className="p-2.5 font-mono font-black text-rose-800">{d.productUnitKey}</td>
                      <td className="p-2.5 text-[11px] text-slate-700 flex items-center gap-1">
                        <Scale className="w-3.5 h-3.5 text-orange-600 shrink-0" /> {d.message}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}

        {activeBucket === 'national' && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold uppercase text-slate-500">
                  <th className="p-2.5">SKU / Producto</th>
                  <th className="p-2.5">Clave / Unidad SAT</th>
                  <th className="p-2.5">Requerimiento Aduanero</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {audit.nationalNoPedimento
                  .filter((n) => matchesQuery(n.sku, n.name, n.note))
                  .map((n) => (
                    <tr key={n.sku}>
                      <td className="p-2.5">
                        <p className="font-mono font-black text-slate-900">{n.sku}</p>
                        <p className="text-[11px] text-slate-600">{n.name || '—'}</p>
                      </td>
                      <td className="p-2.5 font-mono">
                        {n.product_key || 'Sin clave'} / {n.unit_key || 'Sin unidad'}
                      </td>
                      <td className="p-2.5">
                        {n.conflictWithCustoms ? (
                          <span className="inline-flex items-center gap-1 text-rose-800 font-bold">
                            <AlertTriangle className="w-3.5 h-3.5" /> {n.note}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-emerald-800 font-bold">
                            <CheckCircle2 className="w-3.5 h-3.5" /> {n.note}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
