'use client';
import { useState, useEffect, useCallback, useMemo } from 'react';
import { createClient } from '@/utils/supabase/client';
import { fetchAccountingDirectory } from '@/lib/accounting-pages.mjs';
import {
  fetchAllAccountingPages,
  groupBankTransactionsByRequest,
  loadPendingFinanceRequest,
  savePendingFinanceRequest,
  clearPendingFinanceRequest,
  matchesPendingFinanceRecord,
  isFinanceRejection,
} from '@/lib/accounting-phase1.mjs';
import {
  fetchAllOpeningStock,
  isPreCutoffError,
  isOpeningRpcMissingError,
} from '@/lib/accounting-opening.mjs';
import {
  isFxRpcMissingError,
  isFxMissingOpeningError,
} from '@/lib/accounting-fx.mjs';
import {
  FISCAL_PAGE_SIZE,
  buildFiscalFiltersPayload,
  isFiscalRpcMissingError,
} from '@/lib/accounting-fiscal-vault.mjs';
import {
  validateCustomsDiagnosticFile,
  validateCustomsCutoffDay,
} from '@/lib/accounting-customs.mjs';
import {
  CFDI_PAGE_SIZE,
  buildBillingOrdersFilters,
  buildBillingCatalogFilters,
  chunkCatalogBatch,
  isBillingRpcMissingError,
  isBillingCatalogRpcMissingError,
  isBillingCustomsRpcMissingError,
} from '@/lib/accounting-cfdi.mjs';

