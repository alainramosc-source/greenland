'use client';

import React, { useMemo, useState } from 'react';
import {
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  Plus,
  Trash2,
  Copy,
  CheckCircle2,
  AlertTriangle,
  Download,
  FileCheck,
  Sparkles,
  FileText,
  Scale,
  Code2,
  Archive,
  KeyRound,
  Eye,
  EyeOff,
  Send,
  Wifi,
  Lock,
  Loader2,
  HelpCircle,
} from 'lucide-react';
import {
  MVE_VALUATION_METHODS,
  MVE_PAYMENT_FORMS,
  MVE_DECREMENTABLE_TYPES,
  MVE_COMPENSATION_SUBTYPES,
  VUCEM_MAX_FILE_BYTES,
  createDefaultMveData,
  computeMveSummary,
  evaluateMveArt81Readiness,
  buildVucemE2CaptureText,
  downloadMveFormatoE2Pdf,
} from '@/lib/comercio-exterior/mve.mjs';
import {
  validateMveForVucemXml,
  buildVucemMveSoapXml,
  computeMveArchiveCompliance,
  buildMveArchiveManifest,
} from '@/lib/comercio-exterior/mve-vucem.mjs';

const fmtMxn = (v) =>
  `$${Number(v || 0).toLocaleString('es-MX', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} MXN`;

