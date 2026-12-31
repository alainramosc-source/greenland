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
        const [
          orgRes,
          accRes,
          mapRes,
          perRes,
          costsRes,
          holdsRes,
          excRes,
          banksRes,
          txRes,
          fxRes,
          invRes,
          allocRes,
          bslRes,
          bslMovRes,
          openingRes,
          whRes,
          distRes,
        ] = await Promise.all([
          fetchAllAccountingPages(supabase, 'accounting_dashboard', 'organization'),
          fetchAllAccountingPages(supabase, 'accounting_dashboard', 'accounts'),
          fetchAllAccountingPages(supabase, 'accounting_dashboard', 'mappings'),
          fetchAllAccountingPages(supabase, 'accounting_dashboard', 'periods'),
          fetchAllAccountingPages(supabase, 'accounting_dashboard', 'costs'),
          fetchAllAccountingPages(supabase, 'accounting_dashboard', 'holds'),
          fetchAllAccountingPages(supabase, 'accounting_dashboard', 'exceptions'),
          fetchAllAccountingPages(supabase, 'finance_read', 'banks'),
          fetchAllAccountingPages(supabase, 'finance_read', 'transactions'),
          fetchAllAccountingPages(supabase, 'finance_read', 'fx_purchases'),
          fetchAllAccountingPages(supabase, 'finance_read', 'invoices'),
          fetchAllAccountingPages(supabase, 'finance_read', 'allocations'),
          fetchAllAccountingPages(supabase, 'finance_read', 'bsl'),
          fetchAllAccountingPages(supabase, 'finance_read', 'bsl_movements'),
          supabase.rpc('opening_read'),
          fetchAccountingDirectory(() => supabase.from('warehouses').select('id, name')),
          fetchAccountingDirectory(() => supabase
            .from('profiles')
            .select('id, full_name, email, is_active')
            .eq('role', 'distributor')),
        ]);

        const firstErr = [
          orgRes.error,
          accRes.error,
          mapRes.error,
          perRes.error,
          costsRes.error,
          holdsRes.error,
          excRes.error,
          banksRes.error,
          txRes.error,
          fxRes.error,
          invRes.error,
          allocRes.error,
          bslRes.error,
          bslMovRes.error,
          whRes.error,
          distRes.error,
          openingRes.error && !isOpeningRpcMissingError(openingRes.error) ? openingRes.error : null,
        ].find(Boolean);

        if (firstErr) {
          const msg = String(firstErr.message || '');
          if (msg.toLowerCase().includes('could not find the function')) {
            setMigrationsPending(true);
          } else {
            setErrorMessage('No se completó la actualización. Se conservan los últimos datos cargados. ' + msg);
          }
          return;
        }

        const orgRow = Array.isArray(orgRes.data) && orgRes.data.length > 0 ? orgRes.data[0] : null;
        setOrganization(orgRow);
        setAccounts(accRes.data || []);
        setMappings(mapRes.data || []);
        setPeriods(perRes.data || []);
        setCosts(costsRes.data || []);
        setHolds(holdsRes.data || []);
        setExceptions(excRes.data || []);

        setBanks(banksRes.data || []);
        setTransactions(txRes.data || []);
        setFxPurchases(fxRes.data || []);
        setInvoices(invRes.data || []);
        setAllocations(allocRes.data || []);
        setBslSummary(bslRes.data || []);
        setBslMovements(bslMovRes.data || []);

        if (openingRes?.error) {
          if (isOpeningRpcMissingError(openingRes.error)) {
            setOpeningPendingMigration(true);
            setOpeningState({
              opening: null,
              inventory_active: false,
              holds: (holdsRes.data || []).length,
              warehouses: [],
            });
          } else {
            setOpeningPendingMigration(false);
          }
        } else if (openingRes?.data) {
          setOpeningPendingMigration(false);
          setOpeningState({
            opening: openingRes.data.opening || null,
            inventory_active: Boolean(openingRes.data.inventory_active),
            holds: Number(openingRes.data.holds || 0),
            warehouses: Array.isArray(openingRes.data.warehouses) ? openingRes.data.warehouses : [],
          });
        }

        if (whRes.data) {
          setWarehousesById(Object.fromEntries(whRes.data.map((w) => [w.id, w.name])));
        }
        if (distRes.data) {
          setDistributorsById(
            Object.fromEntries(
              distRes.data.map((d) => [d.id, d.full_name || d.email || d.id])
            )
          );
          setActiveDistributors(
            distRes.data
              .filter((d) => d.is_active === true)
              .sort((a, b) =>
                String(a.full_name || a.email || '').localeCompare(
                  String(b.full_name || b.email || ''),
                  'es-MX'
                )
              )
          );
        }

        // Hydrate any pending uncertain finance_record persisted in this browser session
        if (activeAccess.capture && activeAccess.user_id && orgRow?.company) {
          const stored = loadPendingFinanceRequest(
            getStorage(),
            activeAccess.user_id,
            orgRow.company
          );
          if (stored) {
            const { data: statusData, error: statusErr } = await supabase.rpc(
              'finance_request_status',
              { p_request_id: stored.requestId }
            );
            if (!statusErr && matchesPendingFinanceRecord(statusData, stored.args)) {
              clearPendingFinanceRequest(getStorage(), activeAccess.user_id, orgRow.company);
              setPendingCapture(null);
            } else {
              setPendingCapture(stored);
            }
          } else {
            setPendingCapture(null);
          }
        }
      } catch (err) {
        setErrorMessage(err?.message || 'Error al cargar los datos contables.');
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
  };
}
