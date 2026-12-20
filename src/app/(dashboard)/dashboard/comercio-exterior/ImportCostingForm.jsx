'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Globe, DollarSign, TrendingUp, Package, Truck, Ship, ShieldCheck,
  AlertTriangle, CheckCircle2, Plus, Trash2, Copy, Save, RotateCcw,
  Calculator, FileText, Eye, EyeOff, Scale, Layers, Info, Download, Building2,
  ChevronDown, ChevronUp, ArrowRight
} from 'lucide-react';
import {
  PRESET_SCENARIOS,
  DEFAULT_AGENCY_EXPENSES,
  REAL_2026_AGENCY_EXPENSE_TEMPLATE,
  calculateExcelWorkbookModel,
  inferProductFamily,
} from '@/lib/comercio-exterior/pedimento-review.mjs';
import {
  buildDynamicInlandTariffs,
  stripVatToSubtotal,
} from '@/lib/comercio-exterior/inland-freight.mjs';
import { extractProductCustoms } from '@/lib/comercio-exterior/product-customs.mjs';
import {
  parseProformaText,
  normalizeManufacturersList,
  compareAddressByFactors,
  areDatesEquivalent,
  evaluateGlosaDecision,
} from '@/lib/comercio-exterior/glosa.mjs';
import { generateImportCostingWorkbookBuffer } from '@/lib/comercio-exterior/export-excel.mjs';
import { getDefaultImporterProfile } from '@/lib/comercio-exterior/operation-ambiente.mjs';
import {
  computeMveSummary,
  crossAuditMveAgainstProforma,
} from '@/lib/comercio-exterior/mve.mjs';
import {
  DEFAULT_TERMINAL_TARIFFS,
  buildRealisticBrokerExpenseLines,
} from '@/lib/comercio-exterior/customs-clearance.mjs';
import { countContainersFromLabel } from '@/lib/comercio-exterior/freight-analytics.mjs';
import { createClient } from '@/utils/supabase/client';
import OperationAmbienteView from './OperationAmbienteView';
import ImporterProfileSettingsView from './ImporterProfileSettingsView';

const fmtMxn = (val, decimals = 2) => {
  if (val == null || !Number.isFinite(Number(val))) return '—';
  return new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: 'MXN',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Number(val));
};

