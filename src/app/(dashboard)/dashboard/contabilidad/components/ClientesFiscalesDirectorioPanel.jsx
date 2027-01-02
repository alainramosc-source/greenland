'use client';
import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  FileCode2,
  Plus,
  Search,
  Upload,
  Users,
} from 'lucide-react';
import {
  auditFiscalClientsDirectory,
  extractReceptorsFromCfdiXml,
} from '@/lib/fiscal-clients-directory.mjs';

export default function ClientesFiscalesDirectorioPanel({
  clients = [],
  distributors = [],
  onSelectDistributorForNewReceptor = null,
  onLoadXmlProposalToForm = null,
  onEditClient = null,
}) {
  const [distSearch, setDistSearch] = useState('');
  const [clientFilter, setClientFilter] = useState('ALL'); // 'ALL' | 'LINKED' | 'INDEPENDENT' | 'DUPLICATES' | 'INCOMPLETE'
  const [xmlResult, setXmlResult] = useState(null);
  const [xmlError, setXmlError] = useState('');
  const xmlInputRef = useRef(null);

  const directory = useMemo(
    () => auditFiscalClientsDirectory(clients, distributors),
    [clients, distributors]
  );

  const q = distSearch.trim().toUpperCase();
  const visibleDistributors = useMemo(
    () =>
      directory.distributorsDirectory.filter(
        (d) =>
          !q ||
          d.full_name.toUpperCase().includes(q) ||
          d.email.toUpperCase().includes(q) ||
          d.receptors.some(
            (r) => r.tax_id.includes(q) || r.legal_name.toUpperCase().includes(q)
          )
      ),
    [directory.distributorsDirectory, q]
  );

  const filteredAuditClients = useMemo(() => {
    return directory.clients.filter((c) => {
      if (clientFilter === 'LINKED' && c.isIndependent) return false;
      if (clientFilter === 'INDEPENDENT' && !c.isIndependent) return false;
      if (clientFilter === 'DUPLICATES' && !c.duplicateRfc) return false;
      if (clientFilter === 'INCOMPLETE' && c.isComplete) return false;
      return true;
    });
  }, [directory.clients, clientFilter]);

  const handleXmlUpload = async (e) => {
    const fileList = Array.from(e.target.files || []);
    e.target.value = '';
    setXmlError('');
    if (fileList.length === 0) return;

    try {
      const loaded = await Promise.all(
        fileList.map(async (f) => ({
          name: f.name,
          content: await f.text(),
        }))
      );
      const parsed = extractReceptorsFromCfdiXml(loaded, clients);
      setXmlResult(parsed);
    } catch (err) {
      setXmlError(err?.message || 'No se pudieron leer los XML seleccionados.');
    }
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Directory KPIs & Governance Notice */}
      <div className="bg-white/95 border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-indigo-700" />
            <div>
              <h3 className="font-extrabold uppercase tracking-wider text-slate-700">
                Directorio de Distribuidores (1:N Receptores) y Revisión desde XML Históricos
              </h3>
              <p className="text-[11px] text-slate-500">
                Un distribuidor puede tener múltiples receptores fiscales vinculados y coexisten clientes independientes. Nunca modifica perfiles comerciales ni asigna receptor automático.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <input
              ref={xmlInputRef}
              type="file"
              multiple
              accept=".xml,text/xml,application/xml"
              aria-label="Importar receptores desde XML históricos emitidos"
              onChange={handleXmlUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => xmlInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-[11px] border-none cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Revisar XML históricos emitidos</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
            <p className="text-[10px] font-extrabold uppercase text-slate-500">Vinculados / Indep.</p>
            <p className="text-base font-black font-mono text-slate-900">
              {directory.summary.linkedClients} / {directory.summary.independentClients}
            </p>
          </div>
          <div className="p-2.5 rounded-xl bg-indigo-50/70 border border-indigo-200">
            <p className="text-[10px] font-extrabold uppercase text-indigo-800">Multi-receptor (1:N)</p>
            <p className="text-base font-black font-mono text-indigo-950">
              {directory.summary.distributorsWithMultipleReceptors}
            </p>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
            <p className="text-[10px] font-extrabold uppercase text-slate-500">Dist. sin receptor</p>
            <p className="text-base font-black font-mono text-slate-800">
              {directory.summary.distributorsWithoutReceptor}
            </p>
          </div>
          <div
            className={`p-2.5 rounded-xl border ${
              directory.summary.duplicateRfcGroups > 0
                ? 'bg-rose-50 border-rose-300 text-rose-900'
                : 'bg-emerald-50/60 border-emerald-200 text-emerald-900'
            }`}
          >
            <p className="text-[10px] font-extrabold uppercase">Duplicados por RFC</p>
            <p className="text-base font-black font-mono">{directory.summary.duplicateRfcGroups}</p>
          </div>
          <div
            className={`p-2.5 rounded-xl border ${
              directory.summary.incompleteClients > 0
                ? 'bg-amber-50 border-amber-300 text-amber-950'
                : 'bg-emerald-50/60 border-emerald-200 text-emerald-900'
            }`}
          >
            <p className="text-[10px] font-extrabold uppercase">Datos incompletos</p>
            <p className="text-base font-black font-mono">{directory.summary.incompleteClients}</p>
          </div>
        </div>

        {/* Duplicate RFC Alert */}
        {directory.duplicateRfcs.length > 0 && (
          <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-black">RFC duplicados detectados en el directorio</p>
              <p className="text-[11px]">
                {directory.duplicateRfcs.map((d) => `${d.rfc} (${d.count} registros)`).join(' · ')}. Consolida o corrige antes de facturar.
              </p>
            </div>
          </div>
        )}

        {xmlError && (
          <div role="alert" className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 font-bold">
            {xmlError}
          </div>
        )}

        {/* Historical XML Review Preview */}
        {xmlResult && (
          <div className="p-3.5 rounded-xl bg-sky-50/70 border border-sky-300 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-black text-sky-950">
                <FileCode2 className="w-4 h-4 text-sky-700" />
                <span>
                  Revisión de XML históricos ({xmlResult.summary.filesProcessed} archivo(s) · {xmlResult.summary.uniqueReceptors} receptor(es))
                </span>
              </div>
              <button
                type="button"
                onClick={() => setXmlResult(null)}
                className="text-[11px] font-bold text-sky-800 underline bg-transparent border-none cursor-pointer"
              >
                Cerrar revisión XML
              </button>
            </div>
            <p className="text-[11px] text-sky-900">
              Solo vista previa: ningún registro se guarda ni sobrescribe automáticamente. Pulsa <strong>Cargar en formulario</strong> para revisar y confirmar.
            </p>
            <div className="space-y-1.5 max-h-56 overflow-y-auto">
              {xmlResult.proposals.map((p) => (
                <div
                  key={p.tax_id}
                  className="p-2.5 rounded-xl bg-white border border-sky-200 flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-mono font-black text-slate-900">{p.tax_id}</span>
                      <span className="font-bold text-slate-800">{p.legal_name || 'Sin nombre'}</span>
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[9px] font-extrabold ${
                          p.status === 'new'
                            ? 'bg-emerald-100 text-emerald-900'
                            : p.status === 'differs'
                            ? 'bg-amber-100 text-amber-950'
                            : p.status === 'generic'
                            ? 'bg-slate-200 text-slate-700'
                            : 'bg-sky-100 text-sky-900'
                        }`}
                      >
                        {p.status === 'new'
                          ? 'Nuevo'
                          : p.status === 'differs'
                          ? 'Diferencias vs catálogo'
                          : p.status === 'generic'
                          ? 'Genérico SAT'
                          : 'Ya coincide'}
                      </span>
                    </div>
                    <p className="text-[10px] font-mono text-slate-500">
                      Régimen {p.tax_system || '—'} · CP {p.zip || '—'} · Uso {p.default_use || '—'} · {p.xmlCount} XML
                    </p>
                    {p.diffs.length > 0 && (
                      <p className="text-[10px] text-amber-900 font-semibold">{p.diffs.join(' · ')}</p>
                    )}
                    {p.conflicts.length > 0 && (
                      <p className="text-[10px] text-rose-700 font-semibold">{p.conflicts.join(' · ')}</p>
                    )}
                  </div>
                  {onLoadXmlProposalToForm && !p.isGeneric && (
                    <button
                      type="button"
                      onClick={() => onLoadXmlProposalToForm(p)}
                      className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[10px] font-extrabold border-none cursor-pointer"
                    >
                      Cargar en formulario
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Distributors 1:N Directory + Quick Quality Filters */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-6 bg-white/95 border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
              <Building2 className="w-4 h-4 text-[#6a9a04]" />
              <span>Distribuidores y Receptores Asociados ({visibleDistributors.length})</span>
            </h4>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                aria-label="Buscar en directorio de distribuidores"
                value={distSearch}
                onChange={(e) => setDistSearch(e.target.value)}
                placeholder="Distribuidor o RFC..."
                className="pl-7 pr-2.5 py-1 rounded-xl border border-slate-200 text-xs"
              />
            </div>
          </div>

          {visibleDistributors.length === 0 ? (
            <p className="text-slate-400 py-4 text-center">Sin distribuidores para mostrar.</p>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto">
              {visibleDistributors.map((d) => (
                <div key={d.distributor_id} className="p-3 rounded-xl bg-slate-50/80 border border-slate-200 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-black text-slate-900">{d.full_name}</p>
                      <p className="text-[10px] text-slate-500">
                        {d.receptors.length} receptor(es) fiscal(es) · Perfil comercial protegido (solo lectura)
                      </p>
                    </div>
                    {onSelectDistributorForNewReceptor && (
                      <button
                        type="button"
                        onClick={() => onSelectDistributorForNewReceptor(d)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-[10px] font-extrabold text-slate-800 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        <span>{d.receptors.length > 0 ? 'Agregar otro receptor' : 'Vincular receptor'}</span>
                      </button>
                    )}
                  </div>
                  {d.receptors.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {d.receptors.map((r) => (
                        <span
                          key={r.id || r.tax_id}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-mono font-bold ${
                            r.duplicateRfc
                              ? 'bg-rose-50 text-rose-800 border-rose-300'
                              : r.isComplete
                              ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                              : 'bg-amber-50 text-amber-900 border-amber-300'
                          }`}
                        >
                          <span>{r.tax_id}</span>
                          <span className="font-sans font-normal">({r.legal_name})</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-6 bg-white/95 border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-extrabold uppercase tracking-wider text-slate-700">
              Auditoría Rápida de Receptores ({filteredAuditClients.length})
            </h4>
            <select
              aria-label="Filtrar auditoría de clientes fiscales"
              value={clientFilter}
              onChange={(e) => setClientFilter(e.target.value)}
              className="px-2.5 py-1 rounded-xl border border-slate-200 bg-white text-xs font-bold"
            >
              <option value="ALL">Todos ({directory.summary.totalClients})</option>
              <option value="LINKED">Vinculados a distribuidor ({directory.summary.linkedClients})</option>
              <option value="INDEPENDENT">Clientes independientes ({directory.summary.independentClients})</option>
              <option value="DUPLICATES">Con RFC duplicado ({directory.summary.duplicateRfcGroups})</option>
              <option value="INCOMPLETE">Con datos incompletos ({directory.summary.incompleteClients})</option>
            </select>
          </div>

          <div className="space-y-1.5 max-h-72 overflow-y-auto">
            {filteredAuditClients.map((c) => (
              <div
                key={c.id || `${c.tax_id}-${c.legal_name}`}
                className="p-2.5 rounded-xl bg-slate-50/70 border border-slate-200 flex flex-wrap items-center justify-between gap-2"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-mono font-black text-slate-900">{c.tax_id || 'SIN RFC'}</span>
                    <span className="font-bold text-slate-800">{c.legal_name || 'Sin razón social'}</span>
                    {c.isIndependent ? (
                      <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 text-[9px] font-bold">
                        Independiente
                      </span>
                    ) : (
                      <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-900 text-[9px] font-bold">
                        Dist: {c.distributor_name}
                      </span>
                    )}
                    {c.duplicateRfc && (
                      <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[9px] font-black">
                        RFC Duplicado
                      </span>
                    )}
                  </div>
                  {c.isComplete ? (
                    <p className="text-[10px] text-emerald-800 font-semibold flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" /> Rég. {c.tax_system} · CP {c.zip}
                    </p>
                  ) : (
                    <p className="text-[10px] text-amber-900 font-semibold">
                      Faltan: {c.missingFields.join(', ')}
                    </p>
                  )}
                </div>
                {onEditClient && (
                  <button
                    type="button"
                    onClick={() => onEditClient(c)}
                    className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-[10px] font-bold text-slate-700 cursor-pointer"
                  >
                    Revisar
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
