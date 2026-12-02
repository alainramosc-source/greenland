'use client';

import { createClient } from '@/utils/supabase/client';
import { useEffect, useState, useRef, useMemo } from 'react';
import {
  FolderOpen,
  Loader2,
  CheckCircle,
  CheckCircle2,
  PenLine,
  Upload,
  FileText,
  ShieldCheck,
  X,
  Printer,
  Stamp,
  Factory,
} from 'lucide-react';
import { formatDateOnly } from '@/utils/formatters';
import {
  extractSupplierContract,
  embedSupplierContractInNotes,
  generateMasterSupplyContract2027Text,
} from '@/lib/comercio-exterior/operation-ambiente.mjs';

export default function SupplierContractsPage() {
  const supabase = createClient();
  const [contracts, setContracts] = useState([]);
  const [supplierRecord, setSupplierRecord] = useState(null);
  const [contractData, setContractData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState(null);

  // Handwritten Signature Canvas state
  const canvasRef = useRef(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [hasHandwrittenSig, setHasHandwrittenSig] = useState(false);

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  useEffect(() => {
    async function load() {
      setLoading(true);
      const {
        data: { user },
      } = await supabase.auth.getUser();

      const testMfgId =
        typeof window !== 'undefined'
          ? sessionStorage.getItem('test_view_manufacturer_id')
          : null;

      let mfg = null;
      if (testMfgId) {
        const { data } = await supabase
          .from('suppliers')
          .select('*')
          .eq('id', testMfgId)
          .maybeSingle();
        mfg = data;
      } else if (user) {
        const { data } = await supabase
          .from('suppliers')
          .select('*')
          .eq('user_id', user.id)
          .maybeSingle();
        mfg = data;
      }

      if (mfg && mfg.type === 'manufacturer') {
        setSupplierRecord(mfg);
        const extracted = extractSupplierContract(mfg);
        setContractData(extracted);
        if (extracted.signatureDataUrl) {
          setHasHandwrittenSig(true);
        }
      } else {
        const { data } = await supabase
          .from('service_contracts')
          .select('*')
          .order('created_at', { ascending: false });
        if (data) setContracts(data);
      }

      setLoading(false);
    }
    load();
  }, []);

  // Canvas drawing handlers for Handwritten Signature
  const getCoords = (e) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return {
      x: ((clientX - rect.left) * canvas.width) / rect.width,
      y: ((clientY - rect.top) * canvas.height) / rect.height,
    };
  };

  const startDraw = (e) => {
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const { x, y } = getCoords(e);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    setIsDrawing(true);
    setHasHandwrittenSig(true);
  };

  const draw = (e) => {
    if (!isDrawing) return;
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const { x, y } = getCoords(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const endDraw = () => {
    if (!isDrawing) return;
    setIsDrawing(false);
    const canvas = canvasRef.current;
    if (canvas) {
      const dataUrl = canvas.toDataURL('image/png');
      setContractData((prev) => ({ ...prev, signatureDataUrl: dataUrl }));
    }
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    setHasHandwrittenSig(false);
    setContractData((prev) => ({ ...prev, signatureDataUrl: '' }));
  };

  // Upload Digitized Red Company Chop / Official Star Seal (PNG / JPG)
  const handleRedChopUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        // Resize to max 260x260 so it stores cleanly in JSON and renders crisply
        const maxDim = 260;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0, c.width, c.height);
        const compressedUrl = c.toDataURL('image/png', 0.85);
        setContractData((prev) => ({ ...prev, redChopDataUrl: compressedUrl }));
        showToast('Official Company Red Chop (公章) loaded!');
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  // Optional: Upload Physically Stamped & Signed Contract PDF
  const handleSignedPdfUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file || !supplierRecord) return;
    setSaving(true);
    try {
      const ext = file.name.split('.').pop();
      const path = `contracts_2027/${supplierRecord.id}_CM2027_${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage
        .from('reception-docs')
        .upload(path, file, { contentType: file.type });
      if (upErr) throw upErr;

      setContractData((prev) => ({
        ...prev,
        signedPdfPath: path,
        signedPdfName: file.name,
      }));
      showToast(`Signed & Stamped PDF uploaded: ${file.name}`);
    } catch (err) {
      showToast('Upload error: ' + (err?.message || 'Error'));
    } finally {
      setSaving(false);
      e.target.value = '';
    }
  };

  const contractText = useMemo(() => {
    if (!supplierRecord || !contractData) return '';
    return generateMasterSupplyContract2027Text({
      supplier: supplierRecord,
      importerProfile: {
        name: 'GREENLAND PRODUCTS S.A. DE C.V.',
        rfc: 'GPR230911971',
        address:
          'BLVD. VITO ALESSIO ROBLES No. Ext. 3550 No. Int. 9, COL. NAZARIO S ORTIZ GARZA, SALTILLO, C.P. 25100, COAHUILA, MÉXICO',
      },
      contractData,
    });
  }, [supplierRecord, contractData]);

  const handleSignAndExecuteContract = async () => {
    if (!supplierRecord || !contractData) return;
    if (
      !contractData.signatureDataUrl &&
      !contractData.redChopDataUrl &&
      !contractData.signedPdfPath
    ) {
      showToast(
        'Please draw your Handwritten Signature or upload your Official Company Red Chop (公章) / Signed PDF.'
      );
      return;
    }

    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      // Compute SHA-256 hash using Web Crypto API
      let hashHex = `SHA256-${Date.now().toString(16).toUpperCase()}`;
      if (typeof window !== 'undefined' && window.crypto?.subtle) {
        const encoder = new TextEncoder();
        const data = encoder.encode(
          `${contractText}|${contractData.signerName}|${nowIso}|${Boolean(contractData.redChopDataUrl)}`
        );
        const hashBuf = await window.crypto.subtle.digest('SHA-256', data);
        hashHex = Array.from(new Uint8Array(hashBuf))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('')
          .toUpperCase();
      }

      const signedPayload = {
        ...contractData,
        status: 'signed',
        signedAt: nowIso,
        documentHash: hashHex,
      };

      const updatedNotes = embedSupplierContractInNotes(
        supplierRecord.notes || '',
        signedPayload
      );
      const { error } = await supabase
        .from('suppliers')
        .update({
          notes: updatedNotes,
          default_incoterm: signedPayload.incoterm || 'FOB',
          payment_terms: signedPayload.paymentTerms || null,
        })
        .eq('id', supplierRecord.id);
      if (error) throw error;

      setContractData(signedPayload);
      setSupplierRecord((prev) => ({ ...prev, notes: updatedNotes }));
      showToast(
        '2027 Master Supply Agreement executed with Signature & Company Chop!'
      );
    } catch (err) {
      showToast('Error saving signed contract: ' + (err?.message || 'Error'));
    } finally {
      setSaving(false);
    }
  };

  const handlePrintContract = () => {
    const win = window.open('', '_blank', 'width=900,height=800');
    if (!win) return;
    const escapedText = contractText
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    win.document.write(`
      <html>
        <head>
          <title>${contractData?.contractNumber || 'CM-2027'} - Master Supply Agreement</title>
          <style>
            body { font-family: Arial, sans-serif; padding: 36px; color: #0f172a; line-height: 1.5; }
            pre { white-space: pre-wrap; font-family: 'Courier New', monospace; font-size: 12px; background: #f8fafc; padding: 20px; border: 1px solid #cbd5e1; border-radius: 8px; }
            .sig-grid { display: flex; justify-content: space-between; margin-top: 32px; gap: 24px; }
            .sig-box { flex: 1; border: 1px solid #cbd5e1; border-radius: 10px; padding: 16px; position: relative; min-height: 170px; }
            .chop-img { max-height: 135px; max-width: 135px; mix-blend-mode: multiply; }
            .hand-img { max-height: 85px; max-width: 220px; }
          </style>
        </head>
        <body>
          <pre>${escapedText}</pre>
          <div class="sig-grid">
            <div class="sig-box">
              <strong>BUYER / IMPORTADOR:</strong><br/>
              GREENLAND PRODUCTS S.A. DE C.V.<br/>
              RFC: GPR230911971<br/><br/>
              <em>Digitally Approved · Foreign Trade Compliance</em>
            </div>
            <div class="sig-box">
              <strong>SELLER / MANUFACTURER:</strong><br/>
              ${supplierRecord?.company_name || ''}<br/>
              Tax ID: ${supplierRecord?.tax_id || ''}<br/>
              Signer: ${contractData?.signerName || ''} (${contractData?.signerTitle || ''})<br/>
              <div style="display:flex; align-items:center; gap:16px; margin-top:8px;">
                ${contractData?.signatureDataUrl ? `<img class="hand-img" src="${contractData.signatureDataUrl}" alt="Handwritten Signature" />` : ''}
                ${contractData?.redChopDataUrl ? `<img class="chop-img" src="${contractData.redChopDataUrl}" alt="Company Red Chop" />` : ''}
              </div>
              <small>SHA-256: ${contractData?.documentHash || 'PENDING'}</small>
            </div>
          </div>
          <script>window.onload = () => window.print();</script>
        </body>
      </html>
    `);
    win.document.close();
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] text-slate-500 gap-4">
        <Loader2 className="w-10 h-10 animate-spin text-[#6a9a04]" />
        <p className="font-medium">Loading Contracts...</p>
      </div>
    );
  }

  // INTERNATIONAL MANUFACTURER 2027 MASTER SUPPLY CONTRACT VIEW (BILINGUAL EN/ES + HANDWRITTEN SIGNATURE + CHINESE RED CHOP 公章)
  if (supplierRecord && supplierRecord.type === 'manufacturer' && contractData) {
    const isSigned = contractData.status === 'signed';

    return (
      <div className="max-w-[1300px] mx-auto space-y-5 pb-12">
        {toast && (
          <div className="fixed top-20 right-6 z-50 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold shadow-xl flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#8cc63f]" />
            <span>{toast}</span>
          </div>
        )}

        {/* Header */}
        <header className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-[#6a9a04]/10 border border-[#6a9a04]/20 flex items-center justify-center text-[#6a9a04]">
              <FileText className="w-6 h-6" />
            </div>
            <div>
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#6a9a04]">
                Art. 59 III Ley Aduanera & Art. 81 frac. VII RLA · Mandatory MVE Annex
              </span>
              <h1 className="text-xl font-black text-slate-900 m-0">
                2027 Master International Supply Agreement · Contrato Marco Anual 2027
              </h1>
              <p className="text-xs text-slate-500 m-0 mt-0.5">
                Effective Term / Vigencia: <strong>January 1, 2027 – December 31, 2027</strong> · Manufacturer: <strong>{supplierRecord.company_name}</strong>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isSigned ? (
              <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-100 text-emerald-900 text-xs font-black border border-emerald-300">
                <ShieldCheck className="w-4 h-4 text-emerald-700" />
                Executed & Sealed for 2027 (Firmado y Sellado)
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-100 text-amber-900 text-xs font-black border border-amber-300">
                Pending 2027 Signature & Company Red Chop (公章)
              </span>
            )}
            <button
              type="button"
              onClick={handlePrintContract}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold border-none cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" /> Print / Export PDF
            </button>
          </div>
        </header>

        {/* Contract Parameters & Clauses Preview */}
        <section className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-sm space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase">
                Contract Number / Folio
              </label>
              <input
                type="text"
                value={contractData.contractNumber}
                onChange={(e) =>
                  setContractData((p) => ({ ...p, contractNumber: e.target.value }))
                }
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono font-bold text-xs"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase">
                Agreed INCOTERM (Art. 65 LA)
              </label>
              <select
                value={contractData.incoterm || 'FOB'}
                onChange={(e) =>
                  setContractData((p) => ({ ...p, incoterm: e.target.value }))
                }
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono font-bold text-xs"
              >
                <option value="FOB">FOB</option>
                <option value="EXW">EXW</option>
                <option value="CIF">CIF</option>
                <option value="CFR">CFR</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase">
                Authorized Signer Name *
              </label>
              <input
                type="text"
                placeholder="e.g. Patrick Huang / Jacqueline Wang"
                value={contractData.signerName || ''}
                onChange={(e) =>
                  setContractData((p) => ({ ...p, signerName: e.target.value }))
                }
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-bold text-xs"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase">
                Signer Title / Cargo
              </label>
              <input
                type="text"
                value={contractData.signerTitle || ''}
                onChange={(e) =>
                  setContractData((p) => ({ ...p, signerTitle: e.target.value }))
                }
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
              />
            </div>
          </div>

          <pre className="p-4 rounded-xl bg-slate-900 text-slate-100 text-xs font-mono whitespace-pre-wrap leading-relaxed max-h-[340px] overflow-y-auto m-0 border border-slate-800">
            {contractText}
          </pre>
        </section>

        {/* DUAL EXECUTION AREA: 1) HANDWRITTEN SIGNATURE PAD + 2) CHINESE COMPANY RED CHOP (公章) UPLOAD */}
        <section className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-sm space-y-4">
          <div>
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-rose-700">
              Dual Authentication for International Trade · Firma Autógrafa + Sello Rojo Oficial (Company Chop 公章)
            </span>
            <h2 className="text-base font-black text-slate-900 m-0">
              Sign & Stamp 2027 Master Supply Agreement (Opciones de Firma a Mano y Sello Oficial de Empresa)
            </h2>
            <p className="text-xs text-slate-500 m-0 mt-0.5">
              You may sign using your <strong>Handwritten Signature</strong> on the pad below, upload your digitized <strong>Official Company Red Chop / Star Seal (公章 / 合同专用章 in PNG/JPG)</strong>, or upload the physically stamped & scanned PDF.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Option 1: Handwritten Signature Pad */}
            <div className="p-4 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/60 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                  <PenLine className="w-4 h-4 text-[#6a9a04]" />
                  1. Handwritten Signature (Firma Autógrafa a Mano)
                </span>
                <button
                  type="button"
                  onClick={clearCanvas}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-bold text-slate-600 hover:text-rose-600 cursor-pointer"
                >
                  <X className="w-3 h-3" /> Clear Pad
                </button>
              </div>

              <div
                className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs"
                style={{ touchAction: 'none' }}
              >
                <canvas
                  ref={canvasRef}
                  width={520}
                  height={160}
                  className="w-full cursor-crosshair block"
                  style={{ height: '160px' }}
                  onMouseDown={startDraw}
                  onMouseMove={draw}
                  onMouseUp={endDraw}
                  onMouseLeave={endDraw}
                  onTouchStart={startDraw}
                  onTouchMove={draw}
                  onTouchEnd={endDraw}
                />
              </div>

              {contractData.signatureDataUrl && (
                <div className="flex items-center justify-between text-[11px] text-emerald-700 font-bold">
                  <span>✓ Handwritten signature captured</span>
                </div>
              )}
            </div>

            {/* Option 2: Chinese Company Red Chop (公章) Image Upload + Stamped Preview */}
            <div className="p-4 rounded-2xl border-2 border-dashed border-rose-300 bg-rose-50/30 space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <span className="text-xs font-black text-rose-950 flex items-center gap-1.5">
                    <Stamp className="w-4 h-4 text-rose-600" />
                    2. Official Company Red Chop / Star Seal (公章 / 合同专用章)
                  </span>
                  <span className="text-[11px] text-rose-800 block">
                    Upload your digitized red company stamp (PNG/JPG with star seal)
                  </span>
                </div>

                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer shadow-sm">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload Red Chop (PNG/JPG)</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/jpg,image/webp"
                    onChange={handleRedChopUpload}
                    className="hidden"
                  />
                </label>
              </div>

              {/* Combined Signature + Red Star Chop Visual Preview Box */}
              <div className="bg-white border border-rose-200 rounded-xl p-4 min-h-[160px] flex items-center justify-around gap-4 relative">
                {contractData.signatureDataUrl ? (
                  <div className="text-center">
                    <img
                      src={contractData.signatureDataUrl}
                      alt="Handwritten Signature"
                      className="max-h-24 mx-auto object-contain"
                    />
                    <span className="text-[10px] font-mono text-slate-400 block mt-1">
                      Authorized Signature
                    </span>
                  </div>
                ) : (
                  <span className="text-xs text-slate-400 italic">
                    Draw signature on the left...
                  </span>
                )}

                {contractData.redChopDataUrl ? (
                  <div className="text-center relative">
                    <img
                      src={contractData.redChopDataUrl}
                      alt="Official Company Red Chop"
                      className="max-h-32 max-w-[140px] mx-auto object-contain"
                      style={{ mixBlendMode: 'multiply' }}
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setContractData((p) => ({ ...p, redChopDataUrl: '' }))
                      }
                      className="text-[10px] font-bold text-rose-600 hover:underline bg-transparent border-none cursor-pointer block mx-auto mt-1"
                    >
                      Remove Chop
                    </button>
                  </div>
                ) : (
                  <div className="w-28 h-28 rounded-full border-2 border-dashed border-rose-300 flex flex-col items-center justify-center text-center p-2 text-rose-500">
                    <span className="text-lg leading-none">★</span>
                    <span className="text-[9px] font-extrabold uppercase mt-1">
                      Company Red Chop (公章)
                    </span>
                  </div>
                )}
              </div>

              {/* Option 3: Upload Physically Signed & Stamped PDF */}
              <div className="flex items-center justify-between pt-1 text-xs">
                <span className="text-[11px] text-slate-600">
                  Or upload physically stamped & scanned PDF:
                  {contractData.signedPdfName && (
                    <strong className="text-emerald-700 ml-1">
                      ✓ {contractData.signedPdfName}
                    </strong>
                  )}
                </span>
                <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-[11px] font-bold text-slate-700 cursor-pointer hover:border-slate-400">
                  <Upload className="w-3 h-3" />
                  <span>Upload Stamped PDF</span>
                  <input
                    type="file"
                    accept="application/pdf,.pdf"
                    onChange={handleSignedPdfUpload}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
            <div className="text-xs text-slate-500">
              {isSigned && (
                <span>
                  ✓ Executed on{' '}
                  <strong>
                    {new Date(contractData.signedAt).toLocaleString('es-MX')}
                  </strong>{' '}
                  · SHA-256:{' '}
                  <code className="text-[11px] font-bold text-slate-700">
                    {contractData.documentHash?.slice(0, 24)}...
                  </code>
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={handleSignAndExecuteContract}
              disabled={saving}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[#6a9a04] hover:bg-[#5a8503] text-white text-sm font-black border-none cursor-pointer shadow-lg shadow-[#6a9a04]/20"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>
                {saving
                  ? 'Executing Contract...'
                  : isSigned
                  ? 'Update Signature / Red Chop on 2027 Contract'
                  : 'Sign, Stamp & Execute 2027 Master Supply Contract'}
              </span>
            </button>
          </div>
        </section>
      </div>
    );
  }

  // NATIONAL SERVICE CONTRACTS VIEW
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-black text-slate-900 tracking-tight">Mis Contratos</h1>
        <p className="text-slate-500 font-medium mt-1">Contratos de servicios recurrentes</p>
      </div>

      {contracts.length === 0 ? (
        <div className="bg-white/60 backdrop-blur-md border border-white/50 shadow-sm rounded-2xl p-12 text-center">
          <FolderOpen size={48} className="mx-auto text-slate-300 mb-4" />
          <h3 className="text-lg font-bold text-slate-600 mb-2">Sin contratos activos</h3>
          <p className="text-sm text-slate-400">
            Cuando Greenland establezca un contrato contigo, aparecerá aquí.
          </p>
        </div>
      ) : (
        <div className="grid gap-4">
          {contracts.map((contract) => (
            <div
              key={contract.id}
              className="bg-white/60 backdrop-blur-md border border-white/50 shadow-sm rounded-2xl p-6"
            >
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-bold text-slate-900">
                    Contrato #{contract.contract_number} —{' '}
                    <span className="capitalize">{contract.service_type}</span>
                  </div>
                  <div className="text-sm text-slate-500 mt-1">
                    {contract.description || 'Sin descripción'}
                  </div>
                  <div className="text-xs text-slate-400 mt-1">
                    Inicio: {formatDateOnly(contract.start_date)}
                    {contract.end_date && <> · Fin: {formatDateOnly(contract.end_date)}</>}
                    {' · '}
                    <span className="capitalize">{contract.periodicity}</span>
                  </div>
                </div>
                <div className="text-right">
                  {contract.is_active ? (
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-green-600 bg-green-50 px-3 py-1.5 rounded-full">
                      <CheckCircle size={14} /> Activo
                    </span>
                  ) : (
                    <span className="text-xs font-bold text-slate-400 bg-slate-50 px-3 py-1.5 rounded-full">
                      Inactivo
                    </span>
                  )}
                  <div className="text-lg font-black text-slate-800 mt-2">
                    $
                    {Number(contract.agreed_amount).toLocaleString('es-MX', {
                      minimumFractionDigits: 2,
                    })}
                    <span className="text-xs font-medium text-slate-400 ml-1">
                      /{contract.periodicity === 'mensual' ? 'mes' : contract.periodicity}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
