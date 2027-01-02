'use client';
import React, { useState } from 'react';
import {
  Landmark,
  BarChart2,
  FileSpreadsheet,
  Ship,
  Settings,
  Scale,
  DollarSign,
  FileCode2,
  FileText,
  PackageCheck,
  RefreshCw,
  ShieldCheck,
  Lock,
  Loader2,
  AlertTriangle,
} from 'lucide-react';
import { useContabilidad } from '@/hooks/useContabilidad';
import CostosTab from './components/CostosTab';
import TesoreriaTab from './components/TesoreriaTab';
import FacturasFxTab from './components/FacturasFxTab';
import BslTab from './components/BslTab';
import CatalogoPeriodosTab from './components/CatalogoPeriodosTab';
import AperturaTab from './components/AperturaTab';
import MultidivisaTab from './components/MultidivisaTab';
import BovedaFiscalTab from './components/BovedaFiscalTab';
import PedimentosConsulta from './components/PedimentosConsulta';
import FacturacionCfdiTab from './components/FacturacionCfdiTab';
import FinanceRecordModal from './components/FinanceRecordModal';

const TABS = [
  { id: 'costos', label: 'Costos', icon: BarChart2 },
  { id: 'tesoreria', label: 'Tesorería', icon: Landmark },
  { id: 'facturas', label: 'Proveedores y CxP', icon: FileSpreadsheet },
  { id: 'multidivisa', label: 'Multidivisa y Banxico', icon: DollarSign },
  { id: 'boveda', label: 'Bóveda XML', icon: FileCode2 },
  { id: 'pedimentos', label: 'Pedimentos', icon: PackageCheck },
  { id: 'cfdi', label: 'Facturación CFDI', icon: FileText },
  { id: 'bsl', label: 'Agencias Aduanales', icon: Ship },
  { id: 'apertura', label: 'Apertura', icon: Scale },
  { id: 'catalogo', label: 'Configuración', icon: Settings },
];

