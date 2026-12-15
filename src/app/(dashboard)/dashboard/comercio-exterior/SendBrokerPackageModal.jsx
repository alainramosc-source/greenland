'use client';

import React, { useState, useMemo, useEffect } from 'react';
import {
  X,
  Mail,
  Send,
  FileDown,
  Copy,
  Check,
  Loader2,
  FileText,
  Paperclip,
  CheckCircle2,
  AlertTriangle,
  Eye,
  EyeOff,
  History,
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import {
  buildBrokerEmailDraft,
  buildOutlookUnsentEml,
  bytesToBase64,
  parseEmailList,
  resolveDefaultDestinationCity,
} from '@/lib/comercio-exterior/dispatch-package.mjs';
import { buildOfficialCustomsLetterPdf } from '@/lib/comercio-exterior/export-letters-pdf.mjs';
import { todayMX } from '@/utils/formatters';

const LETTER_OPTIONS = [
  { id: 'carta_318', label: 'Carta Regla 3.1.8 RGCE (Trad. / Incrementables)', defaultChecked: true },
  { id: 'no_previo', label: 'Carta de No Previo (Art. 54 LA)', defaultChecked: true },
  { id: 'aclaratoria', label: 'Carta Aclaratoria (NOM / Etiquetado)', defaultChecked: false },
];

const AUTO_CHECK_VAULT_SLOTS = new Set(['invoice', 'packing_list', 'bl', 'debit_note']);

export default function SendBrokerPackageModal({
  isOpen,
  onClose,
  po,
  supplier,
  ambiente,
  dispatch,
  allDispatches = [],
  vaultDocuments = [],
  poItems = [],
  importerProfile,
  needsClarificationLetter = false,
  onOpenImporterSettings,
  onRecordDispatched,
}) {
  const supabase = createClient();
  const brokers = Array.isArray(importerProfile?.customsBrokers)
    ? importerProfile.customsBrokers
    : [];
  const offices = Array.isArray(importerProfile?.customsOffices)
    ? importerProfile.customsOffices
    : [];
  const terminals = Array.isArray(importerProfile?.terminalTariffs)
    ? importerProfile.terminalTariffs
    : [];

  const initialBrokerPatent =
    ambiente?.brokerPatent || ambiente?.customsBrokerPatent || brokers[0]?.patent || '';
  const [selectedPatent, setSelectedPatent] = useState(initialBrokerPatent);

  const selectedBroker = useMemo(
    () => brokers.find((b) => String(b.patent) === String(selectedPatent)) || brokers[0] || null,
    [brokers, selectedPatent]
  );
  const effectiveTerminalId =
    ambiente?.clearanceByScope?.ALL?.terminalId || ambiente?.clearance?.terminalId || '';
  const selectedTerminal = useMemo(
    () => terminals.find((t) => t.id === effectiveTerminalId) || terminals[0] || null,
    [terminals, effectiveTerminalId]
  );
  const effectiveOfficeCode = useMemo(() => {
    const rawCode = String(ambiente?.customsOfficeCode || '').trim();
    if (String(effectiveTerminalId).toLowerCase().includes('lzc') && (!rawCode || rawCode === '160')) {
      return '510';
    }
    return rawCode || '160';
  }, [ambiente?.customsOfficeCode, effectiveTerminalId]);
  const selectedOffice = useMemo(
    () => offices.find((o) => String(o.code) === effectiveOfficeCode) || offices[0] || null,
    [offices, effectiveOfficeCode]
  );

  const [toEmails, setToEmails] = useState(() => selectedBroker?.emails || '');
  const [ccEmails, setCcEmails] = useState(() =>
    [selectedBroker?.ccEmails, importerProfile?.email].filter(Boolean).join(', ')
  );
  const [customInstructions, setCustomInstructions] = useState('');
  const [markReportedToday, setMarkReportedToday] = useState(true);
  const [showPreview, setShowPreview] = useState(true);
  const [includeAllDispatches, setIncludeAllDispatches] = useState(
    () => Array.isArray(allDispatches) && allDispatches.length > 1
  );
  const [dispatchDestinations, setDispatchDestinations] = useState(() => {
    const defCity = resolveDefaultDestinationCity(po);
    const map = {};
    for (const d of allDispatches || []) {
      map[d.dispatchCode] = defCity;
    }
    if (dispatch?.dispatchCode && !map[dispatch.dispatchCode]) {
      map[dispatch.dispatchCode] = defCity;
    }
    return map;
  });

  // Selected PDF letters to generate on the fly
  const [selectedLetters, setSelectedLetters] = useState(() => ({
    carta_318: true,
    no_previo: true,
    aclaratoria: !!needsClarificationLetter,
  }));

  // Vault documents available in this shipment (reads live Supabase vault docs scoped to active shipment)
  const vaultDocs = useMemo(() => {
    const docs =
      Array.isArray(vaultDocuments) && vaultDocuments.length > 0
        ? vaultDocuments
        : Array.isArray(ambiente?.documents)
        ? ambiente.documents
        : [];
    return docs
      .filter((d) => d && d.storage_path)
      .map((d) => ({ ...d, type: d.type || d.file_type }));
  }, [vaultDocuments, ambiente?.documents]);

  const [selectedVaultIds, setSelectedVaultIds] = useState(() =>
    vaultDocs
      .filter((d) => AUTO_CHECK_VAULT_SLOTS.has(d.type))
      .map((d) => d.id || d.storage_path)
  );

  // Re-sync broker emails when patent selector changes
  useEffect(() => {
    if (!selectedBroker) return;
    setToEmails(selectedBroker.emails || '');
    setCcEmails([selectedBroker.ccEmails, importerProfile?.email].filter(Boolean).join(', '));
  }, [selectedBroker?.patent]);

  // Keep vault selections, broker patent, and multi-dispatch scope fresh every time the modal opens
  useEffect(() => {
    if (!isOpen) return;
    setSelectedVaultIds(
      vaultDocs
        .filter((d) => AUTO_CHECK_VAULT_SLOTS.has(d.type))
        .map((d) => d.id || d.storage_path)
    );
    setSelectedLetters({
      carta_318: true,
      no_previo: true,
      aclaratoria: !!needsClarificationLetter,
    });
    const rawPat = String(ambiente?.brokerPatent || ambiente?.customsBrokerPatent || '').trim();
    const lzcBrokerPat = brokers.find(
      (b) =>
        String(b.patent) === '3772' ||
        String(b.agency || '').toLowerCase().includes('lazaro') ||
        String(b.agency || '').toLowerCase().includes('lázaro')
    )?.patent;
    const nextPat =
      effectiveOfficeCode === '510' && (!rawPat || rawPat === '3904') && lzcBrokerPat
        ? lzcBrokerPat
        : rawPat || brokers[0]?.patent || '';
    if (nextPat) setSelectedPatent(nextPat);
    setIncludeAllDispatches(Array.isArray(allDispatches) && allDispatches.length > 1);
  }, [
    isOpen,
    needsClarificationLetter,
    vaultDocs.length,
    ambiente?.brokerPatent,
    ambiente?.customsBrokerPatent,
    effectiveOfficeCode,
    allDispatches?.length,
  ]);

  const [busyMode, setBusyMode] = useState(null); // 'eml' | 'resend' | null
  const [feedback, setFeedback] = useState(null); // { type: 'success'|'error', text }
  const [copiedText, setCopiedText] = useState(false);

  const chosenVaultDocs = useMemo(
    () => vaultDocs.filter((d) => selectedVaultIds.includes(d.id || d.storage_path)),
    [vaultDocs, selectedVaultIds]
  );

  const chosenLetterIds = useMemo(
    () => LETTER_OPTIONS.filter((l) => selectedLetters[l.id]).map((l) => l.id),
    [selectedLetters]
  );

  const attachedFileNamesPreview = useMemo(() => {
    const safeInv = String(ambiente?.invoiceNumber || po?.po_number || 'Operacion').replace(
      /[^A-Za-z0-9_-]/g,
      '_'
    );
    const letterSlug = {
      carta_318: `Carta_Regla_3_1_8_${safeInv}.pdf`,
      no_previo: `Carta_No_Previo_${safeInv}.pdf`,
      aclaratoria: `Carta_Aclaratoria_NOM_${safeInv}.pdf`,
    };
    return [
      ...chosenVaultDocs.map((d) => d.file_name || d.type),
      ...chosenLetterIds.map((id) => letterSlug[id]),
    ];
  }, [chosenVaultDocs, chosenLetterIds, ambiente?.invoiceNumber, po?.po_number]);

  const attachedDocTypes = useMemo(
    () => [
      ...chosenVaultDocs.map((d) => d.type).filter(Boolean),
      ...chosenLetterIds,
    ],
    [chosenVaultDocs, chosenLetterIds]
  );

  const draft = useMemo(
    () =>
      buildBrokerEmailDraft({
        po,
        supplier,
        ambiente,
        dispatch,
        allDispatches,
        includeAllDispatches,
        dispatchDestinations,
        poItems,
        importerProfile,
        selectedBroker,
        selectedOffice,
        selectedTerminal,
        customInstructions,
        attachedFileNames: attachedFileNamesPreview,
        attachedDocTypes,
      }),
    [
      po,
      supplier,
      ambiente,
      dispatch,
      allDispatches,
      includeAllDispatches,
      dispatchDestinations,
      poItems,
      importerProfile,
      selectedBroker,
      selectedOffice,
      selectedTerminal,
      customInstructions,
      attachedFileNamesPreview,
      attachedDocTypes,
    ]
  );

  const [subject, setSubject] = useState(draft.subject);
  useEffect(() => {
    setSubject(draft.subject);
  }, [draft.subject]);

  if (!isOpen) return null;

  const generateSelectedLetterPdfs = async () => {
    const generated = [];
    const baseLetterParams = {
      ambiente: {
        ...ambiente,
        customsOfficeCode: selectedOffice?.code || ambiente?.customsOfficeCode || '160',
        customsOffice: selectedOffice?.label || ambiente?.customsOffice || '',
        brokerPatent: selectedBroker?.patent || ambiente?.brokerPatent || '3904',
        brokerName: selectedBroker?.name || ambiente?.brokerName || '',
        customsBrokerPatent: selectedBroker?.patent || ambiente?.brokerPatent || '3904',
      },
      po,
      supplier: {
        company_name: supplier?.company_name || supplier?.name,
        name: supplier?.name || supplier?.company_name,
        tax_id: supplier?.taxId || supplier?.tax_id || '',
        taxId: supplier?.taxId || supplier?.tax_id || '',
        address: supplier?.address,
      },
      importerProfile,
      poItems,
      dispatchCode: includeAllDispatches ? 'ALL' : dispatch?.dispatchCode || 'ALL',
    };

    for (const letterType of chosenLetterIds) {
      const pdfObj = await buildOfficialCustomsLetterPdf({
        ...baseLetterParams,
        letterType,
      });
      generated.push(pdfObj);
    }
    return generated;
  };

  const handleDownloadOutlookEml = async () => {
    setBusyMode('eml');
    setFeedback(null);
    const safeRef = String(draft.fullRef || draft.opLabel || 'Despacho').replace(
      /[^A-Za-z0-9_-]/g,
      '_'
    );
    const fileName = `Despacho_${safeRef}.eml`;

    // On Chrome/Edge over HTTPS, `<a download="blob:...">` for `.eml` triggers Chrome Safe Browsing
    // ("Unconfirmed XXXXXX.crdownload"). Requesting a native file handle immediately on user click via
    // File System Access API writes the exact `.eml` directly into Downloads with zero `.crdownload` lock!
    let nativeFileHandle = null;
    if (typeof window !== 'undefined' && typeof window.showSaveFilePicker === 'function') {
      try {
        nativeFileHandle = await window.showSaveFilePicker({
          suggestedName: fileName,
          startIn: 'downloads',
          types: [
            {
              description: 'Borrador de Outlook (.eml)',
              accept: { 'message/rfc822': ['.eml'] },
            },
          ],
        });
      } catch (pickerErr) {
        if (pickerErr?.name === 'AbortError') {
          setBusyMode(null);
          return;
        }
        // Non-abort error (e.g. policy/unsupported) -> fall through cleanly to standard Blob download
        nativeFileHandle = null;
      }
    }

    try {
      const attachments = [];

      // 1. Download selected vault documents from Supabase Storage
      for (const doc of chosenVaultDocs) {
        const { data: blob, error } = await supabase.storage
          .from('reception-docs')
          .download(doc.storage_path);
        if (error || !blob) continue;
        const arrBuf = await blob.arrayBuffer();
        attachments.push({
          fileName: doc.file_name || doc.storage_path.split('/').pop() || 'documento.pdf',
          mimeType: blob.type || 'application/pdf',
          bytes: new Uint8Array(arrBuf),
        });
      }

      // 2. Generate selected signed letterhead PDF letters
      const letters = await generateSelectedLetterPdfs();
      for (const l of letters) {
        attachments.push(l);
      }

      // 3. Assemble RFC-2822 Outlook Classic Draft (.eml with X-Unsent: 1)
      const emlContent = buildOutlookUnsentEml({
        from: importerProfile?.email || '',
        to: toEmails,
        cc: ccEmails,
        subject,
        htmlBody: draft.htmlBody,
        textBody: draft.textBody,
        attachments,
      });

      let savedNatively = false;
      let savedName = fileName;
      if (nativeFileHandle) {
        try {
          const writable = await nativeFileHandle.createWritable();
          await writable.write(new Blob([emlContent], { type: 'message/rfc822;charset=utf-8' }));
          await writable.close();
          savedNatively = true;
          savedName = nativeFileHandle.name || fileName;
        } catch {
          savedNatively = false;
        }
      }

      if (!savedNatively) {
        const blob = new Blob([emlContent], { type: 'message/rfc822;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      }

      if (markReportedToday) {
        onRecordDispatched?.({
          method: 'outlook_eml',
          date: todayMX(),
          to: parseEmailList(toEmails),
          cc: parseEmailList(ccEmails),
          brokerPatent: selectedBroker?.patent || '',
          brokerName: selectedBroker?.agency || selectedBroker?.name || '',
          attachmentNames: attachments.map((att) => att.fileName),
          dispatchCode: dispatch?.dispatchCode || 'ALL',
        });
      }

      setFeedback({
        type: 'success',
        text: savedNatively
          ? `Borrador "${savedName}" guardado con ${attachments.length} adjunto(s). Dale doble clic para abrirlo directo en Outlook, poner tu firma y enviarlo.`
          : `Borrador "${fileName}" generado con ${attachments.length} adjunto(s). Si Chrome muestra una advertencia en el ícono de Descargas (arriba a la derecha), haz clic en "Conservar" y luego doble clic para abrirlo en Outlook.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: 'No se pudo generar el borrador .eml: ' + (err?.message || err),
      });
    } finally {
      setBusyMode(null);
    }
  };

  const handleSendViaResend = async () => {
    const parsedTo = parseEmailList(toEmails);
    if (parsedTo.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Captura al menos un correo válido en "Para" antes de enviar por Resend (o usa "Abrir Borrador en Outlook .eml" para elegir el destinatario en Outlook).',
      });
      return;
    }

    setBusyMode('resend');
    setFeedback(null);
    try {
      const letters = await generateSelectedLetterPdfs();
      const generatedLetters = letters.map((l) => ({
        fileName: l.fileName,
        base64: bytesToBase64(l.bytes),
      }));

      const res = await fetch('/api/comercio-exterior/send-broker-package', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: toEmails,
          cc: ccEmails,
          replyTo: importerProfile?.email || '',
          subject,
          htmlBody: draft.htmlBody,
          textBody: draft.textBody,
          generatedLetters,
          vaultDocs: chosenVaultDocs.map((d) => ({
            storagePath: d.storage_path,
            fileName: d.file_name || d.storage_path.split('/').pop(),
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'No se pudo enviar el correo.');
      }

      if (markReportedToday) {
        onRecordDispatched?.({
          method: 'resend',
          date: todayMX(),
          to: data.sentTo || parsedTo,
          cc: data.sentCc || parseEmailList(ccEmails),
          brokerPatent: selectedBroker?.patent || '',
          brokerName: selectedBroker?.agency || selectedBroker?.name || '',
          attachmentNames: attachedFileNamesPreview,
          dispatchCode: dispatch?.dispatchCode || 'ALL',
          messageId: data.messageId || null,
        });
      }

      setFeedback({
        type: 'success',
        text: `Correo enviado exitosamente a ${(data.sentTo || parsedTo).join(', ')} con ${data.attachmentCount} adjunto(s). Tu correo quedó en CC y Reply-To.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Error al enviar correo vía Resend.',
      });
    } finally {
      setBusyMode(null);
    }
  };

  const handleCopyText = async () => {
    try {
      await navigator.clipboard.writeText(`${subject}\n\n${draft.textBody}`);
      setCopiedText(true);
      setTimeout(() => setCopiedText(false), 2000);
    } catch {}
  };

  const toggleVaultDoc = (key) => {
    setSelectedVaultIds((prev) =>
      prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key]
    );
  };

  const historyList = Array.isArray(ambiente?.brokerDispatchHistory)
    ? ambiente.brokerDispatchHistory
    : [];

  return (
    <div className="fixed inset-0 z-[120] bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5">
      <div className="bg-white w-full max-w-3xl max-h-[92vh] rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#6a9a04] flex items-center justify-center shrink-0">
              <Mail className="w-5 h-5 text-white" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-black m-0">
                Reportar Embarque a Agente Aduanal · {draft.fullRef}
              </h3>
              <p className="text-[11px] text-slate-300 m-0">
                Abre el correo listo con todos los PDFs en Outlook Clásico (.eml) o envíalo en 1 clic por Resend
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 bg-transparent border-none cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs">
          {/* 1. Agente Aduanal y Destinatarios */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2 flex flex-wrap items-end justify-between gap-2">
              <div className="flex-1 min-w-[240px]">
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Agente Aduanal / Patente
                </label>
                <select
                  value={selectedPatent}
                  onChange={(e) => setSelectedPatent(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 font-bold text-xs text-slate-900"
                >
                  {brokers.map((b) => (
                    <option key={b.patent} value={b.patent}>
                      Patente {b.patent} · A.A. {b.name} {b.agency ? `(${b.agency})` : ''}
                    </option>
                  ))}
                </select>
              </div>
              {onOpenImporterSettings && (
                <button
                  type="button"
                  onClick={() => {
                    onClose?.();
                    onOpenImporterSettings();
                  }}
                  className="px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[11px] font-bold cursor-pointer"
                >
                  Guardar correos fijos de AA en Perfil →
                </button>
              )}
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Para (Ejecutivos Agencia Aduanal)
              </label>
              <input
                type="text"
                value={toEmails}
                onChange={(e) => setToEmails(e.target.value)}
                placeholder="ejecutivo@bsl.com.mx, trafico@bsl.com.mx"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                CC (siempre incluye tu correo y Reply-To)
              </label>
              <input
                type="text"
                value={ccEmails}
                onChange={(e) => setCcEmails(e.target.value)}
                placeholder="alain.ramos@greenland-products.com.mx"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Asunto del Correo
              </label>
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold text-xs text-slate-900"
              />
            </div>
          </div>

          {/* 2. Adjuntos: Bóveda Documental + Cartas PDF Firmadas */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* Bóveda */}
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-black text-slate-800 uppercase flex items-center gap-1.5">
                  <Paperclip className="w-3.5 h-3.5 text-[#6a9a04]" />
                  Documentos en Bóveda ({chosenVaultDocs.length}/{vaultDocs.length})
                </span>
              </div>
              {vaultDocs.length === 0 ? (
                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[11px] flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>Aún no hay archivos subidos en la Bóveda Documental de este embarque.</span>
                </div>
              ) : (
                <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                  {vaultDocs.map((doc) => {
                    const key = doc.id || doc.storage_path;
                    const checked = selectedVaultIds.includes(key);
                    return (
                      <label
                        key={key}
                        className={`flex items-center gap-2 p-2 rounded-lg border cursor-pointer transition-colors ${
                          checked
                            ? 'bg-emerald-50/70 border-emerald-200 text-slate-900'
                            : 'bg-white border-slate-200 text-slate-500'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleVaultDoc(key)}
                          className="w-3.5 h-3.5 accent-[#6a9a04] cursor-pointer"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="font-bold text-[11px] truncate">
                            {doc.file_name || doc.type}
                          </div>
                          <div className="text-[10px] text-slate-400 uppercase">{doc.type}</div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Cartas PDF Firmadas */}
            <div className="p-3.5 rounded-xl bg-violet-50/50 border border-violet-200 space-y-2">
              <span className="text-[11px] font-black text-violet-950 uppercase flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-violet-700" />
                Cartas Aduanales PDF (Membrete + Firma)
              </span>
              <div className="space-y-1.5">
                {LETTER_OPTIONS.map((opt) => (
                  <label
                    key={opt.id}
                    className={`flex items-center gap-2 p-2 rounded-lg border cursor-pointer transition-colors ${
                      selectedLetters[opt.id]
                        ? 'bg-white border-violet-300 text-slate-900 shadow-2xs'
                        : 'bg-white/60 border-slate-200 text-slate-500'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={!!selectedLetters[opt.id]}
                      onChange={(e) =>
                        setSelectedLetters((prev) => ({ ...prev, [opt.id]: e.target.checked }))
                      }
                      className="w-3.5 h-3.5 accent-violet-700 cursor-pointer"
                    />
                    <span className="font-bold text-[11px]">{opt.label}</span>
                  </label>
                ))}
              </div>
              <p className="text-[10px] text-violet-700 m-0">
                Se generan automáticamente en PDF con tu hoja membretada y firma digitalizada al descargar el .eml o enviar.
              </p>
            </div>
          </div>

          {/* 2b. Alcance y Destinos del Armado (FULL A SALTILLO / SENCILLO A...) */}
          <div className="p-3 rounded-xl bg-blue-50/50 border border-blue-200 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-black text-blue-950 uppercase">
                Armado de Fulles / Sencillos y Destino
              </span>
              {Array.isArray(allDispatches) && allDispatches.length > 1 && (
                <div className="inline-flex rounded-lg border border-blue-200 bg-white overflow-hidden text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => setIncludeAllDispatches(true)}
                    className={`px-2.5 py-1 border-none cursor-pointer ${
                      includeAllDispatches ? 'bg-blue-700 text-white' : 'bg-white text-slate-600'
                    }`}
                  >
                    Todo el embarque ({allDispatches.length} despachos)
                  </button>
                  <button
                    type="button"
                    onClick={() => setIncludeAllDispatches(false)}
                    className={`px-2.5 py-1 border-none cursor-pointer ${
                      !includeAllDispatches ? 'bg-blue-700 text-white' : 'bg-white text-slate-600'
                    }`}
                  >
                    Solo {dispatch?.dispatchCode || '-00'}
                  </button>
                </div>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {(draft.dispatchGroups || []).map((g) => (
                <label
                  key={g.dispatchCode}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-blue-200 text-[11px]"
                >
                  <span className="font-mono font-bold text-blue-800">
                    {g.dispatchCode} ({g.modality}) →
                  </span>
                  <input
                    type="text"
                    value={dispatchDestinations[g.dispatchCode] ?? g.destCity}
                    onChange={(e) =>
                      setDispatchDestinations((prev) => ({
                        ...prev,
                        [g.dispatchCode]: e.target.value.toUpperCase(),
                      }))
                    }
                    className="w-28 px-1.5 py-0.5 rounded border border-slate-300 font-bold text-[11px] text-slate-900 uppercase"
                  />
                </label>
              ))}
            </div>
          </div>

          {/* 3. Instrucciones adicionales */}
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
              Instrucciones Adicionales para el Ejecutivo (Opcional)
            </label>
            <textarea
              rows={2}
              value={customInstructions}
              onChange={(e) => setCustomInstructions(e.target.value)}
              placeholder="Ej. Despachar en modalidad FULL con GLO a Saltillo; urge salida dentro de los 7 días libres en Contecon..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs resize-none"
            />
          </div>

          {/* 4. Vista previa colapsable */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => setShowPreview((v) => !v)}
              className="w-full px-3.5 py-2 bg-slate-50 hover:bg-slate-100 flex items-center justify-between text-xs font-bold text-slate-700 border-none cursor-pointer"
            >
              <span className="flex items-center gap-1.5">
                {showPreview ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                {showPreview ? 'Ocultar vista previa del correo' : 'Ver vista previa del correo ejecutivo'}
              </span>
              <span className="text-[10px] font-mono text-slate-500">
                {attachedFileNamesPreview.length} adjunto(s) listo(s)
              </span>
            </button>
            {showPreview && (
              <div
                className="p-4 bg-white border-t border-slate-200 max-h-64 overflow-y-auto"
                dangerouslySetInnerHTML={{ __html: draft.htmlBody }}
              />
            )}
          </div>

          {/* 5. Auto-marcar fecha de reporte */}
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={markReportedToday}
              onChange={(e) => setMarkReportedToday(e.target.checked)}
              className="w-4 h-4 accent-[#6a9a04] cursor-pointer"
            />
            <span>
              Marcar automáticamente fecha de hoy en <strong>3. Reporte a Agente Aduanal</strong> y guardar en bitácora
            </span>
          </label>

          {/* Feedback banner */}
          {feedback && (
            <div
              className={`p-3 rounded-xl border text-xs font-bold flex items-start gap-2 ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          {/* Historial de envíos previos */}
          {historyList.length > 0 && (
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
              <div className="text-[10px] font-extrabold uppercase text-slate-500 flex items-center gap-1">
                <History className="w-3 h-3" /> Bitácora de reportes anteriores ({historyList.length})
              </div>
              {historyList.slice(0, 4).map((h, i) => (
                <div key={i} className="text-[11px] text-slate-600 flex flex-wrap items-center justify-between gap-1">
                  <span>
                    <strong>{h.date}</strong> ·{' '}
                    {h.method === 'outlook_eml' ? 'Borrador Outlook (.eml)' : 'Enviado vía Resend'} →{' '}
                    {(h.to || []).join(', ') || h.brokerName || 'AA'}
                  </span>
                  <span className="text-[10px] font-mono text-slate-400">
                    {(h.attachmentNames || []).length} adjunto(s)
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCopyText}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-bold cursor-pointer"
          >
            {copiedText ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedText ? 'Texto copiado' : 'Copiar texto'}</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyMode !== null}
              onClick={handleDownloadOutlookEml}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-extrabold border-none cursor-pointer shadow-sm disabled:opacity-50"
            >
              {busyMode === 'eml' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileDown className="w-4 h-4" />
              )}
              <span>
                {busyMode === 'eml'
                  ? 'Armando paquete .eml...'
                  : 'Abrir Borrador en Outlook (.eml)'}
              </span>
            </button>

            <button
              type="button"
              disabled={busyMode !== null}
              onClick={handleSendViaResend}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#6a9a04] hover:bg-[#5a8503] text-white text-xs font-extrabold border-none cursor-pointer shadow-sm disabled:opacity-50"
            >
              {busyMode === 'resend' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              <span>
                {busyMode === 'resend' ? 'Enviando...' : 'Enviar Ahora (Resend)'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