const fmtUsd = (v) =>
  `USD $${Number(v || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

async function convertImagesToVucemGrayscalePdf(files = []) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: 'letter', compress: true });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 24;

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    const img = await new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = reject;
      im.src = dataUrl;
    });

    // Convert to 8-bit grayscale at capped high-legibility resolution (max 2100px long side -> crisp & well under 3MB)
    const maxDim = 2100;
    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);
    const px = imgData.data;
    for (let p = 0; p < px.length; p += 4) {
      const gray = Math.round(0.299 * px[p] + 0.587 * px[p + 1] + 0.114 * px[p + 2]);
      px[p] = gray;
      px[p + 1] = gray;
      px[p + 2] = gray;
    }
    ctx.putImageData(imgData, 0, 0);
    const grayJpeg = canvas.toDataURL('image/jpeg', 0.72);

    if (i > 0) doc.addPage();
    const fitScale = Math.min((pageW - margin * 2) / w, (pageH - margin * 2) / h);
    const drawW = w * fitScale;
    const drawH = h * fitScale;
    doc.addImage(grayJpeg, 'JPEG', (pageW - drawW) / 2, (pageH - drawH) / 2, drawW, drawH);
  }

  const blob = doc.output('blob');
  return { blob, sizeBytes: blob.size };
}

export default function MvePanel({
  po = {},
  ambiente = {},
  supplier = null,
  importerProfile = {},
  shipmentDocs = [],
  supplierContract = null,
  fallbackInvoiceUsd = 0,
  onChangeAmbiente,
  onNotify,
  defaultExpanded = false,
  alwaysOpen = false,
}) {
  const [expanded, setExpanded] = useState(Boolean(defaultExpanded || alwaysOpen));
  const [copiedVucem, setCopiedVucem] = useState(false);
  const [copiedCadena, setCopiedCadena] = useState(false);
  const [showXmlPreview, setShowXmlPreview] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingArchive, setExportingArchive] = useState(false);
  const [convertingVucem, setConvertingVucem] = useState(false);
  const [vucemAuditResult, setVucemAuditResult] = useState(null);

  // Fase 3: Web Service VUCEM (strictly in-memory per session — NEVER persisted to DB/localStorage)
  const [wsCerFile, setWsCerFile] = useState(null);
  const [wsKeyFile, setWsKeyFile] = useState(null);
  const [wsKeyPassphrase, setWsKeyPassphrase] = useState('');
  const [wsVucemPassword, setWsVucemPassword] = useState('');
  const [showWsPass, setShowWsPass] = useState(false);
  const [showWsHelp, setShowWsHelp] = useState(false);
  const [confirmLiveTx, setConfirmLiveTx] = useState(false);
  const [wsBusyMode, setWsBusyMode] = useState(''); // '' | 'dry_run_sign' | 'test_connection' | 'transmit'
  const [wsResult, setWsResult] = useState(null);

  const mve = useMemo(() => createDefaultMveData(ambiente.mve || {}), [ambiente.mve]);

  const brokerObj = useMemo(() => {
    const list = importerProfile?.customsBrokers || [];
    return (
      list.find((b) => String(b.patent) === String(ambiente.brokerPatent)) ||
      list[0] ||
      null
    );
  }, [importerProfile, ambiente.brokerPatent]);

  const summary = useMemo(
    () =>
      computeMveSummary({
        ambiente,
        mve,
        fallbackInvoiceUsd,
        importerProfile,
        broker: brokerObj,
      }),
    [ambiente, mve, fallbackInvoiceUsd, importerProfile, brokerObj]
  );

  const readiness = useMemo(
    () =>
      evaluateMveArt81Readiness({
        ambiente,
        mveSummary: summary,
        shipmentDocs,
        supplierContract,
      }),
    [ambiente, summary, shipmentDocs, supplierContract]
  );

  const xmlValidation = useMemo(
    () =>
      validateMveForVucemXml({
        ambiente,
        mveSummary: summary,
        importerProfile,
        broker: brokerObj,
      }),
    [ambiente, summary, importerProfile, brokerObj]
  );

  const soapPayload = useMemo(
    () =>
      buildVucemMveSoapXml({
        po,
        ambiente,
        mveSummary: summary,
        importerProfile,
        broker: brokerObj,
      }),
    [po, ambiente, summary, importerProfile, brokerObj]
  );

  const archiveCompliance = useMemo(
    () =>
      computeMveArchiveCompliance({
        ambiente,
        mveSummary: summary,
        shipmentDocs,
        supplierContract,
      }),
    [ambiente, summary, shipmentDocs, supplierContract]
  );

  const patchMve = (updater) => {
    onChangeAmbiente?.((prev) => {
      const curr = createDefaultMveData(prev?.mve || {});
      const nextMve =
        typeof updater === 'function' ? updater(curr) : { ...curr, ...(updater || {}) };
      return {
        ...prev,
        mve: nextMve,
      };
    });
  };

  const handleAutoSplit3070 = () => {
    const total = Number(summary.invoiceValueUsd) || 0;
    if (total <= 0) {
      onNotify?.('Captura primero el valor comercial de la factura en USD para generar el 30% / 70%.');
      return;
    }
    const adv = Math.round(total * 0.3 * 100) / 100;
    const bal = Math.round((total - adv) * 100) / 100;
    const nowId = Date.now();
    patchMve((curr) => ({
      ...curr,
      paidEntries: [
        {
          id: `paid-${nowId}-1`,
          date: '',
          amount: adv.toFixed(2),
          currency: 'USD',
          exchangeRate: curr.exchangeRate || '',
          paymentForm: 'TE',
          specify: '',
          swiftRef: 'Anticipo 30% T/T',
        },
      ],
      payableEntries: [
        {
          id: `pay-${nowId}-2`,
          expectedDate: ambiente.etaDate || '',
          amount: bal.toFixed(2),
          currency: 'USD',
          exchangeRate: curr.exchangeRate || '',
          paymentForm: 'TE',
          specify: '',
          paymentMoment: '70% contra copia de Bill of Lading (T/T)',
        },
      ],
    }));
    onNotify?.(`Generado esquema 30% anticipo ($${adv.toFixed(2)}) + 70% saldo ($${bal.toFixed(2)}) USD`);
  };

  const handleSet100PercentCredit = () => {
    const total = Number(summary.invoiceValueUsd) || 0;
    if (total <= 0) {
      onNotify?.('Captura primero el valor comercial de la factura en USD.');
      return;
    }
    patchMve((curr) => ({
      ...curr,
      paidEntries: [],
      payableEntries: [
        {
          id: `pay-${Date.now()}`,
          expectedDate: ambiente.etaDate || '',
          amount: total.toFixed(2),
          currency: 'USD',
          exchangeRate: curr.exchangeRate || '',
          paymentForm: 'TE',
          specify: '',
          paymentMoment: 'Crédito 100% pactado con proveedor (sin anticipo / pago contra liberación BL)',
        },
      ],
    }));
    onNotify?.(`Declarado 100% Precio por Pagar a crédito (USD $${total.toFixed(2)}) — sin requerir SWIFT previo.`);
  };

  const handleSet100PercentPaid = () => {
    const total = Number(summary.invoiceValueUsd) || 0;
    if (total <= 0) {
      onNotify?.('Captura primero el valor comercial de la factura en USD.');
      return;
    }
    patchMve((curr) => ({
      ...curr,
      paidEntries: [
        {
          id: `paid-${Date.now()}`,
          date: curr.paidEntries?.[0]?.date || '',
          amount: total.toFixed(2),
          currency: 'USD',
          exchangeRate: curr.exchangeRate || '',
          paymentForm: 'TE',
          specify: '',
          swiftRef: 'Liquidación 100% T/T',
        },
      ],
      payableEntries: [],
    }));
    onNotify?.(`Declarado 100% Precio Pagado (USD $${total.toFixed(2)}) — captura la fecha real de la transferencia.`);
  };

  const handleCopyVucemGuide = async () => {
    const text = buildVucemE2CaptureText({
      po,
      ambiente,
      supplier,
      mveSummary: summary,
    });
    try {
      await navigator.clipboard.writeText(text);
      setCopiedVucem(true);
      setTimeout(() => setCopiedVucem(false), 2500);
      onNotify?.('Guía Formato E2 copiada — lista para capturar en VUCEM o enviar a BSL');
    } catch {
      onNotify?.('No se pudo copiar al portapapeles');
    }
  };

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      const fname = await downloadMveFormatoE2Pdf({
        po,
        ambiente,
        supplier,
        importerProfile,
        mveSummary: summary,
      });
      onNotify?.(`Borrador Formato E2 generado: ${fname}`);
    } catch (err) {
      onNotify?.('Error al generar PDF E2: ' + (err?.message || 'Error'));
    } finally {
      setExportingPdf(false);
    }
  };

  const handleDownloadVucemXml = () => {
    const safeRef = String(ambiente.operationNumber || ambiente.invoiceNumber || po.po_number || 'MVE')
      .replace(/[^A-Za-z0-9_-]/g, '_');
    const fileName = `MVE_VUCEM_SOAP_E2_${safeRef}.xml`;
    const blob = new Blob([soapPayload.xml], { type: 'application/xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    onNotify?.(
      xmlValidation.isValidForXml
        ? `XML VUCEM Formato E2 descargado: ${fileName}`
        : `XML borrador descargado (${fileName}) — corrige las observaciones antes de firmar en VUCEM`
    );
  };

  const handleCopyCadenaOriginal = async () => {
    try {
      await navigator.clipboard.writeText(soapPayload.cadenaOriginal);
      setCopiedCadena(true);
      setTimeout(() => setCopiedCadena(false), 2500);
      onNotify?.('Cadena Original (||...||) copiada — lista para sellar con e.firma RSA-SHA256');
    } catch {
      onNotify?.('No se pudo copiar la Cadena Original');
    }
  };

  const handleDownloadArchiveManifest = async () => {
    setExportingArchive(true);
    try {
      const manifest = await buildMveArchiveManifest({
        po,
        ambiente,
        supplier,
        importerProfile,
        broker: brokerObj,
        shipmentDocs,
        supplierContract,
      });
      const safeRef = String(ambiente.operationNumber || ambiente.invoiceNumber || po.po_number || 'MVE')
        .replace(/[^A-Za-z0-9_-]/g, '_');
      const fileName = `MVE_Expediente_5Anos_${safeRef}.json`;
      const blob = new Blob([JSON.stringify(manifest, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      onNotify?.(`Manifiesto digital 5 años descargado con huella SHA-256: ${fileName}`);
    } catch (err) {
      onNotify?.('Error al generar manifiesto de archivo: ' + (err?.message || 'Error'));
    } finally {
      setExportingArchive(false);
    }
  };

  const handleClearWsCredentials = () => {
    setWsCerFile(null);
    setWsKeyFile(null);
    setWsKeyPassphrase('');
    setWsVucemPassword('');
    setConfirmLiveTx(false);
    setWsResult(null);
    onNotify?.('Credenciales e.firma y Clave WS eliminadas de la memoria.');
  };

  const downloadXmlString = (xmlText, fileName) => {
    const blob = new Blob([xmlText], { type: 'application/xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const handleRunVucemWsAction = async (mode) => {
    setWsResult(null);
    const importerRfc = String(summary.importerRfc || importerProfile?.rfc || '').trim().toUpperCase();

    if (mode === 'test_connection') {
      if (!importerRfc) {
        setWsResult({ ok: false, mode, error: 'Falta el RFC del importador en el Perfil del Importador.' });
        return;
      }
      if (!wsVucemPassword.trim()) {
        setWsResult({ ok: false, mode, error: 'Captura tu Clave Web Service de VUCEM para probar la conexión.' });
        return;
      }
    } else {
      if (!wsCerFile || !wsKeyFile) {
        setWsResult({ ok: false, mode, error: 'Selecciona tu certificado (.cer) y llave privada (.key) de la e.firma.' });
        return;
      }
      if (!wsKeyPassphrase) {
        setWsResult({ ok: false, mode, error: 'Captura la contraseña de tu llave privada (.key).' });
        return;
      }
      if (mode === 'transmit') {
        if (!confirmLiveTx) {
          setWsResult({ ok: false, mode, error: 'Marca la casilla de confirmación antes de transmitir en vivo a VUCEM.' });
          return;
        }
        if (!wsVucemPassword.trim()) {
          setWsResult({ ok: false, mode, error: 'Captura tu Clave Web Service de VUCEM para transmitir en vivo.' });
          return;
        }
      }
    }

    setWsBusyMode(mode);
    try {
      const fd = new FormData();
      fd.append('mode', mode);
      fd.append('importerRfc', importerRfc);
      if (wsVucemPassword.trim()) fd.append('wssePassword', wsVucemPassword.trim());
      if (mve.mnvaFolio) fd.append('mnvaFolio', mve.mnvaFolio);

      if (mode !== 'test_connection') {
        fd.append('cerFile', wsCerFile);
        fd.append('keyFile', wsKeyFile);
        fd.append('passphrase', wsKeyPassphrase);
        fd.append('confirmLiveTransmission', mode === 'transmit' && confirmLiveTx ? 'true' : 'false');
        fd.append(
          'payload',
          JSON.stringify({
            po: { id: po?.id, po_number: po?.po_number },
            ambiente,
            importerProfile: {
              rfc: importerRfc,
              name: importerProfile?.name || '',
            },
            broker: brokerObj,
          })
        );
      }

      const res = await fetch('/api/comercio-exterior/vucem-mve', {
        method: 'POST',
        body: fd,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setWsResult({
          ok: false,
          mode,
          error: json?.error || `Error HTTP ${res.status}`,
          validation: json?.validation,
        });
        return;
      }

      setWsResult(json);

      if (mode === 'transmit' && json?.ok && json?.mnvaFolio) {
        patchMve({
          mnvaFolio: json.mnvaFolio,
          transmittedAt: json.transmittedAt || new Date().toISOString().slice(0, 10),
          status: 'transmitted',
        });
        setConfirmLiveTx(false);
        onNotify?.(`¡MVE transmitida a VUCEM! Folio oficial: ${json.mnvaFolio}`);
      } else if (mode === 'dry_run_sign' && json?.ok) {
        onNotify?.('Prueba Offline completada: e.firma verificada y XML SOAP firmado sin enviar al SAT.');
      } else if (mode === 'test_connection' && json?.credentialsAccepted) {
        onNotify?.('¡Conexión y Clave Web Service VUCEM verificadas correctamente!');
      }
    } catch (err) {
      setWsResult({
        ok: false,
        mode,
        error: err?.message || 'Error de conexión al ejecutar servicio VUCEM.',
      });
    } finally {
      setWsBusyMode('');
    }
  };

  const handleVucemFileInspectOrConvert = async (fileList) => {
    const files = Array.from(fileList || []).filter(Boolean);
    if (files.length === 0) return;
    setConvertingVucem(true);
    setVucemAuditResult(null);
    try {
      const imageFiles = files.filter((f) => /^image\//i.test(f.type));
      const pdfFiles = files.filter((f) => /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name));

      if (imageFiles.length > 0) {
        const { blob, sizeBytes } = await convertImagesToVucemGrayscalePdf(imageFiles);
        const underLimit = sizeBytes <= VUCEM_MAX_FILE_BYTES;
        const outName = `VUCEM_8bit_Grises_${imageFiles[0].name.replace(/\.[^.]+$/, '')}.pdf`;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = outName;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        setVucemAuditResult({
          ok: underLimit,
          message: `PDF en escala de grises 8-bit descargado: ${outName} (${(sizeBytes / 1048576).toFixed(2)} MB — ${
            underLimit ? 'CUMPLE límite ≤ 3.0 MB VUCEM' : 'Excede 3.0 MB, divide en 2 archivos'
          })`,
        });
      } else if (pdfFiles.length > 0) {
        const report = pdfFiles.map((f) => {
          const mb = (f.size / 1048576).toFixed(2);
          const ok = f.size <= VUCEM_MAX_FILE_BYTES;
          return `${f.name}: ${mb} MB (${ok ? '✓ ≤ 3.0 MB' : '⚠ Excede 3.0 MB — comprimir antes de subir a VUCEM'})`;
        });
        setVucemAuditResult({
          ok: pdfFiles.every((f) => f.size <= VUCEM_MAX_FILE_BYTES),
          message: report.join(' | '),
        });
      }
    } catch (err) {
      setVucemAuditResult({
        ok: false,
        message: 'No se pudo procesar el archivo: ' + (err?.message || 'Error'),
      });
    } finally {
      setConvertingVucem(false);
    }
  };

  const statusPill = mve.mnvaFolio
    ? {
        cls: 'bg-emerald-100 text-emerald-900 border-emerald-300',
        text: `✓ Transmitida · ${mve.mnvaFolio}`,
      }
    : readiness.isReadyToTransmit
    ? {
        cls: 'bg-blue-100 text-blue-900 border-blue-300',
        text: 'Lista para VUCEM (E2 completo)',
      }
    : {
        cls: 'bg-amber-100 text-amber-900 border-amber-300',
        text: `En preparación · Art. 81: ${readiness.mandatoryOkCount}/${readiness.mandatoryTotal}`,
      };

  const isExpanded = alwaysOpen || expanded;

  return (
    <section className="bg-white border border-slate-200/90 rounded-2xl shadow-sm overflow-hidden">
      {/* Header — collapsible when inline, static when inside dedicated MVE subtab */}
      {alwaysOpen ? (
        <div className="w-full p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 text-left bg-gradient-to-r from-indigo-50/70 via-white to-white">
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-700">
                MVE Electrónica 2027 · RGCE 1.5.1 · Formato E2 · Art. 81 RLA · Circular BSL048/2025
              </span>
              <span className={`px-2 py-0.5 rounded-full border text-[10px] font-black ${statusPill.cls}`}>
                {statusPill.text}
              </span>
            </div>
            <h3 className="text-sm sm:text-base font-black text-slate-900 m-0 flex items-center gap-1.5">
              <Scale className="w-4 h-4 text-indigo-700" />
              <span>Manifestación de Valor Electrónica (MVE · Formato E2) y Expediente Art. 81</span>
            </h3>
          </div>

          <div className="text-right font-mono text-xs">
            <div className="text-[10px] font-sans font-bold text-slate-500 uppercase">
              Valor en Aduana E2
            </div>
            <div className="font-black text-slate-900">
              {summary.totalValorAduanaMxn > 0
                ? fmtMxn(summary.totalValorAduanaMxn)
                : fmtUsd(summary.totalValorAduanaUsd)}
            </div>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="w-full p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 text-left bg-gradient-to-r from-indigo-50/70 via-white to-white hover:from-indigo-50 border-none cursor-pointer transition-colors"
        >
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-700">
                MVE Electrónica 2027 · RGCE 1.5.1 · Formato E2 · Art. 81 RLA · Circular BSL048/2025
              </span>
              <span className={`px-2 py-0.5 rounded-full border text-[10px] font-black ${statusPill.cls}`}>
                {statusPill.text}
              </span>
            </div>
            <h3 className="text-sm sm:text-base font-black text-slate-900 m-0 flex items-center gap-1.5">
              <Scale className="w-4 h-4 text-indigo-700" />
              <span>Manifestación de Valor Electrónica (MVE · Formato E2) y Expediente Art. 81</span>
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="text-right font-mono text-xs">
              <div className="text-[10px] font-sans font-bold text-slate-500 uppercase">
                Valor en Aduana E2
              </div>
              <div className="font-black text-slate-900">
                {summary.totalValorAduanaMxn > 0
                  ? fmtMxn(summary.totalValorAduanaMxn)
                  : fmtUsd(summary.totalValorAduanaUsd)}
              </div>
            </div>
            <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-indigo-700 text-white text-xs font-extrabold">
              {isExpanded ? (
                <>
                  <ChevronUp className="w-3.5 h-3.5" /> Ocultar MVE
                </>
              ) : (
                <>
                  <ChevronDown className="w-3.5 h-3.5" /> Abrir MVE E2
                </>
              )}
            </span>
          </div>
        </button>
      )}

      {isExpanded && (
        <div className="p-4 sm:p-5 border-t border-slate-200 space-y-5">
          {/* Top Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-indigo-50/60 border border-indigo-200">
            <div className="text-xs text-indigo-950">
              <strong className="font-black">Obligatoria en Importación Definitiva a partir del 15 Ene 2027:</strong>{' '}
              se firma con la <strong>e.firma del importador</strong>. Valida aquí tu Formato E2 contra el pedimento antes de pagar para evitar multas de 130%–150%.
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopyVucemGuide}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-indigo-100 text-indigo-900 border border-indigo-300 text-xs font-extrabold cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                {copiedVucem ? '✓ Copiado para VUCEM' : 'Copiar Guía E2 (VUCEM)'}
              </button>
              <button
                type="button"
                onClick={handleExportPdf}
                disabled={exportingPdf}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-extrabold border-none cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                {exportingPdf ? 'Generando...' : 'Descargar Borrador E2 (PDF)'}
              </button>
            </div>
          </div>

          {/* 1. Datos de Control VUCEM (COVE, MNVA, Método, TC, Pedimento, RFCs Consulta) */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-700 block">
                1. Identificadores VUCEM, Método de Valoración y Folios (Formato E2)
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                <div>
                  <label className="block text-[10px] font-bold text-slate-600">
                    Acuse de Valor (COVE) *
                  </label>
                  <input
                    type="text"
                    placeholder="Ej. COVE267X89K12"
                    value={mve.coveNumber || ''}
                    onChange={(e) => patchMve({ coveNumber: e.target.value.toUpperCase() })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600">
                    Folio MVE VUCEM (MNVA · 13 car.)
                  </label>
                  <input
                    type="text"
                    placeholder="Ej. MNVA260123456"
                    value={mve.mnvaFolio || ''}
                    onChange={(e) =>
                      patchMve({
                        mnvaFolio: e.target.value.toUpperCase(),
                        status: e.target.value.trim() ? 'transmitted' : 'draft',
                      })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-white font-mono font-black text-xs text-emerald-900"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600">
                    Tipo de Cambio Pedimento (MXN/USD) *
                  </label>
                  <input
                    type="number"
                    step="0.0001"
                    placeholder="Ej. 19.8000"
                    value={mve.exchangeRate || ''}
                    onChange={(e) => patchMve({ exchangeRate: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-[10px] font-bold text-slate-600">
                    Método de Valoración Aduanera *
                  </label>
                  <select
                    value={mve.valuationMethod || '1'}
                    onChange={(e) => patchMve({ valuationMethod: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-bold text-xs"
                  >
                    {MVE_VALUATION_METHODS.map((met) => (
                      <option key={met.code} value={met.code}>
                        {met.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600">
                    No. Pedimento (Opcional)
                  </label>
                  <input
                    type="text"
                    placeholder="Ej. 26 16 3904 6013490"
                    value={mve.pedimentoNumber || ''}
                    onChange={(e) => patchMve({ pedimentoNumber: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono text-xs"
                  />
                </div>
              </div>

              {/* RFCs de Consulta (Agencia / Agente Aduanal autorizados en VUCEM) */}
              <div className="pt-2 border-t border-slate-200 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-extrabold uppercase text-slate-600">
                    RFCs de Consulta en VUCEM (RGCE 1.5.1 Fracc. II — AA / Agencia Aduanal)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      patchMve((curr) => ({
                        ...curr,
                        consultRfcs: [
                          ...(curr.consultRfcs || []),
                          {
                            rfc: brokerObj?.rfc || '',
                            name: brokerObj?.agency || brokerObj?.name || '',
                            figureType: 'AA',
                          },
                        ],
                      }))
                    }
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-200 hover:bg-slate-300 text-slate-800 text-[10px] font-bold border-none cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> Agregar RFC
                  </button>
                </div>
                {summary.consultRfcs.length === 0 ? (
                  <p className="text-[11px] text-slate-500 m-0">
                    Configura el RFC de tu Agencia Aduanal en Pestaña 3 (Perfil del Importador) o agrégalo aquí para autorizar consulta en VUCEM.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {(mve.consultRfcs?.length > 0 ? mve.consultRfcs : summary.consultRfcs).map(
                      (rf, idx) => (
                        <div key={idx} className="grid grid-cols-12 gap-1.5 items-center text-xs">
                          <input
                            type="text"
                            placeholder="RFC (ej. BNL980101XXX)"
                            value={rf.rfc || ''}
                            onChange={(e) => {
                              const base = mve.consultRfcs?.length ? mve.consultRfcs : summary.consultRfcs;
                              patchMve({
                                consultRfcs: base.map((item, i) =>
                                  i === idx ? { ...item, rfc: e.target.value.toUpperCase() } : item
                                ),
                              });
                            }}
                            className="col-span-4 px-2 py-1 rounded border border-slate-300 bg-white font-mono font-bold text-xs"
                          />
                          <input
                            type="text"
                            placeholder="Nombre / Razón Social"
                            value={rf.name || ''}
                            onChange={(e) => {
                              const base = mve.consultRfcs?.length ? mve.consultRfcs : summary.consultRfcs;
                              patchMve({
                                consultRfcs: base.map((item, i) =>
                                  i === idx ? { ...item, name: e.target.value } : item
                                ),
                              });
                            }}
                            className="col-span-5 px-2 py-1 rounded border border-slate-300 bg-white text-xs"
                          />
                          <select
                            value={rf.figureType || 'AA'}
                            onChange={(e) => {
                              const base = mve.consultRfcs?.length ? mve.consultRfcs : summary.consultRfcs;
                              patchMve({
                                consultRfcs: base.map((item, i) =>
                                  i === idx ? { ...item, figureType: e.target.value } : item
                                ),
                              });
                            }}
                            className="col-span-2 px-1.5 py-1 rounded border border-slate-300 bg-white text-[11px] font-bold"
                          >
                            <option value="AA">AA</option>
                            <option value="AGENCIA">Agencia</option>
                            <option value="REP_LEGAL">Rep. Legal</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => {
                              const base = mve.consultRfcs?.length ? mve.consultRfcs : summary.consultRfcs;
                              patchMve({ consultRfcs: base.filter((_, i) => i !== idx) });
                            }}
                            className="col-span-1 text-slate-400 hover:text-rose-600 bg-transparent border-none cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Right Card: Determinación de Valor en Aduana (Moneda Nacional — E2) */}
            <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-2 text-xs">
              <span className="text-[10px] font-black uppercase tracking-wider text-emerald-900 block">
                Resumen Formato E2 — Valor en Aduana (MN)
              </span>
              <div className="space-y-1.5 font-mono text-[11px]">
                <div className="flex justify-between">
                  <span className="font-sans text-slate-600">Precio Pagado:</span>
                  <span className="font-bold text-slate-900">{fmtMxn(summary.totalPaidMxn)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-sans text-slate-600">Precio por Pagar:</span>
                  <span className="font-bold text-slate-900">{fmtMxn(summary.totalPayableMxn)}</span>
                </div>
                {summary.totalIndirectPaymentsMxn > 0 && (
                  <div className="flex justify-between text-amber-900">
                    <span className="font-sans font-bold">Pagos Indirectos (Compenso):</span>
                    <span className="font-black">{fmtMxn(summary.totalIndirectPaymentsMxn)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="font-sans text-slate-600">
                    Incrementables Art. 65 ({fmtUsd(summary.totalIncrementablesUsd)}):
                  </span>
                  <span className="font-bold text-slate-900">{fmtMxn(summary.totalIncrementablesMxn)}</span>
                </div>
                {(Number(ambiente?.oceanCarrierChargesUsd) > 0 || Number(ambiente?.forwardingFeeUsd) > 0) && (
                  <label className="flex items-start gap-1.5 text-[10px] font-sans text-slate-600 bg-white/70 border border-emerald-200/80 rounded-lg px-2 py-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(
                        mve.includeCarrierChargesAsIncrementable || mve.includeForwardingAsIncrementable
                      )}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        patchMve((prev) => ({
                          ...prev,
                          includeCarrierChargesAsIncrementable: checked,
                          includeForwardingAsIncrementable: checked,
                        }));
                      }}
                      className="mt-0.5 rounded border-slate-300 text-emerald-700 focus:ring-emerald-500"
                    />
                    <span>
                      Incluir Cargos Naviera / Fwd (
                      {fmtUsd(
                        (Number(ambiente?.oceanCarrierChargesUsd) || 0) +
                          (Number(ambiente?.forwardingFeeUsd) || 0)
                      )}
                      ) como incrementable Art. 65{' '}
                      <span className="text-slate-400">
                        (desmarcado por defecto: ISPS, protección contenedor y gastos en destino no se incrementan)
                      </span>
                    </span>
                  </label>
                )}
                <div className="flex justify-between">
                  <span className="font-sans text-slate-600">Decrementables Art. 66:</span>
                  <span className="font-bold text-slate-900">−{fmtMxn(summary.totalDecrementablesMxn)}</span>
                </div>
                <div className="border-t border-emerald-300 pt-2 flex justify-between items-baseline">
                  <span className="font-sans font-black text-emerald-950 text-xs">
                    TOTAL VALOR EN ADUANA:
                  </span>
                  <span className="font-black text-emerald-950 text-sm">
                    {fmtMxn(summary.totalValorAduanaMxn)}
                  </span>
                </div>
                <div className="text-right text-[10px] text-emerald-800">
                  Equiv. {fmtUsd(summary.totalValorAduanaUsd)}
                  {!summary.baseExchangeRate && ' · Captura TC para ver en MXN'}
                </div>
              </div>

              {summary.invoiceValueUsd > 0 && (
                <div
                  className={`mt-2 p-2 rounded-lg border text-[11px] font-bold ${
                    summary.paymentsMatchInvoice
                      ? 'bg-emerald-100/80 border-emerald-300 text-emerald-900'
                      : 'bg-amber-50 border-amber-300 text-amber-900'
                  }`}
                >
                  {summary.paymentsMatchInvoice
                    ? `✓ Pagos cuadran 100% vs. Factura (${fmtUsd(summary.invoiceValueUsd)})`
                    : summary.hasItemizedPayments
                    ? `⚠ Diferencia de ${fmtUsd(summary.paymentVsInvoiceDiffUsd)} entre pagos declarados y factura (${fmtUsd(summary.invoiceValueUsd)})`
                    : `Factura ${fmtUsd(summary.invoiceValueUsd)} — registra Precio Pagado / Por Pagar abajo`}
                </div>
              )}
            </div>
          </div>

          {/* 2. Precio Pagado & Precio por Pagar (T/T SWIFT tranches) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Precio Pagado */}
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-800">
                  2A. Precio Pagado (Transferencias ya liquidadas · SWIFT)
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleSet100PercentPaid}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-900 text-[10px] font-extrabold border border-emerald-300 cursor-pointer"
                  >
                    100% Pagado
                  </button>
                  <button
                    type="button"
                    onClick={handleAutoSplit3070}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-violet-100 hover:bg-violet-200 text-violet-900 text-[10px] font-extrabold border border-violet-300 cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" /> 30% / 70%
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      patchMve((curr) => ({
                        ...curr,
                        paidEntries: [
                          ...(curr.paidEntries || []),
                          {
                            id: `paid-${Date.now()}`,
                            date: '',
                            amount: '',
                            currency: 'USD',
                            exchangeRate: curr.exchangeRate || '',
                            paymentForm: 'TE',
                            specify: '',
                            swiftRef: '',
                          },
                        ],
                      }))
                    }
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-900 text-white text-[10px] font-bold border-none cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> + Pago
                  </button>
                </div>
              </div>

              {(mve.paidEntries || []).length === 0 ? (
                <p className="text-[11px] text-slate-500 m-0">
                  Agrega cada transferencia ya pagada al fabricante (ej. anticipo 30% T/T) o usa <strong>Auto 30% / 70%</strong>.
                </p>
              ) : (
                <div className="space-y-2">
                  {mve.paidEntries.map((row) => (
                    <div
                      key={row.id}
                      className="grid grid-cols-12 gap-1.5 items-center bg-white p-2 rounded-lg border border-slate-200 text-xs"
                    >
                      <input
                        type="date"
                        value={row.date || ''}
                        onChange={(e) =>
                          patchMve((curr) => ({
                            ...curr,
                            paidEntries: curr.paidEntries.map((x) =>
                              x.id === row.id ? { ...x, date: e.target.value } : x
                            ),
                          }))
                        }
                        className="col-span-3 px-1.5 py-1 rounded border border-slate-300 font-mono text-[11px]"
                        title="Fecha de pago"
                      />
                      <input
                        type="number"
                        step="0.01"
                        placeholder="Importe USD"
                        value={row.amount || ''}
                        onChange={(e) =>
                          patchMve((curr) => ({
                            ...curr,
                            paidEntries: curr.paidEntries.map((x) =>
                              x.id === row.id ? { ...x, amount: e.target.value } : x
                            ),
                          }))
                        }
                        className="col-span-3 px-1.5 py-1 rounded border border-slate-300 font-mono font-bold text-[11px] text-right"
                      />
                      <select
                        value={row.paymentForm || 'TE'}
                        onChange={(e) =>
                          patchMve((curr) => ({
                            ...curr,
                            paidEntries: curr.paidEntries.map((x) =>
                              x.id === row.id ? { ...x, paymentForm: e.target.value } : x
                            ),
                          }))
                        }
                        className="col-span-2 px-1 py-1 rounded border border-slate-300 text-[11px] font-bold"
                      >
                        {MVE_PAYMENT_FORMS.map((pf) => (
                          <option key={pf.code} value={pf.code}>
                            {pf.code}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        placeholder="Ref. SWIFT / Nota"
                        value={row.swiftRef || ''}
                        onChange={(e) =>
                          patchMve((curr) => ({
                            ...curr,
                            paidEntries: curr.paidEntries.map((x) =>
                              x.id === row.id ? { ...x, swiftRef: e.target.value } : x
                            ),
                          }))
                        }
                        className="col-span-3 px-1.5 py-1 rounded border border-slate-300 text-[11px]"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          patchMve((curr) => ({
                            ...curr,
                            paidEntries: curr.paidEntries.filter((x) => x.id !== row.id),
                          }))
                        }
                        className="col-span-1 text-slate-400 hover:text-rose-600 bg-transparent border-none cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Precio por Pagar */}
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-800">
                  2B. Precio por Pagar (Saldo pendiente / Crédito)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleSet100PercentCredit}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-950 text-[10px] font-extrabold border border-amber-300 cursor-pointer"
                    title="Usar cuando el fabricante produjo con PO sin anticipo y aún no se liquida al arribo"
                  >
                    100% Crédito (Sin anticipo)
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      patchMve((curr) => ({
                        ...curr,
                        payableEntries: [
                          ...(curr.payableEntries || []),
                          {
                            id: `pay-${Date.now()}`,
                            expectedDate: ambiente.etaDate || '',
                            amount: '',
                            currency: 'USD',
                            exchangeRate: curr.exchangeRate || '',
                            paymentForm: 'TE',
                            specify: '',
                            paymentMoment: 'Contra copia de BL',
                          },
                        ],
                      }))
                    }
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-900 text-white text-[10px] font-bold border-none cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> + Saldo
                  </button>
                </div>
              </div>

              {(mve.payableEntries || []).length === 0 ? (
                <p className="text-[11px] text-slate-500 m-0">
                  Si ya liquidaste el 100% antes de despachar, déjalo vacío; si queda saldo pendiente (ej. 70% a crédito), regístralo aquí indicando el momento de pago.
                </p>
              ) : (
                <div className="space-y-2">
                  {mve.payableEntries.map((row) => (
                    <div
                      key={row.id}
                      className="grid grid-cols-12 gap-1.5 items-center bg-white p-2 rounded-lg border border-slate-200 text-xs"
                    >
                      <input
                        type="date"
                        value={row.expectedDate || ''}
                        onChange={(e) =>
                          patchMve((curr) => ({
                            ...curr,
                            payableEntries: curr.payableEntries.map((x) =>
                              x.id === row.id ? { ...x, expectedDate: e.target.value } : x
                            ),
                          }))
                        }
                        className="col-span-3 px-1.5 py-1 rounded border border-slate-300 font-mono text-[11px]"
                        title="Fecha estimada de pago"
                      />
                      <input
                        type="number"
                        step="0.01"
                        placeholder="Importe USD"
                        value={row.amount || ''}
                        onChange={(e) =>
                          patchMve((curr) => ({
                            ...curr,
                            payableEntries: curr.payableEntries.map((x) =>
                              x.id === row.id ? { ...x, amount: e.target.value } : x
                            ),
                          }))
                        }
                        className="col-span-3 px-1.5 py-1 rounded border border-slate-300 font-mono font-bold text-[11px] text-right"
                      />
                      <input
                        type="text"
                        placeholder="Momento en que se pagará (ej. 30 días BL)"
                        value={row.paymentMoment || ''}
                        onChange={(e) =>
                          patchMve((curr) => ({
                            ...curr,
                            payableEntries: curr.payableEntries.map((x) =>
                              x.id === row.id ? { ...x, paymentMoment: e.target.value } : x
                            ),
                          }))
                        }
                        className="col-span-5 px-1.5 py-1 rounded border border-slate-300 text-[11px]"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          patchMve((curr) => ({
                            ...curr,
                            payableEntries: curr.payableEntries.filter((x) => x.id !== row.id),
                          }))
                        }
                        className="col-span-1 text-slate-400 hover:text-rose-600 bg-transparent border-none cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* 3. Asistente Legal Circular BSL048/2025: Pagos Indirectos vs Compensación + Decrementables Art. 66 */}
          <div className="p-3.5 rounded-xl bg-amber-50/60 border border-amber-200 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-[10px] font-black uppercase tracking-wider text-amber-900 block">
                  3. Compenso Pago y Pagos Indirectos (Art. 64 LA · Art. 112 RLA · Circular BSL048/2025)
                </span>
                <p className="text-[11px] text-amber-950/80 m-0">
                  Si pagaste moldes, pruebas de laboratorio o deudas que correspondían al proveedor (incluso compensadas contra factura), son <strong>Pago Indirecto</strong> y <strong>deben sumarse</strong> al Valor en Aduana en VUCEM (<em>Compenso Pago</em>). Los descuentos genuinos por defecto de calidad no suman.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-[11px] font-bold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(mve.noIndirectPaymentsConfirmed)}
                    onChange={(e) => patchMve({ noIndirectPaymentsConfirmed: e.target.checked })}
                  />
                  <span>Confirmo: Sin pagos indirectos</span>
                </label>
                <button
                  type="button"
                  onClick={() =>
                    patchMve((curr) => ({
                      ...curr,
                      noIndirectPaymentsConfirmed: false,
                      compensations: [
                        ...(curr.compensations || []),
                        {
                          id: `comp-${Date.now()}`,
                          date: ambiente.invoiceDate || '',
                          amount: '',
                          currency: 'USD',
                          exchangeRate: curr.exchangeRate || '',
                          paymentForm: 'CO',
                          subtype: 'indirect_lab_cert',
                          reason: '',
                        },
                      ],
                    }))
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-[11px] font-bold border-none cursor-pointer"
                >
                  <Plus className="w-3 h-3" /> Registrar Pago Indirecto / Compensación
                </button>
              </div>
            </div>

            {(mve.compensations || []).length > 0 && (
              <div className="space-y-2">
                {mve.compensations.map((c) => {
                  const meta = MVE_COMPENSATION_SUBTYPES.find((s) => s.code === c.subtype);
                  return (
                    <div
                      key={c.id}
                      className="p-2.5 rounded-lg bg-white border border-amber-200 space-y-1.5 text-xs"
                    >
                      <div className="grid grid-cols-12 gap-1.5 items-center">
                        <select
                          value={c.subtype || 'indirect_lab_cert'}
                          onChange={(e) =>
                            patchMve((curr) => ({
                              ...curr,
                              compensations: curr.compensations.map((x) =>
                                x.id === c.id ? { ...x, subtype: e.target.value } : x
                              ),
                            }))
                          }
                          className="col-span-5 px-2 py-1 rounded border border-slate-300 text-[11px] font-bold"
                        >
                          {MVE_COMPENSATION_SUBTYPES.map((st) => (
                            <option key={st.code} value={st.code}>
                              {st.label}
                            </option>
                          ))}
                        </select>
                        <input
                          type="date"
                          value={c.date || ''}
                          onChange={(e) =>
                            patchMve((curr) => ({
                              ...curr,
                              compensations: curr.compensations.map((x) =>
                                x.id === c.id ? { ...x, date: e.target.value } : x
                              ),
                            }))
                          }
                          className="col-span-2 px-1.5 py-1 rounded border border-slate-300 font-mono text-[11px]"
                        />
                        <input
                          type="number"
                          step="0.01"
                          placeholder="USD"
                          value={c.amount || ''}
                          onChange={(e) =>
                            patchMve((curr) => ({
                              ...curr,
                              compensations: curr.compensations.map((x) =>
                                x.id === c.id ? { ...x, amount: e.target.value } : x
                              ),
                            }))
                          }
                          className="col-span-2 px-1.5 py-1 rounded border border-slate-300 font-mono font-bold text-[11px] text-right"
                        />
                        <input
                          type="text"
                          placeholder="Motivo / Contrato / Nota de crédito"
                          value={c.reason || ''}
                          onChange={(e) =>
                            patchMve((curr) => ({
                              ...curr,
                              compensations: curr.compensations.map((x) =>
                                x.id === c.id ? { ...x, reason: e.target.value } : x
                              ),
                            }))
                          }
                          className="col-span-2 px-1.5 py-1 rounded border border-slate-300 text-[11px]"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            patchMve((curr) => ({
                              ...curr,
                              compensations: curr.compensations.filter((x) => x.id !== c.id),
                            }))
                          }
                          className="col-span-1 text-slate-400 hover:text-rose-600 bg-transparent border-none cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {meta && (
                        <div
                          className={`text-[10px] font-extrabold px-2 py-0.5 rounded inline-block ${
                            meta.isIndirectPayment
                              ? 'bg-rose-100 text-rose-900'
                              : 'bg-emerald-100 text-emerald-900'
                          }`}
                        >
                          {meta.legalEffect}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Decrementables Art. 66 LA (collapsed inline row) */}
            <div className="pt-2 border-t border-amber-200/80 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10px] font-bold text-slate-700">
                Decrementables Art. 66 LA (gastos no integrables detallados por separado en factura):{' '}
                <strong>{fmtMxn(summary.totalDecrementablesMxn)}</strong>
              </span>
              <button
                type="button"
                onClick={() =>
                  patchMve((curr) => ({
                    ...curr,
                    decrementables: [
                      ...(curr.decrementables || []),
                      {
                        id: `dec-${Date.now()}`,
                        date: ambiente.invoiceDate || '',
                        type: 'FLETE_POST',
                        amount: '',
                        currency: 'USD',
                        exchangeRate: curr.exchangeRate || '',
                        notes: '',
                      },
                    ],
                  }))
                }
                className="text-[10px] font-bold text-slate-700 hover:text-slate-900 bg-white border border-slate-300 px-2 py-0.5 rounded cursor-pointer"
              >
                + Agregar Decrementable
              </button>
            </div>
            {(mve.decrementables || []).length > 0 && (
              <div className="space-y-1.5">
                {mve.decrementables.map((d) => (
                  <div key={d.id} className="grid grid-cols-12 gap-1.5 items-center bg-white p-1.5 rounded-lg border border-slate-200 text-xs">
                    <select
                      value={d.type || 'FLETE_POST'}
                      onChange={(e) =>
                        patchMve((curr) => ({
                          ...curr,
                          decrementables: curr.decrementables.map((x) =>
                            x.id === d.id ? { ...x, type: e.target.value } : x
                          ),
                        }))
                      }
                      className="col-span-5 px-1.5 py-1 rounded border border-slate-300 text-[11px]"
                    >
                      {MVE_DECREMENTABLE_TYPES.map((dt) => (
                        <option key={dt.code} value={dt.code}>
                          {dt.label}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      step="0.01"
                      placeholder="Importe"
                      value={d.amount || ''}
                      onChange={(e) =>
                        patchMve((curr) => ({
                          ...curr,
                          decrementables: curr.decrementables.map((x) =>
                            x.id === d.id ? { ...x, amount: e.target.value } : x
                          ),
                        }))
                      }
                      className="col-span-2 px-1.5 py-1 rounded border border-slate-300 font-mono text-[11px] text-right"
                    />
                    <input
                      type="text"
                      placeholder="Concepto / soporte"
                      value={d.notes || ''}
                      onChange={(e) =>
                        patchMve((curr) => ({
                          ...curr,
                          decrementables: curr.decrementables.map((x) =>
                            x.id === d.id ? { ...x, notes: e.target.value } : x
                          ),
                        }))
                      }
                      className="col-span-4 px-1.5 py-1 rounded border border-slate-300 text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        patchMve((curr) => ({
                          ...curr,
                          decrementables: curr.decrementables.filter((x) => x.id !== d.id),
                        }))
                      }
                      className="col-span-1 text-slate-400 hover:text-rose-600 bg-transparent border-none cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 4. Checklist Art. 81 RLA (10 fracciones) + Convertidor PDF VUCEM (8-bit Grises ≤ 3.0 MB) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-800">
                  4. Auditoría de los 10 Anexos Obligatorios del Art. 81 RLA (Conservar 5 años · Art. 30 CFF)
                </span>
                <span className="text-[10px] font-mono font-black text-indigo-800">
                  {readiness.mandatoryOkCount}/{readiness.mandatoryTotal} obligatorios OK
                </span>
              </div>
              <div className="divide-y divide-slate-200/70 bg-white border border-slate-200 rounded-lg overflow-hidden text-[11px]">
                {readiness.checklist.map((item) => (
                  <div key={item.fraction} className="px-2.5 py-1.5 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-mono font-black text-indigo-800 mr-1.5">
                        {item.fraction}
                      </span>
                      <span className="font-bold text-slate-800">{item.label}</span>
                      <div className="text-[10px] text-slate-500">{item.detail}</div>
                    </div>
                    <span
                      className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-black ${
                        item.ok
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      {item.ok ? '✓ OK' : 'Pendiente'}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Right 5 cols: e-Documents VUCEM + Convertidor PDF VUCEM */}
            <div className="lg:col-span-5 space-y-3">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-800">
                    Folios e-Document VUCEM vinculados
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      patchMve((curr) => ({
                        ...curr,
                        eDocuments: [
                          ...(curr.eDocuments || []),
                          { id: `ed-${Date.now()}`, folio: '', docType: 'SWIFT / Contrato / BL', description: '' },
                        ],
                      }))
                    }
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-900 text-white text-[10px] font-bold border-none cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> + e-Document
                  </button>
                </div>
                {(mve.eDocuments || []).length === 0 ? (
                  <p className="text-[11px] text-slate-500 m-0">
                    Registra aquí los acuses e-Document generados en VUCEM (ej. `01702600XXXXX`) para enlazarlos a tu Formato E2 y conservarlos 5 años.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {mve.eDocuments.map((ed) => (
                      <div key={ed.id} className="grid grid-cols-12 gap-1.5 items-center text-xs">
                        <input
                          type="text"
                          placeholder="01702600XXXXX"
                          value={ed.folio || ''}
                          onChange={(e) =>
                            patchMve((curr) => ({
                              ...curr,
                              eDocuments: curr.eDocuments.map((x) =>
                                x.id === ed.id ? { ...x, folio: e.target.value.toUpperCase() } : x
                              ),
                            }))
                          }
                          className="col-span-5 px-2 py-1 rounded border border-slate-300 bg-white font-mono font-bold text-[11px]"
                        />
                        <input
                          type="text"
                          placeholder="Tipo (SWIFT, BL, Contrato...)"
                          value={ed.docType || ''}
                          onChange={(e) =>
                            patchMve((curr) => ({
                              ...curr,
                              eDocuments: curr.eDocuments.map((x) =>
                                x.id === ed.id ? { ...x, docType: e.target.value } : x
                              ),
                            }))
                          }
                          className="col-span-6 px-2 py-1 rounded border border-slate-300 bg-white text-[11px]"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            patchMve((curr) => ({
                              ...curr,
                              eDocuments: curr.eDocuments.filter((x) => x.id !== ed.id),
                            }))
                          }
                          className="col-span-1 text-slate-400 hover:text-rose-600 bg-transparent border-none cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* VUCEM PDF Spec Verifier & 8-bit Grayscale Converter */}
              <div className="p-3.5 rounded-xl bg-sky-50/70 border border-sky-200 space-y-2">
                <div className="flex items-center gap-1.5">
                  <FileCheck className="w-4 h-4 text-sky-700" />
                  <span className="text-[10px] font-black uppercase tracking-wider text-sky-900">
                    Validador y Convertidor PDF para VUCEM (8-bit Grises · ≤ 3.0 MB)
                  </span>
                </div>
                <p className="text-[11px] text-sky-950/80 m-0">
                  VUCEM rechaza archivos arriba de 3 MB o a color pesado. Selecciona capturas/escaneos (JPG/PNG) para unirlos en un solo <strong>PDF escala de grises 8-bit ≤ 3 MB</strong>, o selecciona PDFs para validar su peso al instante.
                </p>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-xs font-extrabold cursor-pointer">
                  <FileText className="w-3.5 h-3.5" />
                  <span>{convertingVucem ? 'Procesando...' : 'Convertir / Validar para VUCEM'}</span>
                  <input
                    type="file"
                    multiple
                    accept=".pdf,image/png,image/jpeg,image/webp"
                    className="hidden"
                    disabled={convertingVucem}
                    onChange={(e) => {
                      if (e.target.files?.length) {
                        handleVucemFileInspectOrConvert(e.target.files);
                      }
                      e.target.value = '';
                    }}
                  />
                </label>
                {vucemAuditResult && (
                  <div
                    className={`p-2 rounded-lg border text-[11px] font-bold flex items-start gap-1.5 ${
                      vucemAuditResult.ok
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                        : 'bg-rose-50 border-rose-300 text-rose-900'
                    }`}
                  >
                    {vucemAuditResult.ok ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                    )}
                    <span>{vucemAuditResult.message}</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 5. MVE FASE 2: XML Oficial VUCEM (SOAP / e.firma) y Archivo Digital 5 Años (Art. 59 III LA · Art. 30 CFF) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-2 border-t border-slate-200">
            {/* Left 7 cols: Official VUCEM SOAP XML + Cadena Original + e.firma prep */}
            <div className="lg:col-span-7 p-4 rounded-xl bg-slate-900 text-slate-100 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Code2 className="w-4 h-4 text-[#a3e635]" />
                  <span className="text-[11px] font-black uppercase tracking-wider text-white">
                    5. Fase 2 · XML Oficial VUCEM (SOAP E2 · e.firma)
                  </span>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                    xmlValidation.isValidForXml
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      : 'bg-amber-500/20 text-amber-200 border border-amber-500/40'
                  }`}
                >
                  {xmlValidation.isValidForXml
                    ? '✓ Esquema VUCEM válido'
                    : `${xmlValidation.errors.length} campo(s) pendiente(s)`}
                </span>
              </div>

              <p className="text-[11px] text-slate-300 m-0 leading-relaxed">
                Genera el sobre <strong>SOAP 1.1 (IngresoManifestacionService)</strong> con la{' '}
                <strong className="text-white">Cadena Original</strong> pre-calculada en formato oficial{' '}
                <code>||...||</code> y catálogos VUCEM (<code>VALADU</code>, <code>FORPAG</code>,{' '}
                <code>INCRE</code>, <code>TIPINC</code>). Por seguridad fiscal, tus llaves privadas{' '}
                <strong>e.firma (.key) nunca se suben al servidor</strong>.
              </p>

              {/* Blocking Validation Errors / Warnings */}
              {xmlValidation.errors.length > 0 && (
                <div className="p-2.5 rounded-lg bg-rose-950/60 border border-rose-500/40 text-[11px] text-rose-200 space-y-1">
                  <div className="font-black text-rose-300 flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>Requisitos faltantes antes de firmar en VUCEM:</span>
                  </div>
                  <ul className="m-0 pl-4 space-y-0.5">
                    {xmlValidation.errors.map((err, idx) => (
                      <li key={idx}>{err}</li>
                    ))}
                  </ul>
                </div>
              )}

              {xmlValidation.warnings.length > 0 && (
                <div className="p-2 rounded-lg bg-amber-950/50 border border-amber-500/30 text-[10px] text-amber-200 space-y-0.5">
                  {xmlValidation.warnings.map((w, idx) => (
                    <div key={idx}>• {w}</div>
                  ))}
                </div>
              )}

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadVucemXml}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#6a9a04] hover:bg-[#5c8603] text-white text-xs font-extrabold border-none cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Descargar XML VUCEM (SOAP E2)
                </button>
                <button
                  type="button"
                  onClick={handleCopyCadenaOriginal}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-600 text-xs font-bold cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5 text-[#a3e635]" />
                  {copiedCadena ? '✓ Cadena Original copiada' : 'Copiar Cadena Original (e.firma)'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowXmlPreview((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-600 text-xs font-bold cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  {showXmlPreview ? 'Ocultar XML' : 'Vista Previa XML'}
                </button>
              </div>

              {/* Cadena Original Preview */}
              <div className="p-2 rounded-lg bg-slate-950 border border-slate-800 font-mono text-[10px] text-emerald-300 break-all max-h-20 overflow-y-auto">
                {soapPayload.cadenaOriginal}
              </div>

              {/* Expandable Full SOAP XML Preview */}
              {showXmlPreview && (
                <pre className="p-3 rounded-lg bg-slate-950 border border-slate-700 font-mono text-[10px] text-sky-200 overflow-x-auto max-h-64 m-0 whitespace-pre">
                  {soapPayload.xml}
                </pre>
              )}
            </div>

            {/* Right 5 cols: 5-Year Digital Archive Compliance (Art. 59 III LA · Art. 30 CFF) */}
            <div className="lg:col-span-5 p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Archive className="w-4 h-4 text-emerald-700" />
                  <span className="text-[11px] font-black uppercase tracking-wider text-emerald-950">
                    Archivo Digital 5 Años (Art. 59 LA · Art. 30 CFF)
                  </span>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-white border border-emerald-300 text-[10px] font-mono font-black text-emerald-800">
                  {archiveCompliance.completedPillars}/{archiveCompliance.totalPillars} pilares
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <label className="block text-[10px] font-bold text-emerald-900 mb-0.5">
                    Fecha Transmisión VUCEM
                  </label>
                  <input
                    type="date"
                    value={mve.transmittedAt || ''}
                    onChange={(e) => patchMve({ transmittedAt: e.target.value })}
                    className="w-full px-2 py-1.5 rounded-lg border border-emerald-300 bg-white font-mono text-[11px] text-slate-800"
                  />
                </div>
                <div className="p-2 rounded-lg bg-white border border-emerald-200 flex flex-col justify-center">
                  <span className="text-[9px] font-bold uppercase text-slate-500">
                    Resguardo Obligatorio Hasta
                  </span>
                  <span className="font-mono font-black text-xs text-emerald-900">
                    {archiveCompliance.retentionUntilDate || 'Captura fecha'}
                  </span>
                  {archiveCompliance.daysRemaining != null && archiveCompliance.daysRemaining > 0 && (
                    <span className="text-[10px] text-emerald-700 font-semibold">
                      {archiveCompliance.daysRemaining.toLocaleString('es-MX')} días restantes
                    </span>
                  )}
                </div>
              </div>

              <div className="divide-y divide-emerald-200/70 bg-white border border-emerald-200 rounded-lg overflow-hidden text-[11px]">
                {archiveCompliance.pillars.map((p) => (
                  <div key={p.id} className="px-2.5 py-1.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-slate-800">{p.label}</div>
                      <div className="text-[10px] text-slate-500 truncate">{p.detail}</div>
                    </div>
                    <span
                      className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-black ${
                        p.ok
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      {p.ok ? '✓ OK' : 'Falta'}
                    </span>
                  </div>
                ))}
              </div>

              <button
                type="button"
                onClick={handleDownloadArchiveManifest}
                disabled={exportingArchive}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold border-none cursor-pointer disabled:opacity-60"
              >
                <Archive className="w-3.5 h-3.5" />
                {exportingArchive
                  ? 'Sellando huella SHA-256...'
                  : 'Descargar Manifiesto Archivo 5 Años (.json + SHA-256)'}
              </button>
            </div>
          </div>

          {/* 6. MVE FASE 3: Web Service Directo VUCEM (Pruebas Offline + Solo Lectura + Transmisión Real) */}
          <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-slate-100 border border-indigo-500/30 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#6a9a04]/25 border border-[#8cc63f]/40 text-[#bef264] text-[10px] font-black uppercase">
                    <Lock className="w-3 h-3" /> Fase 3 · Web Service VUCEM
                  </span>
                  <span className="text-[10px] font-bold text-slate-300">
                    Cero almacenamiento de llaves: tu .key y contraseñas solo viven en memoria y se borran al instante.
                  </span>
                </div>
                <h4 className="text-sm sm:text-base font-black text-white m-0 mt-1">
                  6. Firma Electrónica (e.firma), Pruebas Sin Riesgo y Transmisión Directa a VUCEM
                </h4>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowWsHelp((v) => !v)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-indigo-200 border border-white/15 text-[11px] font-bold cursor-pointer"
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                  ¿Cómo saco mi Clave Web Service?
                </button>
                {(wsCerFile || wsKeyFile || wsKeyPassphrase || wsVucemPassword) && (
                  <button
                    type="button"
                    onClick={handleClearWsCredentials}
                    className="px-2.5 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-400/30 text-[11px] font-bold cursor-pointer"
                  >
                    Limpiar memoria
                  </button>
                )}
              </div>
            </div>

            {showWsHelp && (
              <div className="p-3.5 rounded-xl bg-indigo-950/90 border border-indigo-400/30 text-[11.5px] text-indigo-100 space-y-1.5">
                <div className="font-black text-white">
                  Cómo obtener o validar tu Clave Web Service en VUCEM (toma 2 minutos):
                </div>
                <ol className="m-0 pl-4 space-y-1 text-indigo-100/90">
                  <li>
                    Entra a <strong>https://www.ventanillaunica.gob.mx</strong> e inicia sesión con la <strong>e.firma de persona moral</strong> (<code>{summary.importerRfc || 'RFC'}</code>).
                  </li>
                  <li>
                    En el menú entra a <strong>Usuarios → Registro / Consulta de Clave Web Service</strong> (o <em>Solicitar Clave Web Service</em>).
                  </li>
                  <li>
                    Genera o consulta tu <strong>Clave Web Service</strong> (cadena alfanumérica larga de 64 caracteres que VUCEM envía a tu correo registrado).
                  </li>
                  <li>
                    Pégala abajo y haz clic en <strong>Paso B · Probar Conexión VUCEM (Solo Lectura)</strong> para confirmar que el SAT te autentica sin crear ningún folio.
                  </li>
                </ol>
              </div>
            )}

            {/* In-Memory Credentials Inputs */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="p-2.5 rounded-xl bg-white/5 border border-white/10 space-y-1">
                <label className="block text-[10px] font-extrabold uppercase text-indigo-200">
                  Certificado e.firma (.cer)
                </label>
                <input
                  type="file"
                  accept=".cer,.crt,.pem"
                  onChange={(e) => setWsCerFile(e.target.files?.[0] || null)}
                  className="w-full text-[11px] text-slate-200 file:mr-2 file:py-1 file:px-2 file:rounded-lg file:border-0 file:bg-indigo-600 file:text-white file:text-[10px] file:font-bold cursor-pointer"
                />
                {wsCerFile && (
                  <div className="text-[10px] text-emerald-300 font-mono truncate">✓ {wsCerFile.name}</div>
                )}
              </div>

              <div className="p-2.5 rounded-xl bg-white/5 border border-white/10 space-y-1">
                <label className="block text-[10px] font-extrabold uppercase text-indigo-200">
                  Llave Privada e.firma (.key)
                </label>
                <input
                  type="file"
                  accept=".key,.pem"
                  onChange={(e) => setWsKeyFile(e.target.files?.[0] || null)}
                  className="w-full text-[11px] text-slate-200 file:mr-2 file:py-1 file:px-2 file:rounded-lg file:border-0 file:bg-indigo-600 file:text-white file:text-[10px] file:font-bold cursor-pointer"
                />
                {wsKeyFile && (
                  <div className="text-[10px] text-emerald-300 font-mono truncate">✓ {wsKeyFile.name}</div>
                )}
              </div>

              <div className="p-2.5 rounded-xl bg-white/5 border border-white/10 space-y-1">
                <label className="block text-[10px] font-extrabold uppercase text-indigo-200">
                  Contraseña de la e.firma
                </label>
                <input
                  type={showWsPass ? 'text' : 'password'}
                  autoComplete="off"
                  placeholder="Contraseña de tu .key"
                  value={wsKeyPassphrase}
                  onChange={(e) => setWsKeyPassphrase(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950/80 border border-slate-600 text-white text-xs font-mono"
                />
              </div>

              <div className="p-2.5 rounded-xl bg-white/5 border border-white/10 space-y-1">
                <div className="flex items-center justify-between">
                  <label className="block text-[10px] font-extrabold uppercase text-amber-200">
                    Clave Web Service VUCEM
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowWsPass((v) => !v)}
                    className="text-slate-300 hover:text-white bg-transparent border-none cursor-pointer p-0"
                    title={showWsPass ? 'Ocultar contraseñas' : 'Mostrar contraseñas'}
                  >
                    {showWsPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <input
                  type={showWsPass ? 'text' : 'password'}
                  autoComplete="off"
                  placeholder="Clave WS 64 car. de VUCEM"
                  value={wsVucemPassword}
                  onChange={(e) => setWsVucemPassword(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950/80 border border-amber-400/50 text-white text-xs font-mono"
                />
              </div>
            </div>

            {/* 3 Staged Safe Actions */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
              {/* Step A: Offline Dry Run */}
              <div className="p-3 rounded-xl bg-white/5 border border-white/10 flex flex-col justify-between gap-2">
                <div>
                  <div className="text-[10px] font-black uppercase text-emerald-300">
                    Paso A · Prueba Offline (0% contacto SAT)
                  </div>
                  <p className="text-[11px] text-slate-300 m-0 mt-0.5">
                    Valida vigencia y RFC de tu <code>.cer</code>, comprueba que tu <code>.key</code> coincide, firma la Cadena Original con RSA-SHA256 y genera el XML firmado. <strong>Seguro en operaciones pasadas.</strong>
                  </p>
                </div>
                <button
                  type="button"
                  disabled={Boolean(wsBusyMode)}
                  onClick={() => handleRunVucemWsAction('dry_run_sign')}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold border-none cursor-pointer disabled:opacity-50"
                >
                  {wsBusyMode === 'dry_run_sign' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <KeyRound className="w-4 h-4" />
                  )}
                  <span>Probar Firma e.firma (Offline)</span>
                </button>
              </div>

              {/* Step B: Read-Only VUCEM Connection */}
              <div className="p-3 rounded-xl bg-white/5 border border-white/10 flex flex-col justify-between gap-2">
                <div>
                  <div className="text-[10px] font-black uppercase text-sky-300">
                    Paso B · Conexión VUCEM (Solo Lectura)
                  </div>
                  <p className="text-[11px] text-slate-300 m-0 mt-0.5">
                    Consulta <code>ConsultaManifestacionService</code> en el SAT para comprobar que tu RFC (<code>{summary.importerRfc || 'RFC'}</code>) y Clave Web Service autentican bien. <strong>No crea ningún folio.</strong>
                  </p>
                </div>
                <button
                  type="button"
                  disabled={Boolean(wsBusyMode)}
                  onClick={() => handleRunVucemWsAction('test_connection')}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-extrabold border-none cursor-pointer disabled:opacity-50"
                >
                  {wsBusyMode === 'test_connection' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Wifi className="w-4 h-4" />
                  )}
                  <span>Probar Clave WS en VUCEM</span>
                </button>
              </div>

              {/* Step C: Live Transmission */}
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-400/30 flex flex-col justify-between gap-2">
                <div className="space-y-1.5">
                  <div className="text-[10px] font-black uppercase text-amber-300">
                    Paso C · Transmisión Real Producción
                  </div>
                  <label className="flex items-start gap-1.5 text-[10.5px] text-amber-100 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={confirmLiveTx}
                      onChange={(e) => setConfirmLiveTx(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span>
                      Confirmo que ya cotejé Valor en Aduana, COVE y Pagos y deseo generar Folio <strong>MNVA</strong> real en VUCEM.
                    </span>
                  </label>
                </div>
                <button
                  type="button"
                  disabled={Boolean(wsBusyMode) || !confirmLiveTx || !xmlValidation.isValidForXml}
                  onClick={() => handleRunVucemWsAction('transmit')}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#6a9a04] hover:bg-[#5a8503] text-white text-xs font-black border-none cursor-pointer disabled:opacity-40"
                >
                  {wsBusyMode === 'transmit' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                  <span>Transmitir MVE a VUCEM</span>
                </button>
              </div>
            </div>

            {/* Result Diagnostics Card */}
            {wsResult && (
              <div
                className={`p-3.5 rounded-xl border text-xs space-y-2 ${
                  wsResult.ok
                    ? 'bg-emerald-950/80 border-emerald-500/50 text-emerald-100'
                    : 'bg-rose-950/80 border-rose-500/50 text-rose-100'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-black flex items-center gap-1.5">
                    {wsResult.ok ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                    )}
                    <span>
                      {wsResult.error ||
                        wsResult.summary ||
                        (wsResult.ok ? 'Operación VUCEM exitosa' : 'VUCEM reportó una observación')}
                    </span>
                  </div>
                  {wsResult.mnvaFolio && (
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-500 text-slate-950 font-mono font-black text-xs">
                      Folio: {wsResult.mnvaFolio}
                    </span>
                  )}
                </div>

                {wsResult.certSummary && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] bg-black/25 p-2.5 rounded-lg font-mono">
                    <div>
                      <span className="text-slate-400 block text-[9.5px] font-sans uppercase">Titular e.firma</span>
                      <span className="text-white font-bold">{wsResult.certSummary.holderName || '—'}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[9.5px] font-sans uppercase">RFC Certificado</span>
                      <span className="text-emerald-300 font-bold">
                        {wsResult.certSummary.certRfc || 'Verificado'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[9.5px] font-sans uppercase">Vigencia .cer</span>
                      <span className="text-white">
                        Hasta {wsResult.certSummary.validTo} ({wsResult.certSummary.daysUntilExpiry} días)
                      </span>
                    </div>
                  </div>
                )}

                {Array.isArray(wsResult.messages) && wsResult.messages.length > 0 && (
                  <div className="text-[11px] bg-black/25 p-2 rounded-lg space-y-0.5">
                    <div className="text-[10px] font-bold uppercase text-slate-400">
                      Mensajes del servidor VUCEM (HTTP {wsResult.httpStatus || '—'} · {wsResult.latencyMs || 0} ms):
                    </div>
                    {wsResult.messages.map((m, idx) => (
                      <div key={idx}>• {m}</div>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  {wsResult.signedSoapXml && (
                    <button
                      type="button"
                      onClick={() =>
                        downloadXmlString(
                          wsResult.signedSoapXml,
                          `MVE_FIRMADO_E2_${ambiente.operationNumber || po?.po_number || 'TEST'}.xml`
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[11px] font-bold border border-white/20 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Descargar XML Firmado (Clave WS oculta)
                    </button>
                  )}
                  {wsResult.acuseXml && (
                    <button
                      type="button"
                      onClick={() =>
                        downloadXmlString(
                          wsResult.acuseXml,
                          `ACUSE_VUCEM_${wsResult.mnvaFolio || ambiente.operationNumber || 'MVE'}.xml`
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black border-none cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Descargar Acuse Oficial VUCEM (.xml)
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
