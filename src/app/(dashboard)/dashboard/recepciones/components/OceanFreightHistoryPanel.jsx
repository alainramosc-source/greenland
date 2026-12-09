'use client';
import { useMemo, useState } from 'react';
import { Ship, ChevronDown, ChevronUp, FileSpreadsheet, TrendingUp } from 'lucide-react';
import * as XLSX from 'xlsx';
import { buildMonthlyOceanFreightHistory } from '@/lib/comercio-exterior/freight-analytics.mjs';
import { todayMX } from '@/utils/formatters';

const fmt = (n) =>
  Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function OceanFreightHistoryPanel({ receptions = [] }) {
  const [expanded, setExpanded] = useState(false);
  const [selectedYear, setSelectedYear] = useState('all');

  const allHistory = useMemo(
    () => buildMonthlyOceanFreightHistory(receptions, { year: 'all', includeDrafts: false }),
    [receptions]
  );

  const activeYear =
    selectedYear === 'all'
      ? 'all'
      : allHistory.years.includes(selectedYear)
      ? selectedYear
      : allHistory.years[0] || 'all';

  const history = useMemo(
    () => buildMonthlyOceanFreightHistory(receptions, { year: activeYear, includeDrafts: false }),
    [receptions, activeYear]
  );

  if (allHistory.totals.operationsCount === 0) return null;

  const maxAvgRate = Math.max(...history.months.map((m) => m.weightedAvgFreightPerCtrUsd), 1);

  const handleExportFreightExcel = () => {
    const summaryRows = history.months.map((m) => ({
      'Mes': m.monthLabel,
      'Clave Mes': m.monthKey,
      'Operaciones': m.operationsCount,
      'Contenedores': m.containersCount,
      'Flete Marítimo Puro Total (USD)': m.totalFreightUsd,
      'Tarifa Promedio / Contenedor (USD)': m.weightedAvgFreightPerCtrUsd,
      'Tarifa Mínima / Ctr (USD)': m.minFreightPerCtrUsd,
      'Tarifa Máxima / Ctr (USD)': m.maxFreightPerCtrUsd,
      'Cargos Naviera / Ctr (USD)': m.weightedAvgChargesPerCtrUsd,
      'Seguro Total (USD)': m.totalInsuranceUsd,
      'Total Marítimo / Contenedor (USD)': m.weightedAvgTotalPerCtrUsd,
    }));

    const detailRows = history.months.flatMap((m) =>
      m.operations.map((op) => ({
        'Mes': m.monthLabel,
        'Fecha': op.date,
        'Operación': op.operationNumber,
        'Contenedores (Etiqueta)': op.containerLabel,
        '# Contenedores': op.containersCount,
        'Flete Marítimo Puro (USD)': op.freightMaritimeUsd,
        'Flete / Contenedor (USD)': op.freightPerContainerUsd,
        'Cargos Naviera (USD)': op.shippingLineChargesUsd,
        'Seguro (USD)': op.cargoInsuranceUsd,
        'Total Marítimo / Ctr (USD)': op.totalMaritimePerContainerUsd,
      }))
    );

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'Mensual USD por Ctr');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(detailRows), 'Detalle Operaciones');
    const suffix = activeYear === 'all' ? 'Historico' : activeYear;
    XLSX.writeFile(wb, `Historico_Fletes_Maritimos_${suffix}_${todayMX()}.xlsx`);
  };

  return (
    <div className="bg-white/75 backdrop-blur-xl border border-white/70 shadow-sm rounded-2xl overflow-hidden">
      {/* Compact Header Bar */}
      <div className="px-5 py-3.5 flex items-center justify-between flex-wrap gap-3">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex items-center gap-3 text-left bg-transparent border-none p-0 cursor-pointer flex-1 min-w-[260px]"
        >
          <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
            <Ship size={18} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-black text-slate-900">
                Histórico Mensual de Fletes Marítimos (USD / Contenedor)
              </span>
              <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                Auto-conteo ISO
              </span>
            </div>
            <p className="text-xs text-slate-500 m-0 mt-0.5">
              {allHistory.totals.containersCount} contenedores en {allHistory.totals.operationsCount} ops completadas • Promedio ponderado:{' '}
              <strong className="font-mono text-slate-800">
                ${fmt(allHistory.totals.weightedAvgFreightPerCtrUsd)} USD/ctr
              </strong>
            </p>
          </div>
        </button>

        <div className="flex items-center gap-2">
          {expanded && (
            <button
              type="button"
              onClick={handleExportFreightExcel}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold cursor-pointer transition-colors"
            >
              <FileSpreadsheet size={14} />
              Exportar Fletes (.xlsx)
            </button>
          )}
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border-none text-xs font-bold cursor-pointer transition-colors"
          >
            <span>{expanded ? 'Ocultar análisis' : 'Ver mes a mes'}</span>
            {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        </div>
      </div>

      {/* Expanded Analytics Body */}
      {expanded && (
        <div className="px-5 pb-5 pt-2 border-t border-slate-100 space-y-4">
          {/* Year Pills + KPI Strip */}
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setSelectedYear('all')}
                className={`px-3 py-1 rounded-lg text-xs font-bold border cursor-pointer transition-colors ${
                  activeYear === 'all'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                Todos ({allHistory.years.join(', ')})
              </button>
              {allHistory.years.map((yr) => (
                <button
                  key={yr}
                  type="button"
                  onClick={() => setSelectedYear(yr)}
                  className={`px-3 py-1 rounded-lg text-xs font-bold border cursor-pointer transition-colors ${
                    activeYear === yr
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {yr}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-4 text-xs flex-wrap">
              <span className="text-slate-500">
                Contenedores:{' '}
                <strong className="font-mono text-slate-900">{history.totals.containersCount}</strong>
              </span>
              <span className="text-slate-500">
                Flete Puro Total:{' '}
                <strong className="font-mono text-slate-900">${fmt(history.totals.totalFreightUsd)} USD</strong>
              </span>
              <span className="text-blue-700 font-bold inline-flex items-center gap-1">
                <TrendingUp size={13} />
                Promedio: <span className="font-mono">${fmt(history.totals.weightedAvgFreightPerCtrUsd)} USD/ctr</span>
              </span>
            </div>
          </div>

          {/* Visual Monthly Bar Trend */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {history.months.map((m) => {
              const pct = Math.max(8, Math.round((m.weightedAvgFreightPerCtrUsd / maxAvgRate) * 100));
              return (
                <div key={m.monthKey} className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/70">
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-extrabold text-slate-800">{m.monthLabel}</span>
                    <span className="font-mono font-black text-blue-700">
                      ${fmt(m.weightedAvgFreightPerCtrUsd)}/ctr
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden mb-1.5">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-blue-500 to-[#6a9a04]"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span>
                      {m.containersCount} {m.containersCount === 1 ? 'ctr' : 'ctrs'} ({m.operationsCount}{' '}
                      {m.operationsCount === 1 ? 'op' : 'ops'})
                    </span>
                    <span className="font-mono">Total ${fmt(m.totalFreightUsd)}</span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Monthly Breakdown Table */}
          <div className="overflow-x-auto border border-slate-200 rounded-xl bg-white">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 text-[10px] font-black uppercase tracking-wider">
                  <th className="px-3.5 py-2.5">Mes</th>
                  <th className="px-3 py-2.5 text-center">Ops</th>
                  <th className="px-3 py-2.5 text-center"># Contenedores</th>
                  <th className="px-3.5 py-2.5 text-right">Flete Puro Total (USD)</th>
                  <th className="px-3.5 py-2.5 text-right text-blue-700">Tarifa Prom. / Ctr (USD)</th>
                  <th className="px-3.5 py-2.5 text-right">Cargos Naviera / Ctr</th>
                  <th className="px-3.5 py-2.5 text-right">Seguro Total (USD)</th>
                  <th className="px-3.5 py-2.5 text-right">Total Marítimo / Ctr</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {history.months.map((m) => (
                  <tr key={m.monthKey} className="hover:bg-slate-50/70">
                    <td className="px-3.5 py-2.5 font-bold text-slate-800">{m.monthLabel}</td>
                    <td className="px-3 py-2.5 text-center font-semibold text-slate-600">{m.operationsCount}</td>
                    <td className="px-3 py-2.5 text-center font-black text-slate-900">{m.containersCount}</td>
                    <td className="px-3.5 py-2.5 text-right font-mono font-semibold text-slate-700">
                      ${fmt(m.totalFreightUsd)}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono font-black text-blue-700">
                      ${fmt(m.weightedAvgFreightPerCtrUsd)}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono text-slate-600">
                      ${fmt(m.weightedAvgChargesPerCtrUsd)}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono text-slate-600">
                      ${fmt(m.totalInsuranceUsd)}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono font-bold text-emerald-700">
                      ${fmt(m.weightedAvgTotalPerCtrUsd)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-slate-50/90 border-t-2 border-slate-200 font-black text-slate-900">
                  <td className="px-3.5 py-2.5">TOTAL / PONDERADO</td>
                  <td className="px-3 py-2.5 text-center">{history.totals.operationsCount}</td>
                  <td className="px-3 py-2.5 text-center">{history.totals.containersCount}</td>
                  <td className="px-3.5 py-2.5 text-right font-mono">${fmt(history.totals.totalFreightUsd)}</td>
                  <td className="px-3.5 py-2.5 text-right font-mono text-blue-700">
                    ${fmt(history.totals.weightedAvgFreightPerCtrUsd)}
                  </td>
                  <td className="px-3.5 py-2.5 text-right font-mono">
                    ${fmt(history.totals.weightedAvgChargesPerCtrUsd)}
                  </td>
                  <td className="px-3.5 py-2.5 text-right font-mono">${fmt(history.totals.totalInsuranceUsd)}</td>
                  <td className="px-3.5 py-2.5 text-right font-mono text-emerald-700">
                    ${fmt(history.totals.weightedAvgTotalPerCtrUsd)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
