'use client';

import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  Package,
  Ship,
  CheckCircle2,
  TrendingUp,
  ArrowRight,
  Clock,
  DollarSign,
} from 'lucide-react';
import { computeSupplierAnalyticsAndBacklog } from '@/lib/comercio-exterior/supplier-booking.mjs';

const fmtUsd = (val) =>
  `$${Number(val || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

export default function SupplierAnalyticsView({
  purchaseOrders = [],
  supplier = null,
  supplierSkuMappings = [],
  onOpenPo,
  onRequestBookingForPo,
}) {
  const [yearFilter, setYearFilter] = useState('all');

  const analytics = useMemo(
    () =>
      computeSupplierAnalyticsAndBacklog({
        purchaseOrders,
        supplier,
        supplierSkuMappings,
        yearFilter,
      }),
    [purchaseOrders, supplier, supplierSkuMappings, yearFilter]
  );

  const { availableYears, kpis, skuRows, monthlyTrend, openBacklogPos } = analytics;
  const maxMonthUsd = Math.max(1, ...monthlyTrend.map((m) => m.orderedUsd || 0));

  return (
    <div className="space-y-5">
      {/* Filter Header */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-700">
            <BarChart3 className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-black text-slate-900 m-0">
              Purchasing Analytics, Fill Rate &amp; Open Backlog
            </h2>
            <p className="text-xs text-slate-500 m-0">
              Live FOB USD volume, shipment fulfillment by SKU, and Purchase Orders ready to book.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setYearFilter('all')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
              yearFilter === 'all'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            All Time
          </button>
          {availableYears.map((yr) => (
            <button
              key={yr}
              type="button"
              onClick={() => setYearFilter(yr)}
              className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold border cursor-pointer ${
                yearFilter === yr
                  ? 'bg-[#6a9a04] text-white border-[#6a9a04]'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {yr}
            </button>
          ))}
        </div>
      </div>

      {/* 4 Executive KPI Cards (Strictly FOB USD & Units — Zero MXN/Margins) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-sm space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
              Total Ordered (FOB USD)
            </span>
            <DollarSign className="w-4 h-4 text-[#6a9a04]" />
          </div>
          <div className="text-2xl font-black font-mono text-slate-900">
            {fmtUsd(kpis.totalOrderedUsd)}
          </div>
          <div className="text-[11px] text-slate-500 font-semibold">
            {kpis.totalOrderedUnits.toLocaleString('en-US')} units across {kpis.totalPos} PO(s)
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-sm space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
              Overall Fill Rate
            </span>
            <TrendingUp className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-black font-mono text-emerald-700">
              {kpis.overallFillRatePct.toFixed(1)}%
            </span>
            <span className="text-[11px] font-bold text-amber-700">
              {kpis.totalPendingUnits.toLocaleString('en-US')} pending
            </span>
          </div>
          <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all"
              style={{ width: `${Math.min(100, kpis.overallFillRatePct)}%` }}
            />
          </div>
          <div className="text-[10.5px] text-slate-500">
            Shipped: <strong>{kpis.totalShippedUnits.toLocaleString('en-US')}</strong> /{' '}
            {kpis.totalOrderedUnits.toLocaleString('en-US')} pcs
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-sm space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
              Containers &amp; Bookings
            </span>
            <Ship className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-2xl font-black font-mono text-slate-900">
            {kpis.containersShipped}{' '}
            <span className="text-xs font-sans font-bold text-slate-500">shipped</span>
          </div>
          <div className="text-[11px] font-semibold text-indigo-700">
            {kpis.activeBookingsCount > 0
              ? `${kpis.activeBookingsCount} active booking request(s) awaiting loading`
              : `${openBacklogPos.length} open PO(s) ready to schedule`}
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-sm space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
              Documentation Health
            </span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-black font-mono text-slate-900">
            {kpis.docsCompletePos}{' '}
            <span className="text-sm font-sans font-bold text-slate-400">
              / {kpis.totalPos} POs
            </span>
          </div>
          <div className="text-[11px] font-semibold text-slate-500">
            {kpis.docsPendingPos === 0
              ? 'All Purchase Orders have docs complete!'
              : `${kpis.docsPendingPos} PO(s) pending Invoice / Packing upload`}
          </div>
        </div>
      </div>

      {/* Open PO Backlog (Pending-to-Ship) with 1-click Request Booking */}
      <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-black text-slate-900 m-0 flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-600" />
              Open PO Backlog — Pending to Ship ({openBacklogPos.length})
            </h3>
            <p className="text-xs text-slate-500 m-0 mt-0.5">
              Purchase Orders with remaining units not yet shipped. Click <strong>Request Booking (托书)</strong> to book containers directly with the forwarder.
            </p>
          </div>
        </div>

        {openBacklogPos.length === 0 ? (
          <div className="p-6 rounded-xl bg-emerald-50/70 border border-emerald-200 text-center text-xs font-bold text-emerald-900">
            All Purchase Orders in this period are 100% shipped — zero pending backlog!
          </div>
        ) : (
          <div className="space-y-2.5">
            {openBacklogPos.map((row) => (
              <div
                key={row.poId}
                className="p-3.5 rounded-xl bg-slate-50/80 border border-slate-200 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-black text-sm text-slate-900">
                      {row.poNumber}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-slate-900 text-white font-mono text-[10px] font-bold">
                      {row.destinationCode ? `${row.destinationCode} → ` : ''}
                      {row.destinationPort}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800 border border-indigo-200 font-mono text-[10px] font-extrabold">
                      {row.plannedContainers}×40HQ est.
                    </span>
                    {row.latestBooking && (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 text-[10px] font-extrabold">
                        ✓ Booking Sent ({row.latestBooking.containerCount}×
                        {row.latestBooking.containerType} · Ready {row.latestBooking.readyDate})
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-600 font-mono">
                    Ordered <strong>{row.orderedUnits.toLocaleString('en-US')}</strong> · Shipped{' '}
                    <strong>{row.shippedUnits.toLocaleString('en-US')}</strong> ·{' '}
                    <span className="text-amber-800 font-black">
                      Pending {row.pendingUnits.toLocaleString('en-US')} pcs
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {row.pendingSkus.slice(0, 6).map((s, idx) => (
                      <span
                        key={`${s.factorySku}-${idx}`}
                        className="px-2 py-0.5 rounded bg-white border border-slate-200 font-mono text-[10px] text-slate-700"
                      >
                        <strong>{s.factorySku}</strong> ({s.greenlandSku}):{' '}
                        {s.pending.toLocaleString('en-US')} left
                      </span>
                    ))}
                    {row.pendingSkus.length > 6 && (
                      <span className="text-[10px] text-slate-500 font-bold self-center">
                        +{row.pendingSkus.length - 6} more SKUs
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onRequestBookingForPo?.(row.poId)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-extrabold border-none cursor-pointer shadow-xs"
                  >
                    <Ship className="w-3.5 h-3.5" />
                    <span>Request Booking (托书)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenPo?.(row.poId)}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 text-xs font-bold cursor-pointer"
                  >
                    <span>Open PO</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Monthly Purchase Volume Trend */}
      {monthlyTrend.length > 0 && (
        <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3">
          <div>
            <h3 className="text-sm sm:text-base font-black text-slate-900 m-0">
              Monthly Purchase Order Trend (FOB USD &amp; Units)
            </h3>
            <p className="text-xs text-slate-500 m-0 mt-0.5">
              Historical demand volume ordered from your factory by month.
            </p>
          </div>
          <div className="space-y-2">
            {monthlyTrend.map((m) => {
              const widthPct = Math.max(4, Math.round((m.orderedUsd / maxMonthUsd) * 100));
              return (
                <div
                  key={m.monthKey}
                  className="grid grid-cols-12 items-center gap-2 text-xs"
                >
                  <div className="col-span-3 sm:col-span-2 font-mono font-bold text-slate-700">
                    {m.monthLabel}
                  </div>
                  <div className="col-span-5 sm:col-span-6">
                    <div className="w-full h-5 rounded-lg bg-slate-100 overflow-hidden relative">
                      <div
                        className="h-full rounded-lg bg-gradient-to-r from-[#6a9a04] to-[#8cc63f]"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                  <div className="col-span-4 text-right font-mono">
                    <span className="font-black text-slate-900">{fmtUsd(m.orderedUsd)}</span>
                    <span className="text-[10.5px] text-slate-500 ml-1.5">
                      ({m.orderedUnits.toLocaleString('en-US')} pcs · {m.poCount} PO)
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* SKU Purchase & Fill Rate Performance Table */}
      <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-black text-slate-900 m-0 flex items-center gap-2">
              <Package className="w-4 h-4 text-[#6a9a04]" />
              SKU Performance &amp; Fill Rate ({skuRows.length} SKUs)
            </h3>
            <p className="text-xs text-slate-500 m-0 mt-0.5">
              Cumulative units ordered vs. shipped and total FOB USD volume per model.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto border border-slate-200 rounded-xl">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-slate-100 text-slate-600 text-[10px] font-extrabold uppercase">
              <tr>
                <th className="py-2.5 px-3">Factory SKU</th>
                <th className="py-2.5 px-3">Greenland SKU</th>
                <th className="py-2.5 px-3">Product Description</th>
                <th className="py-2.5 px-3 text-right">Ordered</th>
                <th className="py-2.5 px-3 text-right">Shipped</th>
                <th className="py-2.5 px-3 text-right">Pending</th>
                <th className="py-2.5 px-3 w-36">Fill Rate</th>
                <th className="py-2.5 px-3 text-right">Total FOB USD</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono">
              {skuRows.map((row) => (
                <tr key={row.productId} className="hover:bg-slate-50/70">
                  <td className="py-2.5 px-3 font-black text-violet-800">{row.factorySku}</td>
                  <td className="py-2.5 px-3 font-bold text-[#6a9a04]">{row.greenlandSku}</td>
                  <td className="py-2.5 px-3 font-sans font-semibold text-slate-800">
                    {row.description}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-700 font-bold">
                    {row.orderedQty.toLocaleString('en-US')}
                  </td>
                  <td className="py-2.5 px-3 text-right text-emerald-700 font-bold">
                    {row.shippedQty.toLocaleString('en-US')}
                  </td>
                  <td className="py-2.5 px-3 text-right font-black">
                    <span className={row.pendingQty > 0 ? 'text-amber-700' : 'text-slate-400'}>
                      {row.pendingQty.toLocaleString('en-US')}
                    </span>
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="flex items-center gap-2">
                      <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            row.fillRatePct >= 99
                              ? 'bg-emerald-500'
                              : row.fillRatePct > 0
                              ? 'bg-amber-500'
                              : 'bg-slate-300'
                          }`}
                          style={{ width: `${Math.min(100, row.fillRatePct)}%` }}
                        />
                      </div>
                      <span className="text-[10.5px] font-bold text-slate-700 w-10 text-right">
                        {row.fillRatePct.toFixed(0)}%
                      </span>
                    </div>
                  </td>
                  <td className="py-2.5 px-3 text-right font-black text-slate-900">
                    {fmtUsd(row.totalOrderedUsd)}
                  </td>
                </tr>
              ))}
              {skuRows.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-8 text-center font-sans text-slate-400">
                    No SKU purchase history for this period yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
