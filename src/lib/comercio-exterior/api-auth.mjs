export const MAX_FOREIGN_TRADE_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB
export const MAX_PROFORMA_TEXT_CHARS = 500_000;
export const MAX_JSON_META_CHARS = 100_000;

export const ALLOWED_ADMIN_SUB_ROLES = Object.freeze(['super_admin', 'accountant']);
export const ALLOWED_SUPPLIER_DOC_TYPES = Object.freeze([
  'invoice',
  'pi_confirmation',
  'packing_list',
  'certificate',
]);

/**
 * Pure role-based access check for Foreign Trade API routes.
 * - `parse-proforma` & `send-broker-package`: allowSupplier = false (admin only)
 * - `parse-supplier-doc`: allowSupplier = true (admin OR authenticated supplier)
 */
export function authorizeForeignTradeProfile(profile, { allowSupplier = false } = {}) {
  if (!profile || profile.is_active === false) {
    return { ok: false, status: 403, error: 'Cuenta inactiva o sin permisos válidos.' };
  }

  if (profile.role === 'admin' && ALLOWED_ADMIN_SUB_ROLES.includes(profile.sub_role)) {
    return { ok: true, actorRole: 'admin' };
  }

  if (allowSupplier && profile.role === 'supplier') {
    return { ok: true, actorRole: 'supplier' };
  }

  return {
    ok: false,
    status: 403,
    error: 'Sin permisos de Comercio Exterior para ejecutar esta operación.',
  };
}

/**
 * Pure pre-read validation for uploaded document files and actor-scoped docType.
 */
export function validateForeignTradeUpload({
  file,
  maxBytes = MAX_FOREIGN_TRADE_UPLOAD_BYTES,
  allowedExtensions = null,
  docType = null,
  actorRole = 'admin',
} = {}) {
  if (!file || typeof file.arrayBuffer !== 'function') {
    return { ok: false, status: 400, error: 'No se recibió un archivo válido.' };
  }

  const declaredSize = Number(file.size || 0);
  if (Number.isFinite(declaredSize) && declaredSize > maxBytes) {
    const maxMb = Math.round(maxBytes / (1024 * 1024));
    return {
      ok: false,
      status: 413,
      error: `El archivo supera el límite máximo permitido de ${maxMb} MB.`,
    };
  }

  if (actorRole === 'supplier' && docType) {
    const normalizedType = String(docType).trim().toLowerCase();
    if (!ALLOWED_SUPPLIER_DOC_TYPES.includes(normalizedType)) {
      return {
        ok: false,
        status: 403,
        error: 'Tipo de documento no permitido para el portal de fabricante.',
      };
    }
  }

  if (Array.isArray(allowedExtensions) && allowedExtensions.length > 0) {
    const fileName = String(file.name || '').toLowerCase();
    const matchesExt = allowedExtensions.some((ext) => fileName.endsWith(ext));
    if (!matchesExt) {
      return {
        ok: false,
        status: 415,
        error: `Formato de archivo no permitido. Usa: ${allowedExtensions.join(', ')}.`,
      };
    }
  }

  return { ok: true };
}

/**
 * Route-level allowlist for `role === 'supplier'` accounts under `/dashboard`.
 * - International manufacturers (`isManufacturer === true`) may ONLY access `/dashboard/mis-ordenes`
 *   and `/dashboard/mis-contratos` (their 2027 Master Supply Contract & signature).
 * - Service suppliers (`isManufacturer === false`) may ONLY access `/dashboard`, `/dashboard/mis-ordenes`,
 *   and `/dashboard/mis-contratos`.
 * Blocks direct URL navigation to `/dashboard/productos`, `/dashboard/precios`, `/dashboard/inventarios`,
 * `/dashboard/comercio-exterior`, `/dashboard/usuarios`, `/dashboard/pagos`, etc.
 */
export function isAllowedDashboardPathForSupplier(pathname = '', { isManufacturer = false } = {}) {
  const cleanPath = String(pathname || '').replace(/\/+$/, '') || '/';
  if (
    cleanPath === '/dashboard/mis-ordenes' ||
    cleanPath.startsWith('/dashboard/mis-ordenes/') ||
    cleanPath === '/dashboard/mis-contratos' ||
    cleanPath.startsWith('/dashboard/mis-contratos/')
  ) {
    return true;
  }
  if (!isManufacturer && cleanPath === '/dashboard') {
    return true;
  }
  return false;
}
