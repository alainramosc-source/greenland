'use client';
import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileCheck2,
  FileText,
  Lock,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  CFDI_CANCELLATION_STATUS_META,
  SAT_CANCELLATION_REASONS,
  validateCancellationRequest,
} from '@/lib/cfdi-cancellation.mjs';

export default function CfdiCancelacionModal({
  cfdi = null,
  canCapture = false,
  onClose = null,
  onRequestCancellation = null,
  onCheckCancellationStatus = null,
  onDownloadCancellationAck = null,
}) {
  const [reason, setReason] = useState(cfdi?.cancellation_reason || '02');
  const [substitutionUuid, setSubstitutionUuid] = useState(cfdi?.substitution_uuid || '');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null); // { type: 'error' | 'info' | 'ok', text }
  const [statusSnapshot, setStatusSnapshot] = useState(null);

  const effectiveCfdi = useMemo(
    () => ({
      ...(cfdi || {}),
      ...(statusSnapshot || {}),
    }),
    [cfdi, statusSnapshot]
  );

  if (!cfdi) return null;

  const cancelStatus = String(effectiveCfdi.cancellation_status || (effectiveCfdi.status === 'canceled' ? 'accepted' : 'none')).toLowerCase();
  const statusMeta = CFDI_CANCELLATION_STATUS_META[cancelStatus] || CFDI_CANCELLATION_STATUS_META.none;
  const reasonMeta = SAT_CANCELLATION_REASONS.find((r) => r.code === reason);
  const hasServerContract = typeof onRequestCancellation === 'function';
  const validation = validateCancellationRequest({
    cfdi: effectiveCfdi,
    reason,
    substitutionUuid: reasonMeta?.requiresSubstitutionUuid ? substitutionUuid : '',
    notes,
  });

  const canSubmitNewRequest =
    canCapture &&
    !['pending_acceptance', 'accepted', 'canceled_no_acceptance'].includes(cancelStatus) &&
    String(effectiveCfdi.status || '').toLowerCase() !== 'canceled';

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFeedback(null);
    if (!validation.valid) {
      setFeedback({ type: 'error', text: validation.errors[0] });
      return;
    }
    if (!hasServerContract) {
      setFeedback({
        type: 'info',
        text: 'Solicitud validada localmente (contrato SQL/PAC pendiente de Codex). No se envió al PAC, no se liberaron pedimentos ni se habilitó refacturación.',
      });
      return;
    }
    setBusy(true);
    try {
      const res = await onRequestCancellation(validation.payload);
      if (!res?.ok) {
        setFeedback({ type: 'error', text: res?.error || 'No se pudo registrar la solicitud de cancelación.' });
        return;
      }
      if (res.data) setStatusSnapshot(res.data);
      setFeedback({
        type: 'ok',
        text: 'Solicitud enviada al servidor. Los saldos documentales permanecen custodiados por el servidor.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCheckStatus = async () => {
    setFeedback(null);
    if (typeof onCheckCancellationStatus !== 'function') {
      setFeedback({
        type: 'info',
        text: 'Consulta de estado pendiente de contrato SQL/PAC de Codex.',
      });
      return;
    }
    setBusy(true);
    try {
      const res = await onCheckCancellationStatus(effectiveCfdi.request_id || effectiveCfdi.id);
      if (!res?.ok) {
        setFeedback({ type: 'error', text: res?.error || 'No se pudo consultar el estatus ante el PAC.' });
        return;
      }
      if (res.data) setStatusSnapshot(res.data);
      setFeedback({ type: 'ok', text: 'Estado actualizado desde el servidor.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-label="Cancelación y sustitución de CFDI"
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-xl overflow-hidden text-xs">
        <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-400" />
            <div>
              <h3 className="font-black text-sm">
                Cancelación y Sustitución CFDI · {effectiveCfdi.series}-{effectiveCfdi.folio}
              </h3>
              <p className="text-[10px] font-mono text-slate-300">{effectiveCfdi.uuid || 'Sin UUID'}</p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Cerrar cancelación CFDI"
            onClick={onClose}
            className="p-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-white border-none cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 max-h-[80vh] overflow-y-auto">
          {/* Strict Frontend Safety Guard */}
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 flex items-start gap-2">
            <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <p className="text-[11px] leading-relaxed">
              <strong>Control estricto de custodia:</strong> esta interfaz prepara y consulta cancelaciones SAT, pero <strong>nunca libera saldos documentales de pedimentos ni habilita refacturación desde el navegador</strong>. Toda liberación o sustitución depende exclusivamente del contrato SQL y confirmación del PAC.
            </p>
          </div>

          {/* Current Cancellation Status & Actions */}
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={`px-2.5 py-0.5 rounded-full border text-[10px] font-extrabold ${statusMeta.badge}`}>
                {statusMeta.label}
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={handleCheckStatus}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 font-bold text-[11px] cursor-pointer disabled:opacity-45"
              >
                <RefreshCw className={`w-3 h-3 ${busy ? 'animate-spin' : ''}`} />
                <span>Consultar estado SAT</span>
              </button>
            </div>
            <div className="text-[11px] text-slate-700 space-y-0.5">
              <p>
                Receptor: <strong>{effectiveCfdi.customer_name}</strong> ({effectiveCfdi.customer_rfc})
              </p>
              {effectiveCfdi.substitution_uuid && (
                <p className="font-mono text-[10px]">UUID sustituto: {effectiveCfdi.substitution_uuid}</p>
              )}
              {cancelStatus === 'rejected' && effectiveCfdi.cancellation_rejection_note && (
                <p className="text-rose-800 font-bold">{effectiveCfdi.cancellation_rejection_note}</p>
              )}
            </div>
          </div>

          {/* Acuse Viewer when Accepted / Canceled */}
          {effectiveCfdi.cancellation_ack && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-black flex items-center gap-1.5">
                  <FileCheck2 className="w-4 h-4 text-emerald-700" />
                  <span>Acuse de Cancelación SAT</span>
                </p>
                {onDownloadCancellationAck && (
                  <button
                    type="button"
                    onClick={() => onDownloadCancellationAck(effectiveCfdi.request_id || effectiveCfdi.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-800 hover:bg-emerald-900 text-white font-bold text-[10px] border-none cursor-pointer"
                  >
                    <FileText className="w-3 h-3" /> Descargar Acuse
                  </button>
                )}
              </div>
              <p className="font-mono text-[10px]">
                Folio acuse: <strong>{effectiveCfdi.cancellation_ack.ack_folio}</strong> · Estatus:{' '}
                {effectiveCfdi.cancellation_ack.sat_status}
              </p>
              {effectiveCfdi.cancellation_ack.canceled_at && (
                <p className="font-mono text-[10px] text-emerald-800">
                  Fecha acuse: {effectiveCfdi.cancellation_ack.canceled_at}
                </p>
              )}
            </div>
          )}

          {/* Request Form (only when active or previously rejected) */}
          {canSubmitNewRequest && (
            <form onSubmit={handleSubmit} className="space-y-3 pt-1">
              <div>
                <label
                  htmlFor="cfdi-cancel-reason"
                  className="block text-[10px] font-extrabold uppercase text-slate-500 mb-1"
                >
                  Motivo de cancelación SAT
                </label>
                <select
                  id="cfdi-cancel-reason"
                  aria-label="Motivo de cancelación SAT"
                  value={reason}
                  onChange={(e) => {
                    const next = e.target.value;
                    setReason(next);
                    if (next !== '01') setSubstitutionUuid('');
                    setFeedback(null);
                  }}
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold"
                >
                  {SAT_CANCELLATION_REASONS.map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.label}
                    </option>
                  ))}
                </select>
                {reasonMeta && <p className="text-[10px] text-slate-500 mt-1">{reasonMeta.helper}</p>}
              </div>

              {reasonMeta?.requiresSubstitutionUuid && (
                <div>
                  <label
                    htmlFor="cfdi-sub-uuid"
                    className="block text-[10px] font-extrabold uppercase text-slate-500 mb-1"
                  >
                    UUID del CFDI sustituto (obligatorio para motivo 01)
                  </label>
                  <input
                    id="cfdi-sub-uuid"
                    aria-label="UUID de sustitución"
                    type="text"
                    value={substitutionUuid}
                    onChange={(e) => setSubstitutionUuid(e.target.value.trim())}
                    placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 font-mono text-xs"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="cfdi-cancel-notes"
                  className="block text-[10px] font-extrabold uppercase text-slate-500 mb-1"
                >
                  Observación interna (opcional)
                </label>
                <input
                  id="cfdi-cancel-notes"
                  aria-label="Observación cancelación"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Motivo operativo o referencia..."
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>

              {!validation.valid && (
                <div role="alert" className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 font-bold flex items-start gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{validation.errors[0]}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold border-none cursor-pointer"
                >
                  Cerrar
                </button>
                <button
                  type="submit"
                  disabled={busy || !validation.valid}
                  className="px-3.5 py-1.5 rounded-xl bg-rose-700 hover:bg-rose-800 text-white font-extrabold border-none cursor-pointer disabled:opacity-45"
                >
                  {hasServerContract
                    ? busy
                      ? 'Enviando solicitud...'
                      : 'Solicitar cancelación'
                    : 'Validar solicitud (contrato SQL/PAC pendiente)'}
                </button>
              </div>
            </form>
          )}

          {feedback && (
            <div
              role={feedback.type === 'error' ? 'alert' : 'status'}
              className={`p-2.5 rounded-xl border font-bold flex items-start gap-1.5 ${
                feedback.type === 'error'
                  ? 'bg-rose-50 border-rose-200 text-rose-900'
                  : feedback.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-sky-50 border-sky-200 text-sky-900'
              }`}
            >
              {feedback.type === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
