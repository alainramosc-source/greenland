'use client';
import { DollarSign, Truck, ShieldCheck, Plus, Trash2, Layers } from 'lucide-react';
import { stripVatToSubtotal } from '@/lib/comercio-exterior/inland-freight.mjs';
import { countContainersFromLabel } from '@/lib/comercio-exterior/freight-analytics.mjs';
import { computeFreightLegPayable } from '@/lib/comercio-exterior/freight-legs.mjs';

const fmt = (n) =>
  Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function LandedCostsCard({
  form,
  setForm,
  totalAdditionalCosts,
  inlandTariffGroups = [],
  freightServiceOrderAmount = 0,
  freightLegs = [],
  isMultiFreight = false,
  enableMultiFreightLegs,
  disableMultiFreightLegs,
  addFreightLeg,
  updateFreightLeg,
  removeFreightLeg,
  isCompleted,
  isAuthorized,
}) {
  const isDisabled = isCompleted && !isAuthorized;
  const multiLegActive = !form.freight_external && isMultiFreight && freightLegs.length >= 2;

  const fields = [
    {
      key: 'freight_maritime',
      label: 'Flete Marítimo Puro (USD)',
      isUsd: true,
      canStripVat: false,
      hint: 'Tarifa limpia de flete oceánico (Ocean Freight) a TC Flete — historial puro sin recargos',
    },
    {
      key: 'shipping_line_charges',
      label: 'Cargos de Naviera / Forwarder (USD)',
      isUsd: true,
      canStripVat: false,
      hint: 'THC, BL fee, AMS, ENS, BAF, DTHC y recargos de origen/destino en USD (a TC Flete)',
    },
    {
      key: 'cargo_insurance',
      label: 'Seguro de Mercancía (USD)',
      isUsd: true,
      canStripVat: false,
      hint: 'Prima de seguro internacional de carga en USD (a TC Flete · Incrementable Art. 65 LA)',
    },
    {
      key: 'freight_national',
      label: 'Flete Nacional (MXN)',
      isSinIva: true,
      canStripVat: !multiLegActive,
      isAutoSum: multiLegActive,
      hint: form.freight_external
        ? `Transportista externo${form.freight_external_carrier ? ` (${form.freight_external_carrier})` : ''}: no se crea orden de flete`
        : multiLegActive
          ? `Suma automática SIN IVA de los ${freightLegs.length} viajes GLO configurados abajo`
          : 'Subtotal SIN IVA para inventario (la orden de GLO se ajusta abajo)',
    },
    {
      key: 'import_taxes',
      label: 'Impuestos Importación (MXN)',
      isSinIva: true,
      canStripVat: false,
      hint: 'Solo IGI + DTA + PRV (NO incluir IVA de importación ni IVA PRV)',
    },
    {
      key: 'port_handling',
      label: 'Maniobras en Puerto (MXN)',
      isSinIva: true,
      canStripVat: true,
      hint: 'Subtotal SIN IVA de CFDIs de terminal (SSA / Contecon / TIMSA)',
    },
    {
      key: 'customs_broker',
      label: 'Despacho Aduanal (MXN)',
      isSinIva: true,
      canStripVat: true,
      hint: 'Subtotal SIN IVA de honorarios y servicios complementarios AA',
    },
    {
      key: 'other_costs',
      label: 'Otros Costos (MXN)',
      isSinIva: true,
      canStripVat: true,
      hint: 'Subtotal SIN IVA (limpieza, previos, almacenajes, etc.)',
    },
  ];

  const handleStripVat = (key) => {
    const cur = Number(form[key]) || 0;
    if (cur <= 0) return;
    const sub = stripVatToSubtotal(cur, 0.16);
    setForm((f) => ({ ...f, [key]: String(sub) }));
  };

  const handleSelectCarrierRoute = (routeCompoundId) => {
    if (!routeCompoundId) return;
    for (const grp of inlandTariffGroups) {
      const found = grp.routes.find((r) => r.id === routeCompoundId);
      if (found) {
        setForm((f) => ({
          ...f,
          freight_national: String(found.amountSinIva),
          freight_order_tax_mode: found.retentionRate > 0 ? 'net_with_ret' : 'with_iva',
        }));
        return;
      }
    }
  };

  const handleSelectCarrierRouteForLeg = (legId, routeCompoundId) => {
    if (!routeCompoundId || !updateFreightLeg) return;
    for (const grp of inlandTariffGroups) {
      const found = grp.routes.find((r) => r.id === routeCompoundId);
      if (found) {
        updateFreightLeg(legId, {
          amountSinIva: String(found.amountSinIva),
          taxMode: found.retentionRate > 0 ? 'net_with_ret' : 'with_iva',
        });
        return;
      }
    }
  };

  const handleStripVatForLeg = (leg) => {
    if (!updateFreightLeg) return;
    const cur = Number(leg.amountSinIva) || 0;
    if (cur <= 0) return;
    updateFreightLeg(leg.id, { amountSinIva: String(stripVatToSubtotal(cur, 0.16)) });
  };

  const freightSinIvaNum = Number(form.freight_national) || 0;
  const totalMaritimeUsd =
    (Number(form.freight_maritime) || 0) +
    (Number(form.shipping_line_charges) || 0) +
    (Number(form.cargo_insurance) || 0);
  const tcFreightNum = Number(form.exchange_rate_freight) || 1;
  const containerInfo = countContainersFromLabel(form.container_label);
  const detectedContainerCount = containerInfo.count;

  return (
    <div className="bg-white/70 backdrop-blur-xl border border-white/60 shadow-xl rounded-3xl p-6 sm:p-7 mb-6">
      <div className="flex items-center justify-between pb-4 mb-5 border-b border-slate-200 flex-wrap gap-2">
        <div>
          <h3 className="text-lg font-black text-slate-900 m-0 flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#6a9a04]/10 text-[#6a9a04] flex items-center justify-center shrink-0">
              <DollarSign size={18} />
            </div>
            <span>Costos de Importación y Logística (Landed · NIF C-4)</span>
          </h3>
          <p className="text-xs text-slate-500 mt-1 mb-0">
            Captura todos los importes <strong>SIN IVA acreditable</strong> para valuar tu inventario (`avg_cost`) conforme a NIF C-4. Si tienes el total de un CFDI con IVA, usa el botón{' '}
            <code className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px] font-bold">÷1.16</code>.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs text-emerald-800 font-bold bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-full">
          <ShieldCheck size={14} className="text-emerald-600" />
          Estándar NIF C-4 · 100% SIN IVA
        </span>
      </div>

      {/* Quick GLO / Carrier Route Selector (when routes are configured in /dashboard/proveedores and single-leg) */}
      {inlandTariffGroups.length > 0 && !isDisabled && !form.freight_external && !multiLegActive && (
        <div className="mb-4 p-3 rounded-2xl bg-emerald-50/60 border border-emerald-200/80 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-bold text-emerald-900 flex items-center gap-1.5">
            <Truck size={14} className="text-[#6a9a04]" />
            Cargar tarifa SIN IVA desde Proveedores (GLO):
          </span>
          <select
            aria-label="Seleccionar tarifa de flete nacional SIN IVA"
            defaultValue=""
            onChange={(e) => {
              handleSelectCarrierRoute(e.target.value);
              e.target.value = '';
            }}
            className="px-3 py-1.5 rounded-xl border border-emerald-300 bg-white text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-[#6a9a04]/30 max-w-full"
          >
            <option value="">— Elegir ruta vigente SIN IVA —</option>
            {inlandTariffGroups.map((group) => (
              <optgroup key={group.supplierId} label={group.carrier}>
                {group.routes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.carrier} · {r.originShort} → {r.destination} ({r.mode}) — ${r.amountSinIva.toLocaleString('es-MX')} SIN IVA
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
        {fields.map(({ key, label, isUsd, isSinIva, canStripVat, isAutoSum, hint }) => {
          const valNum = Number(form[key]) || 0;
          const fieldDisabled = isDisabled || !!isAutoSum;
          return (
            <div key={key}>
              <div className="flex items-center justify-between mb-1 gap-1">
                <label className="text-sm font-semibold text-slate-700">{label}</label>
                {isUsd && (
                  <span className="text-[10px] font-bold text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded">
                    USD
                  </span>
                )}
                {isAutoSum ? (
                  <span className="text-[10px] font-black text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded uppercase">
                    {freightLegs.length} VIAJES
                  </span>
                ) : (
                  isSinIva && (
                    <span className="text-[10px] font-black text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded uppercase">
                      SIN IVA
                    </span>
                  )
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <div className="relative flex-1">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm font-bold">$</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form[key] || ''}
                    onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                    onFocus={(e) => e.target.select()}
                    disabled={fieldDisabled}
                    readOnly={!!isAutoSum}
                    placeholder="0.00"
                    className={`w-full pl-7 pr-3 py-3 border rounded-xl text-sm text-slate-800 outline-none focus:ring-2 focus:ring-[#6a9a04]/20 shadow-sm text-right font-bold disabled:opacity-60 ${
                      isAutoSum ? 'bg-indigo-50/60 border-indigo-200 text-indigo-900' : 'bg-white border-slate-200'
                    }`}
                  />
                </div>
                {canStripVat && !isDisabled && valNum > 0 && (
                  <button
                    type="button"
                    onClick={() => handleStripVat(key)}
                    title="Si capturaste el total del CFDI CON 16% IVA, haz clic aquí para quitarle el IVA (÷ 1.16) y dejar el subtotal SIN IVA"
                    className="px-2 py-2.5 rounded-xl bg-slate-100 hover:bg-amber-100 text-slate-700 hover:text-amber-900 border border-slate-200 text-[11px] font-extrabold cursor-pointer transition-colors shrink-0"
                  >
                    ÷1.16
                  </button>
                )}
              </div>
              {hint && <p className="text-[10px] text-slate-400 mt-1 m-0">{hint}</p>}
              {key === 'freight_maritime' && valNum > 0 && detectedContainerCount > 0 && (
                <p className="text-[10px] text-blue-700 font-mono font-bold mt-0.5 m-0">
                  {detectedContainerCount}{' '}
                  {detectedContainerCount === 1 ? 'contenedor detectado' : 'contenedores detectados'} · $
                  {fmt(valNum / detectedContainerCount)} USD / ctr
                </p>
              )}
              {canStripVat && valNum > 0 && (
                <p className="text-[10px] text-slate-500 font-mono mt-0.5 m-0">
                  Ref. c/16% IVA: ${fmt(valNum * 1.16)}
                </p>
              )}
            </div>
          );
        })}
      </div>

      {/* Subtotal USD breakdown bar (Ocean Freight + Carrier Charges + Cargo Insurance) */}
      {totalMaritimeUsd > 0 && (
        <div className="mt-4 px-4 py-2.5 rounded-2xl bg-blue-50/70 border border-blue-200/80 flex flex-wrap items-center justify-between gap-2 text-xs text-blue-900">
          <span className="font-semibold">
            Total Marítimo + Cargos + Seguro (USD):{' '}
            <strong className="font-mono font-black">${fmt(totalMaritimeUsd)} USD</strong>
            <span className="text-blue-700/80 ml-2 text-[11px]">
              (Flete ${fmt(form.freight_maritime)} + Naviera ${fmt(form.shipping_line_charges)} + Seguro ${fmt(form.cargo_insurance)})
            </span>
            {detectedContainerCount > 1 && (
              <span className="ml-2 px-2 py-0.5 rounded-md bg-white/80 border border-blue-200 font-mono font-bold text-[11px] text-blue-800">
                ${fmt(totalMaritimeUsd / detectedContainerCount)} USD/ctr ({detectedContainerCount} ctrs)
              </span>
            )}
          </span>
          <span className="font-mono font-black text-blue-800">
            ≈ ${fmt(totalMaritimeUsd * tcFreightNum)} MXN <span className="font-normal text-[11px]">(TC {tcFreightNum})</span>
          </span>
        </div>
      )}

      {/* GLO Service Order Payable Amount vs SIN IVA Inventory Cost (Single or Multi-Leg) */}
      {!form.freight_external && multiLegActive ? (
        <div className="mt-4 p-4 rounded-2xl bg-indigo-50/50 border border-indigo-200 space-y-3 text-xs">
          <div className="flex flex-wrap items-start justify-between gap-2 pb-2 border-b border-indigo-200/70">
            <div className="space-y-0.5">
              <div className="font-black text-indigo-950 flex items-center gap-1.5 text-sm">
                <Layers size={15} className="text-indigo-600" />
                <span>Órdenes de Servicio GLO por Viaje ({freightLegs.length} viajes independientes)</span>
              </div>
              <p className="text-[11px] text-slate-600 m-0">
                Tu inventario (<code>avg_cost</code>) toma la suma SIN IVA (<strong>${fmt(freightSinIvaNum)}</strong>). Al confirmar se generará <strong>1 orden independiente por cada viaje</strong> para que GLO cargue su CFDI y Carta Porte por separado.
              </p>
            </div>
            {!isDisabled && disableMultiFreightLegs && (
              <button
                type="button"
                onClick={disableMultiFreightLegs}
                className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-[11px] font-bold cursor-pointer transition-colors shrink-0"
              >
                Volver a 1 solo flete
              </button>
            )}
          </div>

          <div className="space-y-2.5">
            {freightLegs.map((leg, idx) => {
              const legSinIva = Number(leg.amountSinIva) || 0;
              const legPayable = computeFreightLegPayable(leg.amountSinIva, leg.taxMode);
              return (
                <div
                  key={leg.id}
                  className="p-3 rounded-xl bg-white border border-indigo-200/80 shadow-xs space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-800 font-black text-[11px]">
                        Viaje {idx + 1}
                      </span>
                      {leg.serviceOrderId && (
                        <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                          Orden GLO vinculada
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 font-mono font-black text-emerald-900 text-[11px]">
                        Orden GLO Viaje {idx + 1}: ${fmt(legPayable)}
                      </span>
                      {!isDisabled && removeFreightLeg && (
                        <button
                          type="button"
                          onClick={() => removeFreightLeg(leg.id)}
                          aria-label={`Eliminar viaje ${idx + 1}`}
                          title="Eliminar este viaje"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer bg-transparent border-none"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                        Etiqueta / Modalidad
                      </label>
                      <input
                        type="text"
                        aria-label={`Etiqueta viaje ${idx + 1}`}
                        value={leg.label || ''}
                        onChange={(e) => updateFreightLeg?.(leg.id, { label: e.target.value })}
                        disabled={isDisabled}
                        placeholder="Ej: Full (-00) o Sencillo (-01)"
                        className="w-full px-3 py-2 bg-slate-50/70 border border-slate-200 rounded-lg text-xs font-bold text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-indigo-300/40 disabled:opacity-60"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                        Contenedor(es) del viaje
                      </label>
                      <input
                        type="text"
                        aria-label={`Contenedores viaje ${idx + 1}`}
                        value={leg.containers || ''}
                        onChange={(e) => updateFreightLeg?.(leg.id, { containers: e.target.value })}
                        disabled={isDisabled}
                        placeholder="Ej: PCIU9184336 / BSIU8139387"
                        className="w-full px-3 py-2 bg-slate-50/70 border border-slate-200 rounded-lg text-xs font-mono font-semibold text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-indigo-300/40 disabled:opacity-60"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                        Ref. Aduanal (opcional)
                      </label>
                      <input
                        type="text"
                        aria-label={`Ref aduanal viaje ${idx + 1}`}
                        value={leg.customsRef || ''}
                        onChange={(e) => updateFreightLeg?.(leg.id, { customsRef: e.target.value })}
                        disabled={isDisabled}
                        placeholder="Ej: LZ26-1675-00"
                        className="w-full px-3 py-2 bg-slate-50/70 border border-slate-200 rounded-lg text-xs font-mono font-semibold text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-indigo-300/40 disabled:opacity-60"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                    <div className={inlandTariffGroups.length > 0 && !isDisabled ? 'sm:col-span-4' : 'sm:col-span-6'}>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                        Subtotal SIN IVA (MXN) *
                      </label>
                      <div className="flex items-center gap-1.5">
                        <div className="relative flex-1">
                          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs font-bold">$</span>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            aria-label={`Monto SIN IVA viaje ${idx + 1}`}
                            value={leg.amountSinIva ?? ''}
                            onChange={(e) => updateFreightLeg?.(leg.id, { amountSinIva: e.target.value })}
                            onFocus={(e) => e.target.select()}
                            disabled={isDisabled}
                            placeholder="0.00"
                            className="w-full pl-6 pr-2.5 py-2 bg-white border border-slate-300 rounded-lg text-xs text-right font-mono font-black text-slate-900 outline-none focus:ring-2 focus:ring-[#6a9a04]/30 disabled:opacity-60"
                          />
                        </div>
                        {!isDisabled && legSinIva > 0 && (
                          <button
                            type="button"
                            onClick={() => handleStripVatForLeg(leg)}
                            title="Quitar 16% IVA (÷ 1.16) para dejar subtotal SIN IVA"
                            className="px-2 py-2 rounded-lg bg-slate-100 hover:bg-amber-100 text-slate-700 hover:text-amber-900 border border-slate-200 text-[11px] font-extrabold cursor-pointer transition-colors shrink-0"
                          >
                            ÷1.16
                          </button>
                        )}
                      </div>
                    </div>

                    <div className={inlandTariffGroups.length > 0 && !isDisabled ? 'sm:col-span-4' : 'sm:col-span-6'}>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                        Total orden GLO
                      </label>
                      <select
                        aria-label={`Modo fiscal viaje ${idx + 1}`}
                        value={leg.taxMode || 'with_iva'}
                        onChange={(e) => updateFreightLeg?.(leg.id, { taxMode: e.target.value })}
                        disabled={isDisabled}
                        className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-[#6a9a04]/30 disabled:opacity-60"
                      >
                        <option value="with_iva">+16% IVA (Servicio Logístico GLO)</option>
                        <option value="net_with_ret">Autotransporte (+16% − 4% Ret.)</option>
                        <option value="sin_iva">Mismo monto SIN IVA</option>
                      </select>
                    </div>

                    {inlandTariffGroups.length > 0 && !isDisabled && (
                      <div className="sm:col-span-4">
                        <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                          Tarifa rápida GLO
                        </label>
                        <select
                          aria-label={`Tarifa GLO viaje ${idx + 1}`}
                          defaultValue=""
                          onChange={(e) => {
                            handleSelectCarrierRouteForLeg(leg.id, e.target.value);
                            e.target.value = '';
                          }}
                          className="w-full px-2.5 py-2 rounded-lg border border-emerald-300 bg-emerald-50/40 text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-[#6a9a04]/30"
                        >
                          <option value="">— Elegir ruta SIN IVA —</option>
                          {inlandTariffGroups.map((group) => (
                            <optgroup key={group.supplierId} label={group.carrier}>
                              {group.routes.map((r) => (
                                <option key={r.id} value={r.id}>
                                  {r.originShort} → {r.destination} ({r.mode}) · ${r.amountSinIva.toLocaleString('es-MX')}
                                </option>
                              ))}
                            </optgroup>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-indigo-200/70">
            {!isDisabled && addFreightLeg ? (
              <button
                type="button"
                onClick={addFreightLeg}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-indigo-100/60 text-indigo-800 border border-indigo-300 text-xs font-bold cursor-pointer transition-colors"
              >
                <Plus size={14} />
                Agregar otro viaje
              </button>
            ) : (
              <span />
            )}
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-1.5 rounded-xl bg-white border border-indigo-200 font-mono font-bold text-indigo-950 text-[11px]">
                Suma Inventario SIN IVA: ${fmt(freightSinIvaNum)}
              </span>
              <span className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-mono font-black text-xs shadow-xs">
                Total Órdenes GLO ({freightLegs.length}): ${fmt(freightServiceOrderAmount)}
              </span>
            </div>
          </div>
        </div>
      ) : (
        !form.freight_external && (freightSinIvaNum > 0 || (!isDisabled && !!enableMultiFreightLegs)) && (
          <div className="mt-4 p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="space-y-0.5">
              <div className="font-bold text-slate-800 flex items-center gap-1.5">
                <Truck size={14} className="text-[#6a9a04]" />
                <span>Orden de Servicio para Transportista (GLO en Proveedores)</span>
              </div>
              {freightSinIvaNum > 0 ? (
                <p className="text-[11px] text-slate-500 m-0">
                  Tu inventario (<code>avg_cost</code>) toma limpio <strong>${fmt(freightSinIvaNum)} SIN IVA</strong>. Elige con qué total se genera la orden de flete para que cuadre con la factura de GLO:
                </p>
              ) : (
                <p className="text-[11px] text-slate-500 m-0">
                  ¿Esta operación llegó en 2 o más viajes con facturas separadas de GLO (ej. Full -00 + Sencillo -01)? Divídela aquí para generar 1 orden por viaje sin duplicar la recepción.
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {freightSinIvaNum > 0 && (
                <>
                  <select
                    aria-label="Cálculo de orden de servicio de flete"
                    value={form.freight_order_tax_mode || 'with_iva'}
                    onChange={(e) => setForm((f) => ({ ...f, freight_order_tax_mode: e.target.value }))}
                    disabled={isDisabled}
                    className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-[#6a9a04]/30 disabled:opacity-60"
                  >
                    <option value="with_iva">Total factura (+16% IVA — Servicio Logístico GLO)</option>
                    <option value="net_with_ret">Autotransporte c/Ret. (+16% IVA − 4% Ret.)</option>
                    <option value="sin_iva">Mismo monto SIN IVA</option>
                  </select>
                  <div className="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 font-mono font-black text-emerald-900 text-xs">
                    Orden GLO: ${fmt(freightServiceOrderAmount)}
                  </div>
                </>
              )}
              {!isDisabled && enableMultiFreightLegs && (
                <button
                  type="button"
                  onClick={enableMultiFreightLegs}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-xs font-bold cursor-pointer transition-colors"
                >
                  <Layers size={13} />
                  Dividir en varios viajes (Full + Sencillo)
                </button>
              )}
            </div>
          </div>
        )
      )}

      {/* Flete con transportista externo / no frecuente */}
      <div className={`mt-4 p-4 rounded-2xl border transition-colors ${form.freight_external ? 'bg-amber-50/70 border-amber-200' : 'bg-slate-50/70 border-slate-200'}`}>
        <label className="flex items-start gap-3 cursor-pointer select-none">
          <input
            id="freight-external-toggle"
            type="checkbox"
            checked={!!form.freight_external}
            onChange={(e) => setForm((f) => ({ ...f, freight_external: e.target.checked }))}
            disabled={isDisabled}
            className="mt-0.5 w-4 h-4 accent-[#6a9a04] cursor-pointer"
          />
          <span>
            <span className="flex items-center gap-1.5 text-sm font-bold text-slate-800">
              <Truck size={15} className={form.freight_external ? 'text-amber-600' : 'text-slate-400'} />
              Flete nacional con transportista externo (no generar orden de flete)
            </span>
            <span className="block text-[11px] text-slate-500 mt-0.5">
              Úsalo cuando el traslado lo hace un transportista no frecuente (ej. traslado local en Altamira). El monto SIN IVA del flete se sigue sumando al costo aterrizado; sube su factura en Documentos.
            </span>
          </span>
        </label>

        {form.freight_external && (
          <div className="mt-3 sm:pl-7">
            <label className="block text-xs font-bold text-slate-700 mb-1">Nombre del transportista *</label>
            <input
              id="freight-external-carrier"
              type="text"
              value={form.freight_external_carrier || ''}
              onChange={(e) => setForm((f) => ({ ...f, freight_external_carrier: e.target.value }))}
              disabled={isDisabled}
              placeholder="Ej: Transportes del Golfo"
              className="w-full sm:max-w-md px-4 py-2.5 bg-white border border-amber-200 rounded-xl text-sm text-slate-800 outline-none focus:ring-2 focus:ring-amber-300/40 shadow-sm disabled:opacity-60"
            />
          </div>
        )}
      </div>

      {/* Description for other costs */}
      {form.other_costs && Number(form.other_costs) > 0 && (
        <div className="mt-3">
          <label className="block text-sm font-semibold text-slate-700 mb-1">Descripción de otros costos</label>
          <input
            type="text"
            value={form.other_costs_description || ''}
            onChange={(e) => setForm((f) => ({ ...f, other_costs_description: e.target.value }))}
            disabled={isDisabled}
            placeholder="Ej: Almacenajes portuarios extra, fumigación, limpieza contenedor..."
            className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl text-sm text-slate-800 outline-none focus:ring-2 focus:ring-[#6a9a04]/20 shadow-sm disabled:opacity-60"
          />
        </div>
      )}

      {/* Exchange rates */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4 pt-4 border-t border-slate-100">
        <div>
          <label className="block text-sm font-semibold text-slate-700 mb-1">TC Mercancía (USD→MXN)</label>
          <input
            type="number"
            min="0"
            step="0.0001"
            value={form.exchange_rate_goods || ''}
            onChange={(e) => setForm((f) => ({ ...f, exchange_rate_goods: e.target.value }))}
            onFocus={(e) => e.target.select()}
            placeholder="Ej: 18.25"
            disabled={isDisabled}
            className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl text-sm text-slate-800 outline-none focus:ring-2 focus:ring-[#6a9a04]/20 shadow-sm font-mono font-bold disabled:opacity-60"
          />
        </div>
        <div>
          <label className="block text-sm font-semibold text-slate-700 mb-1">TC Flete Marítimo (USD→MXN)</label>
          <input
            type="number"
            min="0"
            step="0.0001"
            value={form.exchange_rate_freight || ''}
            onChange={(e) => setForm((f) => ({ ...f, exchange_rate_freight: e.target.value }))}
            onFocus={(e) => e.target.select()}
            placeholder="Ej: 18.50"
            disabled={isDisabled}
            className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl text-sm text-slate-800 outline-none focus:ring-2 focus:ring-[#6a9a04]/20 shadow-sm font-mono font-bold disabled:opacity-60"
          />
        </div>
      </div>

      <div className="mt-4 pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-slate-400">
          Total acumulado SIN IVA de fletes, impuestos no acreditables y maniobras:
        </span>
        <div className="text-right">
          <span className="text-xs text-slate-500 font-bold uppercase mr-2">Total Costos Adicionales (SIN IVA):</span>
          <span className="text-xl font-black text-slate-900">
            ${totalAdditionalCosts.toLocaleString('es-MX', { minimumFractionDigits: 2 })} MXN
          </span>
        </div>
      </div>
    </div>
  );
}