export default function ContabilidadPage() {
  const {
    access,
    checkingAccess,
    migrationsPending,
    loading,
    errorMessage,
    organization,
    accounts,
    mappings,
    periods,
    openPeriods,
    costs,
    holds,
    exceptions,
    banks,
    activeBanks,
    banksByCode,
    groupedTransactions,
    fxPurchases,
    invoices,
    openInvoices,
    allocations,
    bslSummary,
    bslMovements,
    warehousesById,
    distributorsById,
    activeDistributors,
    openingState,
    openingPendingMigration,
    pendingCapture,
    refreshAll,
    runAccountingSetup,
    saveBankAccount,
    submitFinanceRecord,
    loadOpeningStock,
    saveOpening,
    loadFxObligations,
    loadFxHistory,
    loadFxPreview,
    loadFiscalDocuments,
    loadFiscalSummary,
    loadFiscalDocument,
    importFiscalFiles,
    runCustomsDiagnostic,
    setBillingBoundary,
    loadBillingOrders,
    loadBillingOrderDetail,
    prepareBillingRequest,
    loadBillingCatalog,
    loadAllBillingCatalogProducts,
    saveBillingCatalog,
    loadBillingProfileHint,
    loadBillingCustomsOptions,
    issueTestCfdi,
    downloadTestCfdiFile,
  } = useContabilidad();

  const [activeTab, setActiveTab] = useState('cfdi');
  const [captureModal, setCaptureModal] = useState({ open: false, kind: null, prefill: {} });

  const handleOpenCapture = (kind, prefill = {}) => {
    if (!access.capture) return;
    if (pendingCapture) {
      setCaptureModal({ open: true, kind: pendingCapture.args.p_kind, prefill: {} });
      return;
    }
    setCaptureModal({ open: true, kind, prefill });
  };

  const handleCloseCapture = () => {
    setCaptureModal({ open: false, kind: null, prefill: {} });
  };

  if (checkingAccess) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3 text-slate-500">
        <Loader2 className="w-9 h-9 animate-spin text-[#6a9a04]" />
        <p className="text-xs font-bold uppercase tracking-widest">Verificando acceso contable...</p>
      </div>
    );
  }

  if (migrationsPending) {
    return (
      <div className="max-w-xl mx-auto mt-16 bg-amber-50 border border-amber-300 rounded-3xl p-8 text-center space-y-3 shadow-sm">
        <AlertTriangle className="w-10 h-10 text-amber-600 mx-auto" />
        <h1 className="text-lg font-black text-amber-950">Módulo Contable · En espera de activación SQL</h1>
        <p className="text-xs text-amber-900 leading-relaxed">
          La interfaz está instalada, pero las migraciones <code>070600</code> y <code>070700</code> aún no se han aplicado en Supabase. En cuanto queden desplegadas, recarga esta pantalla.
        </p>
      </div>
    );
  }

  if (!access.read) {
    return (
      <div className="max-w-lg mx-auto mt-16 bg-white/80 border border-slate-200 rounded-3xl p-8 text-center space-y-3 shadow-sm">
        <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <h1 className="text-lg font-black text-slate-900">Acceso Restringido</h1>
        <p className="text-xs text-slate-500 leading-relaxed">
          El módulo de Contabilidad está limitado exclusivamente a Dirección y Contabilidad autorizada.
        </p>
      </div>
    );
  }

  const roleBadge = access.approve
    ? 'Dirección · Captura y Aprobación'
    : access.capture
    ? 'Contabilidad · Lectura y Captura'
    : 'Solo Lectura';

  const hasOrganization = Boolean(organization?.company);
  const hasOpenPeriods = openPeriods.length > 0;

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-16">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl font-black text-slate-900 tracking-tight">
              {organization?.label || 'Contabilidad'}
            </h1>
            {organization?.company ? (
              <span className="px-2.5 py-1 rounded-full bg-[#6a9a04]/10 text-[#6a9a04] font-mono font-extrabold text-[11px] border border-[#6a9a04]/20">
                RFC {organization.company}
              </span>
            ) : (
              <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 font-extrabold text-[11px] border border-amber-200">
                Configuración inicial pendiente
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Control financiero, costos comerciales independientes, tesorería multidivisa y agencias aduanales.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-extrabold border ${
              access.approve
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : access.capture
                ? 'bg-sky-50 text-sky-800 border-sky-200'
                : 'bg-slate-100 text-slate-700 border-slate-200'
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            <span>{roleBadge}</span>
          </span>

          <button
            type="button"
            onClick={() => refreshAll()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs border border-slate-200 shadow-xs cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Actualizar</span>
          </button>
        </div>
      </div>

      {/* Pending Uncertain Capture Alert */}
      {pendingCapture && access.capture && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 flex items-center justify-between flex-wrap gap-3 text-xs text-amber-950">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
            <div>
              <p className="font-extrabold">Tienes una captura financiera pendiente de confirmación</p>
              <p className="text-[11px] text-amber-800">
                Folio <code className="font-mono">{String(pendingCapture.requestId).slice(0, 8)}</code> · Reabre para verificar en el servidor o reintentar sin riesgo de duplicar.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setCaptureModal({ open: true, kind: pendingCapture.args.p_kind, prefill: {} })}
            className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-extrabold text-xs cursor-pointer border-none"
          >
            Revisar / Reintentar
          </button>
        </div>
      )}

      {/* Onboarding callout if company or periods not yet configured */}
      {(!hasOrganization || !hasOpenPeriods) && activeTab !== 'cfdi' && activeTab !== 'pedimentos' && activeTab !== 'catalogo' && (
        <div className="p-4 rounded-2xl bg-blue-50/80 border border-blue-200 flex items-center justify-between flex-wrap gap-3 text-xs text-blue-950">
          <div>
            <p className="font-extrabold">
              {!hasOrganization
                ? 'Paso 1: Configura el RFC y la Razón Social de la empresa'
                : 'Paso 2: Abre un ejercicio o periodo contable para habilitar capturas'}
            </p>
            <p className="text-[11px] text-blue-800">
              {!hasOrganization
                ? 'Ningún dato fiscal viene precargado. Define la entidad desde Configuración y Catálogo.'
                : 'Solo Dirección puede abrir ejercicios y periodos contables.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('catalogo')}
            className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs cursor-pointer border-none"
          >
            Ir a Configuración
          </button>
        </div>
      )}

      {errorMessage && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="bg-white/70 backdrop-blur-md border border-slate-200/80 p-1.5 rounded-2xl shadow-xs flex flex-wrap items-center gap-1">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          const enabled = t.id === 'cfdi' || (t.id === 'pedimentos' && access.capture);
          return (
            <button
              key={t.id} disabled={!enabled} aria-pressed={active} title={enabled ? t.label : 'Fuera del ensayo'}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed border-none ${
                active
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'bg-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{t.label}</span>
              {t.id === 'costos' && holds.length > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${
                    active ? 'bg-amber-400 text-slate-950' : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {holds.length}
                </span>
              )}
              {t.id === 'apertura' && openingState?.opening?.status === 'provisional' && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${
                    active ? 'bg-amber-400 text-slate-950' : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  Prov.
                </span>
              )}
              {t.id === 'apertura' && openingState?.opening?.status === 'final' && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${
                    active ? 'bg-emerald-400 text-slate-950' : 'bg-emerald-100 text-emerald-800'
                  }`}
                >
                  OK
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Active Tab Content */}
      {loading && costs.length === 0 && banks.length === 0 && !organization ? (
        <div className="py-16 flex flex-col items-center justify-center gap-3 text-slate-400">
          <Loader2 className="w-8 h-8 animate-spin text-[#6a9a04]" />
          <p className="text-xs font-bold">Cargando información financiera...</p>
        </div>
      ) : (
        <>
          {activeTab === 'costos' && (
            <CostosTab
              costs={costs}
              holds={holds}
              exceptions={exceptions}
              warehousesById={warehousesById}
              distributorsById={distributorsById}
            />
          )}
          {activeTab === 'tesoreria' && (
            <TesoreriaTab
              banks={banks}
              banksByCode={banksByCode}
              accounts={accounts}
              groupedTransactions={groupedTransactions}
              canCapture={access.capture}
              hasOrganization={hasOrganization}
              hasOpenPeriods={hasOpenPeriods}
              onOpenCapture={handleOpenCapture}
              onSaveBank={saveBankAccount}
            />
          )}
          {activeTab === 'facturas' && (
            <FacturasFxTab
              invoices={invoices}
              allocations={allocations}
              fxPurchases={fxPurchases}
              activeBanks={activeBanks}
              banksByCode={banksByCode}
              canCapture={access.capture}
              hasOpenPeriods={hasOpenPeriods}
              onOpenCapture={handleOpenCapture}
            />
          )}
          {activeTab === 'multidivisa' && (
            <MultidivisaTab
              openingState={openingState}
              banksByCode={banksByCode}
              allocations={allocations}
              onLoadFxObligations={loadFxObligations}
              onLoadFxHistory={loadFxHistory}
              onLoadFxPreview={loadFxPreview}
            />
          )}
          {activeTab === 'boveda' && (
            <BovedaFiscalTab
              canCapture={access.capture}
              onLoadFiscalDocuments={loadFiscalDocuments}
              onLoadFiscalSummary={loadFiscalSummary}
              onLoadFiscalDocument={loadFiscalDocument}
              onImportFiscalFiles={importFiscalFiles}
            />
          )}
          {activeTab === 'pedimentos' && (
            <PedimentosConsulta startWithReconciliation canCapture={access.capture} onRunCustomsDiagnostic={runCustomsDiagnostic} />
          )}
          <div hidden={activeTab !== 'cfdi'}>
            <FacturacionCfdiTab portalLab
              key={access.user_id}
              actorId={access.user_id}
              organization={organization}
              canCapture={access.capture}
              canApprove={access.approve}
              warehousesById={warehousesById}
              activeDistributors={activeDistributors}
              onSetBillingBoundary={setBillingBoundary}
              onLoadBillingOrders={loadBillingOrders}
              onLoadBillingOrderDetail={loadBillingOrderDetail}
              onPrepareBillingRequest={prepareBillingRequest}
              onLoadBillingCatalog={loadBillingCatalog}
              onLoadAllBillingCatalogProducts={loadAllBillingCatalogProducts}
              onSaveBillingCatalog={saveBillingCatalog}
              onLoadBillingProfileHint={loadBillingProfileHint}
              onLoadBillingCustomsOptions={loadBillingCustomsOptions}
              onIssueTestCfdi={issueTestCfdi}
              onDownloadTestCfdiFile={downloadTestCfdiFile}
            />
          </div>
          {activeTab === 'bsl' && (
            <BslTab
              bslSummary={bslSummary}
              bslMovements={bslMovements}
              activeBanks={activeBanks}
              banksByCode={banksByCode}
              canCapture={access.capture}
              hasOpenPeriods={hasOpenPeriods}
              onOpenCapture={handleOpenCapture}
            />
          )}
          {activeTab === 'apertura' && (
            <AperturaTab
              openingState={openingState}
              openingPendingMigration={openingPendingMigration}
              banks={banks}
              accounts={accounts}
              openPeriods={openPeriods}
              costs={costs}
              activeDistributors={activeDistributors}
              warehousesById={warehousesById}
              canCapture={access.capture}
              canApprove={access.approve}
              onLoadOpeningStock={loadOpeningStock}
              onSaveOpening={saveOpening}
            />
          )}
          {activeTab === 'catalogo' && (
            <CatalogoPeriodosTab
              organization={organization}
              accounts={accounts}
              mappings={mappings}
              periods={periods}
              canCapture={access.capture}
              canApprove={access.approve}
              onSetup={runAccountingSetup}
            />
          )}
        </>
      )}

      {/* Capture Modal (available to Dirección + Contadora via access.capture) */}
      {access.capture && (
        <FinanceRecordModal
          open={captureModal.open}
          kind={captureModal.kind}
          initialPrefill={captureModal.prefill}
          banks={banks}
          activeBanks={activeBanks}
          openPeriods={openPeriods}
          openInvoices={openInvoices}
          pendingCapture={pendingCapture}
          onClose={handleCloseCapture}
          onSubmit={submitFinanceRecord}
        />
      )}
    </div>
  );
}