export function useContabilidad() {
  const supabase = useMemo(() => createClient(), []);

  const [access, setAccess] = useState({
    read: false,
    capture: false,
    write: false,
    approve: false,
    user_id: null,
  });
  const [checkingAccess, setCheckingAccess] = useState(true);
  const [migrationsPending, setMigrationsPending] = useState(false);

  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState(null);

  // Dashboard views (070600)
  const [organization, setOrganization] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const [mappings, setMappings] = useState([]);
  const [periods, setPeriods] = useState([]);
  const [costs, setCosts] = useState([]);
  const [holds, setHolds] = useState([]);
  const [exceptions, setExceptions] = useState([]);

  // Treasury views (070700)
  const [banks, setBanks] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [fxPurchases, setFxPurchases] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [allocations, setAllocations] = useState([]);
  const [bslSummary, setBslSummary] = useState([]);
  const [bslMovements, setBslMovements] = useState([]);

  // Opening balance state (070800)
  const [openingState, setOpeningState] = useState({
    opening: null,
    inventory_active: false,
    holds: 0,
    warehouses: [],
  });
  const [openingPendingMigration, setOpeningPendingMigration] = useState(false);

  // Reference lookups (public read-only for readable names in PRO layers & channel config)
  const [warehousesById, setWarehousesById] = useState({});
  const [distributorsById, setDistributorsById] = useState({});
  const [activeDistributors, setActiveDistributors] = useState([]);

  // Pending uncertain finance_record attempt (persisted by user_id + company)
  const [pendingCapture, setPendingCapture] = useState(null);

  const getStorage = () => (typeof window !== 'undefined' ? window.sessionStorage : null);

  const checkAccess = useCallback(async () => {
    setCheckingAccess(true);
    setMigrationsPending(false);
    try {
      if (
        typeof window !== 'undefined' &&
        (sessionStorage.getItem('test_view_role') === 'distributor' ||
          sessionStorage.getItem('test_view_role') === 'supplier')
      ) {
        const empty = { read: false, capture: false, write: false, approve: false, user_id: null };
        setAccess(empty);
        return empty;
      }

      const { data, error } = await supabase.rpc('accounting_access');
      if (error) {
        const msg = String(error.message || '').toLowerCase();
        if (msg.includes('could not find the function') || msg.includes('accounting_access')) {
          setMigrationsPending(true);
        }
        const empty = { read: false, capture: false, write: false, approve: false, user_id: null };
        setAccess(empty);
        return empty;
      }

      const parsed = {
        read: data?.read === true,
        capture: data?.capture === true || data?.write === true,
        write: data?.write === true || data?.capture === true,
        approve: data?.approve === true,
        user_id: data?.user_id || null,
      };
      setAccess(parsed);
      return parsed;
    } catch {
      const empty = { read: false, capture: false, write: false, approve: false, user_id: null };
      setAccess(empty);
      return empty;
    } finally {
      setCheckingAccess(false);
    }
  }, [supabase]);

  const loadAllData = useCallback(
    async (accessOverride = null) => {
      const activeAccess = accessOverride || access;
      setLoading(true);
      setErrorMessage(null);
      try {
        if(!activeAccess.read)return;
        const {data,error}=await supabase.from('profiles').select('id,full_name,email,client_number').eq('role','distributor').order('full_name');
        if(error)throw error;
        setActiveDistributors(data||[]);
        setOrganization({company:'LAB',label:'GreenLand · Laboratorio TEST'});
      } catch(err){
        setErrorMessage(err.message);
      } finally {
        setLoading(false);
      }
    },
    [supabase, access]
  );

  useEffect(() => {
    let active = true;
    (async () => {
      const perms = await checkAccess();
      if (active && perms.read) {
        await loadAllData(perms);
      }
    })();
    return () => {
      active = false;
    };
  }, [checkAccess]);

  const runAccountingSetup = useCallback(
    async (action, data) => {
      if (!access.capture) {
        return { ok: false, error: 'Tu usuario no cuenta con permiso de configuración.' };
      }
      try {
        const { data: resData, error } = await supabase.rpc('accounting_setup', {
          p_action: action,
          p_data: data,
        });
        if (error) {
          return { ok: false, error: error.message || 'No se pudo guardar la configuración.' };
        }
        await loadAllData();
        return { ok: true, data: resData };
      } catch (err) {
        return { ok: false, error: err?.message || 'Error de conexión al guardar configuración.' };
      }
    },
    [access.capture, supabase, loadAllData]
  );

  const saveBankAccount = useCallback(
    async (action, data) => {
      if (!access.capture) {
        return { ok: false, error: 'Tu usuario no cuenta con permiso para administrar bancos.' };
      }
      try {
        const { data: resData, error } = await supabase.rpc('finance_bank_save', {
          p_action: action,
          p_data: data,
        });
        if (error) {
          return { ok: false, error: error.message || 'No se pudo guardar la cuenta bancaria.' };
        }
        await loadAllData();
        return { ok: true, data: resData };
      } catch (err) {
        return { ok: false, error: err?.message || 'Error de conexión al guardar banco.' };
      }
    },
    [access.capture, supabase, loadAllData]
  );

  const checkFinanceRequestStatus = useCallback(
    async (requestId) => {
      try {
        const { data, error } = await supabase.rpc('finance_request_status', {
          p_request_id: requestId,
        });
        if (error) return { ok: false, error: error.message, data: null };
        return { ok: true, error: null, data };
      } catch (err) {
        return { ok: false, error: err?.message || 'Error de conexión', data: null };
      }
    },
    [supabase]
  );

  const submitFinanceRecord = useCallback(
    async (args) => {
      if (!access.capture) {
        return { ok: false, uncertain: false, error: 'Tu usuario no tiene permiso de captura.' };
      }
      if (!access.user_id || !organization?.company) {
        return {
          ok: false,
          uncertain: false,
          error: 'Configura primero la empresa antes de registrar movimientos.',
        };
      }

      const record = {
        requestId: args.p_request_id,
        args,
        savedAt: new Date().toISOString(),
      };

      // Persist all 4 arguments BEFORE calling finance_record. If browser storage fails, abort!
      if (!savePendingFinanceRequest(getStorage(), access.user_id, organization.company, record)) {
        return {
          ok: false,
          uncertain: false,
          error:
            'No se pudo resguardar el intento en el navegador. La operación no se envió; revisa el almacenamiento de tu navegador.',
        };
      }
      setPendingCapture(record);

      try {
        const { data, error } = await supabase.rpc('finance_record', args);
        if (!error && data?.id) {
          clearPendingFinanceRequest(getStorage(), access.user_id, organization.company);
          setPendingCapture(null);
          await loadAllData();
          return { ok: true, uncertain: false, id: data.id, replayed: Boolean(data.replayed) };
        }

        // Check server via finance_request_status before deciding if it committed or failed cleanly
        const statusCheck = await checkFinanceRequestStatus(args.p_request_id);
        if (statusCheck.ok && matchesPendingFinanceRecord(statusCheck.data, args)) {
          clearPendingFinanceRequest(getStorage(), access.user_id, organization.company);
          setPendingCapture(null);
          await loadAllData();
          return {
            ok: true,
            uncertain: false,
            id: statusCheck.data.id,
            replayed: true,
            recovered: true,
          };
        }

        const msg = String(error?.message || 'No se confirmó el registro.');
        if (isFinanceRejection(error) && !msg.toLowerCase().includes('reutilizada') &&
            statusCheck.ok && statusCheck.data?.status === 'unconfirmed') {
          // Definitive server-side validation rejection (no commit). Keep requestId safe to clear.
          clearPendingFinanceRequest(getStorage(), access.user_id, organization.company);
          setPendingCapture(null);
          return { ok: false, uncertain: false, error: msg };
        }

        // Uncertain: keep locked in sessionStorage + state!
        return { ok: false, uncertain: true, error: msg };
      } catch (err) {
        const statusCheck = await checkFinanceRequestStatus(args.p_request_id);
        if (statusCheck.ok && matchesPendingFinanceRecord(statusCheck.data, args)) {
          clearPendingFinanceRequest(getStorage(), access.user_id, organization.company);
          setPendingCapture(null);
          await loadAllData();
          return {
            ok: true,
            uncertain: false,
            id: statusCheck.data.id,
            replayed: true,
            recovered: true,
          };
        }
        return {
          ok: false,
          uncertain: true,
          error: err?.message || 'Se perdió la conexión durante el envío.',
        };
      }
    },
    [access.capture, access.user_id, organization?.company, supabase, loadAllData, checkFinanceRequestStatus]
  );

  const loadOpeningStock = useCallback(
    async (starts) => {
      if (!access.read) {
        return { ok: false, data: [], error: 'Sin acceso contable.', preCutoff: false };
      }
      const res = await fetchAllOpeningStock(supabase, starts);
      if (res.error) {
        return {
          ok: false,
          data: [],
          error: res.error.message || 'No se pudo reconstruir el corte de existencias.',
          preCutoff: isPreCutoffError(res.error),
        };
      }
      return { ok: true, data: res.data || [], error: null, preCutoff: false };
    },
    [access.read, supabase]
  );

  const saveOpening = useCallback(
    async (action, revision, data = {}) => {
      if (!access.capture) {
        return { ok: false, error: 'Tu usuario no cuenta con permiso de captura.' };
      }
      if (action !== 'provisional' && !access.approve) {
        return { ok: false, error: 'Solo Dirección puede activar costos o certificar la apertura definitiva.' };
      }
      try {
        const { data: resData, error } = await supabase.rpc('opening_save', {
          p_action: action,
          p_revision: revision,
          p_data: data,
        });
        if (error) {
          const msg = String(error.message || 'No se pudo guardar la apertura.');
          // Reload server state so UI can compare revision before retrying
          const latestRes = await supabase.rpc('opening_read');
          let latest = null;
          if (!latestRes.error && latestRes.data) {
            latest = {
              opening: latestRes.data.opening || null,
              inventory_active: Boolean(latestRes.data.inventory_active),
              holds: Number(latestRes.data.holds || 0),
              warehouses: Array.isArray(latestRes.data.warehouses) ? latestRes.data.warehouses : [],
            };
            setOpeningState(latest);
          }
          const isConflict = msg.toLowerCase().includes('desactualizada');
          return { ok: false, error: msg, conflict: isConflict, uncertain: false, latest };
        }
        if (resData) {
          setOpeningState({
            opening: resData.opening || null,
            inventory_active: Boolean(resData.inventory_active),
            holds: Number(resData.holds || 0),
            warehouses: Array.isArray(resData.warehouses) ? resData.warehouses : [],
          });
        }
        await loadAllData();
        return { ok: true, data: resData || null };
      } catch (err) {
        // Network error / uncertain response: reload latest server opening to compare before retrying
        let latest = null;
        try {
          const latestRes = await supabase.rpc('opening_read');
          if (!latestRes.error && latestRes.data) {
            latest = {
              opening: latestRes.data.opening || null,
              inventory_active: Boolean(latestRes.data.inventory_active),
              holds: Number(latestRes.data.holds || 0),
              warehouses: Array.isArray(latestRes.data.warehouses) ? latestRes.data.warehouses : [],
            };
            setOpeningState(latest);
          }
        } catch {
          // Ignore follow-up read error
        }
        return {
          ok: false,
          error:
            err?.message ||
            'Se perdió la conexión al guardar la apertura. Recarga y compara la revisión actual antes de reintentar.',
          conflict: false,
          uncertain: true,
          latest,
        };
      }
    },
    [access.capture, access.approve, supabase, loadAllData]
  );

  const loadFxObligations = useCallback(
    async (day) => {
      if (!access.read) {
        return { ok: false, data: null, error: 'Sin acceso contable.', rpcMissing: false };
      }
      if (!day) {
        return { ok: false, data: null, error: 'Selecciona una fecha de aplicación.', rpcMissing: false };
      }
      try {
        const { data, error } = await supabase.rpc('fx_obligations', { p_day: day });
        if (error) {
          return {
            ok: false,
            data: null,
            error: error.message || 'No se pudo consultar el tipo de cambio de obligaciones.',
            rpcMissing: isFxRpcMissingError(error),
          };
        }
        return { ok: true, data, error: null, rpcMissing: false };
      } catch (err) {
        return { ok: false, data: null, error: err?.message || 'Error de conexión.', rpcMissing: false };
      }
    },
    [access.read, supabase]
  );

  const loadFxHistory = useCallback(
    async (from, to) => {
      if (!access.read) {
        return { ok: false, data: [], error: 'Sin acceso contable.', rpcMissing: false };
      }
      try {
        const { data, error } = await supabase.rpc('fx_history', { p_from: from, p_to: to });
        if (error) {
          return {
            ok: false,
            data: [],
            error: error.message || 'No se pudo consultar el histórico de tipos de cambio.',
            rpcMissing: isFxRpcMissingError(error),
          };
        }
        return { ok: true, data: Array.isArray(data) ? data : [], error: null, rpcMissing: false };
      } catch (err) {
        return { ok: false, data: [], error: err?.message || 'Error de conexión.', rpcMissing: false };
      }
    },
    [access.read, supabase]
  );

  const loadFxPreview = useCallback(
    async (day, closeId = null) => {
      if (!access.read) {
        return {
          ok: false,
          data: null,
          error: 'Sin acceso contable.',
          rpcMissing: false,
          missingOpening: false,
        };
      }
      try {
        const { data, error } = await supabase.rpc('fx_preview', {
          p_day: day,
          p_close_id: closeId === '' || closeId === undefined ? null : closeId,
        });
        if (error) {
          return {
            ok: false,
            data: null,
            error: error.message || 'No se pudo calcular la simulación multidivisa.',
            rpcMissing: isFxRpcMissingError(error),
            missingOpening: isFxMissingOpeningError(error),
          };
        }
        return { ok: true, data, error: null, rpcMissing: false, missingOpening: false };
      } catch (err) {
        return {
          ok: false,
          data: null,
          error: err?.message || 'Error de conexión.',
          rpcMissing: false,
          missingOpening: false,
        };
      }
    },
    [access.read, supabase]
  );

  const loadFiscalDocuments = useCallback(
    async (filters = {}, cursor = null, limit = FISCAL_PAGE_SIZE) => {
      if (!access.read) {
        return { ok: false, items: [], nextCursor: null, error: 'Sin acceso contable.', rpcMissing: false };
      }
      try {
        const { data, error } = await supabase.rpc('fiscal_documents', {
          p_filters: buildFiscalFiltersPayload(filters),
          p_cursor: cursor || null,
          p_limit: Math.min(Math.max(Number(limit) || FISCAL_PAGE_SIZE, 1), 100),
        });
        if (error) {
          return {
            ok: false,
            items: [],
            nextCursor: null,
            error: error.message || 'No se pudieron consultar los comprobantes fiscales.',
            rpcMissing: isFiscalRpcMissingError(error),
          };
        }
        return {
          ok: true,
          items: Array.isArray(data?.items) ? data.items : [],
          nextCursor: data?.next_cursor ?? null,
          firstCursor: data?.first_cursor ?? null,
          summary: data?.summary ?? null,
          error: null,
          rpcMissing: false,
        };
      } catch (err) {
        return { ok: false, items: [], nextCursor: null, error: err?.message || 'Error de conexión.', rpcMissing: false };
      }
    },
    [access.read, supabase]
  );

  const loadFiscalSummary = useCallback(
    async (filters = {}) => {
      if (!access.read) {
        return { ok: false, data: null, error: 'Sin acceso contable.', rpcMissing: false };
      }
      try {
        const { data, error } = await supabase.rpc('fiscal_summary', {
          p_filters: buildFiscalFiltersPayload(filters),
        });
        if (error) {
          return {
            ok: false,
            data: null,
            error: error.message || 'No se pudo consultar el resumen fiscal.',
            rpcMissing: isFiscalRpcMissingError(error),
          };
        }
        return { ok: true, data: data || null, error: null, rpcMissing: false };
      } catch (err) {
        return { ok: false, data: null, error: err?.message || 'Error de conexión.', rpcMissing: false };
      }
    },
    [access.read, supabase]
  );

  const loadFiscalDocument = useCallback(
    async (uuid) => {
      if (!access.read) {
        return { ok: false, data: null, error: 'Sin acceso contable.', rpcMissing: false };
      }
      if (!uuid) {
        return { ok: false, data: null, error: 'Falta UUID del comprobante.', rpcMissing: false };
      }
      try {
        const { data, error } = await supabase.rpc('fiscal_document', { p_uuid: uuid });
        if (error) {
          return {
            ok: false,
            data: null,
            error: error.message || 'No se pudo cargar el detalle del comprobante.',
            rpcMissing: isFiscalRpcMissingError(error),
          };
        }
        return { ok: true, data: data || null, error: null, rpcMissing: false };
      } catch (err) {
        return { ok: false, data: null, error: err?.message || 'Error de conexión.', rpcMissing: false };
      }
    },
    [access.read, supabase]
  );

  const importFiscalFiles = useCallback(
    async (files = [], requestId) => {
      if (!access.capture) {
        return { ok: false, data: null, error: 'Tu usuario no cuenta con permiso de captura.', routeMissing: false, uncertain: false };
      }
      if (!requestId) {
        return { ok: false, data: null, error: 'Falta identificador estable de solicitud (request_id).', routeMissing: false, uncertain: false };
      }
      try {
        const formData = new FormData();
        formData.append('request_id', requestId);
        for (const file of files) {
          formData.append('files', file, file.name);
        }
        const response = await fetch('/api/contabilidad/boveda/importar', {
          method: 'POST',
          body: formData,
          credentials: 'same-origin',
        });
        if (response.status === 404 || response.status === 405) {
          return {
            ok: false,
            data: null,
            error: 'El endpoint de importación XML aún no está desplegado en el servidor.',
            routeMissing: true,
            uncertain: false,
          };
        }
        let body = null;
        try {
          body = await response.json();
        } catch {
          body = null;
        }
        if (!response.ok) {
          return {
            ok: false,
            data: body,
            error: body?.error || `Error al importar comprobantes (HTTP ${response.status}).`,
            routeMissing: false,
            uncertain: response.status >= 500,
          };
        }
        return { ok: true, data: body, error: null, routeMissing: false, uncertain: false };
      } catch (err) {
        return {
          ok: false,
          data: null,
          error: err?.message || 'Se perdió la conexión durante la carga. Puedes reintentar con el mismo folio para recuperar sin duplicar.',
          routeMissing: false,
          uncertain: true,
        };
      }
    },
    [access.capture]
  );

  const runCustomsDiagnostic = useCallback(
    async (file, options = {}) => {
      if (!access.capture) {
        return {
          ok: false,
          status: 403,
          data: null,
          error: 'Tu usuario no cuenta con permiso de captura para ejecutar prevalidaciones de pedimentos.',
        };
      }
      const check = validateCustomsDiagnosticFile(file);
      if (!check.valid) {
        return { ok: false, status: 400, data: null, error: check.error };
      }
      const rawCutoff = options?.cutoff ? String(options.cutoff).trim() : '';
      let endpoint = '/api/contabilidad/pedimentos/diagnostico';
      if (rawCutoff) {
        const dayCheck = validateCustomsCutoffDay(rawCutoff);
        if (!dayCheck.valid) {
          return { ok: false, status: 400, data: null, error: dayCheck.error };
        }
        endpoint = `${endpoint}?cutoff=${encodeURIComponent(dayCheck.day)}`;
      }
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: file,
        });
        let payload = null;
        try {
          payload = await res.json();
        } catch {
          payload = null;
        }
        if (!res.ok) {
          const fallback =
            res.status === 413
              ? 'El reporte o su diagnóstico excede el límite de 4 MiB. Se rechaza completo sin entregar muestras parciales.'
              : res.status === 409
                ? rawCutoff
                  ? 'No se pudo verificar el corte completo de recepciones o cambió durante la lectura. Reintenta el cruce.'
                  : 'La razón social del reporte no coincide con la empresa configurada.'
                : res.status === 415
                  ? 'Envía el reporte binario .xls sin formato de CONTPAQi.'
                  : 'No se pudo prevalidar el archivo de pedimentos.';
          return {
            ok: false,
            status: res.status,
            data: null,
            error: payload?.error || fallback,
          };
        }
        if (!payload || !Array.isArray(payload.pools) || typeof payload.sha256 !== 'string') {
          return {
            ok: false,
            status: 502,
            data: null,
            error: 'Respuesta inesperada del servidor de prevalidación.',
          };
        }
        return { ok: true, status: res.status, data: payload, error: null };
      } catch (err) {
        return {
          ok: false,
          status: 0,
          data: null,
          error: err?.message || 'Error de conexión al contactar el servicio de prevalidación.',
        };
      }
    },
    [access.capture]
  );

  const groupedTransactions = useMemo(
    () => groupBankTransactionsByRequest(transactions),
    [transactions]
  );

  const setBillingBoundary = useCallback(
    async (day) => {
      if (!access.approve) {
        return { ok: false, day: null, error: 'Solo Dirección puede definir la fecha de corte de facturación.', rpcMissing: false };
      }
      if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) {
        return { ok: false, day: null, error: 'Captura una fecha válida (AAAA-MM-DD).', rpcMissing: false };
      }
      try {
        const { data, error } = await supabase.rpc('billing_set_boundary', { p_day: day });
        if (error) {
          return {
            ok: false,
            day: null,
            error: error.message || 'No se pudo fijar la frontera histórica de facturación.',
            rpcMissing: isBillingRpcMissingError(error),
          };
        }
        return { ok: true, day: data || day, error: null, rpcMissing: false };
      } catch (err) {
        return { ok: false, day: null, error: err?.message || 'Error de conexión.', rpcMissing: false };
      }
    },
    [access.approve, supabase]
  );

  const loadBillingOrders = useCallback(
    async ({ filters = {}, after = null, limit = CFDI_PAGE_SIZE } = {}) => {
      if (!access.read) {
        return { ok: false, data: null, error: 'Sin acceso contable.', rpcMissing: false };
      }
      try {
        const pFilters = buildBillingOrdersFilters(filters);
        const { data, error } = await supabase.rpc('billing_orders', {
          p_filters: pFilters,
          p_after: after || null,
          p_limit: Math.min(100, Math.max(1, Number(limit) || CFDI_PAGE_SIZE)),
        });
        if (error) {
          return {
            ok: false,
            data: null,
            error: error.message || 'No se pudo consultar la bandeja de facturación.',
            rpcMissing: isBillingRpcMissingError(error),
          };
        }
        return { ok: true, data: data || null, error: null, rpcMissing: false };
      } catch (err) {
        return { ok: false, data: null, error: err?.message || 'Error de conexión.', rpcMissing: false };
      }
    },
    [access.read, supabase]
  );

  const loadBillingOrderDetail = useCallback(
    async (sourceType, sourceId) => {
      if (!access.read) {
        return { ok: false, data: null, error: 'Sin acceso contable.', rpcMissing: false };
      }
      try {
        const { data, error } = await supabase.rpc('billing_order', {
          p_source_type: sourceType,
          p_source_id: sourceId,
        });
        if (error) {
          return {
            ok: false,
            data: null,
            error: error.message || 'No se pudo cargar el detalle del documento origen.',
            rpcMissing: isBillingRpcMissingError(error),
          };
        }
        return { ok: true, data: data || null, error: null, rpcMissing: false };
      } catch (err) {
        return { ok: false, data: null, error: err?.message || 'Error de conexión.', rpcMissing: false };
      }
    },
    [access.read, supabase]
  );

  const prepareBillingRequest = useCallback(
    async ({ requestId, channel, receiverId, seriesId, sources, globalInfo = null }) => {
      if (!access.capture) {
        return {
          ok: false,
          data: null,
          error: 'Tu usuario no cuenta con permiso de captura.',
          uncertain: false,
          rpcMissing: false,
        };
      }
      try {
        const { data, error } = await supabase.rpc('billing_prepare', {
          p_request_id: requestId,
          p_channel: channel,
          p_receiver_id: receiverId,
          p_series_id: seriesId,
          p_sources: sources,
          p_global_info: globalInfo || null,
        });
        if (error) {
          return {
            ok: false,
            data: null,
            error: error.message || 'No se pudo reservar el origen facturable.',
            uncertain: false,
            rpcMissing: isBillingRpcMissingError(error),
          };
        }
        return { ok: true, data: data || null, error: null, uncertain: false, rpcMissing: false };
      } catch (err) {
        return {
          ok: false,
          data: null,
          error:
            err?.message ||
            'Respuesta incierta al reservar el origen. Conserva el mismo folio UUID antes de reintentar.',
          uncertain: true,
          rpcMissing: false,
        };
      }
    },
    [access.capture, supabase]
  );

  const loadBillingCatalog = useCallback(
    async ({ kind = 'products', filters = {}, after = null, limit = CFDI_PAGE_SIZE } = {}) => {
      if (!access.read) {
        return { ok: false, data: null, error: 'Sin acceso contable.', rpcMissing: false };
      }
      try {
        const pFilters = buildBillingCatalogFilters(kind, filters);
        const { data, error } = await supabase.rpc('billing_catalog', {
          p_kind: kind,
          p_filters: pFilters,
          p_after: after || null,
          p_limit: Math.min(100, Math.max(1, Number(limit) || CFDI_PAGE_SIZE)),
        });
        if (error) {
          return {
            ok: false,
            data: null,
            error: error.message || 'No se pudo consultar el catálogo fiscal.',
            rpcMissing: isBillingCatalogRpcMissingError(error),
          };
        }
        return { ok: true, data: data || null, error: null, rpcMissing: false };
      } catch (err) {
        return { ok: false, data: null, error: err?.message || 'Error de conexión.', rpcMissing: false };
      }
    },
    [access.read, supabase]
  );

  const loadAllBillingCatalogProducts = useCallback(async () => {
    if (!access.read) {
      return { ok: false, items: [], error: 'Sin acceso contable.', rpcMissing: false };
    }
    const items = [];
    const seen = new Set();
    let after = null;
    while (true) {
      const res = await loadBillingCatalog({ kind: 'products', filters: {}, after, limit: 100 });
      if (!res.ok) {
        return { ok: false, items: [], error: res.error, rpcMissing: res.rpcMissing };
      }
      const pageItems = Array.isArray(res.data?.items) ? res.data.items : [];
      for (const row of pageItems) {
        if (seen.has(row.id)) {
          return {
            ok: false,
            items: [],
            error: 'Se detectó un registro repetido al recorrer el catálogo completo de productos. Recarga e intenta de nuevo.',
            rpcMissing: false,
          };
        }
        seen.add(row.id);
        items.push(row);
      }
      const nextCursor = res.data?.next_cursor || null;
      if (!nextCursor || pageItems.length === 0) break;
      if (nextCursor === after) {
        return {
          ok: false,
          items: [],
          error: 'Cursor de paginación repetido al leer catálogo de productos.',
          rpcMissing: false,
        };
      }
      after = nextCursor;
    }
    return { ok: true, items, error: null, rpcMissing: false };
  }, [access.read, loadBillingCatalog]);

  const saveBillingCatalog = useCallback(
    async (kind, rows = []) => {
      if (!access.capture) {
        return {
          ok: false,
          saved: [],
          error: 'Tu usuario no cuenta con permiso de captura.',
          uncertain: false,
          rpcMissing: false,
        };
      }
      if (!Array.isArray(rows) || rows.length === 0) {
        return {
          ok: false,
          saved: [],
          error: 'No hay registros seleccionados para guardar.',
          uncertain: false,
          rpcMissing: false,
        };
      }
      const chunks = chunkCatalogBatch(rows);
      const saved = [];
      for (let i = 0; i < chunks.length; i += 1) {
        const chunk = chunks[i];
        try {
          const { data, error } = await supabase.rpc('billing_catalog_save', {
            p_kind: kind,
            p_rows: chunk,
          });
          if (error) {
            return {
              ok: false,
              saved,
              failedBatchIndex: i,
              error: error.message || 'No se pudo guardar el lote del catálogo fiscal.',
              uncertain: false,
              rpcMissing: isBillingCatalogRpcMissingError(error),
            };
          }
          if (Array.isArray(data)) saved.push(...data);
        } catch (err) {
          return {
            ok: false,
            saved,
            failedBatchIndex: i,
            error:
              err?.message ||
              'Respuesta incierta del servidor al guardar el catálogo. Recarga el catálogo para verificar antes de reintentar.',
            uncertain: true,
            rpcMissing: false,
          };
        }
      }
      return { ok: true, saved, failedBatchIndex: -1, error: null, uncertain: false, rpcMissing: false };
    },
    [access.capture, supabase]
  );

  const loadBillingProfileHint = useCallback(
    async (profileId) => {
      if (!access.read) {
        return { ok: false, data: null, error: 'Sin acceso contable.', rpcMissing: false };
      }
      if (!profileId) {
        return { ok: false, data: null, error: 'Selecciona un distribuidor válido.', rpcMissing: false };
      }
      try {
        const { data, error } = await supabase.rpc('billing_profile_hint', {
          p_profile_id: profileId,
        });
        if (error) {
          return {
            ok: false,
            data: null,
            error: error.message || 'No se pudieron precargar los datos fiscales del distribuidor.',
            rpcMissing: isBillingCatalogRpcMissingError(error),
          };
        }
        return { ok: true, data: data || null, error: null, rpcMissing: false };
      } catch (err) {
        return { ok: false, data: null, error: err?.message || 'Error de conexión.', rpcMissing: false };
      }
    },
    [access.read, supabase]
  );

  const loadBillingCustomsOptions = useCallback(
    async ({ productId, after = '0', limit = CFDI_PAGE_SIZE } = {}) => {
      if (!access.read) {
        return {
          ok: false,
          items: [],
          available: 0,
          nextCursor: null,
          error: 'Sin acceso contable.',
          rpcMissing: false,
        };
      }
      if (!productId) {
        return {
          ok: false,
          items: [],
          available: 0,
          nextCursor: null,
          error: 'Falta UUID de producto para consultar saldos documentales.',
          rpcMissing: false,
        };
      }
      try {
        const { data, error } = await supabase.rpc('billing_customs_options', {
          p_product_id: productId,
          p_after: after || '0',
          p_limit: Math.min(100, Math.max(1, Number(limit) || CFDI_PAGE_SIZE)),
        });
        if (error) {
          return {
            ok: false,
            items: [],
            available: 0,
            nextCursor: null,
            error: error.message || 'No se pudieron consultar los pedimentos habilitados.',
            rpcMissing: isBillingCustomsRpcMissingError(error),
          };
        }
        return {
          ok: true,
          items: Array.isArray(data?.items) ? data.items : [],
          available: Number(data?.available ?? 0),
          nextCursor: data?.next_cursor ?? null,
          error: null,
          rpcMissing: false,
        };
      } catch (err) {
        return {
          ok: false,
          items: [],
          available: 0,
          nextCursor: null,
          error: err?.message || 'Error de conexión.',
          rpcMissing: false,
        };
      }
    },
    [access.read, supabase]
  );

  const issueTestCfdi = useCallback(
    async (body) => {
      if (!access.capture) {
        return {
          ok: false,
          status: 403,
          state: 'error',
          uncertain: false,
          disabled: false,
          data: null,
          error: 'Tu usuario no cuenta con permiso de captura contable.',
        };
      }
      try {
        const res = await fetch('/api/contabilidad/facturapi/test/emision', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        let data = null;
        try {
          data = await res.json();
        } catch {
          data = null;
        }
        if (res.status === 200 && data?.state === 'issued' && data?.uuid) {
          return {
            ok: true,
            status: 200,
            state: 'issued',
            uncertain: false,
            disabled: false,
            data,
            error: null,
          };
        }
        if (res.status === 202 || data?.state === 'uncertain') {
          return {
            ok: false,
            status: 202,
            state: 'uncertain',
            uncertain: true,
            disabled: false,
            data,
            error:
              data?.message ||
              'Conserva la solicitud. Reintenta con el mismo identificador para consultar el resultado.',
          };
        }
        if (res.status === 503) {
          return {
            ok: false,
            status: 503,
            state: 'disabled',
            uncertain: false,
            disabled: true,
            data,
            error: data?.error || 'Emisión TEST deshabilitada en este entorno.',
          };
        }
        if (res.status === 409) {
          return {
            ok: false,
            status: 409,
            state: 'conflict',
            uncertain: false,
            disabled: false,
            data,
            error: data?.error || 'Revisa reserva, serie y condiciones TEST.',
          };
        }
        return {
          ok: false,
          status: res.status,
          state: res.status >= 500 ? 'uncertain' : 'error',
          uncertain: res.status >= 500,
          disabled: false,
          data,
          error: data?.error || `No se pudo completar la emisión TEST (HTTP ${res.status}).`,
        };
      } catch (err) {
        return {
          ok: false,
          status: 0,
          state: 'uncertain',
          uncertain: true,
          disabled: false,
          data: null,
          error:
            err?.message ||
            'Respuesta perdida al contactar el servidor de emisión TEST. Conserva el mismo UUID y pulsa Consultar resultado.',
        };
      }
    },
    [access.capture]
  );

  const downloadTestCfdiFile = useCallback(
    async (requestId, format = 'pdf', uuidLabel = '') => {
      if (!access.capture) {
        return { ok: false, error: 'Tu usuario no cuenta con permiso de captura contable.' };
      }
      if (!['xml', 'pdf', 'zip'].includes(format)) {
        return { ok: false, error: 'Formato de descarga inválido (usa xml, pdf o zip).' };
      }
      if (!requestId) {
        return { ok: false, error: 'Falta identificador original de solicitud (request_id).' };
      }
      try {
        const res = await fetch('/api/contabilidad/facturapi/test/emision', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: format, request_id: requestId }),
        });
        if (!res.ok) {
          let payload = null;
          try {
            payload = await res.json();
          } catch {
            payload = null;
          }
          return {
            ok: false,
            error: payload?.error || `No se pudo descargar el archivo ${format.toUpperCase()} TEST.`,
          };
        }
        const ctype = res.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
        const validMime =
          format === 'zip' ? ctype === 'application/zip' : format === 'pdf'
            ? ctype === 'application/pdf'
            : ctype === 'application/xml' || ctype === 'text/xml';
        if (!validMime) {
          return { ok: false, error: `Tipo de archivo inesperado (${ctype || 'desconocido'}).` };
        }
        const bytes = await res.arrayBuffer();
        const blob = new Blob([bytes], {
          type: format === 'xml' ? 'text/xml;charset=utf-8' : ctype,
        });
        const disp = res.headers.get('content-disposition') || '';
        const matchName = disp.match(/filename="([^"]+)"/i);
        const filename = matchName?.[1] || `TEST-${uuidLabel || requestId}.${format}`;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        return { ok: true, filename, error: null };
      } catch (err) {
        return { ok: false, error: err?.message || `Error al descargar ${format.toUpperCase()} TEST.` };
      }
    },
    [access.capture]
  );

  const openInvoices = useMemo(
    () => (invoices || []).filter((inv) => Number(inv.outstanding || 0) > 0),
    [invoices]
  );

  const activeBanks = useMemo(
    () => (banks || []).filter((b) => b.is_active),
    [banks]
  );

  const openPeriods = useMemo(
    () => (periods || []).filter((p) => p.closed === false),
    [periods]
  );

  const banksByCode = useMemo(
    () => Object.fromEntries((banks || []).map((b) => [b.code, b])),
    [banks]
  );

  return {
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
    transactions,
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
    refreshAll: loadAllData,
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
  };
}
