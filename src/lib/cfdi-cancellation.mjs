/**
 * Block 15 — CFDI 4.0 Cancellation & Substitution helpers (UI preparation only).
 *
 * Design & Safety Guarantees:
 * - Supports all 4 official SAT cancellation reasons (01, 02, 03, 04).
 * - Reason 01 strictly requires a valid 36-char substitution UUID distinct from the original UUID.
 * - Tracks pending_acceptance, rejected, accepted, and canceled_no_acceptance statuses + acuses.
 * - NEVER releases documentary customs balances or enables rebilling from the frontend!
 *   All balance release / substitution custody rules live strictly in Codex's SQL + PAC contract.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const SAT_CANCELLATION_REASONS = [
  {
    code: '01',
    label: '01 · Comprobante emitido con errores con relación',
    requiresSubstitutionUuid: true,
    helper: 'Requiere capturar el UUID del CFDI sustituto previamente emitido.',
  },
  {
    code: '02',
    label: '02 · Comprobante emitido con errores sin relación',
    requiresSubstitutionUuid: false,
    helper: 'Error de captura sin comprobante sustituto relacionado.',
  },
  {
    code: '03',
    label: '03 · No se llevó a cabo la operación',
    requiresSubstitutionUuid: false,
    helper: 'La venta u operación comercial no se concretó.',
  },
  {
    code: '04',
    label: '04 · Operación nominativa relacionada en factura global',
    requiresSubstitutionUuid: false,
    helper: 'Ajuste vinculado a factura global de público en general.',
  },
];

export const CFDI_CANCELLATION_STATUS_META = {
  none: {
    code: 'none',
    label: 'Sin solicitud de cancelación',
    badge: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  pending_acceptance: {
    code: 'pending_acceptance',
    label: 'Cancelación pendiente de aceptación',
    badge: 'bg-amber-100 text-amber-950 border-amber-300',
  },
  accepted: {
    code: 'accepted',
    label: 'Cancelación aceptada (SAT)',
    badge: 'bg-emerald-100 text-emerald-900 border-emerald-200',
  },
  rejected: {
    code: 'rejected',
    label: 'Cancelación rechazada por receptor',
    badge: 'bg-rose-100 text-rose-900 border-rose-300',
  },
  canceled_no_acceptance: {
    code: 'canceled_no_acceptance',
    label: 'Cancelado sin aceptación requerida',
    badge: 'bg-emerald-100 text-emerald-900 border-emerald-200',
  },
};

export const CANCELLATION_CONTRACT_PROPOSAL = {
  endpoints: [
    'POST /api/contabilidad/facturapi/cancel { action: "request", request_id, reason, substitution_uuid? }',
    'POST /api/contabilidad/facturapi/cancel { action: "status", request_id }',
    'POST /api/contabilidad/facturapi/cancel { action: "ack", request_id } -> descarga acuse SAT XML/PDF',
  ],
  guarantees: [
    'El frontend NUNCA libera saldos documentales de pedimentos ni habilita refacturación al solicitar cancelación.',
    'En sustitución (motivo 01), el servidor debe impedir que se libere temporalmente un saldo comprometido por el CFDI sustituto.',
    'La solicitud permanece trazable ante estados pending_acceptance, rejected y accepted con resguardo de acuse.',
  ],
};

/**
 * Validates a CFDI cancellation request draft before invoking any server/PAC contract.
 */