const fmtUsd = (val, decimals = 2) => {
  if (val == null || !Number.isFinite(Number(val))) return '—';
  return (
    'USD ' +
    new Intl.NumberFormat('es-MX', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(Number(val))
  );
};

const fmtPct = (val, decimals = 2) => {
  if (val == null || !Number.isFinite(Number(val))) return '—';
  return `${Number(val).toFixed(decimals)}%`;
};

const STORAGE_KEY = 'greenland_import_quoter_scenarios_v1';
const AUTOSAVE_KEY = 'greenland_import_quoter_active_workspace_v1';
const IMPORTER_PROFILE_KEY = 'importer_fiscal_profile_v1';
const EMPTY_ARRAY = [];

function cloneScenario(sc) {
  return JSON.parse(JSON.stringify(sc));
}

function normalizeOpKey(raw = '') {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

function isBlankCostingSheet(s = null) {
  if (!s || typeof s !== 'object') return true;
  const hasLines = Array.isArray(s.lines) && s.lines.some((l) => Number(l?.quantity) > 0);
  const hasRef = Boolean(String(s.operationRef || '').trim());
  const titleStr = String(s.title || '').trim();
  const hasRealTitle = Boolean(titleStr) && !/^(despacho\s*\d*|en\s*blanco)$/i.test(titleStr);
  const hasDocs = Boolean(
    String(s.invoiceNumber || '').trim() ||
      String(s.blNumber || '').trim() ||
      String(s.oceanFreightPureUsd || '').trim() ||
      String(s.declaredValorAduanaMxn || '').trim()
  );
  return !hasLines && !hasRef && !hasRealTitle && !hasDocs;
}

function stripRedundantBlankSheets(list = []) {
  const arr = Array.isArray(list) ? list : [];
  const nonBlank = arr.filter((s) => !isBlankCostingSheet(s));
  return nonBlank.length > 0 ? nonBlank : arr;
}

function nextSequentialReference(rawRef = '', fallbackIndex = 1) {
  const trimmed = String(rawRef || '').trim();
  if (!trimmed) {
    return `Despacho ${fallbackIndex}`;
  }
  // If ends with -00, -01, -1, etc. -> increment preserving leading zeros
  const dashNumMatch = trimmed.match(/^(.*-)(\d+)(\s*\(.*\))?$/);
  if (dashNumMatch) {
    const [, prefix, digits] = dashNumMatch;
    const nextNum = String(Number(digits) + 1).padStart(digits.length, '0');
    return `${prefix}${nextNum}`;
  }
  // If contains -00 or -01 before a description, e.g. "MZ26-9883-00 · Primer Full"
  const embeddedMatch = trimmed.match(/^(.*-\d{2,}-\d+-)(\d{2})(.*)$/);
  if (embeddedMatch) {
    const [, prefix, digits, suffix] = embeddedMatch;
    const nextNum = String(Number(digits) + 1).padStart(digits.length, '0');
    const updatedSuffix = suffix
      .replace(/Primer Full/i, 'Segundo Full')
      .replace(/1er Full/i, '2do Full');
    return `${prefix}${nextNum}${updatedSuffix}`;
  }
  // Otherwise append -01
  return `${trimmed}-01`;
}

function createBlankSheet(id, operationRef = '') {
  return {
    id,
    title: '',
    operationRef,
    poNumber: '',
    pedimentoNumber: '',
    operationType: 'IMP',
    pedimentoKey: 'A1',
    destinationKey: 'IMD',
    customsOffice: '',
    invoiceNumber: '',
    coveNumber: '',
    mnvaFolio: '',
    declaredMnvaFolio: '',
    linkedMve: null,
    linkedAmbienteMeta: null,
    invoiceDate: '',
    incoterm: 'FOB',
    blNumber: '',
    containers: '',
    expectedGrossWeightKg: '',
    declaredGrossWeightKg: '',
    expectedPackages: '',
    declaredPackages: '',
    declaredTdcPedimento: '',
    declaredValorDolares: '',
    declaredValorAduanaMxn: '',
    declaredValorComercialMxn: '',
    declaredFleteMxn: '',
    declaredSeguroMxn: '',
    declaredObsFleteUsd: '',
    declaredObsSeguroUsd: '',
    declaredTotalLiquidationMxn: '',
    supplierName: '',
    supplierTaxId: '',
    supplierAddress: '',
    declaredSupplierAddress: '',
    expectedVinculacion: 'NO',
    declaredVinculacion: '',
    expectedImporterName: '',
    expectedImporterRfc: '',
    expectedImporterAddress: '',
    declaredImporterName: '',
    declaredImporterRfc: '',
    declaredImporterAddress: '',
    declaredEntryDate: '',
    declaredPaymentDate: '',
    lastProformaFileName: '',
    lastProformaLoadedAt: '',
    originCountry: '',
    glosaCustomNotes: '',
    tdcCompraGoods: '',
    tdcOceanFreight: '',
    tdcPedimento: '',
    oceanFreightPureUsd: '',
    oceanCarrierChargesUsd: '',
    forwardingFeeUsd: '',
    inlandFreightMxn: '',
    inlandTariffId: 'manual',
    insuranceUsd: '',
    includeInsuranceInCommercialCost: true,
    salePricesIncludeVat: true,
    agencyExpensesIncludeVat: true,
    dtaRatePermille: '8',
    prvMxn: '330',
    declaredPrvMxn: '330',
    ivaRatePct: '16',
    allocationMode: 'hybrid_cbm',
    lines: [],
    agencyExpenses: REAL_2026_AGENCY_EXPENSE_TEMPLATE.map((e) => ({ ...e, amount: '0' })),
  };
}

export default function ImportCostingForm({
  products = EMPTY_ARRAY,
  manufacturers = EMPTY_ARRAY,
  serviceSuppliers = EMPTY_ARRAY,
  importerFiscalProfile = null,
  purchaseOrders = EMPTY_ARRAY,
  receptions = EMPTY_ARRAY,
  initialScenario = null,
  initialSavedScenarios = EMPTY_ARRAY,
}) {
  const [activeModuleTab, setActiveModuleTab] = useState('quoter');
  const [activeQuoterTab, setActiveQuoterTab] = useState('costeo'); // 'costeo' | 'precios' | 'glosa'
  const [glosaPanelOverrides, setGlosaPanelOverrides] = useState({});
  const [livePurchaseOrders, setLivePurchaseOrders] = useState(() => purchaseOrders);
  const [liveServiceSuppliers, setLiveServiceSuppliers] = useState(() => serviceSuppliers);
  const [refreshingTariffs, setRefreshingTariffs] = useState(false);
  const [sheets, setSheets] = useState(() => [
    initialScenario ? cloneScenario(initialScenario) : createBlankSheet('COT-INICIAL', ''),
  ]);
  const [activeSheetId, setActiveSheetId] = useState(() =>
    initialScenario ? initialScenario.id : 'COT-INICIAL'
  );
  const [savedScenarios, setSavedScenarios] = useState(() =>
    Array.isArray(initialSavedScenarios) ? initialSavedScenarios : []
  );
  const sheetsRef = useRef(sheets);
  sheetsRef.current = sheets;
  const activeSheetIdRef = useRef(activeSheetId);
  activeSheetIdRef.current = activeSheetId;
  const lastLocalEditAtRef = useRef(0);
  const skipAutosaveStampRef = useRef(true);
  const [manufacturerDirectory, setManufacturerDirectory] = useState(() =>
    normalizeManufacturersList(manufacturers)
  );
  const [importerProfile, setImporterProfile] = useState(() =>
    getDefaultImporterProfile(importerFiscalProfile || {})
  );
  const [hideZeroRows, setHideZeroRows] = useState(false);
  const [selectedCatalogId, setSelectedCatalogId] = useState('');
  const [toast, setToast] = useState(null);
  const [copiedGlosa, setCopiedGlosa] = useState(false);
  const [workspaceRestored, setWorkspaceRestored] = useState(false);
  const [uploadingProforma, setUploadingProforma] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [showPasteProforma, setShowPasteProforma] = useState(false);
  const [proformaPasteText, setProformaPasteText] = useState('');
  const [budgetTerminalId, setBudgetTerminalId] = useState('timsa_mzo');
  const [budgetContainerCount, setBudgetContainerCount] = useState('');

  const scenario = useMemo(
    () => sheets.find((s) => s.id === activeSheetId) || sheets[0],
    [sheets, activeSheetId]
  );

  const setScenario = (updater) => {
    setSheets((prevSheets) =>
      prevSheets.map((s) => {
        if (s.id !== scenario.id) return s;
        return typeof updater === 'function' ? updater(s) : updater;
      })
    );
  };

  useEffect(() => {
    setManufacturerDirectory(normalizeManufacturersList(manufacturers));
  }, [manufacturers]);

  useEffect(() => {
    setLiveServiceSuppliers(serviceSuppliers);
  }, [serviceSuppliers]);

  useEffect(() => {
    setLivePurchaseOrders((prev) => {
      if (!Array.isArray(purchaseOrders) || purchaseOrders.length === 0) return prev;
      if (!Array.isArray(prev) || prev.length === 0) return purchaseOrders;
      const prevById = new Map(prev.map((o) => [o.id, o]));
      return purchaseOrders.map((incoming) => {
        const local = prevById.get(incoming.id);
        if (!local) return incoming;
        const localTs = Date.parse(local.updated_at || '') || 0;
        const incTs = Date.parse(incoming.updated_at || '') || 0;
        return localTs > incTs ? local : incoming;
      });
    });
  }, [purchaseOrders]);

  const { groups: inlandTariffGroups, flatTariffs: dynamicInlandTariffs } = useMemo(
    () => buildDynamicInlandTariffs(liveServiceSuppliers),
    [liveServiceSuppliers]
  );

  const selectedDynamicTariff = useMemo(
    () => dynamicInlandTariffs.find((t) => t.id === scenario.inlandTariffId) || null,
    [dynamicInlandTariffs, scenario.inlandTariffId]
  );

  const handleRefreshServiceSuppliers = async () => {
    setRefreshingTariffs(true);
    try {
      const supabase = createClient();
      const { data, error } = await supabase
        .from('suppliers')
        .select('id, company_name, short_name, name, service_types, notes, is_active')
        .or('type.eq.service,type.is.null')
        .eq('is_active', true)
        .order('company_name');
      if (!error && data) {
        setLiveServiceSuppliers(data);
        showToast('Tarifas de Flete Terrestre sincronizadas desde Proveedores');
      }
    } catch {
      showToast('No se pudieron sincronizar las tarifas desde Proveedores');
    } finally {
      setRefreshingTariffs(false);
    }
  };

  // Load saved scenarios, importer fiscal profile (cloud-synced with localStorage cache), and auto-restore active session on mount
  useEffect(() => {
    let localImp = null;
    try {
      const rawImp = localStorage.getItem(IMPORTER_PROFILE_KEY);
      if (rawImp) {
        const parsedImp = JSON.parse(rawImp);
        if (parsedImp && typeof parsedImp === 'object') {
          localImp = parsedImp;
          // If server didn't already provide a cloud-synced profile, hydrate immediately from localStorage
          if (!importerFiscalProfile?._fromCloud) {
            setImporterProfile(getDefaultImporterProfile(parsedImp));
          }
        }
      }
    } catch {}

    // Sync with Supabase cloud profile so letterhead & signature work identically across localhost, production & all devices
    if (typeof fetch === 'function') {
      let active = true;
      (async () => {
        try {
          const res = await fetch('/api/comercio-exterior/importer-profile', { cache: 'no-store' });
          if (!res.ok) return;
          const json = await res.json().catch(() => null);
          if (!active || !json?.ok) return;

          if (json.profile && typeof json.profile === 'object') {
            const mergedCloud = getDefaultImporterProfile(json.profile);
            setImporterProfile(mergedCloud);
            try {
              localStorage.setItem(IMPORTER_PROFILE_KEY, JSON.stringify(mergedCloud));
            } catch {}
          } else if (
            localImp &&
            (localImp.letterheadBgDataUrl || localImp.signatureDataUrl || localImp.legalRepName)
          ) {
            // One-time auto-migration: promote existing browser letterhead/signature to Supabase cloud
            const toSync = getDefaultImporterProfile(localImp);
            const postRes = await fetch('/api/comercio-exterior/importer-profile', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ profile: toSync }),
            });
            if (active && postRes.ok) {
              showToast('Membrete y firma sincronizados a la nube — ya disponibles en producción');
            }
          }
        } catch {
          // Offline / unit-test fallback: keep local/default state silently
        }
      })();
      return () => {
        active = false;
      };
    }
  }, []);

  const getWorkbookIdFromSheets = (list = [], activeId = '') => {
    const cur = (list || []).find((s) => s.id === activeId) || (list || [])[0];
    if (!cur) return '';
    return cur.operationRef ? `OP-${String(cur.operationRef).trim()}` : String(cur.id || '');
  };

  const applyCloudScenarioToWorkspace = (remote, { preserveActiveTab = true, notify = false } = {}) => {
    if (!remote || typeof remote !== 'object') return false;
    const rawRemoteSheets =
      Array.isArray(remote.sheets) && remote.sheets.length > 0
        ? remote.sheets.map((s) => cloneScenario(s))
        : [cloneScenario(remote)];
    const remoteSheets = stripRedundantBlankSheets(rawRemoteSheets);
    const prevActive = activeSheetIdRef.current;
    const nextActiveId =
      preserveActiveTab && remoteSheets.some((s) => s.id === prevActive)
        ? prevActive
        : remoteSheets[0].id;
    const remoteTs = Date.parse(remote.updatedAt || '') || Date.now();
    skipAutosaveStampRef.current = true;
    lastLocalEditAtRef.current = remoteTs;
    setSheets(remoteSheets);
    setActiveSheetId(nextActiveId);
    try {
      localStorage.setItem(
        AUTOSAVE_KEY,
        JSON.stringify({
          sheets: remoteSheets,
          activeSheetId: nextActiveId,
          updatedAt: remote.updatedAt || new Date(remoteTs).toISOString(),
        })
      );
    } catch {}
    if (notify) {
      showToast(
        `Ejercicio "${remote.title || remote.id}" actualizado desde la nube${
          remote.savedBy ? ` (${remote.savedBy})` : ''
        }`
      );
    }
    return true;
  };

  const syncOpenWorkbookIfCloudNewer = (cloudList = [], { notify = false } = {}) => {
    if (initialScenario || !Array.isArray(cloudList) || cloudList.length === 0) return false;
    const curSheets = sheetsRef.current || [];
    const curWorkbookId = getWorkbookIdFromSheets(curSheets, activeSheetIdRef.current);
    if (!curWorkbookId) return false;
    const matchedRemote = cloudList.find((s) => String(s?.id) === curWorkbookId);
    if (!matchedRemote) return false;
    const remoteTs = Date.parse(matchedRemote.updatedAt || '') || 0;
    const localTs = lastLocalEditAtRef.current || 0;
    if (remoteTs > localTs + 1000) {
      return applyCloudScenarioToWorkspace(matchedRemote, { preserveActiveTab: true, notify });
    }
    return false;
  };

  useEffect(() => {
    let localSaved = [];
    const mergeById = (a = [], b = []) => {
      const map = new Map();
      for (const item of [...a, ...b]) {
        if (!item || typeof item !== 'object' || !item.id) continue;
        const key = String(item.id);
        const prev = map.get(key);
        const prevTs = Date.parse(prev?.updatedAt || '') || 0;
        const nextTs = Date.parse(item.updatedAt || '') || 0;
        if (!prev || nextTs >= prevTs) map.set(key, item);
      }
      return Array.from(map.values()).sort(
        (x, y) => (Date.parse(y.updatedAt || '') || 0) - (Date.parse(x.updatedAt || '') || 0)
      );
    };

    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          localSaved = parsed;
        }
      }

      const initialMerged = mergeById(initialSavedScenarios || [], localSaved);
      if (initialMerged.length > 0) {
        setSavedScenarios(initialMerged);
      }

      if (!initialScenario) {
        const rawAuto = localStorage.getItem(AUTOSAVE_KEY);
        if (rawAuto) {
          const autoParsed = JSON.parse(rawAuto);
          if (Array.isArray(autoParsed?.sheets) && autoParsed.sheets.length > 0) {
            const liveMfgs = normalizeManufacturersList(manufacturers);
            const syncedSheets = autoParsed.sheets.map((sh) => {
              const sheetTax = String(sh?.supplierTaxId || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
              if (!sheetTax || liveMfgs.length === 0) return sh;
              const matchedMfg = liveMfgs.find(
                (m) =>
                  m.taxId &&
                  String(m.taxId).toUpperCase().replace(/[^A-Z0-9]/g, '') === sheetTax
              );
              if (!matchedMfg) return sh;
              return {
                ...sh,
                supplierName: matchedMfg.name || sh.supplierName,
                supplierAddress: matchedMfg.address || sh.supplierAddress,
              };
            });
            const autoActiveId = autoParsed.activeSheetId || syncedSheets[0].id;
            const autoTs = Date.parse(autoParsed.updatedAt || '') || 0;
            const autoWbId = getWorkbookIdFromSheets(syncedSheets, autoActiveId);
            const newerCloudMatch = (initialSavedScenarios || []).find(
              (s) => String(s?.id) === autoWbId && (Date.parse(s.updatedAt || '') || 0) > autoTs + 1000
            );
            if (newerCloudMatch) {
              applyCloudScenarioToWorkspace(newerCloudMatch, { preserveActiveTab: true, notify: false });
            } else {
              skipAutosaveStampRef.current = true;
              lastLocalEditAtRef.current = autoTs;
              setSheets(syncedSheets);
              setActiveSheetId(autoActiveId);
            }
          }
        } else if (initialMerged.length > 0) {
          // Fallback: load most recent shared saved exercise when no local draft exists
          applyCloudScenarioToWorkspace(initialMerged[0], { preserveActiveTab: false, notify: false });
        }
      }
    } catch {}
    setWorkspaceRestored(true);

    // Sync shared saved exercises with Supabase cloud on mount AND whenever the user returns to this tab
    if (typeof fetch === 'function') {
      let active = true;
      const pullLatestCloudScenarios = async ({ allowLocalPush = false, notifyUpdate = false } = {}) => {
        try {
          const res = await fetch('/api/comercio-exterior/costing-scenarios', { cache: 'no-store' });
          if (!res.ok) return;
          const json = await res.json().catch(() => null);
          if (!active || !json?.ok) return;
          const cloudList = Array.isArray(json.scenarios) ? json.scenarios : [];

          if (allowLocalPush && localSaved.length > 0) {
            const cloudById = new Map(cloudList.map((s) => [String(s?.id), s]));
            const localOnly = localSaved.filter((s) => {
              if (!s?.id) return false;
              const remote = cloudById.get(String(s.id));
              if (!remote) return true;
              return (Date.parse(s.updatedAt || '') || 0) > (Date.parse(remote.updatedAt || '') || 0);
            });

            if (localOnly.length > 0) {
              const postRes = await fetch('/api/comercio-exterior/costing-scenarios', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'merge', scenarios: localOnly }),
              });
              const postJson = await postRes.json().catch(() => null);
              if (active && postRes.ok && Array.isArray(postJson?.scenarios)) {
                setSavedScenarios(postJson.scenarios);
                try {
                  localStorage.setItem(STORAGE_KEY, JSON.stringify(postJson.scenarios));
                } catch {}
                syncOpenWorkbookIfCloudNewer(postJson.scenarios, { notify: notifyUpdate });
                showToast('Ejercicios guardados sincronizados en la nube (visibles para todos los admins)');
                return;
              }
            }
          }

          if (active && cloudList.length > 0) {
            setSavedScenarios(cloudList);
            try {
              localStorage.setItem(STORAGE_KEY, JSON.stringify(cloudList));
            } catch {}
            syncOpenWorkbookIfCloudNewer(cloudList, { notify: notifyUpdate });
          }
        } catch {
          // Offline / unit-test fallback silently
        }
      };

      pullLatestCloudScenarios({ allowLocalPush: true, notifyUpdate: true });

      const onFocus = () => {
        pullLatestCloudScenarios({ allowLocalPush: false, notifyUpdate: true });
      };
      if (typeof window !== 'undefined') {
        window.addEventListener('focus', onFocus);
      }
      return () => {
        active = false;
        if (typeof window !== 'undefined') {
          window.removeEventListener('focus', onFocus);
        }
      };
    }
  }, [initialScenario]);

  // Live auto-save on every user edit so refreshing the page never loses work without faking newer timestamps
  useEffect(() => {
    if (!workspaceRestored || initialScenario) return;
    if (skipAutosaveStampRef.current) {
      skipAutosaveStampRef.current = false;
      return;
    }
    const nowIso = new Date().toISOString();
    lastLocalEditAtRef.current = Date.parse(nowIso);
    try {
      localStorage.setItem(
        AUTOSAVE_KEY,
        JSON.stringify({
          sheets,
          activeSheetId,
          updatedAt: nowIso,
        })
      );
    } catch {}
  }, [sheets, activeSheetId, workspaceRestored, initialScenario]);

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3000);
  };

  const model = useMemo(() => calculateExcelWorkbookModel(scenario), [scenario]);

  const setField = (field, value) => {
    if (field === 'operationRef') {
      // Operation/Shipment reference applies across all tabs of this operation
      setSheets((prev) => prev.map((s) => ({ ...s, operationRef: value })));
      return;
    }
    setScenario((prev) => ({ ...prev, [field]: value }));
  };

  const handleLoadPreset = async (presetId) => {
    let sourceList = savedScenarios;
    if (typeof fetch === 'function') {
      try {
        const res = await fetch('/api/comercio-exterior/costing-scenarios', { cache: 'no-store' });
        if (res.ok) {
          const json = await res.json().catch(() => null);
          if (json?.ok && Array.isArray(json.scenarios) && json.scenarios.length > 0) {
            sourceList = json.scenarios;
            setSavedScenarios(json.scenarios);
            try {
              localStorage.setItem(STORAGE_KEY, JSON.stringify(json.scenarios));
            } catch {}
          }
        }
      } catch {
        // Fallback to in-memory list
      }
    }
    const found = sourceList.find((s) => s.id === presetId);
    if (found) {
      applyCloudScenarioToWorkspace(found, { preserveActiveTab: false, notify: false });
      showToast(
        `Cargado ejercicio: ${found.title}${found.savedBy ? ` (último guardado: ${found.savedBy})` : ''}`
      );
    }
  };

  // Adds a new blank sheet tab to the right of current tabs
  const handleAddBlankTab = () => {
    const id = `TAB-${Date.now().toString().slice(-5)}`;
    const blank = createBlankSheet(id, scenario.operationRef || '');
    setSheets((prev) => [...prev, blank]);
    setActiveSheetId(id);
    showToast('Nueva pestaña en blanco agregada');
  };

  // Starts a completely fresh operation with 1 blank tab
  const handleNewBlank = () => {
    const id = `COT-${Date.now().toString().slice(-5)}`;
    const blank = createBlankSheet(id, '');
    setSheets([blank]);
    setActiveSheetId(id);
    showToast('Nuevo ejercicio en blanco listo para capturar');
  };

  const handleCloseTab = (tabId) => {
    if (sheets.length <= 1) {
      handleNewBlank();
      return;
    }
    setSheets((prev) => {
      const remaining = prev.filter((s) => s.id !== tabId);
      if (activeSheetId === tabId && remaining.length > 0) {
        setActiveSheetId(remaining[remaining.length - 1].id);
      }
      return remaining;
    });
  };

  const handleSaveScenario = async () => {
    try {
      const cleanSheets = stripRedundantBlankSheets(sheets);
      if (cleanSheets.length !== sheets.length) {
        setSheets(cleanSheets);
        if (!cleanSheets.some((s) => s.id === activeSheetId)) {
          setActiveSheetId(cleanSheets[0].id);
        }
      }
      const activeForSave = cleanSheets.find((s) => s.id === activeSheetId) || cleanSheets[0] || scenario;
      const workbookId = activeForSave.operationRef
        ? `OP-${activeForSave.operationRef.trim()}`
        : activeForSave.id;
      const workbookTitle =
        activeForSave.operationRef && activeForSave.title
          ? `${activeForSave.operationRef} (${cleanSheets.length} ${cleanSheets.length === 1 ? 'pestaña' : 'pestañas'})`
          : activeForSave.title || `Ejercicio (${cleanSheets.length} pestañas)`;
      const toSave = {
        ...cloneScenario(activeForSave),
        id: workbookId,
        title: workbookTitle,
        sheets: cleanSheets.map((s) => cloneScenario(s)),
        updatedAt: new Date().toISOString(),
      };
      const next = [toSave, ...savedScenarios.filter((s) => s.id !== toSave.id)];
      setSavedScenarios(next);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {}

      if (typeof fetch === 'function') {
        try {
          const res = await fetch('/api/comercio-exterior/costing-scenarios', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'upsert', scenario: toSave }),
          });
          const json = await res.json().catch(() => null);
          if (res.ok && json?.ok && Array.isArray(json.scenarios)) {
            setSavedScenarios(json.scenarios);
            const persistedItem = json.scenarios.find((s) => String(s?.id) === String(toSave.id));
            if (persistedItem?.updatedAt) {
              lastLocalEditAtRef.current = Date.parse(persistedItem.updatedAt) || Date.now();
            }
            try {
              localStorage.setItem(STORAGE_KEY, JSON.stringify(json.scenarios));
            } catch {}
            showToast(
              `Guardado en la nube "${workbookTitle}" (${cleanSheets.length} pestaña(s) · visible para todos los admins)`
            );
            return;
          }
        } catch {
          // Keep local save fallback below
        }
      }

      showToast(`Guardado "${workbookTitle}" con ${cleanSheets.length} pestaña(s)`);
    } catch {
      showToast('No se pudo guardar el ejercicio');
    }
  };

  const handleDuplicateScenario = () => {
    const copyId = `TAB-${Date.now().toString().slice(-5)}`;
    const nextTitle = nextSequentialReference(scenario.title, sheets.length + 1);
    const copy = {
      ...cloneScenario(scenario),
      id: copyId,
      title: nextTitle,
    };
    setSheets((prev) => [...prev, copy]);
    setActiveSheetId(copyId);
    showToast(`Nueva pestaña "${nextTitle}" creada a partir de la actual`);
  };

  const handleExportExcel = async () => {
    setExportingExcel(true);
    try {
      const buffer = await generateImportCostingWorkbookBuffer(sheets);
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const opPart = (scenario.operationRef || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
      const refPart = (scenario.title || 'Importacion').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
      const fileName = `Costos_${opPart ? `${opPart}_` : ''}${refPart}.xlsx`;

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      showToast(`Archivo Excel "${fileName}" descargado con ${sheets.length} pestaña(s)`);
    } catch (err) {
      showToast('Error al generar el archivo Excel: ' + (err?.message || ''));
    } finally {
      setExportingExcel(false);
    }
  };

  const handleTariffSelect = (tariffId) => {
    if (tariffId === 'manual') {
      setField('inlandTariffId', 'manual');
      return;
    }
    const found = dynamicInlandTariffs.find((t) => t.id === tariffId);
    if (!found) {
      setField('inlandTariffId', 'manual');
      return;
    }
    setScenario((prev) => ({
      ...prev,
      inlandTariffId: tariffId,
      inlandFreightMxn: String(found.amountSinIva),
    }));
  };

  const updateLine = (lineId, field, value) => {
    setScenario((prev) => ({
      ...prev,
      lines: prev.lines.map((l) => (l.id === lineId ? { ...l, [field]: value } : l)),
    }));
  };

  const removeLine = (lineId) => {
    setScenario((prev) => ({
      ...prev,
      lines: prev.lines.filter((l) => l.id !== lineId),
    }));
  };

  const addCatalogProductById = (catalogId) => {
    const prod = products.find((p) => String(p.id) === String(catalogId));
    if (!prod) return;
    const family = inferProductFamily(prod.name, prod.category);
    const customs = extractProductCustoms(prod);
    const catalogIgi =
      prod.igi_rate != null && prod.igi_rate !== ''
        ? String(prod.igi_rate)
        : customs.igi_rate;
    const catalogFraction =
      prod.tariff_fraction != null && prod.tariff_fraction !== ''
        ? String(prod.tariff_fraction)
        : customs.tariff_fraction;
    const catalogCbm =
      prod.unit_cbm != null && prod.unit_cbm !== '' && Number(prod.unit_cbm) > 0
        ? String(prod.unit_cbm)
        : customs.unit_cbm;
    const catalogFobUsd =
      prod.fob_price_usd != null && prod.fob_price_usd !== '' && Number(prod.fob_price_usd) > 0
        ? String(prod.fob_price_usd)
        : '';

    setScenario((prev) => {
      // If there's an inactive (qty 0) row with the same SKU, activate it first
      const zeroIdx = prev.lines.findIndex(
        (l) =>
          (Number(l.quantity) || 0) <= 0 &&
          prod.sku &&
          String(l.sku).toUpperCase() === String(prod.sku).toUpperCase()
      );
      if (zeroIdx !== -1) {
        const updated = [...prev.lines];
        updated[zeroIdx] = {
          ...updated[zeroIdx],
          name: prod.name || updated[zeroIdx].name,
          category: family,
          fraction: catalogFraction || updated[zeroIdx].fraction || '',
          igiRate: catalogIgi !== '' ? catalogIgi : updated[zeroIdx].igiRate ?? '',
          unitCbm: catalogCbm || updated[zeroIdx].unitCbm || '',
          quantity: '100',
          price:
            catalogFobUsd ||
            (Number(updated[zeroIdx].price) > 0 ? updated[zeroIdx].price : '10.00'),
          salePriceMxn: prod.price ? String(prod.price) : updated[zeroIdx].salePriceMxn || '500',
        };
        return { ...prev, lines: updated };
      }

      const newLine = {
        id: `${prod.id}-${Date.now().toString().slice(-4)}`,
        sku: prod.sku || 'SKU',
        supplierSku: prod.supplier_sku || '',
        name: prod.name || 'Producto',
        category: family,
        fraction: catalogFraction,
        quantity: '100',
        price: catalogFobUsd || '10.00',
        salePriceMxn: prod.price ? String(prod.price) : '500',
        igiRate: catalogIgi,
        unitCbm: catalogCbm,
      };
      return { ...prev, lines: [...prev.lines, newLine] };
    });
    setSelectedCatalogId('');
    if (catalogIgi === '' || !catalogFraction) {
      showToast(
        `SKU ${prod.sku || prod.name} agregado — captura su Fracción Arancelaria e IGI % en Catálogo o en la fila`
      );
    } else {
      showToast(
        `SKU ${prod.sku || prod.name} agregado (Fracción ${catalogFraction} · IGI ${catalogIgi}%)`
      );
    }
  };

  const addCatalogProduct = () => {
    if (!selectedCatalogId) return;
    addCatalogProductById(selectedCatalogId);
  };

  const addCustomLine = () => {
    const newLine = {
      id: `custom-${Date.now().toString().slice(-4)}`,
      sku: `SKU-${scenario.lines.length + 1}`,
      supplierSku: '',
      name: 'NUEVO PRODUCTO',
      category: 'MERCANCÍA GENERAL',
      fraction: '',
      quantity: '100',
      price: '15.00',
      salePriceMxn: '700',
      igiRate: '',
      unitCbm: '',
    };
    setScenario((prev) => ({ ...prev, lines: [...prev.lines, newLine] }));
    showToast('Nueva partida agregada — captura su % de IGI y Fracción Arancelaria');
  };

  const updateAgencyExpense = (expId, field, value) => {
    setScenario((prev) => ({
      ...prev,
      agencyExpenses: prev.agencyExpenses.map((e) =>
        e.id === expId ? { ...e, [field]: value } : e
      ),
    }));
  };

  const addAgencyExpense = () => {
    setScenario((prev) => ({
      ...prev,
      agencyExpenses: [
        ...prev.agencyExpenses,
        {
          id: `ag-${Date.now().toString().slice(-4)}`,
          name: 'CARGO ADICIONAL / DEMORAS',
          amount: '0',
          basis: 'value',
        },
      ],
    }));
  };

  const removeAgencyExpense = (expId) => {
    setScenario((prev) => ({
      ...prev,
      agencyExpenses: prev.agencyExpenses.filter((e) => e.id !== expId),
    }));
  };

  const applyExtractedProformaFields = (fields = {}, sourceFileName = '') => {
    const validEntries = Object.entries(fields).filter(
      ([, val]) => val !== '' && val != null && !(Array.isArray(val) && val.length === 0)
    );
    if (validEntries.length === 0) {
      showToast('No se detectaron campos automáticos en el archivo; puedes capturarlos manualmente');
      return;
    }
    // Maps any legacy non-prefixed keys to declared* so documentary (expected) fields are NEVER overwritten
    const keyMap = {
      blNumber: 'declaredBlNumber',
      containers: 'declaredContainers',
      invoiceNumber: 'declaredInvoiceNumber',
      coveNumber: 'declaredCoveNumber',
      mnvaFolio: 'declaredMnvaFolio',
      invoiceDate: 'declaredInvoiceDate',
      incoterm: 'declaredIncoterm',
      supplierName: 'declaredSupplierName',
      supplierTaxId: 'declaredSupplierTaxId',
      supplierAddress: 'declaredSupplierAddress',
    };
    const timestamp = new Date().toLocaleTimeString('es-MX', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    setScenario((prev) => {
      // First clear all previous declared* proforma fields so the new proforma completely replaces the old one
      // while preserving 100% of documentary (expected) fields
      const next = {
        ...prev,
        declaredEntryDate: '',
        declaredPaymentDate: '',
        declaredTdcPedimento: '',
        declaredValorDolares: '',
        declaredValorAduanaMxn: '',
        declaredValorComercialMxn: '',
        declaredFleteMxn: '',
        declaredSeguroMxn: '',
        declaredObsFleteUsd: '',
        declaredObsSeguroUsd: '',
        declaredCcMxn: '',
        declaredTotalLiquidationMxn: '',
        declaredGrossWeightKg: '',
        declaredPackages: '',
        declaredBlNumber: '',
        declaredContainers: '',
        declaredInvoiceNumber: '',
        declaredCoveNumber: '',
        declaredMnvaFolio: '',
        declaredInvoiceDate: '',
        declaredIncoterm: '',
        declaredValMonFactUsd: '',
        declaredSupplierName: '',
        declaredSupplierTaxId: '',
        declaredSupplierAddress: '',
        declaredVinculacion: '',
        declaredImporterName: '',
        declaredImporterRfc: '',
        declaredImporterAddress: '',
        declaredPartidas: [],
        lastProformaFileName: sourceFileName || 'Texto pegado',
        lastProformaLoadedAt: timestamp,
      };
      for (const [rawKey, val] of validEntries) {
        if (rawKey === 'declaredPartidas' && Array.isArray(val)) {
          next.declaredPartidas = val;
          continue;
        }
        const targetKey = keyMap[rawKey] || rawKey;
        next[targetKey] = String(val);
      }
      // If user hasn't typed an expected supplierAddress yet, auto-populate from /dashboard/fabricantes (manufacturerDirectory) when Tax ID or Name matches
      if (!String(next.supplierAddress || '').trim() && manufacturerDirectory.length > 0) {
        const refTax = String(next.supplierTaxId || next.declaredSupplierTaxId || '').toUpperCase().trim();
        const refName = String(next.supplierName || next.declaredSupplierName || '').toUpperCase().trim();
        const matched = manufacturerDirectory.find(
          (s) =>
            (s.taxId && refTax && refTax.includes(s.taxId.toUpperCase())) ||
            (refName &&
              refName.length >= 4 &&
              (refName.includes(s.shortName.toUpperCase()) || s.name.toUpperCase().includes(refName)))
        );
        if (matched && matched.address) {
          next.supplierAddress = matched.address;
          if (!String(next.supplierName || '').trim()) next.supplierName = matched.name;
          if (!String(next.supplierTaxId || '').trim() && matched.taxId) next.supplierTaxId = matched.taxId;
        }
      }
      if (!String(next.expectedVinculacion || '').trim()) {
        next.expectedVinculacion = 'NO';
      }
      return next;
    });
    showToast(
      `Proforma actualizada (${sourceFileName || 'texto'}): se reemplazó la proforma anterior y se cotejaron ${validEntries.length} bloque(s)`
    );
  };

  const handleSelectKnownSupplier = (supplierId) => {
    const found = manufacturerDirectory.find((s) => String(s.id) === String(supplierId));
    if (!found) return;
    setScenario((prev) => ({
      ...prev,
      supplierName: found.name,
      supplierTaxId: found.taxId || prev.supplierTaxId || '',
      supplierAddress: found.address || prev.supplierAddress || '',
      incoterm: found.defaultIncoterm || prev.incoterm || 'FOB',
      expectedVinculacion: prev.expectedVinculacion || 'NO',
    }));
    showToast(
      `Fabricante cargado desde catálogo: ${found.shortName}${found.zipCode ? ` (C.P. ${found.zipCode})` : ''}`
    );
  };

  const handleSaveSupplierToDb = async () => {
    const compName = String(scenario.supplierName || '').trim();
    const addr = String(scenario.supplierAddress || effectiveSupplierAddress || '').trim();
    const tax = String(scenario.supplierTaxId || '').trim();
    if (!compName) {
      showToast('Captura primero la Razón Social del Proveedor para guardarlo en Fabricantes');
      return;
    }
    setSavingSupplierToDb(true);
    try {
      const supabase = createClient();
      const existing = manufacturerDirectory.find(
        (m) =>
          (tax && m.taxId && m.taxId.toUpperCase() === tax.toUpperCase()) ||
          m.name.toUpperCase() === compName.toUpperCase() ||
          (m.shortName && compName.toUpperCase().includes(m.shortName.toUpperCase()))
      );
      const payload = {
        company_name: compName,
        name: compName,
        short_name: existing?.shortName || compName.split(/\s+/).slice(0, 2).join(' '),
        tax_id: tax || null,
        address: addr || null,
        default_incoterm: scenario.incoterm || 'FOB',
        type: 'manufacturer',
        is_active: true,
      };
      if (existing && existing.id && !existing.id.startsWith('local-')) {
        const { error } = await supabase.from('suppliers').update(payload).eq('id', existing.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('suppliers').insert(payload);
        if (error) throw error;
      }
      const { data: refreshed } = await supabase
        .from('suppliers')
        .select('*')
        .eq('type', 'manufacturer')
        .eq('is_active', true)
        .order('short_name');
      if (refreshed) {
        setManufacturerDirectory(normalizeManufacturersList(refreshed));
      }
      showToast('Fabricante y domicilio fiscal guardados en el módulo de Fabricantes');
    } catch (err) {
      showToast('No se pudo guardar en Fabricantes: ' + (err?.message || 'Error'));
    } finally {
      setSavingSupplierToDb(false);
    }
  };

  const handleSaveImporterProfile = async (updatedProfile) => {
    const merged = getDefaultImporterProfile({
      ...importerProfile,
      ...(updatedProfile || {}),
    });
    setImporterProfile(merged);
    let localOk = true;
    try {
      localStorage.setItem(IMPORTER_PROFILE_KEY, JSON.stringify(merged));
    } catch {
      localOk = false;
    }

    if (typeof fetch === 'function') {
      try {
        const res = await fetch('/api/comercio-exterior/importer-profile', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ profile: merged }),
        });
        const json = await res.json().catch(() => ({}));
        if (res.ok && json?.ok) {
          showToast('Datos fiscales, membrete y firma guardados en la nube (sincronizados en producción)');
          return;
        }
        showToast(
          localOk
            ? `Guardado en este navegador, pero falló respaldo en la nube: ${json?.error || res.status}`
            : `Error al guardar en la nube: ${json?.error || res.status}`
        );
        return;
      } catch {
        // Fallback below if network unavailable
      }
    }

    if (localOk) {
      showToast('Datos fiscales, membrete y firma del importador guardados');
    } else {
      showToast(
        'Advertencia: las imágenes son muy pesadas para guardar en navegador. Intenta con una imagen más ligera.'
      );
    }
  };

  const handleProformaFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingProforma(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch('/api/comercio-exterior/parse-proforma', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (data?.fields) {
        applyExtractedProformaFields(data.fields, file.name);
        setGlosaPanelOverrides({});
      } else {
        showToast(data?.error || 'No se pudo leer la proforma PDF');
      }
    } catch {
      showToast('Error al procesar el archivo de proforma');
    } finally {
      setUploadingProforma(false);
      e.target.value = '';
    }
  };

  const handleApplyPastedProforma = () => {
    if (!proformaPasteText.trim()) return;
    const fields = parseProformaText(proformaPasteText);
    applyExtractedProformaFields(fields, 'Texto pegado');
    setGlosaPanelOverrides({});
    setProformaPasteText('');
    setShowPasteProforma(false);
  };

  const handleClearGlosaFields = () => {
    setGlosaPanelOverrides({});
    setScenario((prev) => ({
      ...prev,
      pedimentoNumber: '',
      customsOffice: '',
      declaredEntryDate: '',
      declaredPaymentDate: '',
      declaredTdcPedimento: '',
      declaredValorDolares: '',
      declaredValorAduanaMxn: '',
      declaredValorComercialMxn: '',
      declaredFleteMxn: '',
      declaredSeguroMxn: '',
      declaredObsFleteUsd: '',
      declaredObsSeguroUsd: '',
      declaredCcMxn: '',
      declaredTotalLiquidationMxn: '',
      declaredGrossWeightKg: '',
      declaredPackages: '',
      declaredBlNumber: '',
      declaredContainers: '',
      declaredInvoiceNumber: '',
      declaredCoveNumber: '',
      declaredMnvaFolio: '',
      declaredInvoiceDate: '',
      declaredIncoterm: '',
      declaredValMonFactUsd: '',
      declaredSupplierName: '',
      declaredSupplierTaxId: '',
      declaredSupplierAddress: '',
      declaredVinculacion: '',
      declaredImporterRfc: '',
      declaredImporterAddress: '',
      declaredPartidas: [],
      glosaCustomNotes: '',
    }));
    showToast('Columnas de Proforma limpiadas (tus datos documentales se conservaron intactos)');
  };

  // Glosa discrepancies detection (Weight, Packages, Values, Transport, Invoice/COVE/Supplier, Partidas)
  const expectedWeight = Number(scenario.expectedGrossWeightKg) || 0;
  const declaredWeight = Number(scenario.declaredGrossWeightKg) || 0;
  const weightDiff = declaredWeight - expectedWeight;
  const hasWeightBoth =
    scenario.expectedGrossWeightKg !== '' &&
    scenario.expectedGrossWeightKg != null &&
    scenario.declaredGrossWeightKg !== '' &&
    scenario.declaredGrossWeightKg != null;
  const hasWeightDiscrepancy = hasWeightBoth && Math.abs(weightDiff) > 0.01;

  const expectedPkgs = Number(scenario.expectedPackages) || 0;
  const declaredPkgs = Number(scenario.declaredPackages) || 0;
  const hasPkgsBoth =
    scenario.expectedPackages !== '' &&
    scenario.expectedPackages != null &&
    scenario.declaredPackages !== '' &&
    scenario.declaredPackages != null;
  const hasPkgDiscrepancy = hasPkgsBoth && expectedPkgs !== declaredPkgs;

  const expectedLiquidation =
    Math.round(model.dtaMxn) +
    Math.round(model.prvMxn) +
    Math.round(model.ivaPrvMxn) +
    Math.round(model.totalIgiMxn) +
    Math.round(model.ivaImportacionMxn);

  const glosaValueChecks = useMemo(() => {
    const items = [
      {
        key: 'declaredTdcPedimento',
        label: 'Tipo de Cambio Pedimento (DOF)',
        expected: Number(scenario.tdcPedimento) || 0,
        declaredRaw: scenario.declaredTdcPedimento,
        tolerance: 0.0001,
        format: (v) => Number(v).toFixed(4),
      },
      {
        key: 'declaredValorDolares',
        label: 'Valor Dólares (USD)',
        expected: model.valorDolaresPedimento,
        declaredRaw: scenario.declaredValorDolares,
        tolerance: 0.5,
        format: (v) => fmtUsd(v),
      },
      {
        key: 'declaredValorAduanaMxn',
        label: 'Valor en Aduana (MXN)',
        expected: Math.round(model.valorAduanaMxn),
        declaredRaw: scenario.declaredValorAduanaMxn,
        tolerance: 2,
        format: (v) => fmtMxn(v, 0),
      },
      {
        key: 'declaredValorComercialMxn',
        label: 'Valor Comercial (MXN)',
        expected: Math.round(model.valorComercialPedimentoMxn),
        declaredRaw: scenario.declaredValorComercialMxn,
        tolerance: 2,
        format: (v) => fmtMxn(v, 0),
      },
      {
        key: 'declaredFleteMxn',
        label: 'Fletes Incrementables (MXN)',
        expected: Math.round(model.fletePedimentoMxn),
        declaredRaw: scenario.declaredFleteMxn,
        tolerance: 2,
        format: (v) => fmtMxn(v, 0),
      },
      {
        key: 'declaredSeguroMxn',
        label: 'Seguros / Otros Incr. (MXN)',
        expected: Math.round(model.otrosIncrPedimentoMxn),
        declaredRaw: scenario.declaredSeguroMxn,
        tolerance: 2,
        format: (v) => fmtMxn(v, 0),
      },
      {
        key: 'declaredObsFleteUsd',
        label: 'Flete en Observaciones Pág. 2 (USD)',
        expected: model.oceanPureUsd,
        declaredRaw: scenario.declaredObsFleteUsd,
        tolerance: 0.5,
        format: (v) => fmtUsd(v),
      },
      {
        key: 'declaredObsSeguroUsd',
        label: 'Seguro en Observaciones Pág. 2 (USD)',
        expected: model.insuranceUsd,
        declaredRaw: scenario.declaredObsSeguroUsd,
        tolerance: 0.5,
        format: (v) => fmtUsd(v),
      },
      {
        key: 'declaredCcMxn',
        label: 'Cuota Compensatoria (C.C.)',
        expected: 0,
        declaredRaw: scenario.declaredCcMxn,
        tolerance: 0.01,
        format: (v) => fmtMxn(v, 0),
      },
      {
        key: 'declaredTotalLiquidationMxn',
        label: 'Total Efectivo Liquidación (MXN)',
        expected: expectedLiquidation,
        declaredRaw: scenario.declaredTotalLiquidationMxn,
        tolerance: 5,
        format: (v) => fmtMxn(v, 0),
      },
    ];
    return items.map((item) => {
      const hasDeclared =
        item.declaredRaw !== '' && item.declaredRaw != null && Number.isFinite(Number(item.declaredRaw));
      const declaredNum = hasDeclared ? Number(item.declaredRaw) : null;
      const diff = hasDeclared ? declaredNum - item.expected : null;
      const isMismatch = hasDeclared && Math.abs(diff) > item.tolerance;
      return {
        ...item,
        hasDeclared,
        declaredNum,
        diff,
        isMismatch,
      };
    });
  }, [
    scenario.tdcPedimento,
    scenario.declaredTdcPedimento,
    scenario.declaredValorDolares,
    scenario.declaredValorAduanaMxn,
    scenario.declaredValorComercialMxn,
    scenario.declaredFleteMxn,
    scenario.declaredSeguroMxn,
    scenario.declaredObsFleteUsd,
    scenario.declaredObsSeguroUsd,
    scenario.declaredCcMxn,
    scenario.declaredTotalLiquidationMxn,
    model.valorDolaresPedimento,
    model.valorAduanaMxn,
    model.valorComercialPedimentoMxn,
    model.fletePedimentoMxn,
    model.otrosIncrPedimentoMxn,
    model.oceanPureUsd,
    model.insuranceUsd,
    expectedLiquidation,
  ]);

  // Helper to compare documentary text/number fields vs proforma declared fields
  const normalizeStr = (s) =>
    String(s || '')
      .toUpperCase()
      .replace(/[.,\s-]+/g, '')
      .trim();

  const normalizeContainerSet = (s) =>
    String(s || '')
      .toUpperCase()
      .split(/[,;\s]+/)
      .map((c) => c.trim())
      .filter(Boolean)
      .sort()
      .join(',');

  // Resolve effective expected supplier address (auto-falling back to manufacturerDirectory from /dashboard/fabricantes if user only typed supplierName or Tax ID)
  const effectiveSupplierAddress = useMemo(() => {
    const manual = String(scenario.supplierAddress || '').trim();
    if (manual) return manual;
    const refTax = String(scenario.supplierTaxId || '').toUpperCase().trim();
    const refName = String(scenario.supplierName || '').toUpperCase().trim();
    const matched = manufacturerDirectory.find(
      (s) =>
        (s.taxId && refTax && refTax.includes(s.taxId.toUpperCase())) ||
        (refName &&
          refName.length >= 4 &&
          (refName.includes(s.shortName.toUpperCase()) || s.name.toUpperCase().includes(refName)))
    );
    return matched ? matched.address : '';
  }, [scenario.supplierAddress, scenario.supplierTaxId, scenario.supplierName, manufacturerDirectory]);

  const glosaDocChecks = useMemo(() => {
    const compareText = (label, expRaw, decRaw, customCompare = null) => {
      const exp = String(expRaw ?? '').trim();
      const dec = String(decRaw ?? '').trim();
      if (!exp || !dec) {
        return { label, exp, dec, status: 'pending', isMismatch: false, isMatch: false };
      }
      const matches = customCompare
        ? customCompare(exp, dec)
        : normalizeStr(exp) === normalizeStr(dec);
      return {
        label,
        exp,
        dec,
        status: matches ? 'match' : 'mismatch',
        isMismatch: !matches,
        isMatch: matches,
      };
    };

    const transport = [
      {
        ...compareText('BL / Guía de Embarque', scenario.blNumber, scenario.declaredBlNumber),
        expKey: 'blNumber',
        decKey: 'declaredBlNumber',
        placeholder: '036SZH2610007',
      },
      {
        ...compareText(
          'Contenedores (CNT #)',
          scenario.containers,
          scenario.declaredContainers,
          (a, b) => normalizeContainerSet(a) === normalizeContainerSet(b)
        ),
        expKey: 'containers',
        decKey: 'declaredContainers',
        placeholder: 'HPCU5348463, WHSU6958796',
      },
      {
        label: 'Peso Bruto Total (kg)',
        exp: scenario.expectedGrossWeightKg ?? '',
        dec: scenario.declaredGrossWeightKg ?? '',
        expKey: 'expectedGrossWeightKg',
        decKey: 'declaredGrossWeightKg',
        isNumeric: true,
        status: !hasWeightBoth ? 'pending' : hasWeightDiscrepancy ? 'mismatch' : 'match',
        isMismatch: hasWeightDiscrepancy,
        isMatch: hasWeightBoth && !hasWeightDiscrepancy,
        diffText: hasWeightDiscrepancy
          ? `${weightDiff > 0 ? '+' : ''}${weightDiff.toLocaleString('es-MX')} kg`
          : '',
      },
      {
        label: 'Total de Bultos / Cajas',
        exp: scenario.expectedPackages ?? '',
        dec: scenario.declaredPackages ?? '',
        expKey: 'expectedPackages',
        decKey: 'declaredPackages',
        isNumeric: true,
        status: !hasPkgsBoth ? 'pending' : hasPkgDiscrepancy ? 'mismatch' : 'match',
        isMismatch: hasPkgDiscrepancy,
        isMatch: hasPkgsBoth && !hasPkgDiscrepancy,
        diffText: hasPkgDiscrepancy
          ? `${declaredPkgs - expectedPkgs > 0 ? '+' : ''}${declaredPkgs - expectedPkgs}`
          : '',
      },
    ];

    const valMonExp = model.totalGoodsUsd;
    const hasValMonDec =
      scenario.declaredValMonFactUsd !== '' &&
      scenario.declaredValMonFactUsd != null &&
      Number.isFinite(Number(scenario.declaredValMonFactUsd));
    const valMonDecNum = hasValMonDec ? Number(scenario.declaredValMonFactUsd) : null;
    const valMonDiff = hasValMonDec ? valMonDecNum - valMonExp : 0;
    const valMonMismatch = hasValMonDec && Math.abs(valMonDiff) > 0.5;

    // Order-independent factor comparison for Supplier Address (Art. 151 VI & 184-A Ley Aduanera)
    const supplierAddrCmp = compareAddressByFactors(
      effectiveSupplierAddress,
      scenario.declaredSupplierAddress
    );

    const commercial = [
      {
        ...compareText('No. de Factura Comercial', scenario.invoiceNumber, scenario.declaredInvoiceNumber),
        expKey: 'invoiceNumber',
        decKey: 'declaredInvoiceNumber',
        placeholder: 'CI2026910A9',
      },
      {
        ...compareText('Acuse COVE', scenario.coveNumber, scenario.declaredCoveNumber),
        expKey: 'coveNumber',
        decKey: 'declaredCoveNumber',
        placeholder: 'COVE268ENTX65',
      },
      {
        ...compareText(
          'Folio MVE (MNVA · RGCE 1.5.1)',
          scenario.mnvaFolio,
          scenario.declaredMnvaFolio
        ),
        expKey: 'mnvaFolio',
        decKey: 'declaredMnvaFolio',
        placeholder: 'MNVA270001234',
      },
      {
        ...compareText(
          'Fecha de Factura',
          scenario.invoiceDate,
          scenario.declaredInvoiceDate,
          areDatesEquivalent
        ),
        expKey: 'invoiceDate',
        decKey: 'declaredInvoiceDate',
        placeholder: 'DD/MM/YYYY',
      },
      {
        ...compareText('Incoterm', scenario.incoterm, scenario.declaredIncoterm),
        expKey: 'incoterm',
        decKey: 'declaredIncoterm',
        placeholder: 'FOB',
      },
      {
        label: 'Valor Moneda Factura (VAL. MON. USD)',
        exp: valMonExp.toFixed(2),
        dec: scenario.declaredValMonFactUsd ?? '',
        expKey: null, // Calculated automatically from active SKUs
        decKey: 'declaredValMonFactUsd',
        isNumeric: true,
        status: !hasValMonDec ? 'pending' : valMonMismatch ? 'mismatch' : 'match',
        isMismatch: valMonMismatch,
        isMatch: hasValMonDec && !valMonMismatch,
        diffText: valMonMismatch ? `${valMonDiff > 0 ? '+' : ''}${fmtUsd(valMonDiff)}` : '',
      },
      {
        ...compareText('Proveedor (Razón Social)', scenario.supplierName, scenario.declaredSupplierName),
        expKey: 'supplierName',
        decKey: 'declaredSupplierName',
        placeholder: 'GUANGDONG FREEMAN OUTDOOR CO., LTD.',
      },
      {
        ...compareText('ID Fiscal / Tax ID Proveedor', scenario.supplierTaxId, scenario.declaredSupplierTaxId),
        expKey: 'supplierTaxId',
        decKey: 'declaredSupplierTaxId',
        placeholder: '91441900684402018R',
      },
      {
        label: 'Domicilio Fiscal del Proveedor (Por Factores)',
        exp: effectiveSupplierAddress,
        dec: scenario.declaredSupplierAddress ?? '',
        expKey: 'supplierAddress',
        decKey: 'declaredSupplierAddress',
        placeholder: 'Building 2, Xiaohe Science Park, No.24, Daxin East Road... 523181',
        status: supplierAddrCmp.status,
        isMismatch: supplierAddrCmp.isMismatch,
        isMatch: supplierAddrCmp.isMatch,
        diffText: supplierAddrCmp.diffText,
        matchBadgeText: supplierAddrCmp.isMatch
          ? `✓ OK (${supplierAddrCmp.matchedCount}/${supplierAddrCmp.expectedCount} factores)`
          : null,
        isCriticalAddress: true,
      },
      {
        ...compareText(
          'Vinculación Aduanal',
          scenario.expectedVinculacion ?? 'NO',
          scenario.declaredVinculacion
        ),
        expKey: 'expectedVinculacion',
        decKey: 'declaredVinculacion',
        placeholder: 'NO',
      },
    ];

    // Dynamic Importer verification (reads from configurable importerProfile or scenario)
    const expImporterName = String(
      scenario.expectedImporterName || importerProfile.name || ''
    ).trim();
    const expImporterRfc = normalizeStr(
      scenario.expectedImporterRfc || importerProfile.rfc || ''
    );
    const expImporterAddr = String(
      scenario.expectedImporterAddress || importerProfile.address || ''
    ).trim();

    const hasDecImporterRfc = Boolean(String(scenario.declaredImporterRfc || '').trim());
    const rfcMatch =
      expImporterRfc && hasDecImporterRfc
        ? normalizeStr(scenario.declaredImporterRfc) === expImporterRfc
        : null;
    const importerAddrCmp = compareAddressByFactors(
      expImporterAddr,
      scenario.declaredImporterAddress
    );
    const importerStatus =
      (!expImporterRfc || !hasDecImporterRfc) && importerAddrCmp.status === 'pending'
        ? 'pending'
        : rfcMatch === false || importerAddrCmp.isMismatch
        ? 'mismatch'
        : 'match';

    return {
      transport,
      commercial,
      importer: {
        status: importerStatus,
        isMatch: importerStatus === 'match',
        isMismatch: importerStatus === 'mismatch',
        expectedName: expImporterName,
        expectedRfc: expImporterRfc,
        expectedAddress: expImporterAddr,
        declaredRfc: scenario.declaredImporterRfc || '',
        declaredAddress: scenario.declaredImporterAddress || '',
        diffText:
          rfcMatch === false
            ? `RFC en proforma dice ${scenario.declaredImporterRfc}`
            : importerAddrCmp.diffText,
      },
    };
  }, [
    scenario.blNumber,
    scenario.declaredBlNumber,
    scenario.containers,
    scenario.declaredContainers,
    scenario.expectedGrossWeightKg,
    scenario.declaredGrossWeightKg,
    scenario.expectedPackages,
    scenario.declaredPackages,
    scenario.invoiceNumber,
    scenario.declaredInvoiceNumber,
    scenario.coveNumber,
    scenario.declaredCoveNumber,
    scenario.mnvaFolio,
    scenario.declaredMnvaFolio,
    scenario.invoiceDate,
    scenario.declaredInvoiceDate,
    scenario.incoterm,
    scenario.declaredIncoterm,
    scenario.declaredValMonFactUsd,
    scenario.supplierName,
    scenario.declaredSupplierName,
    scenario.supplierTaxId,
    scenario.declaredSupplierTaxId,
    effectiveSupplierAddress,
    scenario.declaredSupplierAddress,
    scenario.expectedVinculacion,
    scenario.declaredVinculacion,
    scenario.expectedImporterName,
    scenario.expectedImporterRfc,
    scenario.expectedImporterAddress,
    importerProfile.name,
    importerProfile.rfc,
    importerProfile.address,
    scenario.declaredImporterRfc,
    scenario.declaredImporterAddress,
    hasWeightBoth,
    hasWeightDiscrepancy,
    weightDiff,
    hasPkgsBoth,
    hasPkgDiscrepancy,
    declaredPkgs,
    expectedPkgs,
    model.totalGoodsUsd,
  ]);

  // Fraction-level reconciliation (handles 1 SKU split into 2+ partidas by container/COVE, or 2 SKUs with same fraction consolidated into 1 partida)
  const partidaReconciliation = useMemo(() => {
    const active = model.lines.filter((l) => l.qty > 0);
    const declaredList = Array.isArray(scenario.declaredPartidas) ? scenario.declaredPartidas : [];
    const activeCount = active.length;
    const decCount = declaredList.length;

    if (activeCount === 0 || decCount === 0 || activeCount === decCount) {
      return {
        isCountDifferent: false,
        isReconciledByFraction: false,
        activeCount,
        decCount,
        activeTotalQty: active.reduce((s, l) => s + l.qty, 0),
        declaredTotalQty: declaredList.reduce((s, p) => s + (Number(p.qty) || 0), 0),
        declaredByFraction: new Map(),
      };
    }

    const activeByFrac = new Map();
    let allActiveHaveFracAndIgi = true;
    for (const l of active) {
      const f = String(l.fraction || '').replace(/\D/g, '').slice(0, 8);
      if (!f || !l.hasIgi) {
        allActiveHaveFracAndIgi = false;
        break;
      }
      const cur = activeByFrac.get(f) || { qty: 0, igiRates: new Set(), lines: [] };
      cur.qty += l.qty;
      cur.igiRates.add(l.igiRatePct);
      cur.lines.push(l);
      activeByFrac.set(f, cur);
    }

    const declaredByFraction = new Map();
    let anyCcError = false;
    for (const p of declaredList) {
      const f = String(p.fraction || '').replace(/\D/g, '').slice(0, 8);
      if (p.ccMxn > 0) anyCcError = true;
      const cur = declaredByFraction.get(f) || { qty: 0, partidas: [], igiRates: new Set() };
      cur.qty += Number(p.qty) || 0;
      if (p.igiRate != null) cur.igiRates.add(p.igiRate);
      cur.partidas.push(p);
      declaredByFraction.set(f, cur);
    }

    let isReconciledByFraction = false;
    if (allActiveHaveFracAndIgi && !anyCcError && activeByFrac.size === declaredByFraction.size) {
      isReconciledByFraction = true;
      for (const [frac, expGroup] of activeByFrac.entries()) {
        const decGroup = declaredByFraction.get(frac);
        // Only auto-reconcile unambiguous 1-to-N (1 SKU split by container) or N-to-1 (N same-fraction SKUs consolidated into 1 partida).
        // Never auto-silence ambiguous N-to-M splits (e.g. 4 table SKUs vs 2 proforma partidas of the same fraction).
        const isUnambiguousMapping =
          expGroup.lines.length === decGroup?.partidas?.length ||
          expGroup.lines.length === 1 ||
          decGroup?.partidas?.length === 1;
        if (!decGroup || !isUnambiguousMapping || decGroup.qty !== expGroup.qty) {
          isReconciledByFraction = false;
          break;
        }
        // Check every declared partida in this fraction has a matching IGI rate
        for (const decRate of decGroup.igiRates) {
          const matchesAny = Array.from(expGroup.igiRates).some(
            (expRate) => Math.abs(expRate - decRate) < 0.01
          );
          if (!matchesAny) {
            isReconciledByFraction = false;
            break;
          }
        }
        if (!isReconciledByFraction) break;
      }
    }

    return {
      isCountDifferent: true,
      isReconciledByFraction,
      activeCount,
      decCount,
      activeTotalQty: active.reduce((s, l) => s + l.qty, 0),
      declaredTotalQty: declaredList.reduce((s, p) => s + (Number(p.qty) || 0), 0),
      declaredByFraction,
    };
  }, [model.lines, scenario.declaredPartidas]);

  // Partida-by-Partida comparison (Catalog active SKUs vs Page 2 declaredPartidas)
  const partidaComparisons = useMemo(() => {
    const active = model.lines.filter((l) => l.qty > 0);
    const declaredList = Array.isArray(scenario.declaredPartidas) ? scenario.declaredPartidas : [];

    // Smart greedy 1-to-1 matching for multi-SKU / PRO mixed containers (handles arbitrary N SKUs in any row order)
    const claimedDeclaredIdx = new Set();
    const matchedDeclaredForLine = new Array(active.length).fill(null);

    if (!partidaReconciliation.isReconciledByFraction && declaredList.length > 0) {
      // Pass 1: exact (fraction + qty) match regardless of sequence order
      active.forEach((line, idx) => {
        const cleanExpFrac = String(line.fraction || '').replace(/\D/g, '').slice(0, 8);
        if (!cleanExpFrac) return;
        const foundIdx = declaredList.findIndex((p, pIdx) => {
          if (claimedDeclaredIdx.has(pIdx)) return false;
          const cleanDecFrac = String(p.fraction || '').replace(/\D/g, '').slice(0, 8);
          return cleanDecFrac === cleanExpFrac && p.qty === line.qty;
        });
        if (foundIdx !== -1) {
          claimedDeclaredIdx.add(foundIdx);
          matchedDeclaredForLine[idx] = declaredList[foundIdx];
        }
      });

      // Pass 2: fallback to same index if unclaimed, else unclaimed same-fraction, else next unclaimed
      active.forEach((line, idx) => {
        if (matchedDeclaredForLine[idx]) return;
        const cleanExpFrac = String(line.fraction || '').replace(/\D/g, '').slice(0, 8);
        if (idx < declaredList.length && !claimedDeclaredIdx.has(idx)) {
          claimedDeclaredIdx.add(idx);
          matchedDeclaredForLine[idx] = declaredList[idx];
          return;
        }
        const sameFracIdx = cleanExpFrac
          ? declaredList.findIndex(
              (p, pIdx) =>
                !claimedDeclaredIdx.has(pIdx) &&
                String(p.fraction || '').replace(/\D/g, '').slice(0, 8) === cleanExpFrac
            )
          : -1;
        if (sameFracIdx !== -1) {
          claimedDeclaredIdx.add(sameFracIdx);
          matchedDeclaredForLine[idx] = declaredList[sameFracIdx];
          return;
        }
        const anyIdx = declaredList.findIndex((_, pIdx) => !claimedDeclaredIdx.has(pIdx));
        if (anyIdx !== -1) {
          claimedDeclaredIdx.add(anyIdx);
          matchedDeclaredForLine[idx] = declaredList[anyIdx];
        }
      });
    }

    return active.map((line, idx) => {
      const cleanExpFrac = String(line.fraction || '').replace(/\D/g, '').slice(0, 8);
      const fracGroup =
        partidaReconciliation.isReconciledByFraction && cleanExpFrac
          ? partidaReconciliation.declaredByFraction.get(cleanExpFrac)
          : null;

      // When 1 SKU in Cotizador is legitimately split across 2+ partidas of the same fraction (e.g. per container),
      // synthesize a reconciled composite entry showing the sum & split breakdown
      let decPartida = null;
      let splitBreakdown = null;
      if (fracGroup && fracGroup.partidas.length > 0) {
        const sameFracActiveCount = active.filter(
          (l) => String(l.fraction || '').replace(/\D/g, '').slice(0, 8) === cleanExpFrac
        ).length;
        if (sameFracActiveCount === 1) {
          const first = fracGroup.partidas[0];
          decPartida = {
            ...first,
            qty: fracGroup.qty,
            ccMxn: fracGroup.partidas.reduce((s, p) => s + (Number(p.ccMxn) || 0), 0),
            nom:
              Array.from(new Set(fracGroup.partidas.map((p) => p.nom).filter(Boolean))).join(', ') ||
              first.nom,
          };
          if (fracGroup.partidas.length > 1) {
            splitBreakdown = fracGroup.partidas
              .map((p) => `#${p.seq}: ${(p.qty ?? 0).toLocaleString('es-MX')}`)
              .join(' + ');
          }
        } else {
          // Multiple SKUs in Cotizador sharing 1 consolidated partida in Proforma
          const first = fracGroup.partidas[0];
          decPartida = {
            ...first,
            qty: line.qty,
            ccMxn: fracGroup.partidas.reduce((s, p) => s + (Number(p.ccMxn) || 0), 0),
          };
          splitBreakdown = `Consolidada en proforma (${fracGroup.qty.toLocaleString('es-MX')} PZA total fracc.)`;
        }
      } else {
        decPartida = matchedDeclaredForLine[idx] || null;
      }

      const cleanDecFrac = decPartida ? String(decPartida.fraction || '').replace(/\D/g, '').slice(0, 8) : '';

      const fracMatch = cleanExpFrac && cleanDecFrac ? cleanExpFrac === cleanDecFrac : null;
      const qtyMatch = decPartida && decPartida.qty != null ? line.qty === decPartida.qty : null;
      const igiMatch =
        line.hasIgi && decPartida && decPartida.igiRate != null
          ? Math.abs(line.igiRatePct - decPartida.igiRate) < 0.01
          : null;
      const hasCcError = decPartida && decPartida.ccMxn > 0;

      const hasAllProformaData = decPartida != null;
      const isMatch =
        hasAllProformaData &&
        fracMatch === true &&
        qtyMatch === true &&
        igiMatch === true &&
        !hasCcError;
      const isMismatch =
        hasAllProformaData &&
        (fracMatch === false || qtyMatch === false || igiMatch === false || hasCcError);

      return {
        seq: idx + 1,
        line,
        decPartida,
        splitBreakdown,
        cleanExpFrac,
        cleanDecFrac,
        fracMatch,
        qtyMatch,
        igiMatch,
        hasCcError,
        isMatch,
        isMismatch,
      };
    });
  }, [model.lines, scenario.declaredPartidas, partidaReconciliation]);

  const partidaCountMismatch = useMemo(() => {
    if (!partidaReconciliation.isCountDifferent || partidaReconciliation.isReconciledByFraction) {
      return null;
    }
    return {
      activeCount: partidaReconciliation.activeCount,
      decCount: partidaReconciliation.decCount,
      activeTotalQty: partidaReconciliation.activeTotalQty,
      declaredTotalQty: partidaReconciliation.declaredTotalQty,
    };
  }, [partidaReconciliation]);

  const allChecksStats = useMemo(() => {
    const valueMatched = glosaValueChecks.filter((c) => c.hasDeclared && !c.isMismatch).length;
    const valueMismatched = glosaValueChecks.filter((c) => c.isMismatch).length;
    const docAll = [...glosaDocChecks.transport, ...glosaDocChecks.commercial];
    const docMatched = docAll.filter((c) => c.isMatch).length + (glosaDocChecks.importer?.isMatch ? 1 : 0);
    const docMismatched =
      docAll.filter((c) => c.isMismatch).length + (glosaDocChecks.importer?.isMismatch ? 1 : 0);
    const partMatched = partidaComparisons.filter((p) => p.isMatch).length;
    const partMismatched =
      partidaComparisons.filter((p) => p.isMismatch).length + (partidaCountMismatch ? 1 : 0);

    return {
      totalMatched: valueMatched + docMatched + partMatched,
      totalMismatched:
        valueMismatched +
        docMismatched +
        partMismatched +
        (model.fractionPendingSkus?.length || 0) +
        (model.igiPendingSkus?.length || 0),
    };
  }, [
    glosaValueChecks,
    glosaDocChecks,
    partidaComparisons,
    partidaCountMismatch,
    model.fractionPendingSkus,
    model.igiPendingSkus,
  ]);

  const mveCrossAudit = useMemo(() => {
    const hasSignal =
      Boolean(scenario.linkedMve) ||
      Boolean(String(scenario.mnvaFolio || '').trim()) ||
      Boolean(String(scenario.declaredMnvaFolio || '').trim()) ||
      Number(scenario.declaredValorAduanaMxn) > 0;
    if (!hasSignal) return null;

    const ambMeta = {
      ...(scenario.linkedAmbienteMeta || {}),
      finalInvoiceTotalUsd:
        scenario.linkedAmbienteMeta?.finalInvoiceTotalUsd ||
        (model.totalGoodsUsd > 0 ? String(model.totalGoodsUsd.toFixed(2)) : ''),
      oceanFreightPureUsd:
        scenario.oceanFreightPureUsd !== '' && scenario.oceanFreightPureUsd != null
          ? scenario.oceanFreightPureUsd
          : scenario.linkedAmbienteMeta?.oceanFreightPureUsd || '',
      oceanCarrierChargesUsd:
        scenario.oceanCarrierChargesUsd !== '' && scenario.oceanCarrierChargesUsd != null
          ? scenario.oceanCarrierChargesUsd
          : scenario.linkedAmbienteMeta?.oceanCarrierChargesUsd || '',
      forwardingFeeUsd:
        scenario.forwardingFeeUsd !== '' && scenario.forwardingFeeUsd != null
          ? scenario.forwardingFeeUsd
          : scenario.linkedAmbienteMeta?.forwardingFeeUsd || '',
      insuranceUsd:
        scenario.insuranceUsd !== '' && scenario.insuranceUsd != null
          ? scenario.insuranceUsd
          : scenario.linkedAmbienteMeta?.insuranceUsd || '',
      vinculacion: scenario.expectedVinculacion || scenario.linkedAmbienteMeta?.vinculacion || 'NO',
    };

    const mveInput = {
      ...(scenario.linkedMve || {}),
      coveNumber: scenario.coveNumber || scenario.linkedMve?.coveNumber || '',
      mnvaFolio: scenario.mnvaFolio || scenario.linkedMve?.mnvaFolio || '',
    };

    const summary = computeMveSummary({
      ambiente: ambMeta,
      mve: mveInput,
      fallbackExchangeRate:
        Number(scenario.tdcPedimento) || Number(scenario.declaredTdcPedimento) || 0,
      fallbackInvoiceUsd: model.totalGoodsUsd,
      importerProfile,
    });

    const audit = crossAuditMveAgainstProforma({
      mveSummary: summary,
      proforma: scenario,
      ambiente: ambMeta,
    });
    return { summary, ...audit };
  }, [
    scenario,
    model.totalGoodsUsd,
    importerProfile,
  ]);

  const glosaDecision = useMemo(
    () =>
      evaluateGlosaDecision({
        scenario,
        glosaValueChecks,
        glosaDocChecks,
        partidaComparisons,
        partidaCountMismatch,
        fractionPendingSkus: model.fractionPendingSkus,
        igiPendingSkus: model.igiPendingSkus,
        mveCrossAudit,
        allChecksStats,
        expectedLiquidation,
        expectedWeight,
        declaredWeight,
        expectedPkgs,
        declaredPkgs,
        fmtMxn,
      }),
    [
      scenario,
      glosaValueChecks,
      glosaDocChecks,
      partidaComparisons,
      partidaCountMismatch,
      model.fractionPendingSkus,
      model.igiPendingSkus,
      mveCrossAudit,
      allChecksStats,
      expectedLiquidation,
      expectedWeight,
      declaredWeight,
      expectedPkgs,
      declaredPkgs,
    ]
  );

  const hasAnyGlosaIssue = glosaDecision.status === 'rejected';
  const glosaCommentsText = glosaDecision.instructionsText;

  const glosaPanelStats = useMemo(() => {
    const hasHeader = Boolean(
      String(scenario.pedimentoNumber || '').trim() && String(scenario.customsOffice || '').trim()
    );
    const header = {
      ok: hasHeader ? 1 : 0,
      pending: hasHeader ? 0 : 1,
      errors: 0,
    };
    const values = {
      ok: glosaValueChecks.filter((c) => c.hasDeclared && !c.isMismatch).length,
      pending: glosaValueChecks.filter((c) => !c.hasDeclared).length,
      errors: glosaValueChecks.filter((c) => c.isMismatch).length,
    };
    const transport = {
      ok: glosaDocChecks.transport.filter((r) => r.isMatch).length,
      pending: glosaDocChecks.transport.filter((r) => r.status === 'pending').length,
      errors: glosaDocChecks.transport.filter((r) => r.isMismatch).length,
    };
    const commercial = {
      ok:
        glosaDocChecks.commercial.filter((r) => r.isMatch).length +
        (glosaDocChecks.importer?.isMatch ? 1 : 0),
      pending:
        glosaDocChecks.commercial.filter((r) => r.status === 'pending').length +
        (glosaDocChecks.importer?.status === 'pending' ? 1 : 0),
      errors:
        glosaDocChecks.commercial.filter((r) => r.isMismatch).length +
        (glosaDocChecks.importer?.isMismatch ? 1 : 0),
    };
    const mve = mveCrossAudit
      ? {
          ok: mveCrossAudit.checks.filter((c) => c.status === 'matches').length,
          pending: mveCrossAudit.checks.filter((c) => c.status !== 'matches' && c.status !== 'differs')
            .length,
          errors: mveCrossAudit.mismatches.length,
        }
      : { ok: 0, pending: 0, errors: 0 };
    const partidas = {
      ok: partidaComparisons.filter((p) => p.isMatch).length,
      pending: partidaComparisons.filter((p) => !p.decPartida).length,
      errors:
        partidaComparisons.filter((p) => p.isMismatch).length +
        (partidaCountMismatch ? 1 : 0) +
        (model.fractionPendingSkus?.length || 0) +
        (model.igiPendingSkus?.length || 0),
    };
    return {
      header,
      values,
      transport,
      commercial,
      mve,
      partidas,
      summary: {
        ok: allChecksStats.totalMatched,
        errors: allChecksStats.totalMismatched + mve.errors,
        pending: values.pending + transport.pending + commercial.pending + partidas.pending,
      },
    };
  }, [
    scenario.pedimentoNumber,
    scenario.customsOffice,
    glosaValueChecks,
    glosaDocChecks,
    mveCrossAudit,
    partidaComparisons,
    partidaCountMismatch,
    model.fractionPendingSkus,
    model.igiPendingSkus,
    allChecksStats,
  ]);

  const isGlosaPanelOpen = (key) => {
    if (glosaPanelOverrides[key] !== undefined) return glosaPanelOverrides[key];
    const st = glosaPanelStats[key];
    if (!st) return true;
    if (st.errors > 0) return true;
    if (st.ok > 0 && st.pending === 0 && st.errors === 0) return false;
    return true;
  };

  const toggleGlosaPanel = (key) => {
    const currentlyOpen = isGlosaPanelOpen(key);
    setGlosaPanelOverrides((prev) => ({ ...prev, [key]: !currentlyOpen }));
  };

  const handleCopyGlosaText = () => {
    navigator.clipboard?.writeText(glosaCommentsText);
    setCopiedGlosa(true);
    setTimeout(() => setCopiedGlosa(false), 2000);
  };

  const visibleLines = hideZeroRows
    ? model.lines.filter((l) => l.qty > 0)
    : model.lines;

  const handleSendDispatchToQuoter = ({ po, supplier, ambiente, dispatch, poItems }) => {
    const baseRef = String(ambiente.customsBrokerRef || po.po_number || 'DESPACHO').replace(
      /-\d{2}$/,
      ''
    );
    const dispatchTitle = `${baseRef}${dispatch.dispatchCode || '-00'}`;
    const builtLines = (poItems || []).map((it, idx) => {
      const catProd = products.find((p) => p.id === it.product_id);
      const customs = catProd ? extractProductCustoms(catProd) : {};
      const skuCode = it.sku || catProd?.sku || `SKU-${idx + 1}`;
      const nameStr = it.name || catProd?.name || skuCode;
      const overrideQty =
        dispatch.skuQuantities && dispatch.skuQuantities[skuCode] != null
          ? dispatch.skuQuantities[skuCode]
          : it.quantity;
      return {
        id: `po-line-${it.id || idx}`,
        productId: it.product_id || null,
        sku: skuCode,
        supplierSku: catProd?.supplier_sku || '',
        name: nameStr,
        category: inferProductFamily(nameStr, catProd?.category || catProd?.family || ''),
        fraction: customs.tariff_fraction || catProd?.tariff_fraction || '',
        quantity: String(overrideQty || 0),
        price: String(it.unit_price_usd || 0),
        salePriceMxn: catProd?.price != null ? String(catProd.price) : '0',
        igiRate:
          customs.igi_rate !== '' && customs.igi_rate != null
            ? String(customs.igi_rate)
            : catProd?.igi_rate != null
            ? String(catProd.igi_rate)
            : '',
        unitCbm:
          customs.unit_cbm !== '' && customs.unit_cbm != null
            ? String(customs.unit_cbm)
            : catProd?.unit_cbm != null
            ? String(catProd.unit_cbm)
            : '',
      };
    });

    const newSheetId = `AMB-${po.id}-${dispatch.dispatchCode || '-00'}`;
    const dispatchClearance =
      ambiente.clearanceByScope?.[dispatch.dispatchCode] ||
      ambiente.clearanceByScope?.ALL ||
      {};
    const isLzcOffice = /510|l[aá]zaro/i.test(String(ambiente.customsOffice || ''));
    const resolvedTerminalId =
      dispatchClearance.terminalId || (isLzcOffice ? 'apm_lzc' : 'timsa_mzo');
    const dispatchCtrs = Math.max(
      1,
      (dispatch.containers || []).length ||
        countContainersFromLabel(dispatch.containerListStr).count ||
        2
    );
    const preloadedAgencyLines = buildRealisticBrokerExpenseLines({
      terminalId: resolvedTerminalId,
      terminalTariffs: importerProfile?.terminalTariffs || DEFAULT_TERMINAL_TARIFFS,
      containerCount: dispatchCtrs,
      includeVat: true,
    });
    const newSheet = {
      ...createBlankSheet(newSheetId, ambiente.operationNumber || po.po_number || ''),
      title: dispatchTitle,
      operationRef: ambiente.operationNumber || po.po_number || '',
      poNumber: po.po_number || '',
      customsOffice: ambiente.customsOffice || '160 · Manzanillo, Colima',
      budgetTerminalId: resolvedTerminalId,
      budgetContainerCount: String(dispatchCtrs),
      agencyExpensesIncludeVat: true,
      agencyExpenses: preloadedAgencyLines,
      invoiceNumber: ambiente.invoiceNumber || '',
      coveNumber: ambiente.mve?.coveNumber || '',
      mnvaFolio: ambiente.mve?.mnvaFolio || '',
      linkedMve: ambiente.mve ? JSON.parse(JSON.stringify(ambiente.mve)) : null,
      linkedAmbienteMeta: {
        finalInvoiceTotalUsd: ambiente.finalInvoiceTotalUsd || '',
        oceanFreightPureUsd: dispatch.allocatedOceanPureUsd
          ? String(dispatch.allocatedOceanPureUsd)
          : ambiente.oceanFreightPureUsd || '',
        oceanCarrierChargesUsd: dispatch.allocatedOceanCarrierUsd
          ? String(dispatch.allocatedOceanCarrierUsd)
          : ambiente.oceanCarrierChargesUsd || '',
        forwardingFeeUsd: ambiente.forwardingFeeUsd || '',
        insuranceUsd: dispatch.allocatedInsuranceUsd
          ? String(dispatch.allocatedInsuranceUsd)
          : ambiente.insuranceUsd || '',
        royaltiesUsd: ambiente.royaltiesUsd || '',
        commissionsUsd: ambiente.commissionsUsd || '',
        vinculacion: ambiente.vinculacion || 'NO',
        incoterm: ambiente.incoterm || 'FOB',
        invoiceDate: ambiente.invoiceDate || '',
        etdDate: ambiente.etdDate || '',
      },
      invoiceDate: ambiente.invoiceDate || '',
      incoterm: ambiente.incoterm || 'FOB',
      blNumber: ambiente.blNumber || '',
      containers: dispatch.containerListStr || '',
      expectedGrossWeightKg: dispatch.totalGrossWeightKg
        ? String(dispatch.totalGrossWeightKg)
        : '',
      expectedPackages: dispatch.totalPackages ? String(dispatch.totalPackages) : '',
      supplierName: supplier?.name || '',
      supplierTaxId: supplier?.taxId || '',
      supplierAddress: supplier?.address || ambiente.invoicePlaceOfIssue || '',
      expectedVinculacion: ambiente.vinculacion || 'NO',
      oceanFreightPureUsd: dispatch.allocatedOceanPureUsd
        ? String(dispatch.allocatedOceanPureUsd)
        : ambiente.oceanFreightPureUsd || '',
      oceanCarrierChargesUsd: dispatch.allocatedOceanCarrierUsd
        ? String(dispatch.allocatedOceanCarrierUsd)
        : ambiente.oceanCarrierChargesUsd || '',
      insuranceUsd: dispatch.allocatedInsuranceUsd
        ? String(dispatch.allocatedInsuranceUsd)
        : ambiente.insuranceUsd || '',
      inlandFreightMxn: ambiente.inlandFreightMxn || '',
      lines: builtLines,
    };

    const incomingOpKey = normalizeOpKey(ambiente.operationNumber || po.po_number || '');
    const incomingWorkbookId = ambiente.operationNumber
      ? `OP-${String(ambiente.operationNumber).trim()}`
      : po.po_number
      ? `OP-${String(po.po_number).trim()}`
      : '';

    setSheets((prev) => {
      // 1. Strip any empty "En blanco / Despacho 1" placeholder tabs so they never linger
      const realPrev = (prev || []).filter((s) => !isBlankCostingSheet(s));

      // 2. Keep ONLY tabs belonging to the SAME operation (prevent mixing e.g. Op51 tabs into Op53!)
      const sameOpPrev = incomingOpKey
        ? realPrev.filter((s) => {
            const sKey = normalizeOpKey(s.operationRef || '');
            return sKey === incomingOpKey || s.id === newSheetId;
          })
        : realPrev;

      let baseList = sameOpPrev;
      // 3. If switching from a different operation (e.g. Op51 -> Op53), hydrate Op53's own saved tabs if any exist
      if (baseList.length === 0 && incomingWorkbookId) {
        const savedTarget = (savedScenarios || []).find(
          (sc) =>
            String(sc?.id) === incomingWorkbookId ||
            normalizeOpKey(sc?.operationRef || '') === incomingOpKey
        );
        if (savedTarget && Array.isArray(savedTarget.sheets) && savedTarget.sheets.length > 0) {
          baseList = savedTarget.sheets
            .filter(
              (s) =>
                !isBlankCostingSheet(s) &&
                (!incomingOpKey || normalizeOpKey(s.operationRef || '') === incomingOpKey)
            )
            .map((s) => cloneScenario(s));
        }
      }

      const exists = baseList.some((s) => s.id === newSheetId);
      if (exists) {
        return baseList.map((s) => (s.id === newSheetId ? { ...s, ...newSheet } : s));
      }
      return [...baseList, newSheet];
    });
    setBudgetTerminalId(resolvedTerminalId);
    setBudgetContainerCount(String(dispatchCtrs));
    setActiveSheetId(newSheetId);
    setActiveModuleTab('quoter');
    showToast(`Despacho ${dispatchTitle} cargado en Cotizador con presupuesto real 2026 (${dispatchCtrs} cnt)`);
  };

  return (
    <div className="max-w-[1600px] mx-auto p-3 sm:p-5 space-y-4 text-slate-900">
      {toast && (
        <div className="fixed top-20 right-6 z-50 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold shadow-xl flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#8cc63f]" />
          <span>{toast}</span>
        </div>
      )}

      {/* SELECTOR DE MÓDULO: 1) TORRE DE CONTROL vs 2) COTIZADOR vs 3) PERFIL DEL IMPORTADOR */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-2 shadow-sm flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveModuleTab('ambiente')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer border-none ${
              activeModuleTab === 'ambiente'
                ? 'bg-[#6a9a04] text-white shadow-sm'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200/70'
            }`}
          >
            <Layers className="w-4 h-4" />
            <span>Torre de Control</span>
            <span
              className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${
                activeModuleTab === 'ambiente'
                  ? 'bg-white/20 text-white'
                  : 'bg-slate-200 text-slate-700'
              }`}
            >
              {purchaseOrders.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveModuleTab('quoter')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer border-none ${
              activeModuleTab === 'quoter'
                ? 'bg-slate-900 text-[#a3e635] shadow-sm'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200/70'
            }`}
          >
            <Calculator className="w-4 h-4" />
            <span>Cotizador</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveModuleTab('importer')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer border-none ${
              activeModuleTab === 'importer'
                ? 'bg-violet-700 text-white shadow-sm'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200/70'
            }`}
          >
            <Building2 className="w-4 h-4" />
            <span>Perfil del Importador</span>
          </button>
        </div>
        <span className="text-[11px] font-bold text-slate-500 px-2">
          {activeModuleTab === 'ambiente'
            ? 'Operaciones · Contenedores · Puerto · Expediente · Cartas · MVE'
            : activeModuleTab === 'importer'
            ? 'Datos Fiscales · Firma · Membrete · Marcas · Aduanas'
            : 'Landed Cost · Glosa de Proforma · Excel'}
        </span>
      </div>

      {activeModuleTab === 'ambiente' ? (
        <OperationAmbienteView
          purchaseOrders={livePurchaseOrders}
          onOrdersChange={setLivePurchaseOrders}
          manufacturers={manufacturerDirectory}
          products={products}
          importerFiscalProfile={importerProfile}
          onOpenImporterSettings={() => setActiveModuleTab('importer')}
          receptions={receptions}
          onSendDispatchToQuoter={handleSendDispatchToQuoter}
        />
      ) : activeModuleTab === 'importer' ? (
        <ImporterProfileSettingsView
          importerProfile={importerProfile}
          onSaveProfile={handleSaveImporterProfile}
          serviceSuppliers={liveServiceSuppliers}
          onRefreshServiceSuppliers={handleRefreshServiceSuppliers}
        />
      ) : (
        <>

      {/* 1. EXECUTIVE HEADER & SCENARIO BAR */}
      <header className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-[#6a9a04]/10 border border-[#6a9a04]/20 flex items-center justify-center text-[#6a9a04] shrink-0">
              <Globe className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-lg sm:text-xl font-black tracking-tight text-slate-900 m-0">
                  Cotizador de Importaciones y Revisión de Pedimento
                </h1>
                <span className="text-[10px] font-extrabold uppercase px-2.5 py-0.5 rounded-full bg-[#6a9a04]/10 text-[#6a9a04] border border-[#6a9a04]/20">
                  Modelo Dual Sincronizado
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5 m-0">
                Izquierda: Costo comercial aterrizado, CXU y margen por SKU · Derecha: Valor en aduana, contribuciones, gastos de agencia y glosa
              </p>
            </div>
          </div>

          {/* Live Operation Tabs & Workbook Controls */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Dynamic Sheet Tabs synced live with Referencia / Pedimento */}
            <div
              role="tablist"
              aria-label="Pestañas de la operación"
              className="inline-flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200"
            >
              {sheets.map((sheet, idx) => {
                const isActive = sheet.id === scenario.id;
                const isBlank = isBlankCostingSheet(sheet);
                const tabLabel =
                  (sheet.title || '').trim() || (isBlank ? 'En blanco' : `Despacho ${idx + 1}`);
                const canCloseTab = sheets.length > 1 || !isBlank;
                return (
                  <div
                    key={sheet.id}
                    className={`inline-flex items-center rounded-lg text-xs font-bold transition-all ${
                      isActive
                        ? 'bg-white text-[#6a9a04] shadow-sm border border-[#6a9a04]/20'
                        : 'bg-transparent text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setActiveSheetId(sheet.id)}
                      className="px-2.5 py-1.5 bg-transparent border-none cursor-pointer font-bold text-xs text-inherit max-w-[180px] truncate"
                      title={tabLabel}
                    >
                      {tabLabel}
                    </button>
                    {canCloseTab && (
                      <button
                        type="button"
                        onClick={() => handleCloseTab(sheet.id)}
                        className="pr-2 pl-0.5 py-1 bg-transparent border-none cursor-pointer text-slate-400 hover:text-rose-600 text-xs font-black"
                        title={`Cerrar pestaña ${tabLabel}`}
                        aria-label={`Cerrar pestaña ${tabLabel}`}
                      >
                        ×
                      </button>
                    )}
                  </div>
                );
              })}
              <button
                type="button"
                onClick={handleAddBlankTab}
                className="px-2 py-1 rounded-lg text-xs font-bold text-slate-500 hover:text-slate-900 hover:bg-white/60 bg-transparent border-none cursor-pointer"
                title="Agregar otra pestaña en blanco a esta operación"
              >
                + Pestaña
              </button>
            </div>

            {savedScenarios.length > 0 && (
              <select
                aria-label="Ejercicios guardados"
                value=""
                onChange={(e) => e.target.value && handleLoadPreset(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700"
              >
                <option value="">Ejercicios guardados ({savedScenarios.length})...</option>
                {savedScenarios.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.operationRef ? `${s.operationRef} · ` : ''}
                    {s.title}
                    {s.savedBy ? ` — ${s.savedBy}` : ''}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={handleNewBlank}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-slate-700 bg-slate-100 border border-slate-200 hover:bg-slate-200/70 cursor-pointer"
              title="Limpiar e iniciar una nueva operación desde cero"
            >
              <Plus className="w-3.5 h-3.5" /> Nuevo Ejercicio
            </button>

            <button
              type="button"
              onClick={handleDuplicateScenario}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 cursor-pointer"
              title="Crear nueva pestaña copiando esta hoja con el siguiente consecutivo (-01, -02)"
            >
              <Copy className="w-3.5 h-3.5" /> Duplicar
            </button>

            <button
              type="button"
              onClick={handleExportExcel}
              disabled={exportingExcel}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold text-emerald-900 bg-emerald-50 border border-emerald-300 hover:bg-emerald-100 cursor-pointer shadow-sm disabled:opacity-50"
              title="Descargar libro Excel (.xlsx) con todas las pestañas de esta operación, cuadro de precios y matriz de glosa"
            >
              <Download className="w-3.5 h-3.5 text-emerald-700" />
              <span>{exportingExcel ? 'Exportando...' : 'Exportar Excel (.xlsx)'}</span>
            </button>

            <button
              type="button"
              onClick={handleSaveScenario}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold text-white bg-[#6a9a04] hover:bg-[#5a8303] border-none cursor-pointer shadow-sm"
            >
              <Save className="w-3.5 h-3.5" /> Guardar
            </button>
          </div>
        </div>

        {/* Manual Operation / Pedimento Reference, 3 Exchange Rates & Allocation Method Bar */}
        <div className="pt-3 border-t border-slate-100 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-2">
            <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-1">
              Operación / Embarque
            </label>
            <input
              type="text"
              placeholder="Ej. OP-47/26"
              aria-label="Operación o embarque"
              value={scenario.operationRef || ''}
              onChange={(e) => setField('operationRef', e.target.value)}
              className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50/70 text-xs font-bold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#6a9a04]/30"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-1">
              Referencia / Pedimento
            </label>
            <input
              type="text"
              placeholder="Ej. MZ26-9883-00 (1er Full)"
              aria-label="Referencia o pedimento"
              value={scenario.title}
              onChange={(e) => setField('title', e.target.value)}
              className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50/70 text-xs font-bold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#6a9a04]/30"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">
              TDC COMPRA (Mercancía)
            </label>
            <input
              type="number"
              step="0.0001"
              value={scenario.tdcCompraGoods}
              onChange={(e) => setField('tdcCompraGoods', e.target.value)}
              className="w-full px-3 py-1.5 rounded-xl border border-emerald-300 bg-emerald-50/40 text-xs font-black text-slate-900 font-mono focus:bg-white focus:outline-none"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">
              TDC COMPRA 2 (Flete Mar.)
            </label>
            <input
              type="number"
              step="0.0001"
              value={scenario.tdcOceanFreight}
              onChange={(e) => setField('tdcOceanFreight', e.target.value)}
              className="w-full px-3 py-1.5 rounded-xl border border-blue-300 bg-blue-50/40 text-xs font-black text-slate-900 font-mono focus:bg-white focus:outline-none"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">
              TDC PEDIMENTO (Aduana)
            </label>
            <input
              type="number"
              step="0.0001"
              value={scenario.tdcPedimento}
              onChange={(e) => setField('tdcPedimento', e.target.value)}
              className="w-full px-3 py-1.5 rounded-xl border border-violet-300 bg-violet-50/40 text-xs font-black text-slate-900 font-mono focus:bg-white focus:outline-none"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-1">
              Enfoque de Prorrateo a CXU
            </label>
            <select
              value={scenario.allocationMode || 'hybrid_cbm'}
              onChange={(e) => setField('allocationMode', e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-xl border border-[#6a9a04]/40 bg-[#6a9a04]/5 text-xs font-bold text-slate-800 focus:outline-none"
            >
              <option value="hybrid_cbm">
                ★ Nuevo: IGI directo + Flete por m³
              </option>
              <option value="value_only">
                Tradicional: 100% por % Valor Comercial
              </option>
            </select>
          </div>
        </div>

        {/* Status banner explaining active allocation rule + Shared Executive KPI Strip + 3 Focused Subtabs */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200/80 text-[11px]">
          <div className="flex items-center gap-2 text-slate-700">
            <Info className="w-4 h-4 text-[#6a9a04] shrink-0" />
            {scenario.allocationMode === 'value_only' ? (
              <span>
                <strong>Prorrateo Tradicional activo:</strong> Todos los gastos e impuestos se reparten proporcionalmente al <strong>% de participación en el valor de compra</strong>.
              </span>
            ) : model.usedCbmAllocation ? (
              <span>
                <strong>Enfoque Nuevo activo (con m³ completos):</strong> El <strong>IGI</strong> se asigna directo a cada SKU y el <strong>Flete Marítimo, Nacional y Maniobras</strong> se reparten por <strong>% de m³ ({model.totalCbm.toFixed(2)} m³ totales)</strong>.
              </span>
            ) : (
              <span>
                <strong>Enfoque Nuevo activo:</strong> El <strong>IGI se asigna directo a cada SKU</strong> según su tasa. Como aún falta validar <strong>m³</strong> en {model.cbmPendingSkus.length} SKU(s) activos, el flete usa <strong>% de Valor Comercial</strong> como respaldo seguro.
              </span>
            )}
          </div>
          {activeQuoterTab === 'costeo' && (
            <button
              type="button"
              onClick={() => setHideZeroRows((v) => !v)}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600 hover:text-slate-900 bg-white px-2.5 py-1 rounded-lg border border-slate-200 cursor-pointer"
            >
              {hideZeroRows ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span>{hideZeroRows ? 'Mostrar SKUs en 0' : 'Ocultar SKUs en 0'}</span>
            </button>
          )}
        </div>

        {/* Tira Compartida de 4 Indicadores + 3 Subpestañas del Cotizador */}
        <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          {/* 3 Subpestañas enfocadas */}
          <div
            role="tablist"
            aria-label="Secciones del cotizador"
            className="flex flex-wrap items-center gap-1.5"
          >
            {[
              {
                id: 'costeo',
                label: 'Costeo y Aduana',
                icon: Calculator,
                badge: `${model.totalUnits.toLocaleString('es-MX')} pzas`,
                badgeTone: 'bg-slate-200/80 text-slate-700',
              },
              {
                id: 'precios',
                label: 'Precios y Rentabilidad',
                icon: TrendingUp,
                badge: fmtPct(model.overallMarginPct, 1),
                badgeTone:
                  model.overallMarginPct >= 20
                    ? 'bg-emerald-100 text-emerald-800'
                    : model.overallMarginPct > 0
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-slate-200/80 text-slate-700',
              },
              {
                id: 'glosa',
                label: 'Glosa de Proforma',
                icon: ShieldCheck,
                badge:
                  glosaDecision.status === 'rejected'
                    ? `⚠ ${glosaPanelStats.summary.errors} obs.`
                    : glosaDecision.status === 'approved'
                    ? `✓ ${glosaPanelStats.summary.ok} OK`
                    : 'Pendiente',
                badgeTone:
                  glosaDecision.status === 'rejected'
                    ? 'bg-rose-600 text-white'
                    : glosaDecision.status === 'approved'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-amber-100 text-amber-900',
              },
            ].map((tab) => {
              const Icon = tab.icon;
              const isActive = activeQuoterTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveQuoterTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black border cursor-pointer transition-all ${
                    isActive
                      ? 'bg-slate-900 text-[#a3e635] border-slate-900 shadow-xs'
                      : 'bg-slate-50 text-slate-700 border-slate-200/90 hover:bg-slate-100'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-black leading-none ${
                      isActive ? 'bg-white/15 text-white' : tab.badgeTone
                    }`}
                  >
                    {tab.badge}
                  </span>
                </button>
              );
            })}
          </div>

          {/* 4 Indicadores Ejecutivos Compartidos (visibles en las 3 subpestañas) */}
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
            <button
              type="button"
              onClick={() => setActiveQuoterTab('costeo')}
              className="px-2.5 py-1 rounded-xl bg-slate-900 text-white border border-slate-800 cursor-pointer text-left hover:bg-slate-800 transition-colors"
            >
              <span className="text-[9px] font-sans font-bold uppercase text-slate-400 block leading-none">
                Costo Aterrizado
              </span>
              <span className="font-black text-[#a3e635]">{fmtMxn(model.totalLandedCostMxn)}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveQuoterTab('precios')}
              className="px-2.5 py-1 rounded-xl bg-emerald-50 text-emerald-950 border border-emerald-200 cursor-pointer text-left hover:bg-emerald-100/70 transition-colors"
            >
              <span className="text-[9px] font-sans font-bold uppercase text-emerald-700 block leading-none">
                Utilidad ({fmtPct(model.overallMarginPct, 1)})
              </span>
              <span className="font-black">{fmtMxn(model.grossProfitMxn)}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveQuoterTab('costeo')}
              className="px-2.5 py-1 rounded-xl bg-amber-50 text-amber-950 border border-amber-200 cursor-pointer text-left hover:bg-amber-100/70 transition-colors"
            >
              <span className="text-[9px] font-sans font-bold uppercase text-amber-700 block leading-none">
                Fondeo Banco
              </span>
              <span className="font-black">{fmtMxn(model.totalBankFundingMxn)}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveQuoterTab('glosa')}
              className={`px-2.5 py-1 rounded-xl border cursor-pointer text-left transition-colors ${
                glosaDecision.status === 'rejected'
                  ? 'bg-rose-50 text-rose-900 border-rose-300 hover:bg-rose-100'
                  : glosaDecision.status === 'approved'
                  ? 'bg-emerald-50 text-emerald-900 border-emerald-300 hover:bg-emerald-100'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <span className="text-[9px] font-sans font-bold uppercase opacity-75 block leading-none">
                Glosa Proforma
              </span>
              <span className="font-sans font-black">
                {glosaDecision.status === 'rejected'
                  ? `⚠ ${glosaPanelStats.summary.errors} obs.`
                  : glosaDecision.status === 'approved'
                  ? '✓ Aprobada'
                  : 'Pendiente'}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* ===================================================================
          SUBPESTAÑA 1: COSTEO Y ADUANA (MODELO DUAL SINCRONIZADO)
         =================================================================== */}
      {activeQuoterTab === 'costeo' && (
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* ===================================================================
            LEFT PANEL (7 COLS): COSTOS COMERCIALES, PARTIDAS (CXU) Y RENTABILIDAD
           =================================================================== */}
        <div className="xl:col-span-7 space-y-4">
          {/* A) TOP COMMERCIAL SUMMARY BLOCK */}
          <section
            className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4"
            aria-label="Resumen de costo"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#6a9a04]">
                  Panel Izquierdo · Costeo Comercial
                </span>
                <h2 className="text-base font-black text-slate-900 m-0">
                  Costo Aterrizado y Rentabilidad del Embarque
                </h2>
              </div>
              <div className="flex items-center gap-2 text-xs font-bold text-slate-500">
                <Package className="w-4 h-4 text-[#6a9a04]" />
                <span>{model.totalUnits.toLocaleString('es-MX')} pzas totales</span>
              </div>
            </div>

            {/* 4 Executive KPI Cards (NIF C-4 / IAS 2: Pure SIN IVA Profitability + Separate Treasury Cash Flow) */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl bg-slate-900 text-white p-3.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-300 m-0">
                  COSTO TOTAL ATERRIZADO
                </p>
                <p className="text-base sm:text-lg font-black font-mono mt-1 m-0 text-[#a3e635]">
                  {fmtMxn(model.totalLandedCostMxn)}
                </p>
                <p className="text-[10px] text-slate-300 mt-0.5 m-0">NIF C-4 · 100% sin IVA</p>
              </div>

              <div className="rounded-xl bg-emerald-50/80 border border-emerald-200 p-3.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 m-0">
                  {model.salePricesIncludeVat ? 'VENTA NETA (SIN IVA)' : 'VENTA TOTAL ESTIMADA'}
                </p>
                <p className="text-base sm:text-lg font-black font-mono mt-1 m-0 text-emerald-950">
                  {fmtMxn(model.totalSaleMxn)}
                </p>
                <p className="text-[10px] text-emerald-700 mt-0.5 m-0">
                  {model.salePricesIncludeVat
                    ? `Cobranza c/IVA: ${fmtMxn(model.totalSaleGrossMxn)}`
                    : 'Ingreso esperado'}
                </p>
              </div>

              <div className="rounded-xl bg-[#6a9a04]/10 border border-[#6a9a04]/30 p-3.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#4d7003] m-0">
                  UTILIDAD BRUTA REAL
                </p>
                <p className="text-base sm:text-lg font-black font-mono mt-1 m-0 text-[#3b5602]">
                  {fmtMxn(model.grossProfitMxn)}
                </p>
                <p className="text-[10px] font-bold text-[#4d7003] mt-0.5 m-0">
                  Margen Real: {fmtPct(model.overallMarginPct)}
                </p>
              </div>

              <div className="rounded-xl bg-amber-50/70 border border-amber-200 p-3.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-amber-800 m-0">
                  FONDEO EN BANCO (FLUJO)
                </p>
                <p className="text-base sm:text-lg font-black font-mono mt-1 m-0 text-amber-950">
                  {fmtMxn(model.totalCashOutlayMxn)}
                </p>
                <p className="text-[10px] text-amber-700 mt-0.5 m-0">
                  Incl. IVA acred: {fmtMxn(model.totalOperationInputVatMxn)}
                </p>
              </div>
            </div>

            {/* Control Fiscal de IVA del Embarque (Tesorería — fuera de Costo y Utilidad) */}
            <div className="px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200/90 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px]">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-600">
                <span className="font-extrabold text-slate-800 uppercase text-[10px]">
                  Control IVA (Tesorería · Fuera de Utilidad):
                </span>
                <span>
                  IVA Acreditable Total:{' '}
                  <strong className="font-mono text-slate-900">
                    {fmtMxn(model.totalOperationInputVatMxn)}
                  </strong>{' '}
                  <span className="text-[10px] text-slate-400">
                    (Aduana {fmtMxn(model.customsRecoverableVatMxn)}
                    {model.agencyVatMxn > 0 ? ` + Agencia ${fmtMxn(model.agencyVatMxn)}` : ''}
                    {model.inlandVatMxn > 0 ? ` + Flete Terr. ${fmtMxn(model.inlandVatMxn)}` : ''})
                  </span>
                </span>
                {model.salePricesIncludeVat && (
                  <span>
                    · IVA Trasladado Venta:{' '}
                    <strong className="font-mono text-slate-900">
                      {fmtMxn(model.totalSaleVatMxn)}
                    </strong>
                  </span>
                )}
              </div>
              {model.salePricesIncludeVat && (
                <div className="font-mono font-bold text-[11px]">
                  {model.netVatBalanceMxn >= 0 ? (
                    <span className="text-amber-800">
                      IVA Neto Embarque: {fmtMxn(model.netVatBalanceMxn)}{' '}
                      <span className="font-sans font-normal text-[10px] text-slate-500">
                        (acredita vs saldo SAT)
                      </span>
                    </span>
                  ) : (
                    <span className="text-emerald-700">
                      IVA a Favor del Embarque: {fmtMxn(Math.abs(model.netVatBalanceMxn))}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* 5-Row Commercial Cost Table */}
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-100 text-slate-600 text-[10px] font-extrabold uppercase tracking-wider">
                  <tr>
                    <th className="py-2.5 px-3">Rubro de Costo</th>
                    <th className="py-2.5 px-3">Detalle / Captura</th>
                    <th className="py-2.5 px-3 text-right">USD</th>
                    <th className="py-2.5 px-3 text-right">TDC</th>
                    <th className="py-2.5 px-3 text-right">MXN</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono">
                  {/* 1. Mercancía */}
                  <tr className="hover:bg-slate-50/80">
                    <td className="py-2.5 px-3 font-sans font-extrabold text-slate-800">
                      MERCANCÍA (PRODUCT)
                    </td>
                    <td className="py-2.5 px-3 font-sans text-[11px] text-slate-500">
                      Suma de partidas activas ({model.lines.filter((l) => l.qty > 0).length} SKUs)
                    </td>
                    <td className="py-2.5 px-3 text-right font-bold text-slate-800">
                      {fmtUsd(model.totalGoodsUsd)}
                    </td>
                    <td className="py-2.5 px-3 text-right text-slate-500">
                      {scenario.tdcCompraGoods || '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-black text-slate-900">
                      {fmtMxn(model.totalGoodsMxn)}
                    </td>
                  </tr>

                  {/* 2. Flete Marítimo */}
                  <tr className="hover:bg-slate-50/80">
                    <td className="py-2.5 px-3 font-sans font-extrabold text-slate-800">
                      FLETE MARÍTIMO
                    </td>
                    <td className="py-2.5 px-3 font-sans">
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="flex items-center gap-1 text-[11px] text-slate-600">
                          <span>Flete puro USD:</span>
                          <input
                            type="number"
                            step="0.01"
                            placeholder="0.00"
                            value={scenario.oceanFreightPureUsd}
                            onChange={(e) => setField('oceanFreightPureUsd', e.target.value)}
                            className="w-24 px-2 py-1 rounded-lg border border-slate-300 text-xs font-mono font-bold text-slate-900"
                          />
                        </label>
                        <label className="flex items-center gap-1 text-[11px] text-slate-600">
                          <span>+ Cargos naviera USD:</span>
                          <input
                            type="number"
                            step="0.01"
                            placeholder="0.00"
                            value={scenario.oceanCarrierChargesUsd}
                            onChange={(e) => setField('oceanCarrierChargesUsd', e.target.value)}
                            className="w-20 px-2 py-1 rounded-lg border border-slate-300 text-xs font-mono font-bold text-slate-900"
                          />
                        </label>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-bold text-slate-800">
                      {fmtUsd(model.oceanTotalUsd)}
                    </td>
                    <td className="py-2.5 px-3 text-right text-slate-500">
                      {scenario.tdcOceanFreight || '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-black text-slate-900">
                      {fmtMxn(model.oceanTotalMxn)}
                    </td>
                  </tr>

                  {/* 3. Forwarder Fee */}
                  <tr className="hover:bg-slate-50/80">
                    <td className="py-2.5 px-3 font-sans font-extrabold text-slate-800">
                      GASTOS FORWARDER
                    </td>
                    <td className="py-2.5 px-3 font-sans">
                      <label className="flex items-center gap-1 text-[11px] text-slate-600">
                        <span>Forwarder USD:</span>
                        <input
                          type="number"
                          step="0.01"
                          placeholder="0.00"
                          value={scenario.forwardingFeeUsd}
                          onChange={(e) => setField('forwardingFeeUsd', e.target.value)}
                          className="w-24 px-2 py-1 rounded-lg border border-slate-300 text-xs font-mono text-slate-900"
                        />
                      </label>
                    </td>
                    <td className="py-2.5 px-3 text-right text-slate-700">
                      {fmtUsd(model.forwardingFeeUsd)}
                    </td>
                    <td className="py-2.5 px-3 text-right text-slate-500">
                      {scenario.tdcOceanFreight || '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-bold text-slate-900">
                      {fmtMxn(model.forwardingFeeMxn)}
                    </td>
                  </tr>

                  {/* 3b. Seguro de Mercancía (Sincronizado con Incrementables del Pedimento) */}
                  <tr className="hover:bg-slate-50/80">
                    <td className="py-2.5 px-3 font-sans font-extrabold text-slate-800">
                      SEGURO DE MERCANCÍA
                    </td>
                    <td className="py-2.5 px-3 font-sans">
                      <div className="space-y-0.5">
                        <label className="flex items-center gap-1.5 text-[11px] text-slate-600">
                          <span>Seguro USD:</span>
                          <input
                            type="number"
                            step="0.01"
                            placeholder="0.00"
                            value={scenario.insuranceUsd}
                            onChange={(e) => {
                              setScenario((prev) => ({
                                ...prev,
                                insuranceUsd: e.target.value,
                                includeInsuranceInCommercialCost: true,
                              }));
                            }}
                            aria-label="Seguro de mercancía USD"
                            className="w-24 px-2 py-1 rounded-lg border border-slate-300 text-xs font-mono font-bold text-slate-900"
                          />
                        </label>
                        <div className="text-[10px] text-slate-400">
                          Sincronizado con Incrementables del Pedimento (prorrateado por valor)
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-bold text-slate-800">
                      {fmtUsd(model.insuranceUsd)}
                    </td>
                    <td className="py-2.5 px-3 text-right text-slate-500">
                      {scenario.tdcOceanFreight || '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-black text-slate-900">
                      {fmtMxn(model.insuranceCommercialMxn)}
                    </td>
                  </tr>

                  {/* 4. Flete Terrestre (Dinámico desde Proveedores · SIN IVA) */}
                  <tr className="hover:bg-slate-50/80">
                    <td className="py-2.5 px-3 font-sans font-extrabold text-slate-800">
                      <div>FLETE TERRESTRE</div>
                      <span className="inline-block mt-0.5 text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                        SIN IVA
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-sans">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <select
                            aria-label="Selector de tarifa de flete terrestre"
                            value={
                              selectedDynamicTariff
                                ? selectedDynamicTariff.id
                                : 'manual'
                            }
                            onChange={(e) => handleTariffSelect(e.target.value)}
                            className="px-2 py-1 rounded-lg border border-slate-300 bg-slate-50 text-[11px] font-semibold text-slate-800 max-w-[260px]"
                          >
                            <option value="manual">
                              Captura Manual / Directa (SIN IVA)
                            </option>
                            {inlandTariffGroups.map((group) => (
                              <optgroup key={group.supplierId} label={group.carrier}>
                                {group.routes.map((r) => (
                                  <option key={r.id} value={r.id}>
                                    {r.carrier} · {r.originShort} → {r.destination} ({r.mode}) — $
                                    {r.amountSinIva.toLocaleString('es-MX')} SIN IVA
                                  </option>
                                ))}
                              </optgroup>
                            ))}
                          </select>
                          <input
                            type="number"
                            step="0.01"
                            placeholder="0.00"
                            value={scenario.inlandFreightMxn}
                            onChange={(e) => {
                              setField('inlandTariffId', 'manual');
                              setField('inlandFreightMxn', e.target.value);
                            }}
                            className="w-28 px-2 py-1 rounded-lg border border-slate-300 text-xs font-mono font-bold text-slate-900"
                            aria-label="Flete terrestre nacional MXN"
                          />
                          {Number(scenario.inlandFreightMxn) > 0 && !selectedDynamicTariff && (
                            <button
                              type="button"
                              onClick={() => {
                                const stripped = stripVatToSubtotal(scenario.inlandFreightMxn, 0.16);
                                setField('inlandFreightMxn', String(stripped));
                                showToast(`Flete convertido a SIN IVA (÷ 1.16): ${fmtMxn(stripped)}`);
                              }}
                              title="Si capturaste una cotización con 16% IVA incluido, haz clic para quitarle el IVA (÷ 1.16)"
                              className="px-1.5 py-1 rounded-md bg-slate-100 hover:bg-amber-100 text-slate-600 hover:text-amber-900 border border-slate-200 text-[10px] font-bold cursor-pointer"
                            >
                              ÷1.16
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={handleRefreshServiceSuppliers}
                            disabled={refreshingTariffs}
                            title="Sincronizar rutas guardadas en Proveedores"
                            className="px-1.5 py-1 rounded-md bg-white hover:bg-slate-100 text-slate-500 hover:text-slate-800 border border-slate-200 text-[10px] font-bold cursor-pointer disabled:opacity-50"
                          >
                            {refreshingTariffs ? '…' : '↻'}
                          </button>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-slate-500">
                          {selectedDynamicTariff ? (
                            <span>
                              <strong className="text-slate-700">{selectedDynamicTariff.carrier}</strong> ·{' '}
                              {selectedDynamicTariff.originPort} → {selectedDynamicTariff.destination} ({selectedDynamicTariff.mode}) ·
                              Factura ref: +16% IVA ({fmtMxn(selectedDynamicTariff.fiscal.ivaMxn)})
                              {selectedDynamicTariff.fiscal.retentionMxn > 0
                                ? ` - 4% Ret (${fmtMxn(selectedDynamicTariff.fiscal.retentionMxn)})`
                                : ''}{' '}
                              = <strong>{fmtMxn(selectedDynamicTariff.fiscal.netPayableToCarrierMxn)}</strong> neto
                            </span>
                          ) : dynamicInlandTariffs.length === 0 ? (
                            <span className="text-amber-700">
                              Aún no hay rutas cargadas en Proveedores.{' '}
                              <a
                                href="/dashboard/proveedores"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-bold text-[#6a9a04] underline"
                              >
                                Dar de alta rutas en Proveedores (ej. GLO) ↗
                              </a>
                            </span>
                          ) : (
                            <span>
                              Captura directa SIN IVA ·{' '}
                              <a
                                href="/dashboard/proveedores"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-bold text-[#6a9a04] hover:underline"
                              >
                                Gestionar rutas en Proveedores ↗
                              </a>
                            </span>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right text-slate-400">—</td>
                    <td className="py-2.5 px-3 text-right text-slate-400">MXN</td>
                    <td className="py-2.5 px-3 text-right font-black text-slate-900">
                      {fmtMxn(model.inlandFreightMxn)}
                    </td>
                  </tr>

                  {/* 5. Impuestos y Gastos Aduanales Netos */}
                  <tr className="bg-violet-50/40">
                    <td className="py-2.5 px-3 font-sans font-extrabold text-violet-900">
                      ADUANA E IMPUESTOS (NETO)
                    </td>
                    <td className="py-2.5 px-3 font-sans text-[11px] text-violet-800">
                      Total Revisión Pedimento ({fmtMxn(model.totalRevisionPedimentoMxn)}) menos IVA Importación ({fmtMxn(model.ivaImportacionMxn)}), IVA PRV ({fmtMxn(model.ivaPrvMxn)})
                      {model.agencyVatMxn > 0
                        ? ` e IVA Agencia (${fmtMxn(model.agencyVatMxn)})`
                        : ''}
                    </td>
                    <td className="py-2.5 px-3 text-right text-slate-400">—</td>
                    <td className="py-2.5 px-3 text-right text-violet-700">
                      {scenario.tdcPedimento || '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-black text-violet-950">
                      {fmtMxn(model.importNetForCostingMxn)}
                    </td>
                  </tr>
                </tbody>
                <tfoot className="bg-slate-900 text-white font-mono">
                  <tr>
                    <td colSpan={2} className="py-3 px-3 font-sans font-black text-xs uppercase">
                      COSTO TOTAL ATERRIZADO (SIN IVA ACREDITABLE)
                    </td>
                    <td className="py-3 px-3 text-right font-bold text-slate-300">
                      {fmtUsd(
                        model.totalGoodsUsd +
                          model.oceanTotalUsd +
                          model.forwardingFeeUsd +
                          (model.includeInsuranceInCommercialCost ? model.insuranceUsd : 0)
                      )}
                    </td>
                    <td className="py-3 px-3 text-right text-slate-400">—</td>
                    <td className="py-3 px-3 text-right font-black text-sm text-[#a3e635]">
                      {fmtMxn(model.totalLandedCostMxn)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>

          {/* B) SKU TABLE: QTY, UNIT COST USD, TOTAL USD, %, IGI %, m3, CXU (clean capture up to landed unit cost) */}
          <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-black text-slate-900 m-0">
                  Desglose por Modelo (SKU): Costo Unitario (CXU)
                </h3>
                <p className="text-xs text-slate-500 m-0 mt-0.5">
                  Las partidas con cantidad 0 se conservan en la plantilla pero se excluyen automáticamente del reparto
                </p>
              </div>

              {/* Add SKU from catalog, custom row, or jump to Precios */}
              <div className="flex flex-wrap items-center gap-2">
                {products.length > 0 && (
                  <div className="flex items-center gap-1.5">
                    <select
                      aria-label="SKU del catálogo"
                      value={selectedCatalogId}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSelectedCatalogId(val);
                        if (val) addCatalogProductById(val);
                      }}
                      className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 max-w-[220px]"
                    >
                      <option value="">+ Agregar SKU del Catálogo...</option>
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.sku} · {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <button
                  type="button"
                  onClick={addCustomLine}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Renglón libre
                </button>
                <button
                  type="button"
                  onClick={() => setActiveQuoterTab('precios')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-xs font-extrabold text-emerald-900 cursor-pointer"
                >
                  <span>Precios y Márgenes</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-100 text-slate-600 text-[10px] font-extrabold uppercase tracking-wider">
                  <tr>
                    <th className="py-2.5 px-2.5 min-w-[165px]">Modelo / SKU</th>
                    <th className="py-2.5 px-2 text-right w-20">QTY</th>
                    <th className="py-2.5 px-2 text-right w-24">Unit USD</th>
                    <th className="py-2.5 px-2 text-right">Total USD</th>
                    <th className="py-2.5 px-2 text-right">% Valor</th>
                    <th className="py-2.5 px-2 text-right w-16">IGI %</th>
                    <th className="py-2.5 px-2 text-right w-20" title="m³ por pieza (opcional hasta validar catálogo)">
                      m³ / pza
                    </th>
                    <th className="py-2.5 px-2.5 text-right bg-slate-200/70 text-slate-900 font-black">
                      CXU (MXN)
                    </th>
                    <th className="py-2.5 px-1.5 text-center w-8"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono">
                  {visibleLines.map((line) => {
                    const isZero = line.qty <= 0;
                    const diffFromClassic =
                      !isZero &&
                      line.cxuMxn != null &&
                      line.cxuClassicValueMxn != null &&
                      Math.abs(line.cxuMxn - line.cxuClassicValueMxn) >= 0.01;

                    return (
                      <tr
                        key={line.id}
                        className={`transition-colors ${
                          isZero
                            ? 'bg-slate-50/60 text-slate-400'
                            : 'hover:bg-slate-50/90 text-slate-900'
                        }`}
                      >
                        {/* Product Name & Category */}
                        <td className="py-2 px-2.5 font-sans">
                          <input
                            type="text"
                            value={line.name}
                            onChange={(e) => updateLine(line.id, 'name', e.target.value)}
                            className={`w-full bg-transparent font-bold text-xs focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#6a9a04] rounded px-1 ${
                              isZero ? 'text-slate-400' : 'text-slate-900'
                            }`}
                          />
                          <div className="flex flex-wrap items-center gap-1 px-1 mt-0.5">
                            <span className="text-[10px] font-mono text-slate-400">
                              {line.sku}
                            </span>
                            <input
                              type="text"
                              aria-label={`Categoría ${line.name}`}
                              value={line.category || ''}
                              onChange={(e) =>
                                updateLine(line.id, 'category', e.target.value.toUpperCase())
                              }
                              placeholder="FAMILIA"
                              className="text-[9px] font-extrabold px-1.5 py-0.5 rounded bg-violet-50 text-violet-800 border border-violet-200/70 w-24 uppercase focus:bg-white focus:outline-none"
                              title="Familia o agrupación en el pedimento (ej. TOLDOS, LAMBRÍN, MESAS, SILLAS, WALL CLADDING)"
                            />
                            <input
                              type="text"
                              aria-label={`Fracción ${line.name}`}
                              value={line.fraction || ''}
                              onChange={(e) => updateLine(line.id, 'fraction', e.target.value)}
                              placeholder="Fracción*"
                              className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded border w-24 focus:bg-white focus:outline-none ${
                                !isZero && !line.fraction
                                  ? 'bg-amber-50 text-amber-800 border-amber-300'
                                  : 'bg-slate-50 text-slate-700 border-slate-200'
                              }`}
                              title="Fracción Arancelaria del SKU (se jala del catálogo de productos)"
                            />
                          </div>
                        </td>

                        {/* QTY */}
                        <td className="py-2 px-2 text-right">
                          <input
                            type="number"
                            min="0"
                            step="1"
                            aria-label={`Piezas ${line.name}`}
                            value={line.quantity}
                            onChange={(e) => updateLine(line.id, 'quantity', e.target.value)}
                            className={`w-20 px-2 py-1 text-right rounded-lg border text-xs font-mono font-bold ${
                              isZero
                                ? 'border-slate-200 bg-slate-100 text-slate-400'
                                : 'border-slate-300 bg-white text-slate-900'
                            }`}
                          />
                        </td>

                        {/* UNIT COST USD */}
                        <td className="py-2 px-2 text-right">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            aria-label={`Precio USD ${line.name}`}
                            value={line.price}
                            onChange={(e) => updateLine(line.id, 'price', e.target.value)}
                            className="w-20 px-2 py-1 text-right rounded-lg border border-slate-200 bg-white text-xs font-mono"
                          />
                        </td>

                        {/* TOTAL USD */}
                        <td className="py-2 px-2 text-right font-bold">
                          {isZero ? '$0.00' : fmtUsd(line.totalUsd).replace('USD ', '$')}
                        </td>

                        {/* % Share */}
                        <td className="py-2 px-2 text-right text-[11px]">
                          {isZero ? '0.00%' : fmtPct(line.valueShare * 100, 2)}
                        </td>

                        {/* IGI % per SKU */}
                        <td className="py-2 px-2 text-right">
                          <input
                            type="number"
                            min="0"
                            step="0.1"
                            placeholder="IGI*"
                            aria-label={`IGI % ${line.name}`}
                            value={line.igiRate ?? ''}
                            onChange={(e) => updateLine(line.id, 'igiRate', e.target.value)}
                            className={`w-14 px-1.5 py-1 text-right rounded-lg border text-xs font-mono ${
                              !isZero && !line.hasIgi
                                ? 'border-amber-400 bg-amber-50 text-amber-900 font-bold'
                                : 'border-slate-200 bg-white text-slate-900'
                            }`}
                            title={
                              !isZero && !line.hasIgi
                                ? 'Falta capturar % de IGI para este SKU'
                                : 'Porcentaje de IGI del SKU (jalado del catálogo)'
                            }
                          />
                        </td>

                        {/* m3 / unit */}
                        <td className="py-2 px-2 text-right">
                          <input
                            type="number"
                            min="0"
                            step="0.001"
                            placeholder="—"
                            aria-label={`m3 ${line.name}`}
                            value={line.unitCbm ?? ''}
                            onChange={(e) => updateLine(line.id, 'unitCbm', e.target.value)}
                            className="w-16 px-1.5 py-1 text-right rounded-lg border border-dashed border-slate-300 bg-slate-50/70 text-xs font-mono focus:bg-white"
                          />
                        </td>

                        {/* CXU (Landed Unit Cost MXN) */}
                        <td className="py-2 px-2.5 text-right bg-slate-100/80 font-black">
                          {isZero || line.cxuMxn == null ? (
                            <span className="text-slate-400">—</span>
                          ) : (
                            <div>
                              <span className="text-slate-900">{fmtMxn(line.cxuMxn)}</span>
                              {diffFromClassic && (
                                <span
                                  className="block text-[9px] font-normal text-slate-500"
                                  title="Costo por pieza si se repartiera 100% por valor comercial"
                                >
                                  Por % Valor: {fmtMxn(line.cxuClassicValueMxn)}
                                </span>
                              )}
                            </div>
                          )}
                        </td>

                        {/* Remove line */}
                        <td className="py-2 px-1.5 text-center">
                          <button
                            type="button"
                            onClick={() => removeLine(line.id)}
                            className="p-1 text-slate-400 hover:text-rose-600 bg-transparent border-none cursor-pointer"
                            title={`Quitar ${line.name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="bg-slate-100 font-mono text-xs font-black text-slate-900 border-t-2 border-slate-300">
                  <tr>
                    <td className="py-2.5 px-2.5 font-sans">TOTALES ACTIVOS</td>
                    <td className="py-2.5 px-2 text-right">
                      {model.totalUnits.toLocaleString('es-MX')}
                    </td>
                    <td className="py-2.5 px-2 text-right">—</td>
                    <td className="py-2.5 px-2 text-right">
                      {fmtUsd(model.totalGoodsUsd).replace('USD ', '$')}
                    </td>
                    <td className="py-2.5 px-2 text-right">100.00%</td>
                    <td className="py-2.5 px-2 text-right">—</td>
                    <td className="py-2.5 px-2 text-right">
                      {model.totalCbm > 0 ? `${model.totalCbm.toFixed(2)} m³` : '—'}
                    </td>
                    <td className="py-2.5 px-2.5 text-right bg-slate-200/80">
                      {fmtMxn(model.totalLandedCostMxn)}
                    </td>
                    <td></td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>
        </div>

        {/* ===================================================================
            RIGHT PANEL (5 COLS): REVISIÓN PEDIMENTO (IMPUESTOS + GASTOS)
           =================================================================== */}
        <div className="xl:col-span-5 space-y-4">
          {/* A) REVISIÓN PEDIMENTO (IMPUESTOS + GASTOS) */}
          <section
            aria-label="Revisión de pedimento"
            className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-violet-700">
                  Panel Derecho · Aduana y Agencia
                </span>
                <h2 className="text-base font-black text-slate-900 m-0">
                  REVISIÓN PEDIMENTO (IMPUESTOS + GASTOS)
                </h2>
              </div>
              <div className="px-2.5 py-1 rounded-lg bg-violet-50 border border-violet-200 text-xs font-mono font-bold text-violet-900">
                TDC: {scenario.tdcPedimento}
              </div>
            </div>

            {/* 1. Base Gravable / Valor en Aduana Table (100% Dynamic by Active Product Families) */}
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-100 text-slate-600 text-[10px] font-extrabold uppercase tracking-wider">
                  <tr>
                    <th className="py-2 px-3">Base Valor en Aduana</th>
                    <th className="py-2 px-3 text-right">USD</th>
                    <th className="py-2 px-3 text-right">MXN (a {scenario.tdcPedimento || '—'})</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono">
                  <tr>
                    <td className="py-2 px-3 font-sans font-bold text-slate-700">
                      FLETE (Marítimo Puro)
                    </td>
                    <td className="py-2 px-3 text-right">{fmtUsd(model.oceanPureUsd)}</td>
                    <td className="py-2 px-3 text-right font-bold">{fmtMxn(model.fletePedimentoMxn)}</td>
                  </tr>
                  {model.categoryGroups.length === 0 ? (
                    <tr>
                      <td className="py-2 px-3 font-sans text-slate-400 italic">
                        MERCANCÍA (Sin SKUs activos aún)
                      </td>
                      <td className="py-2 px-3 text-right text-slate-400">USD 0.00</td>
                      <td className="py-2 px-3 text-right font-bold text-slate-400">$0.00</td>
                    </tr>
                  ) : (
                    model.categoryGroups.map((grp) => (
                      <tr key={`base-cat-${grp.category}`}>
                        <td className="py-2 px-3 font-sans font-bold text-slate-700">
                          {grp.category}
                          <span className="ml-1.5 text-[10px] font-normal text-slate-400">
                            ({grp.skus.join(', ')})
                          </span>
                        </td>
                        <td className="py-2 px-3 text-right">{fmtUsd(grp.totalUsd)}</td>
                        <td className="py-2 px-3 text-right font-bold">
                          {fmtMxn(grp.commercialPedimentoMxn)}
                        </td>
                      </tr>
                    ))
                  )}
                  <tr>
                    <td className="py-2 px-3 font-sans font-bold text-slate-700">
                      <div className="flex items-center justify-between gap-2">
                        <span>OTROS INCR (Seguro)</span>
                        <input
                          type="number"
                          step="0.01"
                          value={scenario.insuranceUsd}
                          onChange={(e) => setField('insuranceUsd', e.target.value)}
                          className="w-20 px-2 py-0.5 rounded border border-slate-300 text-right font-mono text-xs"
                          aria-label="Seguro USD"
                        />
                      </div>
                    </td>
                    <td className="py-2 px-3 text-right">{fmtUsd(model.insuranceUsd)}</td>
                    <td className="py-2 px-3 text-right font-bold">
                      {fmtMxn(model.otrosIncrPedimentoMxn)}
                    </td>
                  </tr>
                </tbody>
                <tfoot className="bg-violet-950 text-white font-mono">
                  <tr>
                    <td className="py-2.5 px-3 font-sans font-black text-xs">
                      TOTAL VALOR EN ADUANA
                    </td>
                    <td className="py-2.5 px-3 text-right font-bold text-violet-200">
                      {fmtUsd(model.valorDolaresPedimento)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-black text-sm text-amber-300">
                      {fmtMxn(model.valorAduanaMxn)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Dynamic Customs Value Totals per Active Family */}
            {model.categoryGroups.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                {model.categoryGroups.map((grp) => (
                  <div
                    key={`tot-cat-${grp.category}`}
                    className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between"
                  >
                    <span className="font-bold text-slate-600">{grp.category} TOTAL (Aduana):</span>
                    <span className="font-mono font-black text-slate-900">
                      {fmtMxn(grp.customsValueMxn)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* 1.B Live Per-SKU Customs Value & Direct IGI Breakdown */}
            <div className="overflow-x-auto border border-violet-200/80 rounded-xl bg-violet-50/20">
              <div className="px-3 py-1.5 bg-violet-100/60 border-b border-violet-200/80 flex items-center justify-between">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-violet-900">
                  Partidas del Pedimento por SKU ({model.lines.filter((l) => l.qty > 0).length} activos)
                </span>
                <span className="text-[10px] font-semibold text-violet-700">
                  Sincronizado en vivo con tabla izquierda
                </span>
              </div>
              <table className="w-full text-left border-collapse text-[11px]">
                <thead className="bg-slate-50 text-slate-500 text-[9px] font-extrabold uppercase tracking-wider">
                  <tr>
                    <th className="py-1.5 px-2.5">SKU / Partida</th>
                    <th className="py-1.5 px-2 text-right">Pzas</th>
                    <th className="py-1.5 px-2 text-right">Valor USD</th>
                    <th className="py-1.5 px-2 text-right">Valor Aduana MXN</th>
                    <th className="py-1.5 px-2 text-right">IGI %</th>
                    <th className="py-1.5 px-2.5 text-right">IGI MXN</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono">
                  {model.lines
                    .filter((l) => l.qty > 0)
                    .map((line) => (
                      <tr key={`ped-${line.id}`} className="hover:bg-white/80">
                        <td className="py-1.5 px-2.5 font-sans">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-extrabold text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                              {line.sku}
                            </span>
                            <span className="font-bold text-slate-800 truncate max-w-[140px]">
                              {line.name}
                            </span>
                          </div>
                        </td>
                        <td className="py-1.5 px-2 text-right text-slate-600">
                          {line.qty.toLocaleString('es-MX')}
                        </td>
                        <td className="py-1.5 px-2 text-right text-slate-700">
                          {fmtUsd(line.totalUsd).replace('USD ', '$')}
                        </td>
                        <td className="py-1.5 px-2 text-right font-bold text-slate-900">
                          {fmtMxn(line.customsValueMxn)}
                        </td>
                        <td className="py-1.5 px-2 text-right text-slate-600">
                          {line.igiRatePct}%
                        </td>
                        <td className="py-1.5 px-2.5 text-right font-bold text-violet-900">
                          {fmtMxn(line.directIgiMxn)}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>

            {/* 2. Contributions Table (DTA, PRV, IVA PRV, IGI MESAS, IGI SILLA, IVA) */}
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-100 text-slate-600 text-[10px] font-extrabold uppercase tracking-wider">
                  <tr>
                    <th className="py-2 px-3">Contribución</th>
                    <th className="py-2 px-2 text-right">Tasa</th>
                    <th className="py-2 px-3 text-right">MXN (Cálculo Exacto)</th>
                    <th className="py-2 px-3 text-right">Pedimento (Pesos)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono">
                  <tr>
                    <td className="py-2 px-3 font-sans font-bold text-slate-800">DTA</td>
                    <td className="py-2 px-2 text-right text-slate-500">0.008 (8‰)</td>
                    <td className="py-2 px-3 text-right font-bold">{fmtMxn(model.dtaMxn)}</td>
                    <td className="py-2 px-3 text-right text-slate-600">
                      {fmtMxn(Math.round(model.dtaMxn), 0)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 font-sans font-bold text-slate-800">
                      <div className="flex items-center justify-between gap-1">
                        <span>PRV</span>
                        <div className="inline-flex gap-1">
                          <button
                            type="button"
                            onClick={() => setField('prvMxn', '290')}
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold cursor-pointer border ${
                              Number(scenario.prvMxn) === 290
                                ? 'bg-violet-100 text-violet-900 border-violet-300'
                                : 'bg-white text-slate-500 border-slate-200'
                            }`}
                            title="PRV histórico en hoja MZ26-9883-00 ($290)"
                          >
                            $290
                          </button>
                          <button
                            type="button"
                            onClick={() => setField('prvMxn', '330')}
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold cursor-pointer border ${
                              Number(scenario.prvMxn) === 330
                                ? 'bg-violet-100 text-violet-900 border-violet-300'
                                : 'bg-white text-slate-500 border-slate-200'
                            }`}
                            title="PRV actualizado en proforma ($330)"
                          >
                            $330
                          </button>
                        </div>
                      </div>
                    </td>
                    <td className="py-2 px-2 text-right text-slate-500">Cuota fija</td>
                    <td className="py-2 px-3 text-right font-bold">{fmtMxn(model.prvMxn)}</td>
                    <td className="py-2 px-3 text-right text-slate-600">
                      {fmtMxn(Math.round(model.prvMxn), 0)}
                    </td>
                  </tr>
                  <tr className="bg-amber-50/40">
                    <td className="py-2 px-3 font-sans font-bold text-amber-900">
                      IVA PRV (Acreditable)
                    </td>
                    <td className="py-2 px-2 text-right text-amber-700">16%</td>
                    <td className="py-2 px-3 text-right font-bold text-amber-900">
                      {fmtMxn(model.ivaPrvMxn)}
                    </td>
                    <td className="py-2 px-3 text-right text-amber-800">
                      {fmtMxn(Math.round(model.ivaPrvMxn), 0)}
                    </td>
                  </tr>
                  {model.categoryGroups.length === 0 ? (
                    <tr>
                      <td className="py-2 px-3 font-sans font-bold text-slate-400">
                        IGI (Sin partidas activas)
                      </td>
                      <td className="py-2 px-2 text-right text-slate-400">Por SKU</td>
                      <td className="py-2 px-3 text-right font-bold text-slate-400">$0.00</td>
                      <td className="py-2 px-3 text-right text-slate-400">$0</td>
                    </tr>
                  ) : (
                    model.categoryGroups.map((grp) => (
                      <tr key={`igi-cat-${grp.category}`}>
                        <td className="py-2 px-3 font-sans font-bold text-slate-800">
                          IGI · {grp.category}
                        </td>
                        <td className="py-2 px-2 text-right text-slate-500">Por SKU</td>
                        <td className="py-2 px-3 text-right font-bold">{fmtMxn(grp.igiMxn)}</td>
                        <td className="py-2 px-3 text-right text-slate-600">
                          {fmtMxn(Math.round(grp.igiMxn), 0)}
                        </td>
                      </tr>
                    ))
                  )}
                  <tr className="bg-amber-50/40">
                    <td className="py-2 px-3 font-sans font-bold text-amber-900">
                      IVA IMPORTACIÓN (Acreditable)
                    </td>
                    <td className="py-2 px-2 text-right text-amber-700">16%</td>
                    <td className="py-2 px-3 text-right font-bold text-amber-900">
                      {fmtMxn(model.ivaImportacionMxn)}
                    </td>
                    <td className="py-2 px-3 text-right text-amber-800">
                      {fmtMxn(Math.round(model.ivaImportacionMxn), 0)}
                    </td>
                  </tr>
                </tbody>
                <tfoot className="bg-slate-100 font-mono text-xs font-black text-slate-900">
                  <tr>
                    <td colSpan={2} className="py-2 px-3 font-sans">
                      SUBTOTAL LIQUIDACIÓN ADUANAL
                    </td>
                    <td className="py-2 px-3 text-right">{fmtMxn(model.totalContributionsMxn)}</td>
                    <td className="py-2 px-3 text-right">
                      {fmtMxn(
                        Math.round(model.dtaMxn) +
                          Math.round(model.prvMxn) +
                          Math.round(model.ivaPrvMxn) +
                          Math.round(model.totalIgiMxn) +
                          Math.round(model.ivaImportacionMxn),
                        0
                      )}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* 3. Agency & Port Expenses (RECEP CNTR, MANIOBRAS DESC, VAL Y PED, CNT, CCP, COVE, SERV COMPLEMENT, DIGITALIZACION, HONORARIOS) */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-700 m-0">
                  Gastos de Agencia Aduanal y Maniobras
                </h3>
                <div className="flex items-center gap-3">
                  <label className="inline-flex items-center gap-1.5 text-[10px] font-bold text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={model.agencyExpensesIncludeVat}
                      onChange={(e) => setField('agencyExpensesIncludeVat', e.target.checked)}
                      className="w-3.5 h-3.5 accent-violet-700 cursor-pointer"
                    />
                    <span>Montos incluyen 16% IVA (extraer subtotal al costo)</span>
                  </label>
                  <button
                    type="button"
                    onClick={addAgencyExpense}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#6a9a04] hover:underline bg-transparent border-none cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Agregar concepto
                  </button>
                </div>
              </div>

              {/* Auto-Loading + 1-Click Real 2026 Broker Advance Budgeter (Terminal + Empty Container Return + BSL) */}
              {(() => {
                const activeTerminalId = scenario.budgetTerminalId || budgetTerminalId;
                const effectiveCtrsStr =
                  scenario.budgetContainerCount != null && scenario.budgetContainerCount !== ''
                    ? String(scenario.budgetContainerCount)
                    : budgetContainerCount !== ''
                    ? budgetContainerCount
                    : String(Math.max(1, countContainersFromLabel(scenario.containers).count || 2));

                const applyRealTerminalBudget = (nextTermId, nextCtrsVal, { notify = true } = {}) => {
                  const ctrs = Math.max(
                    1,
                    Number(
                      nextCtrsVal !== '' && nextCtrsVal != null
                        ? nextCtrsVal
                        : countContainersFromLabel(scenario.containers).count || 2
                    ) || 2
                  );
                  const tariffs = importerProfile?.terminalTariffs || DEFAULT_TERMINAL_TARIFFS;
                  const lines = buildRealisticBrokerExpenseLines({
                    terminalId: nextTermId,
                    terminalTariffs: tariffs,
                    containerCount: ctrs,
                    includeVat: model.agencyExpensesIncludeVat,
                  });
                  const termName =
                    tariffs.find((t) => t.id === nextTermId)?.name || nextTermId;
                  setBudgetTerminalId(nextTermId);
                  setBudgetContainerCount(String(ctrs));
                  setScenario((prev) => ({
                    ...prev,
                    budgetTerminalId: nextTermId,
                    budgetContainerCount: String(ctrs),
                    agencyExpenses: lines,
                  }));
                  if (notify) {
                    showToast(
                      `Presupuesto 2026 aplicado: ${termName} (${ctrs} cnt · maniobras, vacíos y BSL)`
                    );
                  }
                };

                return (
                  <div className="p-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200/80 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-extrabold text-emerald-950">
                        Presupuesto Real 2026 (Terminal + Vacíos + BSL):
                      </span>
                      <select
                        aria-label="Terminal para presupuesto de gastos reales"
                        value={activeTerminalId}
                        onChange={(e) => {
                          const nextTerm = e.target.value;
                          applyRealTerminalBudget(nextTerm, effectiveCtrsStr, { notify: true });
                        }}
                        className="px-2 py-1 rounded-lg border border-emerald-300 bg-white text-[11px] font-bold text-slate-800"
                      >
                        {(importerProfile?.terminalTariffs || DEFAULT_TERMINAL_TARIFFS).map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                      <label className="inline-flex items-center gap-1 font-bold text-emerald-900">
                        <span>Ctrs:</span>
                        <input
                          type="number"
                          min="1"
                          max="20"
                          aria-label="Contenedores para presupuesto de gastos reales"
                          value={effectiveCtrsStr}
                          onChange={(e) => {
                            const rawVal = e.target.value;
                            setBudgetContainerCount(rawVal);
                            setScenario((prev) => ({ ...prev, budgetContainerCount: rawVal }));
                            const parsed = Number(rawVal);
                            if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 20) {
                              applyRealTerminalBudget(activeTerminalId, parsed, { notify: false });
                            }
                          }}
                          className="w-12 px-1.5 py-1 rounded-lg border border-emerald-300 bg-white font-mono font-black text-center text-[11px]"
                        />
                      </label>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        applyRealTerminalBudget(activeTerminalId, effectiveCtrsStr, { notify: true })
                      }
                      className="px-2.5 py-1 rounded-lg bg-[#6a9a04] hover:bg-[#5c8603] text-white text-[11px] font-extrabold border-none cursor-pointer"
                    >
                      Precargar Fondos AA
                    </button>
                  </div>
                );
              })()}

              <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-72 overflow-y-auto">
                {model.agencyExpenses.map((exp) => (
                  <div
                    key={exp.id}
                    className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs hover:bg-slate-50"
                  >
                    <input
                      type="text"
                      value={exp.name}
                      onChange={(e) => updateAgencyExpense(exp.id, 'name', e.target.value)}
                      className="flex-1 bg-transparent font-semibold text-slate-700 focus:bg-white focus:outline-none text-xs"
                    />
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">
                      {exp.basis === 'cbm' ? 'Maniobra/m³' : 'Agencia'}
                    </span>
                    <input
                      type="number"
                      step="0.01"
                      value={exp.amount}
                      onChange={(e) => updateAgencyExpense(exp.id, 'amount', e.target.value)}
                      className="w-28 px-2 py-1 text-right rounded-lg border border-slate-200 font-mono font-bold text-slate-900 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => removeAgencyExpense(exp.id)}
                      className="text-slate-400 hover:text-rose-600 bg-transparent border-none cursor-pointer p-1"
                      title="Quitar concepto"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              {/* Totals and Net Import Cost Bridge */}
              <div className="rounded-xl bg-violet-950 text-white p-3.5 space-y-2 font-mono text-xs">
                <div className="flex items-center justify-between text-violet-200">
                  <span className="font-sans">Subtotal Gastos Agencia y Puerto:</span>
                  <span className="font-bold">{fmtMxn(model.totalAgencyExpensesMxn)}</span>
                </div>
                <div className="flex items-center justify-between text-sm font-black border-t border-violet-800 pt-2">
                  <span className="font-sans">TOTAL LIQUIDACIÓN Y AGENCIA ADUANAL:</span>
                  <span className="text-amber-300">{fmtMxn(model.totalRevisionPedimentoMxn)}</span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-amber-200/90">
                  <span className="font-sans">
                    (-) IVA acreditable ({model.agencyVatMxn > 0 ? 'Importación + PRV + Agencia' : 'Importación + PRV'}):
                  </span>
                  <span>-{fmtMxn(model.totalRecoverableVatMxn)}</span>
                </div>
                <div className="flex items-center justify-between text-xs font-black bg-white/10 px-2.5 py-1.5 rounded-lg text-[#a3e635]">
                  <span className="font-sans">(=) COSTO NETO DE ADUANA E IMPUESTOS (SIN IVA):</span>
                  <span>{fmtMxn(model.importNetForCostingMxn)}</span>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
      )}

      {/* ===================================================================
          SUBPESTAÑA 2: PRECIOS Y RENTABILIDAD (SIMULADOR COMERCIAL A ANCHO COMPLETO)
         =================================================================== */}
      {activeQuoterTab === 'precios' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-2xl bg-slate-900 text-white p-4 shadow-sm">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-300 m-0">
                COSTO TOTAL ATERRIZADO
              </p>
              <p className="text-lg sm:text-xl font-black font-mono mt-1 m-0 text-[#a3e635]">
                {fmtMxn(model.totalLandedCostMxn)}
              </p>
              <p className="text-[10px] text-slate-400 mt-0.5 m-0">
                NIF C-4 · 100% sin IVA · {model.totalUnits.toLocaleString('es-MX')} pzas
              </p>
            </div>
            <div className="rounded-2xl bg-white border border-emerald-200 p-4 shadow-sm">
              <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 m-0">
                {model.salePricesIncludeVat ? 'VENTA NETA (SIN IVA)' : 'VENTA TOTAL ESTIMADA'}
              </p>
              <p className="text-lg sm:text-xl font-black font-mono mt-1 m-0 text-emerald-950">
                {fmtMxn(model.totalSaleMxn)}
              </p>
              <p className="text-[10px] text-emerald-700 mt-0.5 m-0">
                {model.salePricesIncludeVat
                  ? `Cobranza c/IVA: ${fmtMxn(model.totalSaleGrossMxn)}`
                  : 'Ingreso esperado del despacho'}
              </p>
            </div>
            <div className="rounded-2xl bg-white border border-[#6a9a04]/30 p-4 shadow-sm">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#4f7403] m-0">
                UTILIDAD BRUTA REAL
              </p>
              <p
                className={`text-lg sm:text-xl font-black font-mono mt-1 m-0 ${
                  model.grossProfitMxn >= 0 ? 'text-[#4f7403]' : 'text-rose-600'
                }`}
              >
                {fmtMxn(model.grossProfitMxn)}
              </p>
              <p className="text-[10px] text-slate-500 mt-0.5 m-0">Venta Neta − Costo Aterrizado</p>
            </div>
            <div className="rounded-2xl bg-emerald-50/80 border border-emerald-200 p-4 shadow-sm">
              <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 m-0">
                MARGEN REAL DEL DESPACHO
              </p>
              <p className="text-lg sm:text-xl font-black font-mono mt-1 m-0 text-emerald-950">
                {fmtPct(model.overallMarginPct, 2)}
              </p>
              <p className="text-[10px] text-emerald-700 mt-0.5 m-0">
                Sincronizado en vivo con Costeo y Aduana
              </p>
            </div>
          </div>

          <section
            aria-label="Cuadro de precios y utilidad"
            className="bg-white border border-emerald-200/90 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-100 pb-3">
              <div>
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#6a9a04]">
                  Cuadro Comercial · Simulación de Precios y Márgenes
                </span>
                <h3 className="text-base font-black text-slate-900 m-0">
                  Cuadro de Precios de Venta y Utilidad por Modelo (CXU vs. Venta)
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-700 bg-slate-50 px-2.5 py-1 rounded-xl border border-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={model.salePricesIncludeVat}
                    onChange={(e) => setField('salePricesIncludeVat', e.target.checked)}
                    className="w-3.5 h-3.5 accent-[#6a9a04] cursor-pointer"
                  />
                  <span>Precios capturados incluyen 16% IVA (desglosar a Venta Neta SIN IVA)</span>
                </label>
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-800 bg-emerald-50 px-3 py-1 rounded-xl border border-emerald-200">
                  <TrendingUp className="w-4 h-4 text-[#6a9a04]" />
                  <span>Margen Real: {fmtPct(model.overallMarginPct, 2)}</span>
                </div>
              </div>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-100 text-slate-600 text-[10px] font-extrabold uppercase tracking-wider">
                  <tr>
                    <th className="py-2.5 px-3">Modelo / SKU</th>
                    <th className="py-2.5 px-2 text-right">QTY</th>
                    <th className="py-2.5 px-3 text-right bg-slate-200/70 text-slate-900">
                      CXU (SIN IVA)
                    </th>
                    <th className="py-2.5 px-3 text-right bg-emerald-50 text-emerald-950">
                      {model.salePricesIncludeVat ? 'Precio Lista (c/IVA)' : 'Precio Venta (MXN)'}
                    </th>
                    <th className="py-2.5 px-3 text-right">
                      {model.salePricesIncludeVat ? 'Venta Neta (SIN IVA)' : 'Venta Total (SALE COST)'}
                    </th>
                    <th className="py-2.5 px-3 text-right">Utilidad / pza (UXU)</th>
                    <th className="py-2.5 px-3 text-right">Utilidad Total Modelo</th>
                    <th className="py-2.5 px-3 text-right">% Utilidad</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono">
                  {model.lines.filter((l) => l.qty > 0).length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center font-sans text-slate-400">
                        Agrega SKUs con cantidad mayor a 0 en <strong>Costeo y Aduana</strong> para simular precios de venta y utilidad.
                      </td>
                    </tr>
                  ) : (
                    model.lines
                      .filter((l) => l.qty > 0)
                      .map((line) => {
                        const totalModelProfit =
                          line.unitProfitMxn != null ? line.unitProfitMxn * line.qty : null;
                        return (
                          <tr key={`price-${line.id}`} className="hover:bg-emerald-50/20">
                            <td className="py-2.5 px-3 font-sans">
                              <div className="font-bold text-slate-900">{line.name}</div>
                              <div className="text-[10px] font-mono text-slate-400">
                                {line.sku} · Costo total lote: {fmtMxn(line.totalLineLandedMxn)}
                              </div>
                            </td>
                            <td className="py-2.5 px-2 text-right font-bold text-slate-700">
                              {line.qty.toLocaleString('es-MX')}
                            </td>
                            <td className="py-2.5 px-3 text-right bg-slate-100/80 font-black text-slate-900">
                              {fmtMxn(line.cxuMxn)}
                            </td>
                            <td className="py-2.5 px-3 text-right bg-emerald-50/40">
                              <input
                                type="number"
                                min="0"
                                step="1"
                                aria-label={`Cuadro precio venta ${line.name}`}
                                value={line.salePriceMxn}
                                onChange={(e) => updateLine(line.id, 'salePriceMxn', e.target.value)}
                                className="w-28 px-2.5 py-1 text-right rounded-lg border border-emerald-300 bg-white text-xs font-mono font-black text-emerald-950 focus:outline-none focus:ring-2 focus:ring-[#6a9a04]/30"
                              />
                              {model.salePricesIncludeVat && line.salePriceNetMxn > 0 && (
                                <div className="text-[10px] font-mono text-emerald-700 mt-0.5">
                                  Neto s/IVA: {fmtMxn(line.salePriceNetMxn)}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right font-black text-slate-900">
                              {fmtMxn(line.totalSaleMxn)}
                            </td>
                            <td
                              className={`py-2.5 px-3 text-right font-bold ${
                                (line.unitProfitMxn || 0) >= 0 ? 'text-emerald-700' : 'text-rose-600'
                              }`}
                            >
                              {line.unitProfitMxn != null ? fmtMxn(line.unitProfitMxn) : '—'}
                            </td>
                            <td
                              className={`py-2.5 px-3 text-right font-black ${
                                (totalModelProfit || 0) >= 0 ? 'text-emerald-800' : 'text-rose-600'
                              }`}
                            >
                              {totalModelProfit != null ? fmtMxn(totalModelProfit) : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              {line.marginPct != null ? (
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[11px] font-black ${
                                    line.marginPct >= 20
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : line.marginPct > 0
                                      ? 'bg-amber-100 text-amber-800'
                                      : 'bg-rose-100 text-rose-800'
                                  }`}
                                >
                                  {fmtPct(line.marginPct, 2)}
                                </span>
                              ) : (
                                '—'
                              )}
                            </td>
                          </tr>
                        );
                      })
                  )}
                </tbody>
                <tfoot className="bg-slate-900 text-white font-mono text-xs">
                  <tr className="border-b border-slate-800">
                    <td colSpan={4} className="py-2.5 px-3 font-sans font-bold text-slate-300">
                      TOTAL SALE (INGRESO TOTAL POR VENTA DEL DESPACHO)
                    </td>
                    <td className="py-2.5 px-3 text-right font-black text-sm text-white">
                      {fmtMxn(model.totalSaleMxn)}
                    </td>
                    <td colSpan={3} className="py-2.5 px-3 text-right font-sans text-[11px] text-slate-400">
                      Costo Total Aterrizado: {fmtMxn(model.totalLandedCostMxn)}
                    </td>
                  </tr>
                  <tr className="bg-emerald-950">
                    <td colSpan={4} className="py-3 px-3 font-sans font-black text-[#a3e635]">
                      GROSS PROFIT (UTILIDAD BRUTA TOTAL = TOTAL SALE − COSTO TOTAL)
                    </td>
                    <td colSpan={3} className="py-3 px-3 text-right font-black text-base text-[#a3e635]">
                      {fmtMxn(model.grossProfitMxn)}
                    </td>
                    <td className="py-3 px-3 text-right font-black text-sm text-emerald-300">
                      {fmtPct(model.overallMarginPct, 2)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* ===================================================================
          SUBPESTAÑA 3: GLOSA DE PROFORMA (100% ANCHO COMPLETO + PANELES DESPLEGABLES)
         =================================================================== */}
      {activeQuoterTab === 'glosa' && (
          <section
            aria-label="Matriz de glosa del pedimento"
            className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4"
          >
            {/* Cabecera ejecutiva de Glosa con resumen OK/Pendientes/Discrepancias + Copiar Pliego siempre visible */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-violet-700">
                  Auditoría Aduanal a Ancho Completo · Cotejo Campo por Campo vs. Proforma, BL y Factura
                </span>
                <div className="flex flex-wrap items-center gap-2 mt-0.5">
                  <h3 className="text-base sm:text-lg font-black text-slate-900 m-0">
                    Matriz Completa de Glosa del Pedimento
                  </h3>
                  {glosaDecision.status === 'rejected' ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-extrabold bg-rose-100 text-rose-800 border border-rose-200">
                      <AlertTriangle className="w-3.5 h-3.5" /> Observaciones detectadas
                    </span>
                  ) : glosaDecision.status === 'approved' ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-200">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Glosa aprobada
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-extrabold bg-amber-100 text-amber-800 border border-amber-200">
                      <Info className="w-3.5 h-3.5" /> Cotejo pendiente
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="px-2.5 py-1 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] font-black text-emerald-800">
                  ✓ {glosaPanelStats.summary.ok} correctos
                </span>
                <span className="px-2.5 py-1 rounded-xl bg-amber-50 border border-amber-200 text-[11px] font-black text-amber-900">
                  {glosaPanelStats.summary.pending} pendientes
                </span>
                <span
                  className={`px-2.5 py-1 rounded-xl border text-[11px] font-black ${
                    glosaPanelStats.summary.errors > 0
                      ? 'bg-rose-100 border-rose-300 text-rose-900'
                      : 'bg-slate-50 border-slate-200 text-slate-500'
                  }`}
                >
                  ⚠ {glosaPanelStats.summary.errors} discrepancias
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setGlosaPanelOverrides({
                      header: true,
                      values: true,
                      transport: true,
                      commercial: true,
                      mve: true,
                      partidas: true,
                    })
                  }
                  className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold border border-slate-200 cursor-pointer"
                >
                  Expandir todos
                </button>
                <button
                  type="button"
                  onClick={() => setGlosaPanelOverrides({})}
                  className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold border border-slate-200 cursor-pointer"
                  title="Colapsa automáticamente los apartados 100% OK y mantiene abiertos los que tienen alertas o pendientes"
                >
                  Colapsar ✓ OK
                </button>
                <button
                  type="button"
                  onClick={handleCopyGlosaText}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#6a9a04] hover:bg-[#5a8303] text-white text-xs font-black border-none cursor-pointer shadow-xs"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedGlosa ? '✓ Pliego copiado' : 'Copiar pliego de glosa'}</span>
                </button>
              </div>
            </div>

            {/* BARRA DE CARGA DE PROFORMA + REFERENCIAS EN VIVO DEL COTIZADOR */}
            <div className="p-3.5 rounded-xl bg-violet-50/70 border border-violet-200/80 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-[11px] font-black text-violet-950 block">
                    Cargar Proforma de Agencia Aduanal (Nueva Operación o Proforma Corregida)
                  </span>
                  <div className="flex flex-wrap items-center gap-2 mt-1 text-[10.5px] font-mono text-violet-900">
                    <span className="px-2 py-0.5 rounded bg-white border border-violet-200">
                      Valor Aduana esp.: <strong>{fmtMxn(Math.round(model.valorAduanaMxn), 0)}</strong>
                    </span>
                    <span className="px-2 py-0.5 rounded bg-white border border-violet-200">
                      Liquidación esp.: <strong>{fmtMxn(expectedLiquidation, 0)}</strong>
                    </span>
                    <span className="px-2 py-0.5 rounded bg-white border border-violet-200">
                      TDC Pedimento: <strong>{scenario.tdcPedimento || '—'}</strong>
                    </span>
                    {scenario.lastProformaFileName && (
                      <span className="px-2 py-0.5 rounded bg-violet-100 text-violet-950 font-bold border border-violet-200">
                        Proforma activa: {scenario.lastProformaFileName}
                        {scenario.lastProformaLoadedAt ? ` · ${scenario.lastProformaLoadedAt}` : ''}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-violet-700 hover:bg-violet-800 text-white text-xs font-bold cursor-pointer shadow-sm">
                    <FileText className="w-3.5 h-3.5" />
                    <span>{uploadingProforma ? 'Leyendo PDF...' : 'Subir Proforma PDF'}</span>
                    <input
                      type="file"
                      accept="application/pdf,.pdf,.txt"
                      onChange={handleProformaFileUpload}
                      disabled={uploadingProforma}
                      className="hidden"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowPasteProforma((v) => !v)}
                    className="px-2.5 py-1.5 rounded-xl bg-white border border-violet-200 text-violet-900 hover:bg-violet-100/50 text-xs font-bold cursor-pointer"
                  >
                    Pegar texto
                  </button>
                  <button
                    type="button"
                    onClick={handleClearGlosaFields}
                    className="px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-600 hover:text-rose-700 text-xs font-bold cursor-pointer"
                    title="Limpiar todos los campos de la matriz de glosa"
                  >
                    Limpiar glosa
                  </button>
                </div>
              </div>

              {showPasteProforma && (
                <div className="space-y-2 pt-1">
                  <textarea
                    rows={3}
                    value={proformaPasteText}
                    onChange={(e) => setProformaPasteText(e.target.value)}
                    placeholder="Pega aquí el texto copiado del PDF de la proforma del pedimento (encabezado, valores, cuadro de liquidación, contenedores)..."
                    className="w-full p-2.5 rounded-xl border border-violet-300 bg-white text-xs font-mono"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowPasteProforma(false)}
                      className="px-3 py-1 rounded-lg bg-white border border-slate-200 text-xs font-bold text-slate-600 cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={handleApplyPastedProforma}
                      className="px-3 py-1 rounded-lg bg-violet-700 text-white text-xs font-bold border-none cursor-pointer"
                    >
                      Extraer campos a la matriz
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* BLOQUE 1: ENCABEZADO ADUANAL Y RÉGIMEN (DESPLEGABLE) */}
            <div className="rounded-xl border border-slate-200/90 overflow-hidden bg-white">
              <button
                type="button"
                onClick={() => toggleGlosaPanel('header')}
                className="w-full px-3.5 py-2.5 bg-slate-50/90 hover:bg-slate-100/80 flex items-center justify-between flex-wrap gap-2 text-left border-none cursor-pointer"
              >
                <span className="text-[11px] font-black uppercase tracking-wider text-slate-800">
                  1. Encabezado del Pedimento y Régimen (Art. 56 LA)
                </span>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {scenario.declaredEntryDate && (
                    <span className="text-[10px] font-mono font-bold text-slate-700 bg-white px-2 py-0.5 rounded border border-slate-200">
                      Entrada: {scenario.declaredEntryDate}
                    </span>
                  )}
                  {scenario.declaredPaymentDate && (
                    <span className="text-[10px] font-mono font-bold text-slate-700 bg-white px-2 py-0.5 rounded border border-slate-200">
                      Pago: {scenario.declaredPaymentDate}
                    </span>
                  )}
                  <span className="text-[10px] font-mono font-bold text-violet-700 bg-violet-50 px-2 py-0.5 rounded border border-violet-200">
                    {scenario.operationType || 'IMP'} · {scenario.pedimentoKey || 'A1'} · {scenario.destinationKey || 'IMD'}
                  </span>
                  {glosaPanelStats.header.ok > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 text-[10px] font-extrabold">
                      ✓ Capturado
                    </span>
                  )}
                  {isGlosaPanelOpen('header') ? (
                    <ChevronUp className="w-4 h-4 text-slate-500" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-500" />
                  )}
                </div>
              </button>
              {isGlosaPanelOpen('header') && (
              <div className="p-3.5 border-t border-slate-200/80 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500">Tipo Op. / Clave</label>
                  <div className="flex gap-1">
                    <input
                      type="text"
                      value={scenario.operationType ?? 'IMP'}
                      onChange={(e) => setField('operationType', e.target.value.toUpperCase())}
                      className="w-1/2 px-2 py-1 rounded-lg border border-slate-200 bg-white font-mono font-bold text-xs text-center"
                      title="Tipo de Operación (IMP)"
                    />
                    <input
                      type="text"
                      value={scenario.pedimentoKey ?? 'A1'}
                      onChange={(e) => setField('pedimentoKey', e.target.value.toUpperCase())}
                      className="w-1/2 px-2 py-1 rounded-lg border border-slate-200 bg-white font-mono font-bold text-xs text-center"
                      title="Clave de Pedimento (A1)"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500">Régimen / Destino</label>
                  <input
                    type="text"
                    value={scenario.destinationKey ?? 'IMD (9)'}
                    onChange={(e) => setField('destinationKey', e.target.value)}
                    className="w-full px-2 py-1 rounded-lg border border-slate-200 bg-white font-mono font-bold text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500">Aduana / Sección</label>
                  <input
                    type="text"
                    placeholder="Ej. 470 · Manzanillo"
                    value={scenario.customsOffice || ''}
                    onChange={(e) => setField('customsOffice', e.target.value)}
                    className="w-full px-2 py-1 rounded-lg border border-slate-200 bg-white font-mono font-bold text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500">Patente / No. Pedimento</label>
                  <input
                    type="text"
                    placeholder="Ej. 26 47 XXXX XXXXXXX"
                    value={scenario.pedimentoNumber || scenario.title || ''}
                    onChange={(e) => setField('pedimentoNumber', e.target.value)}
                    className="w-full px-2 py-1 rounded-lg border border-slate-200 bg-white font-mono font-bold text-xs"
                  />
                </div>
              </div>
              )}
            </div>

            {/* BLOQUE 2: MATRIZ DE COTEJO DE VALORES Y LIQUIDACIÓN (DESPLEGABLE) */}
            <div className="rounded-xl border border-slate-200/90 overflow-hidden bg-white">
              <div
                className={`px-3.5 py-2.5 flex items-center justify-between flex-wrap gap-2 ${
                  glosaPanelStats.values.errors > 0
                    ? 'bg-rose-50/80'
                    : glosaPanelStats.values.pending === 0 && glosaPanelStats.values.ok > 0
                    ? 'bg-emerald-50/60'
                    : 'bg-slate-50/90'
                }`}
              >
                <button
                  type="button"
                  onClick={() => toggleGlosaPanel('values')}
                  className="flex items-center gap-2 text-left bg-transparent border-none cursor-pointer p-0 flex-1 min-w-0"
                >
                  <span className="text-[11px] font-black uppercase tracking-wider text-slate-800">
                    2. Cotejo de Valores e Incrementables (Cálculo Esperado vs. Declarado en Proforma)
                  </span>
                  {glosaPanelStats.values.errors > 0 ? (
                    <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-900 border border-rose-300 text-[10px] font-extrabold shrink-0">
                      ⚠ {glosaPanelStats.values.errors} discrepancia(s)
                    </span>
                  ) : glosaPanelStats.values.pending === 0 && glosaPanelStats.values.ok > 0 ? (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 text-[10px] font-extrabold shrink-0">
                      ✓ {glosaPanelStats.values.ok} OK
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-200 text-[10px] font-extrabold shrink-0">
                      {glosaPanelStats.values.ok} OK · {glosaPanelStats.values.pending} pend.
                    </span>
                  )}
                </button>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setField('declaredTdcPedimento', String(scenario.tdcPedimento || ''));
                      setField('declaredValorDolares', String(model.valorDolaresPedimento.toFixed(2)));
                      setField('declaredValorAduanaMxn', String(Math.round(model.valorAduanaMxn)));
                      setField('declaredValorComercialMxn', String(Math.round(model.valorComercialPedimentoMxn)));
                      setField('declaredFleteMxn', String(Math.round(model.fletePedimentoMxn)));
                      setField('declaredSeguroMxn', String(Math.round(model.otrosIncrPedimentoMxn)));
                      setField('declaredObsFleteUsd', String(model.oceanPureUsd.toFixed(2)));
                      setField('declaredObsSeguroUsd', String(model.insuranceUsd.toFixed(2)));
                      setField('declaredTotalLiquidationMxn', String(expectedLiquidation));
                    }}
                    className="text-[10.5px] font-bold text-violet-700 hover:underline bg-transparent border-none cursor-pointer"
                    title="Llenar columna proforma con los valores esperados para solo editar el que venga distinto"
                  >
                    Autollenar con esperados
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleGlosaPanel('values')}
                    className="p-0.5 bg-transparent border-none cursor-pointer text-slate-500"
                    aria-label="Desplegar valores e incrementables"
                  >
                    {isGlosaPanelOpen('values') ? (
                      <ChevronUp className="w-4 h-4" />
                    ) : (
                      <ChevronDown className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>
              {isGlosaPanelOpen('values') && (
              <div className="overflow-x-auto border-t border-slate-200">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead className="bg-slate-100 text-slate-600 text-[9px] font-extrabold uppercase tracking-wider">
                    <tr>
                      <th className="py-1.5 px-2.5">Campo del Pedimento</th>
                      <th className="py-1.5 px-2 text-right">Esperado (Cálculo)</th>
                      <th className="py-1.5 px-2 text-right">Declarado en Proforma</th>
                      <th className="py-1.5 px-2.5 text-right">Estado / Dif.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono">
                    {glosaValueChecks.map((chk) => (
                      <tr
                        key={chk.key}
                        className={chk.isMismatch ? 'bg-rose-50/70' : 'hover:bg-slate-50/80'}
                      >
                        <td className="py-1.5 px-2.5 font-sans font-bold text-slate-700">
                          {chk.label}
                        </td>
                        <td className="py-1.5 px-2 text-right font-bold text-slate-900">
                          {chk.format(chk.expected)}
                        </td>
                        <td className="py-1.5 px-2 text-right">
                          <input
                            type="number"
                            step="any"
                            placeholder="Capturar..."
                            value={scenario[chk.key] ?? ''}
                            onChange={(e) => setField(chk.key, e.target.value)}
                            className={`w-28 px-2 py-0.5 text-right rounded border text-[11px] font-mono font-bold ${
                              chk.isMismatch
                                ? 'border-rose-400 bg-white text-rose-900'
                                : 'border-slate-200 bg-white text-slate-900'
                            }`}
                          />
                        </td>
                        <td className="py-1.5 px-2.5 text-right font-sans">
                          {!chk.hasDeclared ? (
                            <span className="text-[10px] text-slate-400">Por verificar</span>
                          ) : chk.isMismatch ? (
                            <span className="text-[10px] font-extrabold text-rose-700">
                              ⚠ {chk.diff > 0 ? '+' : ''}
                              {chk.format(chk.diff)}
                            </span>
                          ) : (
                            <span className="text-[10px] font-extrabold text-emerald-700">
                              ✓ OK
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

            {/* BLOQUE 3: COTEJO DE TRANSPORTE (DESPLEGABLE) */}
            <div className="rounded-xl border border-slate-200/90 overflow-hidden bg-white">
              <div
                className={`px-3.5 py-2.5 flex items-center justify-between flex-wrap gap-2 ${
                  glosaPanelStats.transport.errors > 0
                    ? 'bg-rose-50/80'
                    : glosaPanelStats.transport.pending === 0 && glosaPanelStats.transport.ok > 0
                    ? 'bg-emerald-50/60'
                    : 'bg-slate-50/90'
                }`}
              >
                <button
                  type="button"
                  onClick={() => toggleGlosaPanel('transport')}
                  className="flex items-center gap-2 text-left bg-transparent border-none cursor-pointer p-0 flex-1 min-w-0"
                >
                  <span className="text-[11px] font-black uppercase tracking-wider text-slate-800">
                    3. Transporte (BL), Contenedores, Peso Bruto y Bultos (BL/Packing vs. Proforma)
                  </span>
                  {glosaPanelStats.transport.errors > 0 ? (
                    <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-900 border border-rose-300 text-[10px] font-extrabold shrink-0">
                      ⚠ {glosaPanelStats.transport.errors} discrepancia(s)
                    </span>
                  ) : glosaPanelStats.transport.pending === 0 && glosaPanelStats.transport.ok > 0 ? (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 text-[10px] font-extrabold shrink-0">
                      ✓ {glosaPanelStats.transport.ok} OK
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-200 text-[10px] font-extrabold shrink-0">
                      {glosaPanelStats.transport.ok} OK · {glosaPanelStats.transport.pending} pend.
                    </span>
                  )}
                </button>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setField('declaredBlNumber', scenario.blNumber || '');
                      setField('declaredContainers', scenario.containers || '');
                      setField('declaredGrossWeightKg', scenario.expectedGrossWeightKg || '');
                      setField('declaredPackages', scenario.expectedPackages || '');
                    }}
                    className="text-[10.5px] font-bold text-violet-700 hover:underline bg-transparent border-none cursor-pointer"
                  >
                    Autollenar con BL
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleGlosaPanel('transport')}
                    className="p-0.5 bg-transparent border-none cursor-pointer text-slate-500"
                    aria-label="Desplegar transporte y contenedores"
                  >
                    {isGlosaPanelOpen('transport') ? (
                      <ChevronUp className="w-4 h-4" />
                    ) : (
                      <ChevronDown className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>
              {isGlosaPanelOpen('transport') && (
              <div className="overflow-x-auto border-t border-slate-200">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead className="bg-slate-100 text-slate-600 text-[9px] font-extrabold uppercase tracking-wider">
                    <tr>
                      <th className="py-1.5 px-2.5">Dato Logístico</th>
                      <th className="py-1.5 px-2">Esperado (BL / Packing List)</th>
                      <th className="py-1.5 px-2">Declarado en Proforma</th>
                      <th className="py-1.5 px-2.5 text-right">Estado / Match</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono">
                    {glosaDocChecks.transport.map((row) => (
                      <tr
                        key={row.decKey}
                        className={
                          row.isMismatch
                            ? 'bg-rose-50/80'
                            : row.isMatch
                            ? 'bg-emerald-50/30'
                            : 'hover:bg-slate-50/80'
                        }
                      >
                        <td className="py-1.5 px-2.5 font-sans font-bold text-slate-700">
                          {row.label}
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type={row.isNumeric ? 'number' : 'text'}
                            step="any"
                            placeholder={row.placeholder || 'Capturar de BL...'}
                            value={scenario[row.expKey] ?? ''}
                            onChange={(e) => setField(row.expKey, e.target.value)}
                            className="w-full px-2 py-0.5 rounded border border-slate-300 bg-white text-[11px] font-mono font-bold text-slate-900"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type={row.isNumeric ? 'number' : 'text'}
                            step="any"
                            placeholder="De Proforma..."
                            value={scenario[row.decKey] ?? ''}
                            onChange={(e) => setField(row.decKey, e.target.value)}
                            className={`w-full px-2 py-0.5 rounded border text-[11px] font-mono font-bold ${
                              row.isMismatch
                                ? 'border-rose-400 bg-rose-50 text-rose-900'
                                : row.isMatch
                                ? 'border-emerald-300 bg-emerald-50/40 text-emerald-950'
                                : 'border-slate-200 bg-white text-slate-900'
                            }`}
                          />
                        </td>
                        <td className="py-1.5 px-2.5 text-right font-sans whitespace-nowrap">
                          {row.status === 'pending' ? (
                            <span className="text-[10px] text-slate-400">Por verificar</span>
                          ) : row.isMismatch ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-extrabold border border-rose-200">
                              ⚠ {row.diffText || 'Difiere'}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-extrabold border border-emerald-200">
                              ✓ OK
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

            {/* BLOQUE 4: COTEJO COMERCIAL (FACTURA, COVE, PROVEEDOR E IMPORTADOR — DESPLEGABLE) */}
            <div className="rounded-xl border border-slate-200/90 overflow-hidden bg-white">
              <div
                className={`px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 ${
                  glosaPanelStats.commercial.errors > 0
                    ? 'bg-rose-50/80'
                    : glosaPanelStats.commercial.pending === 0 && glosaPanelStats.commercial.ok > 0
                    ? 'bg-emerald-50/60'
                    : 'bg-slate-50/90'
                }`}
              >
                <button
                  type="button"
                  onClick={() => toggleGlosaPanel('commercial')}
                  className="flex items-center gap-2 text-left bg-transparent border-none cursor-pointer p-0 flex-1 min-w-0"
                >
                  <span className="text-[11px] font-black uppercase tracking-wider text-slate-800">
                    4. Factura Comercial, COVE, Proveedor (Domicilio por Factores) e Importador
                  </span>
                  {glosaPanelStats.commercial.errors > 0 ? (
                    <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-900 border border-rose-300 text-[10px] font-extrabold shrink-0">
                      ⚠ {glosaPanelStats.commercial.errors} discrepancia(s)
                    </span>
                  ) : glosaPanelStats.commercial.pending === 0 && glosaPanelStats.commercial.ok > 0 ? (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 text-[10px] font-extrabold shrink-0">
                      ✓ {glosaPanelStats.commercial.ok} OK
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-200 text-[10px] font-extrabold shrink-0">
                      {glosaPanelStats.commercial.ok} OK · {glosaPanelStats.commercial.pending} pend.
                    </span>
                  )}
                </button>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <select
                    aria-label="Seleccionar fabricante registrado"
                    value=""
                    onChange={(e) => {
                      if (e.target.value) handleSelectKnownSupplier(e.target.value);
                    }}
                    className="px-2 py-0.5 rounded-lg border border-violet-200 bg-violet-50/70 text-[10px] font-extrabold text-violet-900 cursor-pointer"
                    title="Cargar razón social, Tax ID y domicilio desde el módulo de Fabricantes"
                  >
                    <option value="">
                      {manufacturerDirectory.length > 0
                        ? `Fabricantes registrados (${manufacturerDirectory.length})...`
                        : 'Seleccionar fabricante...'}
                    </option>
                    {manufacturerDirectory.map((sup) => (
                      <option key={sup.id} value={sup.id}>
                        {sup.shortName}
                        {sup.zipCode ? ` (C.P. ${sup.zipCode})` : ''}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      setField('declaredInvoiceNumber', scenario.invoiceNumber || '');
                      setField('declaredCoveNumber', scenario.coveNumber || '');
                      setField('declaredMnvaFolio', scenario.mnvaFolio || '');
                      setField('declaredInvoiceDate', scenario.invoiceDate || '');
                      setField('declaredIncoterm', scenario.incoterm || 'FOB');
                      setField('declaredValMonFactUsd', String(model.totalGoodsUsd.toFixed(2)));
                      setField('declaredSupplierName', scenario.supplierName || '');
                      setField('declaredSupplierTaxId', scenario.supplierTaxId || '');
                      setField('declaredSupplierAddress', effectiveSupplierAddress || '');
                      setField('declaredVinculacion', scenario.expectedVinculacion || 'NO');
                    }}
                    className="text-[10.5px] font-bold text-violet-700 hover:underline bg-transparent border-none cursor-pointer"
                  >
                    Autollenar con Factura
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleGlosaPanel('commercial')}
                    className="p-0.5 bg-transparent border-none cursor-pointer text-slate-500"
                    aria-label="Desplegar factura, COVE e importador"
                  >
                    {isGlosaPanelOpen('commercial') ? (
                      <ChevronUp className="w-4 h-4" />
                    ) : (
                      <ChevronDown className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>
              {isGlosaPanelOpen('commercial') && (
              <div className="p-3 border-t border-slate-200 space-y-2.5">
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead className="bg-slate-100 text-slate-600 text-[9px] font-extrabold uppercase tracking-wider">
                    <tr>
                      <th className="py-1.5 px-2.5">Dato Comercial / Proveedor</th>
                      <th className="py-1.5 px-2">Esperado (Factura / COVE)</th>
                      <th className="py-1.5 px-2">Declarado en Proforma</th>
                      <th className="py-1.5 px-2.5 text-right">Estado / Match</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono">
                    {glosaDocChecks.commercial.map((row) => (
                      <tr
                        key={row.decKey}
                        className={
                          row.isMismatch
                            ? 'bg-rose-50/80'
                            : row.isMatch
                            ? 'bg-emerald-50/30'
                            : 'hover:bg-slate-50/80'
                        }
                      >
                        <td className="py-1.5 px-2.5 font-sans font-bold text-slate-700">
                          {row.label}
                          {row.isCriticalAddress && (
                            <span className="block text-[9px] font-normal text-slate-500">
                              Valida factores y C.P. sin importar orden (Art. 151 VI LA)
                            </span>
                          )}
                        </td>
                        <td className="py-1.5 px-2">
                          {row.expKey ? (
                            <input
                              type={row.isNumeric ? 'number' : 'text'}
                              step="any"
                              placeholder={row.placeholder || 'Capturar de Factura...'}
                              value={
                                row.expKey === 'supplierAddress'
                                  ? scenario.supplierAddress || effectiveSupplierAddress || ''
                                  : scenario[row.expKey] ?? ''
                              }
                              onChange={(e) => setField(row.expKey, e.target.value)}
                              className="w-full px-2 py-0.5 rounded border border-slate-300 bg-white text-[11px] font-mono font-bold text-slate-900"
                              title={
                                row.expKey === 'supplierAddress'
                                  ? scenario.supplierAddress || effectiveSupplierAddress || ''
                                  : undefined
                              }
                            />
                          ) : (
                            <span className="px-2 py-0.5 block font-bold text-slate-900">
                              {fmtUsd(model.totalGoodsUsd)}
                            </span>
                          )}
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type={row.isNumeric ? 'number' : 'text'}
                            step="any"
                            placeholder="De Proforma..."
                            value={scenario[row.decKey] ?? ''}
                            onChange={(e) => setField(row.decKey, e.target.value)}
                            title={scenario[row.decKey] || undefined}
                            className={`w-full px-2 py-0.5 rounded border text-[11px] font-mono font-bold ${
                              row.isMismatch
                                ? 'border-rose-400 bg-rose-50 text-rose-900'
                                : row.isMatch
                                ? 'border-emerald-300 bg-emerald-50/40 text-emerald-950'
                                : 'border-slate-200 bg-white text-slate-900'
                            }`}
                          />
                        </td>
                        <td className="py-1.5 px-2.5 text-right font-sans whitespace-nowrap">
                          {row.status === 'pending' ? (
                            <span className="text-[10px] text-slate-400">Por verificar</span>
                          ) : row.isMismatch ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-extrabold border border-rose-200">
                              ⚠ {row.diffText || 'Difiere'}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-extrabold border border-emerald-200">
                              {row.matchBadgeText || '✓ OK'}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div
                className={`p-2.5 rounded-xl border text-[11px] flex flex-wrap items-center justify-between gap-2 ${
                  glosaDocChecks.importer?.isMismatch
                    ? 'bg-rose-50 border-rose-300'
                    : glosaDocChecks.importer?.isMatch
                    ? 'bg-emerald-50/50 border-emerald-200'
                    : 'bg-slate-50 border-slate-200/80'
                }`}
              >
                <div>
                  <span className="text-[10px] font-extrabold text-slate-600 uppercase">
                    Importador Oficial (Expediente Fiscal):
                  </span>{' '}
                  <strong className="text-slate-900">
                    {glosaDocChecks.importer?.expectedName}
                  </strong>{' '}
                  ·{' '}
                  <span className="font-mono font-bold text-violet-800">
                    RFC: {glosaDocChecks.importer?.expectedRfc}
                  </span>
                  <span className="block sm:inline sm:ml-2 text-[10px] text-slate-500">
                    {glosaDocChecks.importer?.expectedAddress}
                  </span>
                </div>
                {glosaDocChecks.importer?.status === 'match' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-extrabold border border-emerald-200">
                    ✓ RFC y Domicilio Fiscal Verificados
                  </span>
                )}
                {glosaDocChecks.importer?.status === 'mismatch' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-extrabold border border-rose-200">
                    ⚠ {glosaDocChecks.importer.diffText}
                  </span>
                )}
              </div>
              </div>
              )}
            </div>

            {/* BLOQUE 4B: AUDITORÍA CRUZADA MVE (FORMATO E2 · RGCE 1.5.1) ↔ PROFORMA (PANEL DESPLEGABLE PROPIO) */}
            {mveCrossAudit && mveCrossAudit.checks.length > 0 && (
              <div
                className={`rounded-xl border overflow-hidden text-[11px] ${
                  mveCrossAudit.isClean
                    ? 'bg-white border-emerald-200'
                    : 'bg-white border-rose-300'
                }`}
              >
                <button
                  type="button"
                  onClick={() => toggleGlosaPanel('mve')}
                  className={`w-full px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-left border-none cursor-pointer ${
                    mveCrossAudit.isClean
                      ? 'bg-emerald-50/60 hover:bg-emerald-50'
                      : 'bg-rose-50/80 hover:bg-rose-50'
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    <ShieldCheck
                      className={`w-4 h-4 ${
                        mveCrossAudit.isClean ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    />
                    <span className="text-[11px] font-black uppercase tracking-wider text-slate-800">
                      Cotejo Cruzado MVE (Formato E2 · RGCE 1.5.1) ↔ Proforma de Pedimento
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {mveCrossAudit.summary?.totalIndirectPaymentsUsd > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-extrabold">
                        Pagos Indirectos Art. 64: +USD $
                        {mveCrossAudit.summary.totalIndirectPaymentsUsd.toLocaleString('en-US', {
                          minimumFractionDigits: 2,
                        })}
                      </span>
                    )}
                    {mveCrossAudit.isClean ? (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 text-[10px] font-extrabold">
                        ✓ MVE y Pedimento alineados
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-300 text-[10px] font-extrabold">
                        ⚠ {mveCrossAudit.mismatches.length} discrepancia(s) MVE · Riesgo multa 130%–150%
                      </span>
                    )}
                    {isGlosaPanelOpen('mve') ? (
                      <ChevronUp className="w-4 h-4 text-slate-500" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-500" />
                    )}
                  </div>
                </button>
                {isGlosaPanelOpen('mve') && (
                  <div className="p-3 border-t border-slate-200 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                    {mveCrossAudit.checks.map((chk) => (
                      <div
                        key={chk.id}
                        className={`px-2.5 py-2 rounded-lg border flex items-start justify-between gap-2 ${
                          chk.status === 'differs'
                            ? 'bg-rose-50/40 border-rose-300'
                            : chk.status === 'matches'
                            ? 'bg-emerald-50/30 border-emerald-200'
                            : 'bg-slate-50/70 border-slate-200'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-slate-800 text-[11px]">{chk.label}</div>
                          <div className="text-[10.5px] font-mono text-slate-600 mt-0.5">
                            MVE: <strong className="text-slate-900">{chk.expected}</strong> · Proforma:{' '}
                            <strong className="text-slate-900">{chk.declared}</strong>
                          </div>
                          {chk.note && (
                            <div
                              className={`text-[10px] mt-0.5 ${
                                chk.status === 'differs'
                                  ? 'text-rose-700 font-semibold'
                                  : 'text-slate-500'
                              }`}
                            >
                              {chk.note}
                            </div>
                          )}
                        </div>
                        <span
                          className={`shrink-0 px-1.5 py-0.5 rounded text-[9.5px] font-extrabold ${
                            chk.status === 'differs'
                              ? 'bg-rose-100 text-rose-800'
                              : chk.status === 'matches'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {chk.status === 'differs'
                            ? 'Difiere'
                            : chk.status === 'matches'
                            ? '✓ OK'
                            : 'Revisar'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* BLOQUE 5: GLOSA DE PARTIDAS DEL PEDIMENTO (DESPLEGABLE) */}
            <div className="rounded-xl border border-slate-200/90 overflow-hidden bg-white">
              <button
                type="button"
                onClick={() => toggleGlosaPanel('partidas')}
                className={`w-full px-3.5 py-2.5 flex items-center justify-between flex-wrap gap-2 text-left border-none cursor-pointer ${
                  glosaPanelStats.partidas.errors > 0
                    ? 'bg-rose-50/80 hover:bg-rose-50'
                    : glosaPanelStats.partidas.pending === 0 && glosaPanelStats.partidas.ok > 0
                    ? 'bg-emerald-50/60 hover:bg-emerald-50'
                    : 'bg-slate-50/90 hover:bg-slate-100/80'
                }`}
              >
                <span className="text-[11px] font-black uppercase tracking-wider text-slate-800">
                  5. Glosa de Partidas del Pedimento (Catálogo vs. Página 2 de la Proforma)
                </span>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {partidaReconciliation.isReconciledByFraction && (
                    <span className="text-[10px] font-extrabold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded border border-emerald-300">
                      ✓ Cuadra por Fracción ({partidaReconciliation.activeCount} SKU ↔ {partidaReconciliation.decCount} partidas · {partidaReconciliation.declaredTotalQty.toLocaleString('es-MX')} PZA)
                    </span>
                  )}
                  {partidaCountMismatch && (
                    <span className="text-[10px] font-extrabold text-rose-800 bg-rose-100 px-2 py-0.5 rounded border border-rose-300">
                      ⚠ Cotizador: {partidaCountMismatch.activeCount} SKU(s) ({partidaCountMismatch.activeTotalQty.toLocaleString('es-MX')} PZA) vs. Proforma: {partidaCountMismatch.decCount} partida(s) ({partidaCountMismatch.declaredTotalQty.toLocaleString('es-MX')} PZA)
                    </span>
                  )}
                  {Array.isArray(scenario.declaredPartidas) && scenario.declaredPartidas.length > 0 && (
                    <span className="text-[10px] font-bold text-violet-700 bg-violet-50 px-2 py-0.5 rounded border border-violet-200">
                      {scenario.declaredPartidas.length} partida(s) leídas del PDF
                    </span>
                  )}
                  {glosaPanelStats.partidas.errors > 0 ? (
                    <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-900 border border-rose-300 text-[10px] font-extrabold">
                      ⚠ {glosaPanelStats.partidas.errors} obs.
                    </span>
                  ) : glosaPanelStats.partidas.ok > 0 && glosaPanelStats.partidas.pending === 0 ? (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 text-[10px] font-extrabold">
                      ✓ {glosaPanelStats.partidas.ok} OK
                    </span>
                  ) : null}
                  {isGlosaPanelOpen('partidas') ? (
                    <ChevronUp className="w-4 h-4 text-slate-500" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-500" />
                  )}
                </div>
              </button>
              {isGlosaPanelOpen('partidas') && (
              <div className="p-3 border-t border-slate-200 space-y-2.5">
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead className="bg-slate-100 text-slate-600 text-[9px] font-extrabold uppercase tracking-wider">
                    <tr>
                      <th className="py-1.5 px-2">#</th>
                      <th className="py-1.5 px-2">SKU / Modelo</th>
                      <th className="py-1.5 px-2">Fracción (Catálogo vs Proforma)</th>
                      <th className="py-1.5 px-2 text-right">Cant. UMC (Esp vs Prof)</th>
                      <th className="py-1.5 px-2 text-right">IGI % (Esp vs Prof)</th>
                      <th className="py-1.5 px-2">NOM / Identif.</th>
                      <th className="py-1.5 px-2 text-right">Estado</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono">
                    {partidaComparisons.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-4 text-center font-sans text-slate-400">
                          Sin partidas activas para glosar
                        </td>
                      </tr>
                    ) : (
                      partidaComparisons.map((pc) => {
                        const { line, decPartida } = pc;
                        return (
                          <tr
                            key={`glosa-seq-${line.id}`}
                            className={
                              pc.isMismatch
                                ? 'bg-rose-50/80'
                                : pc.isMatch
                                ? 'bg-emerald-50/30'
                                : 'hover:bg-slate-50/80'
                            }
                          >
                            <td className="py-1.5 px-2 font-bold text-slate-500">{pc.seq}</td>
                            <td className="py-1.5 px-2 font-sans">
                              <span className="font-bold text-slate-900">{line.sku}</span>{' '}
                              <span className="text-slate-600">{line.name}</span>
                            </td>
                            <td className="py-1.5 px-2">
                              <div className="flex items-center gap-1 flex-wrap">
                                {line.fraction ? (
                                  <span className="font-bold text-violet-900 bg-violet-50 px-1.5 py-0.5 rounded border border-violet-200">
                                    {line.fraction}
                                  </span>
                                ) : (
                                  <span className="font-sans font-bold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                                    ⚠ Sin fracción
                                  </span>
                                )}
                                {decPartida && (
                                  <span
                                    className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
                                      pc.fracMatch === false
                                        ? 'bg-rose-100 text-rose-800 border border-rose-300'
                                        : 'bg-emerald-100/70 text-emerald-900'
                                    }`}
                                    title="Fracción + NICO declarada en página 2 de la proforma"
                                  >
                                    Prof: {decPartida.fraction} {decPartida.nico}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-1.5 px-2 text-right">
                              <span className="font-bold text-slate-900">
                                {line.qty.toLocaleString('es-MX')}
                              </span>
                              {decPartida && decPartida.qty != null && (
                                <span
                                  className={`block text-[10px] font-bold ${
                                    pc.qtyMatch === false ? 'text-rose-700' : 'text-emerald-700'
                                  }`}
                                >
                                  Prof: {decPartida.qty.toLocaleString('es-MX')} PZA
                                </span>
                              )}
                              {pc.splitBreakdown && (
                                <span className="block text-[9px] font-sans font-semibold text-emerald-700">
                                  ({pc.splitBreakdown})
                                </span>
                              )}
                            </td>
                            <td className="py-1.5 px-2 text-right">
                              {line.hasIgi ? (
                                <span className="font-bold text-slate-900">{line.igiRatePct}%</span>
                              ) : (
                                <span className="font-sans font-bold text-amber-700">⚠ Falta</span>
                              )}
                              {decPartida && decPartida.igiRate != null && (
                                <span
                                  className={`block text-[10px] font-bold ${
                                    pc.igiMatch === false ? 'text-rose-700' : 'text-emerald-700'
                                  }`}
                                >
                                  Prof: {decPartida.igiRate}%
                                </span>
                              )}
                            </td>
                            <td className="py-1.5 px-2 font-sans">
                              <input
                                type="text"
                                placeholder="NOM / Cartas..."
                                value={line.glosaNote ?? decPartida?.nom ?? ''}
                                onChange={(e) => updateLine(line.id, 'glosaNote', e.target.value)}
                                className="w-28 px-1.5 py-0.5 rounded border border-slate-200 bg-white text-[10px] font-mono font-bold text-slate-700"
                              />
                            </td>
                            <td className="py-1.5 px-2 text-right font-sans whitespace-nowrap">
                              {!decPartida ? (
                                <span className="text-[10px] text-slate-400">Por verificar</span>
                              ) : pc.isMismatch ? (
                                <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-extrabold border border-rose-200">
                                  ⚠ Difiere
                                </span>
                              ) : pc.isMatch ? (
                                <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-extrabold border border-emerald-200">
                                  ✓ OK
                                </span>
                              ) : (
                                <span className="text-[10px] text-amber-700 font-bold">
                                  Incompleto
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
              {partidaReconciliation.isCountDifferent &&
                Array.isArray(scenario.declaredPartidas) &&
                scenario.declaredPartidas.length > 0 && (
                  <div
                    className={`p-2.5 rounded-xl border text-[11px] space-y-1 ${
                      partidaReconciliation.isReconciledByFraction
                        ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                        : 'bg-amber-50/80 border-amber-200 text-amber-950'
                    }`}
                  >
                    <div className="font-bold">
                      {partidaReconciliation.isReconciledByFraction
                        ? 'Desglose de partidas en Proforma (conciliado 100% por Fracción, IGI y piezas totales):'
                        : 'Detalle de partidas leídas de la Proforma (Página 2) para revisión:'}
                    </div>
                    <div className="flex flex-wrap gap-1.5 font-mono text-[10px]">
                      {scenario.declaredPartidas.map((dp, i) => (
                        <span
                          key={`dp-detail-${dp.seq}-${i}`}
                          className="px-2 py-0.5 rounded bg-white/90 border border-slate-200 text-slate-800"
                        >
                          <strong>Partida #{dp.seq}</strong> · Fracc {dp.fraction} {dp.nico} ·{' '}
                          {dp.qty != null ? `${Number(dp.qty).toLocaleString('es-MX')} PZA` : 'Sin cant.'} · IGI{' '}
                          {dp.igiRate != null ? `${dp.igiRate}%` : '—'}
                          {dp.nom ? ` · ${dp.nom}` : ''}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              )}
            </div>

            {/* BANNER DE VEREDICTO GENERAL DE LA GLOSA */}
            <div
              role="status"
              className={`p-3 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 ${
                glosaDecision.status === 'rejected'
                  ? 'bg-rose-50 border-rose-300 text-rose-900'
                  : glosaDecision.status === 'approved'
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              <div className="flex items-center gap-2">
                {glosaDecision.status === 'rejected' ? (
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                ) : glosaDecision.status === 'approved' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <Info className="w-4 h-4 text-amber-600 shrink-0" />
                )}
                <span>{glosaDecision.bannerMessage}</span>
              </div>
            </div>

            {/* Notas libres + Pliego de Observaciones para Agencia Aduanal */}
            <div className="space-y-2">
              <div>
                <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">
                  Observación Adicional Manual (Cartas 3.1.8, No Previo, Sellos, Fechas, etc.)
                </label>
                <input
                  type="text"
                  placeholder="Ej. Verificar fecha de entrada, sello de contenedor 2 o aplicar Carta 3.1.8..."
                  value={scenario.glosaCustomNotes || ''}
                  onChange={(e) => setField('glosaCustomNotes', e.target.value)}
                  className="w-full px-3 py-1.5 rounded-xl border border-slate-200 text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                    Pliego Automático de Instrucciones para Agencia Aduanal
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyGlosaText}
                    className="text-[11px] font-bold text-[#6a9a04] hover:underline bg-transparent border-none cursor-pointer"
                  >
                    {copiedGlosa ? '✓ Copiado' : 'Copiar pliego de glosa'}
                  </button>
                </div>
                <pre
                  className={`p-3 rounded-xl text-[11px] font-sans whitespace-pre-wrap m-0 leading-relaxed border ${
                    glosaDecision.status === 'rejected'
                      ? 'bg-rose-950 text-rose-100 border-rose-800'
                      : glosaDecision.status === 'approved'
                      ? 'bg-emerald-950 text-emerald-100 border-emerald-800'
                      : 'bg-slate-900 text-amber-100 border-amber-700/70'
                  }`}
                >
                  {glosaCommentsText}
                </pre>
              </div>
            </div>
          </section>
      )}
      </>
      )}
    </div>
  );
}