export function validateCancellationRequest({ cfdi = null, reason = '', substitutionUuid = '', notes = '' } = {}) {
  const errors = [];
  const origUuid = String(cfdi?.uuid || '').trim();
  const reasonCode = String(reason || '').trim();
  const subUuid = String(substitutionUuid || '').trim();
  const cancelStatus = String(cfdi?.cancellation_status || 'none').toLowerCase();

  if (!cfdi || !origUuid) {
    errors.push('El comprobante debe contar con un UUID fiscal timbrado para solicitar cancelación.');
  }
  if (String(cfdi?.status || '').toLowerCase() === 'canceled' || ['accepted', 'canceled_no_acceptance'].includes(cancelStatus)) {
    errors.push('Este CFDI ya se encuentra cancelado.');
  }
  if (cancelStatus === 'pending_acceptance') {
    errors.push('Ya existe una solicitud de cancelación pendiente de aceptación; consulta su estado en lugar de reenviar.');
  }

  const reasonMeta = SAT_CANCELLATION_REASONS.find((r) => r.code === reasonCode);
  if (!reasonMeta) {
    errors.push('Selecciona un motivo oficial SAT válido (01, 02, 03 o 04).');
  } else if (reasonMeta.requiresSubstitutionUuid) {
    if (!UUID_RE.test(subUuid)) {
      errors.push('El motivo 01 exige capturar el UUID fiscal válido (36 caracteres) del CFDI sustituto.');
    } else if (origUuid && subUuid.toLowerCase() === origUuid.toLowerCase()) {
      errors.push('El UUID de sustitución debe ser distinto al UUID del comprobante que deseas cancelar.');
    }
  } else if (subUuid) {
    errors.push(`El motivo ${reasonCode} no debe incluir UUID de sustitución.`);
  }

  return {
    valid: errors.length === 0,
    errors,
    releasesCustomsBalance: false,
    enablesRebillingFromFrontend: false,
    requiresServerPacContract: true,
    payload:
      errors.length === 0
        ? {
            action: 'request',
            request_id: cfdi.request_id || cfdi.id,
            uuid: origUuid,
            reason: reasonCode,
            substitution_uuid: reasonMeta.requiresSubstitutionUuid ? subUuid.toLowerCase() : null,
            notes: String(notes || '').trim() || null,
          }
        : null,
  };
}

/**
 * Strictly synthetic cancellation scenarios for tests and local UI review
 * covering pending_acceptance, rejected, accepted (with acuse), and active CFDI.
 */
export function createSyntheticCancellationScenarios() {
  return [
    {
      id: 'cfdi-c-active',
      request_id: 'req-c-1',
      series: 'FA',
      folio: 501,
      type: 'I',
      uuid: '11111111-1111-4111-8111-111111111101',
      customer_name: 'RECEPTOR DEMO UNO SA',
      customer_rfc: 'AAA010101AAA',
      total: 11600,
      currency: 'MXN',
      status: 'issued',
      cancellation_status: 'none',
    },
    {
      id: 'cfdi-c-pending',
      request_id: 'req-c-2',
      series: 'FA',
      folio: 502,
      type: 'I',
      uuid: '22222222-2222-4222-8222-222222222202',
      customer_name: 'RECEPTOR DEMO DOS SA',
      customer_rfc: 'BBB020202BBB',
      total: 5800,
      currency: 'MXN',
      status: 'issued',
      cancellation_status: 'pending_acceptance',
      cancellation_reason: '01',
      substitution_uuid: '99999999-9999-4999-8999-999999999909',
      cancellation_requested_at: '2027-01-02T14:20:00Z',
    },
    {
      id: 'cfdi-c-rejected',
      request_id: 'req-c-3',
      series: 'FA',
      folio: 503,
      type: 'I',
      uuid: '33333333-3333-4333-8333-333333333303',
      customer_name: 'RECEPTOR DEMO TRES SA',
      customer_rfc: 'CCC030303CCC',
      total: 2320,
      currency: 'MXN',
      status: 'issued',
      cancellation_status: 'rejected',
      cancellation_reason: '02',
      cancellation_rejection_note: 'El receptor rechazó la solicitud en buzón tributario.',
    },
    {
      id: 'cfdi-c-accepted',
      request_id: 'req-c-4',
      series: 'FA',
      folio: 504,
      type: 'I',
      uuid: '44444444-4444-4444-8444-444444444404',
      customer_name: 'RECEPTOR DEMO CUATRO SA',
      customer_rfc: 'DDD040404DDD',
      total: 1160,
      currency: 'MXN',
      status: 'canceled',
      cancellation_status: 'accepted',
      cancellation_reason: '03',
      cancellation_ack: {
        ack_folio: 'ACUSE-SAT-DEMO-004',
        sat_status: 'Cancelado con aceptación',
        canceled_at: '2027-01-02T16:00:00Z',
        xml_available: true,
      },
    },
  ];
}
