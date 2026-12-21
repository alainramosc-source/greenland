'use client';

import React, { useState, useEffect } from 'react';
import {
  Building2,
  Upload,
  Save,
  CheckCircle2,
  PenTool,
  Tag,
  Anchor,
  ShieldCheck,
  Trash2,
  Plus,
  Image as ImageIcon,
  Truck,
  ExternalLink,
  RefreshCw,
  Ship,
  Mail,
} from 'lucide-react';
import { getDefaultImporterProfile } from '@/lib/comercio-exterior/operation-ambiente.mjs';
import { DEFAULT_TERMINAL_TARIFFS } from '@/lib/comercio-exterior/customs-clearance.mjs';
import {
  extractInlandRoutesFromNotes,
  computeInlandFiscalSummary,
} from '@/lib/comercio-exterior/inland-freight.mjs';

export default function ImporterProfileSettingsView({
  importerProfile = null,
  onSaveProfile,
  serviceSuppliers = [],
  onRefreshServiceSuppliers,
}) {
  const [draft, setDraft] = useState(() => getDefaultImporterProfile(importerProfile || {}));
  const [newBrand, setNewBrand] = useState('');
  const [newOffice, setNewOffice] = useState({ code: '', label: '', titular: '', cargo: '' });
  const [newBroker, setNewBroker] = useState({ patent: '', name: '', agency: '', rfc: '', emails: '', ccEmails: '' });
  const [savedBanner, setSavedBanner] = useState(false);

  useEffect(() => {
    setDraft(getDefaultImporterProfile(importerProfile || {}));
  }, [importerProfile]);

  const handleUploadImage = (file, fieldKey) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const rawDataUrl = String(reader.result || '');
      if (typeof Image === 'undefined' || typeof document === 'undefined') {
        setDraft((prev) => ({ ...prev, [fieldKey]: rawDataUrl }));
        return;
      }
      const img = new Image();
      img.onload = () => {
        try {
          // Optimize resolution so full-page letterhead, logo & signature stay crisp for Letter PDF while fitting easily in localStorage
          const maxDim = fieldKey === 'letterheadBgDataUrl' ? 1400 : 700;
          let w = img.naturalWidth || 800;
          let h = img.naturalHeight || 800;
          if (w > maxDim || h > maxDim) {
            const scale = Math.min(maxDim / w, maxDim / h);
            w = Math.round(w * scale);
            h = Math.round(h * scale);
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (fieldKey === 'letterheadBgDataUrl') {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, w, h);
          }
          ctx.drawImage(img, 0, 0, w, h);
          const mime =
            fieldKey === 'letterheadBgDataUrl' ? 'image/jpeg' : 'image/png';
          const compressed =
            mime === 'image/jpeg'
              ? canvas.toDataURL('image/jpeg', 0.86)
              : canvas.toDataURL('image/png');
          setDraft((prev) => ({ ...prev, [fieldKey]: compressed }));
        } catch {
          setDraft((prev) => ({ ...prev, [fieldKey]: rawDataUrl }));
        }
      };
      img.onerror = () => {
        setDraft((prev) => ({ ...prev, [fieldKey]: rawDataUrl }));
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleAddBrand = () => {
    const clean = newBrand.trim().toUpperCase();
    if (!clean) return;
    setDraft((prev) => ({
      ...prev,
      brands: (prev.brands || []).includes(clean)
        ? prev.brands
        : [...(prev.brands || []), clean],
    }));
    setNewBrand('');
  };

  const handleAddOffice = () => {
    if (!newOffice.code.trim() || !newOffice.label.trim()) return;
    setDraft((prev) => ({
      ...prev,
      customsOffices: [
        ...(prev.customsOffices || []),
        {
          code: newOffice.code.trim(),
          label: newOffice.label.trim(),
          shortName: newOffice.label.trim().toUpperCase(),
          titular: newOffice.titular.trim().toUpperCase() || 'C. TITULAR DE LA ADUANA',
          cargo:
            newOffice.cargo.trim().toUpperCase() ||
            `C. TITULAR DE ${newOffice.label.trim().toUpperCase()}`,
        },
      ],
    }));
    setNewOffice({ code: '', label: '', titular: '', cargo: '' });
  };

  const handleAddBroker = () => {
    if (!newBroker.patent.trim() || !newBroker.name.trim()) return;
    setDraft((prev) => ({
      ...prev,
      customsBrokers: [
        ...(prev.customsBrokers || []),
        {
          patent: newBroker.patent.trim(),
          name: newBroker.name.trim().toUpperCase(),
          agency: newBroker.agency.trim(),
          rfc: newBroker.rfc.trim().toUpperCase(),
          emails: newBroker.emails.trim(),
          ccEmails: newBroker.ccEmails.trim(),
        },
      ],
    }));
    setNewBroker({ patent: '', name: '', agency: '', rfc: '', emails: '', ccEmails: '' });
  };

  const handleSave = () => {
    const pendingBrand = newBrand.trim().toUpperCase();
    const finalBrands =
      pendingBrand && !(draft.brands || []).includes(pendingBrand)
        ? [...(draft.brands || []), pendingBrand]
        : draft.brands || ['GREENLAND'];
    const payload = { ...draft, brands: finalBrands };
    setNewBrand('');
    onSaveProfile?.(payload);
    setSavedBanner(true);
    setTimeout(() => setSavedBanner(false), 3500);
  };

  return (
    <div className="space-y-4">
      {/* Encabezado */}
      <header className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#6a9a04]/10 border border-[#6a9a04]/20 flex items-center justify-center text-[#6a9a04] shrink-0">
            <Building2 className="w-5 h-5" />
          </div>
          <div>
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#6a9a04]">
              Configuración Maestra del Importador · Arquitectura Multiempresa
            </span>
            <h1 className="text-lg sm:text-xl font-black text-slate-900 m-0">
              Perfil del Importador, Membrete, Firma, Marcas, Aduanas y Patentes
            </h1>
            <p className="text-xs text-slate-500 m-0 mt-0.5">
              Estos datos alimentan automáticamente tus Contratos Marco, Glosa de Pedimentos, Portal de Fabricantes y Cartas Aduanales en PDF.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleSave}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#6a9a04] hover:bg-[#5a8503] text-white text-xs font-black border-none cursor-pointer shadow-sm"
        >
          <Save className="w-4 h-4" />
          <span>Guardar Perfil del Importador</span>
        </button>
      </header>

      {savedBanner && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          <span>Perfil del importador, firma, membrete, marcas y catálogos aduanales guardados correctamente.</span>
        </div>
      )}

      {/* 1. Datos Fiscales y Representación Legal */}
      <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3">
        <div>
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
            Sección 1 · Identidad Fiscal y Personalidad Jurídica (Art. 19 CFF · Regla 3.1.8)
          </span>
          <h2 className="text-sm sm:text-base font-black text-slate-900 m-0">
            Datos Fiscales, Representante Legal y Escritura Pública
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="sm:col-span-2">
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
              Razón Social del Importador *
            </label>
            <input
              type="text"
              value={draft.name || ''}
              onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold text-xs"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
              RFC del Importador *
            </label>
            <input
              type="text"
              value={draft.rfc || ''}
              onChange={(e) => setDraft((d) => ({ ...d, rfc: e.target.value.toUpperCase() }))}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold text-xs"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
              Domicilio Fiscal Completo (con C.P.) *
            </label>
            <input
              type="text"
              value={draft.address || ''}
              onChange={(e) => setDraft((d) => ({ ...d, address: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
              Ciudad y Estado (Encabezado de Cartas)
            </label>
            <input
              type="text"
              placeholder="Saltillo, Coahuila"
              value={draft.cityState || ''}
              onChange={(e) => setDraft((d) => ({ ...d, cityState: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
            />
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
              Representante Legal
            </label>
            <input
              type="text"
              value={draft.legalRepName || ''}
              onChange={(e) => setDraft((d) => ({ ...d, legalRepName: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold text-xs"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
              RFC Representante Legal (Carta No Previo)
            </label>
            <input
              type="text"
              value={draft.legalRepRfc || ''}
              onChange={(e) =>
                setDraft((d) => ({ ...d, legalRepRfc: e.target.value.toUpperCase() }))
              }
              className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold text-xs"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
              Título Rep. Legal (ej. LIC. / ING.)
            </label>
            <input
              type="text"
              value={draft.legalRepTitlePrefix || ''}
              onChange={(e) => setDraft((d) => ({ ...d, legalRepTitlePrefix: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
            />
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
              Teléfono para Notificaciones
            </label>
            <input
              type="text"
              value={draft.phone || ''}
              onChange={(e) => setDraft((d) => ({ ...d, phone: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
              Correo Electrónico Oficial (Notificaciones Aduana)
            </label>
            <input
              type="email"
              value={draft.email || ''}
              onChange={(e) => setDraft((d) => ({ ...d, email: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
            />
          </div>

          <div className="sm:col-span-3">
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
              Escritura Pública / Poder Notarial (Usado en Carta Aclaratoria y Carta de No Previo)
            </label>
            <textarea
              rows={2}
              value={draft.notaryDeed || ''}
              onChange={(e) => setDraft((d) => ({ ...d, notaryDeed: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
            />
          </div>
        </div>
      </section>

      {/* 2. Firma Digitalizada, Logo y Hoja Membretada */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3">
          <div className="flex items-center gap-2">
            <PenTool className="w-4 h-4 text-violet-700" />
            <h2 className="text-sm sm:text-base font-black text-slate-900 m-0">
              2. Firma Digitalizada del Representante Legal
            </h2>
          </div>
          <p className="text-xs text-slate-500 m-0">
            Sube tu imagen de firma (PNG o JPG; funciona perfecto incluso con fondo blanco). Todas tus cartas PDF (3.1.8, No Previo y Aclaratoria) saldrán firmadas automáticamente.
          </p>

          <div className="p-4 rounded-xl bg-slate-50 border border-dashed border-slate-300 flex items-center justify-center min-h-[110px]">
            {draft.signatureDataUrl ? (
              <img
                src={draft.signatureDataUrl}
                alt="Firma digitalizada"
                className="max-h-24 object-contain"
                style={{ mixBlendMode: 'multiply' }}
              />
            ) : (
              <span className="text-xs text-slate-400">
                Sin firma cargada todavía
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-violet-700 hover:bg-violet-800 text-white text-xs font-bold cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              <span>{draft.signatureDataUrl ? 'Cambiar Imagen de Firma' : 'Subir Imagen de Firma'}</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleUploadImage(f, 'signatureDataUrl');
                  e.target.value = '';
                }}
              />
            </label>
            {draft.signatureDataUrl && (
              <button
                type="button"
                onClick={() => setDraft((d) => ({ ...d, signatureDataUrl: '' }))}
                className="px-3 py-2 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold cursor-pointer"
              >
                Quitar Firma
              </button>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3">
          <div className="flex items-center gap-2">
            <ImageIcon className="w-4 h-4 text-[#6a9a04]" />
            <h2 className="text-sm sm:text-base font-black text-slate-900 m-0">
              3. Logo Corporativo y Hoja Membretada (PDF)
            </h2>
          </div>
          <p className="text-xs text-slate-500 m-0">
            Por default los PDFs usan tu logo oficial + encabezado y pie fiscal. Si prefieres tu hoja membretada exacta de Word, guárdala como <strong>PNG/JPG tamaño carta</strong> y súbela aquí como fondo.
          </p>

          <div className="grid grid-cols-2 gap-3">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-col items-center justify-center gap-1 min-h-[110px]">
              <span className="text-[10px] font-bold uppercase text-slate-400">Logo Activo</span>
              {draft.letterheadLogoUrl ? (
                <img
                  src={draft.letterheadLogoUrl}
                  alt="Logo"
                  className="max-h-14 object-contain"
                />
              ) : (
                <span className="text-xs text-slate-400">Sin logo</span>
              )}
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-col items-center justify-center gap-1 min-h-[110px]">
              <span className="text-[10px] font-bold uppercase text-slate-400">
                Hoja Membretada (Fondo Carta)
              </span>
              {draft.letterheadBgDataUrl ? (
                <img
                  src={draft.letterheadBgDataUrl}
                  alt="Hoja membretada"
                  className="max-h-20 object-contain border border-slate-200 shadow-xs"
                />
              ) : (
                <span className="text-[11px] text-emerald-700 font-bold text-center">
                  Usando membrete corporativo automático con logo
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              <span>Subir Logo (PNG/JPG)</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleUploadImage(f, 'letterheadLogoUrl');
                  e.target.value = '';
                }}
              />
            </label>
            <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              <span>
                {draft.letterheadBgDataUrl ? 'Cambiar Hoja Membretada' : 'Subir Hoja Membretada (PNG/JPG)'}
              </span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleUploadImage(f, 'letterheadBgDataUrl');
                  e.target.value = '';
                }}
              />
            </label>
            {draft.letterheadBgDataUrl && (
              <button
                type="button"
                onClick={() => setDraft((d) => ({ ...d, letterheadBgDataUrl: '' }))}
                className="px-3 py-2 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold cursor-pointer"
              >
                Quitar Fondo
              </button>
            )}
          </div>
        </div>
      </section>

      {/* 4. Marcas Comerciales Autorizadas */}
      <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3">
        <div className="flex items-center gap-2">
          <Tag className="w-4 h-4 text-[#6a9a04]" />
          <h2 className="text-sm sm:text-base font-black text-slate-900 m-0">
            4. Marcas Comerciales del Importador
          </h2>
        </div>
        <p className="text-xs text-slate-500 m-0">
          La primera marca se asigna automáticamente por default en todas las operaciones y cartas. Si solo hay 1 marca (ej. <strong>GREENLAND</strong>), el fabricante ni siquiera tendrá que seleccionarla; si un importador da de alta 2 o más marcas, aparecerán como lista desplegable.
        </p>

        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={newBrand}
            onChange={(e) => setNewBrand(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddBrand();
              }
            }}
            placeholder="Agregar nueva marca (ej. GREENLAND, DECO LINE...)"
            className="flex-1 min-w-[240px] px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
          />
          <button
            type="button"
            onClick={handleAddBrand}
            className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold border-none cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Agregar Marca
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {(draft.brands || []).map((b, idx) => (
            <span
              key={b}
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-black ${
                idx === 0
                  ? 'bg-[#6a9a04]/10 border-[#6a9a04]/30 text-[#4d7103]'
                  : 'bg-slate-50 border-slate-300 text-slate-800'
              }`}
            >
              <span>
                {b} {idx === 0 ? '· Default' : ''}
              </span>
              {(draft.brands || []).length > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    setDraft((d) => ({
                      ...d,
                      brands: (d.brands || []).filter((x) => x !== b),
                    }))
                  }
                  className="text-slate-400 hover:text-rose-600 bg-transparent border-none cursor-pointer p-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </span>
          ))}
        </div>
      </section>

      {/* 5. Catálogo de Aduanas y Titulares + 6. Agentes Aduanales y Patentes */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3">
          <div className="flex items-center gap-2">
            <Anchor className="w-4 h-4 text-blue-700" />
            <h2 className="text-sm sm:text-base font-black text-slate-900 m-0">
              5. Catálogo de Aduanas y Titulares
            </h2>
          </div>
          <p className="text-xs text-slate-500 m-0">
            Aparecen en el desplegable de Cartas 3.1.8, Aclaratoria y No Previo.
          </p>

          <div className="space-y-2">
            {(draft.customsOffices || []).map((o, idx) => (
              <div
                key={`${o.code}-${idx}`}
                className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-bold text-slate-900">
                    <span className="font-mono text-blue-800">[{o.code}]</span> {o.label}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {o.titular} — {o.cargo}
                  </div>
                </div>
                {(draft.customsOffices || []).length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((d) => ({
                        ...d,
                        customsOffices: (d.customsOffices || []).filter((_, i) => i !== idx),
                      }))
                    }
                    className="text-slate-400 hover:text-rose-600 bg-transparent border-none cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-xs">
            <input
              type="text"
              placeholder="Clave (ej. 430)"
              value={newOffice.code}
              onChange={(e) => setNewOffice((f) => ({ ...f, code: e.target.value }))}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono text-xs"
            />
            <input
              type="text"
              placeholder="Aduana (ej. Aduana de Veracruz (430))"
              value={newOffice.label}
              onChange={(e) => setNewOffice((f) => ({ ...f, label: e.target.value }))}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
            />
            <input
              type="text"
              placeholder="Nombre completo del Titular"
              value={newOffice.titular}
              onChange={(e) => setNewOffice((f) => ({ ...f, titular: e.target.value }))}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
            />
            <input
              type="text"
              placeholder="Cargo (ej. C. TITULAR DE LA ADUANA...)"
              value={newOffice.cargo}
              onChange={(e) => setNewOffice((f) => ({ ...f, cargo: e.target.value }))}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
            />
            <button
              type="button"
              onClick={handleAddOffice}
              className="col-span-2 inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold border-none cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Agregar Aduana al Catálogo
            </button>
          </div>
        </section>

        <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-amber-700" />
            <h2 className="text-sm sm:text-base font-black text-slate-900 m-0">
              6. Catálogo de Agentes Aduanales y Patentes
            </h2>
          </div>
          <p className="text-xs text-slate-500 m-0">
            Aparecen en el desplegable de la Carta de No Previo y en la revisión de pedimentos.
          </p>

          <div className="space-y-2">
            {(draft.customsBrokers || []).map((b, idx) => (
              <div
                key={`${b.patent}-${idx}`}
                className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-slate-900">
                      A.A. {b.name}{' '}
                      <span className="font-mono text-amber-800">· Patente {b.patent}</span>
                    </div>
                    {b.agency && <div className="text-[11px] text-slate-500">{b.agency}</div>}
                  </div>
                  {(draft.customsBrokers || []).length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((d) => ({
                          ...d,
                          customsBrokers: (d.customsBrokers || []).filter((_, i) => i !== idx),
                        }))
                      }
                      className="text-slate-400 hover:text-rose-600 bg-transparent border-none cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                  <input
                    type="text"
                    placeholder="RFC Consulta MVE (ej. BNL...)"
                    value={b.rfc || ''}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        customsBrokers: (d.customsBrokers || []).map((item, i) =>
                          i === idx ? { ...item, rfc: e.target.value.toUpperCase() } : item
                        ),
                      }))
                    }
                    className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-mono font-bold text-slate-800"
                  />
                  <input
                    type="text"
                    placeholder="Correos Para (ej. ejecutivo@agencia.com, trafico@...)"
                    value={b.emails || ''}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        customsBrokers: (d.customsBrokers || []).map((item, i) =>
                          i === idx ? { ...item, emails: e.target.value } : item
                        ),
                      }))
                    }
                    className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px] text-slate-700"
                  />
                  <input
                    type="text"
                    placeholder="Correos CC (opcional, separados por coma)"
                    value={b.ccEmails || ''}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        customsBrokers: (d.customsBrokers || []).map((item, i) =>
                          i === idx ? { ...item, ccEmails: e.target.value } : item
                        ),
                      }))
                    }
                    className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px] text-slate-700"
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-xs">
            <input
              type="text"
              placeholder="No. Patente (ej. 3441)"
              value={newBroker.patent}
              onChange={(e) => setNewBroker((f) => ({ ...f, patent: e.target.value }))}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono text-xs"
            />
            <input
              type="text"
              placeholder="Agencia / Puerto (ej. Altamira)"
              value={newBroker.agency}
              onChange={(e) => setNewBroker((f) => ({ ...f, agency: e.target.value }))}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
            />
            <input
              type="text"
              placeholder="Nombre Agente Aduanal (ej. CARLOS ALBERTO GARCIA GONZALEZ)"
              value={newBroker.name}
              onChange={(e) => setNewBroker((f) => ({ ...f, name: e.target.value }))}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
            />
            <input
              type="text"
              placeholder="RFC Consulta MVE VUCEM (opcional)"
              value={newBroker.rfc}
              onChange={(e) => setNewBroker((f) => ({ ...f, rfc: e.target.value.toUpperCase() }))}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono text-xs"
            />
            <input
              type="text"
              placeholder="Correos Para (ejecutivos AA, separados por coma)"
              value={newBroker.emails}
              onChange={(e) => setNewBroker((f) => ({ ...f, emails: e.target.value }))}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
            />
            <input
              type="text"
              placeholder="Correos CC (opcional)"
              value={newBroker.ccEmails}
              onChange={(e) => setNewBroker((f) => ({ ...f, ccEmails: e.target.value }))}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
            />
            <button
              type="button"
              onClick={handleAddBroker}
              className="col-span-2 inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-xs font-bold border-none cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Agregar Agente Aduanal / Patente
            </button>
          </div>
        </section>
      </div>

      {/* 7. Forwarder y Correos para Booking / Shipping Instructions (托书) */}
      <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Ship className="w-4 h-4 text-indigo-700" />
              <h2 className="text-sm sm:text-base font-black text-slate-900 m-0">
                7. Forwarder y Correos para Booking / Shipping Instructions (托书)
              </h2>
            </div>
            <p className="text-xs text-slate-500 m-0 mt-0.5">
              Estos destinatarios se utilizan automáticamente cuando un fabricante solicita contenedores desde el{' '}
              <strong>Portal del Fabricante</strong>. El sistema envía el Excel bilingüe (托书) directo al Forwarder y deja en copia (CC) al fabricante y a tu equipo interno.
            </p>
          </div>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-800 border border-indigo-200 text-[10px] font-black uppercase">
            <Mail className="w-3 h-3" /> Alimenta Booking Automático
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
              Nombre del Forwarder
            </label>
            <input
              type="text"
              placeholder="Shenzhen HYT Supply Chain Co., Ltd."
              value={draft.shippingInstructionsConfig?.forwarderName || ''}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  shippingInstructionsConfig: {
                    ...(d.shippingInstructionsConfig || {}),
                    forwarderName: e.target.value,
                  },
                }))
              }
              className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold text-xs"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
              Contacto Ejecutivo Forwarder
            </label>
            <input
              type="text"
              placeholder="Matias Su"
              value={draft.shippingInstructionsConfig?.forwarderContact || ''}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  shippingInstructionsConfig: {
                    ...(d.shippingInstructionsConfig || {}),
                    forwarderContact: e.target.value,
                  },
                }))
              }
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
              Puerto de Carga Default (POL)
            </label>
            <input
              type="text"
              placeholder="NINGBO"
              value={draft.shippingInstructionsConfig?.defaultPortOfLoading || ''}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  shippingInstructionsConfig: {
                    ...(d.shippingInstructionsConfig || {}),
                    defaultPortOfLoading: e.target.value.toUpperCase(),
                  },
                }))
              }
              className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold text-xs"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-[10px] font-bold text-indigo-700 uppercase mb-1">
              Correo(s) Para — Forwarder Booking / Shipping Instructions *
            </label>
            <input
              type="text"
              placeholder="matias.s@hyt-scc.cn (puedes separar varios con coma)"
              value={draft.shippingInstructionsConfig?.forwarderEmail || ''}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  shippingInstructionsConfig: {
                    ...(d.shippingInstructionsConfig || {}),
                    forwarderEmail: e.target.value,
                  },
                }))
              }
              className="w-full px-3 py-2 rounded-xl border border-indigo-300 bg-indigo-50/30 font-mono font-bold text-xs text-slate-900"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
              Correos CC — Equipo Forwarder (Opcional)
            </label>
            <input
              type="text"
              placeholder="ops@hyt-scc.cn, docs@hyt-scc.cn"
              value={draft.shippingInstructionsConfig?.forwarderCcEmails || ''}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  shippingInstructionsConfig: {
                    ...(d.shippingInstructionsConfig || {}),
                    forwarderCcEmails: e.target.value,
                  },
                }))
              }
              className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-xs"
            />
          </div>

          <div className="sm:col-span-3">
            <label className="block text-[10px] font-bold text-[#4d7103] uppercase mb-1">
              Correos CC Internos Greenland (Siempre en copia al enviar Booking desde el Portal del Fabricante)
            </label>
            <input
              type="text"
              placeholder="alain.ramos@greenland-products.com.mx, didier.fernandez@greenland-products.com.mx"
              value={draft.shippingInstructionsConfig?.internalBookingCcEmails || ''}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  shippingInstructionsConfig: {
                    ...(d.shippingInstructionsConfig || {}),
                    internalBookingCcEmails: e.target.value,
                  },
                }))
              }
              className="w-full px-3 py-2 rounded-xl border border-[#6a9a04]/40 bg-[#6a9a04]/5 font-mono text-xs font-semibold text-slate-900"
            />
            <p className="text-[11px] text-slate-500 m-0 mt-1">
              Separa múltiples direcciones con coma. El correo del fabricante activo también se agrega automáticamente en CC y Reply-To para mantener el hilo abierto entre Forwarder, Fabricante y Greenland.
            </p>
          </div>
        </div>
      </section>

      {/* 8. Catálogo Editable de Terminales / Patios (Contecon · TIMSA · SSA — Vigencia 2026 / 2027) */}
      <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Anchor className="w-4 h-4 text-sky-700" />
              <h2 className="text-sm sm:text-base font-black text-slate-900 m-0">
                8. Tarifario de Terminales / Recintos Fiscalizados (Contecon · TIMSA · SSA)
              </h2>
            </div>
            <p className="text-xs text-slate-500 m-0 mt-0.5">
              100% editable para actualizar en segundos al cambiar de tarifas 2026 → 2027. Las tarifas se expresan antes de IVA (16%) por contenedor.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const freshTariffs = DEFAULT_TERMINAL_TARIFFS.map((t) => ({
                  ...t,
                  storageBrackets: (t.storageBrackets || []).map((b) => ({ ...b })),
                }));
                const nextDraft = { ...draft, terminalTariffs: freshTariffs };
                setDraft(nextDraft);
                onSaveProfile?.(nextDraft);
                setSavedBanner(true);
                setTimeout(() => setSavedBanner(false), 3000);
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-300 text-xs font-extrabold cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Cargar y Aplicar Tarifas Oficiales 2026 (SSA · Contecon)
            </button>
            <button
              type="button"
              onClick={() =>
                setDraft((d) => ({
                  ...d,
                  terminalTariffs: [
                    ...(d.terminalTariffs || []),
                    {
                      id: `term_${Date.now()}`,
                      name: 'Nueva Terminal',
                      portCode: '160',
                      portLabel: 'Manzanillo (160)',
                      tariffYear: '2027',
                      currency: 'MXN',
                      freeDays: 7,
                      ivaRate: 0.16,
                      baseHandlingPerContainer: 9800,
                      previoPerContainer: 3800,
                      rojoInspectionPerContainer: 7600,
                      storageAdminControlFee: 4800,
                      storageBrackets: [
                        { label: 'Días 8 a 10', fromDay: 8, toDay: 10, dailyRate: 3050 },
                        { label: 'Días 11 a 15', fromDay: 11, toDay: 15, dailyRate: 3950 },
                        { label: 'Día 16 en adelante', fromDay: 16, toDay: 999, dailyRate: 4500 },
                      ],
                    },
                  ],
                }))
              }
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-bold border-none cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Agregar Terminal
            </button>
          </div>
        </div>

        <div className="space-y-3">
          {(draft.terminalTariffs || []).map((term, tIdx) => {
            const updateTerm = (patch) =>
              setDraft((d) => ({
                ...d,
                terminalTariffs: (d.terminalTariffs || []).map((item, idx) =>
                  idx === tIdx ? { ...item, ...patch } : item
                ),
              }));
            const updateBracket = (bIdx, patch) =>
              setDraft((d) => ({
                ...d,
                terminalTariffs: (d.terminalTariffs || []).map((item, idx) =>
                  idx === tIdx
                    ? {
                        ...item,
                        storageBrackets: (item.storageBrackets || []).map((br, i) =>
                          i === bIdx ? { ...br, ...patch } : br
                        ),
                      }
                    : item
                ),
              }));

            return (
              <div
                key={term.id || tIdx}
                className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs"
              >
                <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-end">
                  <div className="col-span-2">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase">
                      Nombre Terminal / Recinto
                    </label>
                    <input
                      type="text"
                      value={term.name || ''}
                      onChange={(e) => updateTerm({ name: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-black text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase">
                      Puerto
                    </label>
                    <input
                      type="text"
                      value={term.portLabel || ''}
                      onChange={(e) => updateTerm({ portLabel: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase">
                      Vigencia
                    </label>
                    <input
                      type="text"
                      value={term.tariffYear || '2026'}
                      onChange={(e) => updateTerm({ tariffYear: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase">
                      Días Libres
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={term.freeDays ?? 7}
                      onChange={(e) => updateTerm({ freeDays: Number(e.target.value) || 7 })}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs text-center"
                    />
                  </div>
                  <div className="flex items-end gap-1.5">
                    <div className="flex-1">
                      <label className="block text-[10px] font-bold text-slate-500 uppercase">
                        Moneda
                      </label>
                      <select
                        value={term.currency || 'MXN'}
                        onChange={(e) => updateTerm({ currency: e.target.value })}
                        className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white font-bold text-xs"
                      >
                        <option value="MXN">MXN</option>
                        <option value="USD">USD</option>
                      </select>
                    </div>
                    {(draft.terminalTariffs || []).length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setDraft((d) => ({
                            ...d,
                            terminalTariffs: (d.terminalTariffs || []).filter((_, i) => i !== tIdx),
                          }))
                        }
                        className="p-2 text-slate-400 hover:text-rose-600 bg-transparent border-none cursor-pointer"
                        title="Eliminar terminal"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 pt-1">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">
                      Maniobra Base / CNT
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={term.baseHandlingPerContainer ?? 0}
                      onChange={(e) =>
                        updateTerm({ baseHandlingPerContainer: Number(e.target.value) || 0 })
                      }
                      className="w-full px-2 py-1 rounded-lg border border-slate-300 bg-white font-mono text-xs text-right"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">
                      Previo / CNT
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={term.previoPerContainer ?? 0}
                      onChange={(e) =>
                        updateTerm({ previoPerContainer: Number(e.target.value) || 0 })
                      }
                      className="w-full px-2 py-1 rounded-lg border border-slate-300 bg-white font-mono text-xs text-right"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">
                      Rojo (Desycon) / CNT
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={term.rojoInspectionPerContainer ?? 0}
                      onChange={(e) =>
                        updateTerm({ rojoInspectionPerContainer: Number(e.target.value) || 0 })
                      }
                      className="w-full px-2 py-1 rounded-lg border border-slate-300 bg-white font-mono text-xs text-right"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-rose-700">
                      Admón y Control (Día 8+) / CNT
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={term.storageAdminControlFee ?? 0}
                      onChange={(e) =>
                        updateTerm({ storageAdminControlFee: Number(e.target.value) || 0 })
                      }
                      className="w-full px-2 py-1 rounded-lg border border-rose-300 bg-rose-50/40 font-mono text-xs text-right font-bold"
                    />
                  </div>

                  {(term.storageBrackets || []).map((br, bIdx) => (
                    <div key={bIdx}>
                      <label className="block text-[10px] font-bold text-rose-700">
                        Almac. {br.label} (/día)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        value={br.dailyRate ?? 0}
                        onChange={(e) =>
                          updateBracket(bIdx, { dailyRate: Number(e.target.value) || 0 })
                        }
                        className="w-full px-2 py-1 rounded-lg border border-rose-200 bg-white font-mono font-bold text-xs text-right"
                      />
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 9. Tarifario de Flete Terrestre Nacional (Sincronizado con Proveedores · SIN IVA) */}
      <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Truck className="w-4 h-4 text-[#6a9a04]" />
              <h2 className="text-sm sm:text-base font-black text-slate-900 m-0">
                9. Tarifario de Flete Terrestre Nacional — SIN IVA (Sincronizado con Proveedores)
              </h2>
            </div>
            <p className="text-xs text-slate-500 m-0 mt-0.5">
              Las rutas terrestres se administran directamente en cada transportista dentro de{' '}
              <strong>Proveedores</strong> (ej. GLO) con tarifas <strong>SIN IVA</strong> para el Costo Total Aterrizado.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {onRefreshServiceSuppliers && (
              <button
                type="button"
                onClick={onRefreshServiceSuppliers}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold border-none cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Sincronizar
              </button>
            )}
            <a
              href="/dashboard/proveedores"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#6a9a04] hover:bg-[#5a8503] text-white text-xs font-bold no-underline"
            >
              <span>Abrir Módulo Proveedores</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>

        {(() => {
          const carriers = (serviceSuppliers || []).filter((s) => {
            const routes = extractInlandRoutesFromNotes(s.notes);
            const isTrucking = Array.isArray(s.service_types) && s.service_types.includes('flete');
            return isTrucking || routes.length > 0;
          });
          if (carriers.length === 0) {
            return (
              <div className="p-4 rounded-xl bg-slate-50 border border-dashed border-slate-300 text-xs text-slate-500">
                No se detectaron proveedores con servicio de <strong>Flete Terrestre</strong> ni rutas configuradas. Entra a{' '}
                <a
                  href="/dashboard/proveedores"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#6a9a04] font-bold underline"
                >
                  Proveedores
                </a>{' '}
                y captura tus rutas SIN IVA en el transportista correspondiente (ej. GLO).
              </div>
            );
          }
          return (
            <div className="space-y-3">
              {carriers.map((carrier) => {
                const routes = extractInlandRoutesFromNotes(carrier.notes).filter((r) => r.active !== false);
                return (
                  <div
                    key={carrier.id}
                    className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-black text-slate-900 text-sm">
                          {carrier.company_name || carrier.short_name || carrier.name}
                        </span>
                        <span className="ml-2 text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                          {routes.length} ruta{routes.length === 1 ? '' : 's'} activa{routes.length === 1 ? '' : 's'} SIN IVA
                        </span>
                      </div>
                      <a
                        href={`/dashboard/proveedores/${carrier.id}?tab=routes`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white hover:bg-emerald-50 text-[#6a9a04] border border-slate-200 font-bold text-xs no-underline"
                      >
                        <span>{routes.length > 0 ? 'Editar Tarifas' : 'Configurar Rutas'}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                    {routes.length > 0 ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                        {routes.map((r) => {
                          const fiscal = computeInlandFiscalSummary(r.amountSinIva, r.ivaRate, r.retentionRate);
                          return (
                            <div
                              key={r.id}
                              className="p-2.5 rounded-lg bg-white border border-slate-200 flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <div className="font-bold text-slate-900 truncate">
                                  {r.originShort} → {r.destination}{' '}
                                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                                    {r.mode}
                                  </span>
                                </div>
                                <div className="text-[10px] text-slate-400">
                                  Vig. {r.tariffYear || '2026'} · Neto pagar: $
                                  {fiscal.netPayableToCarrierMxn.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                                </div>
                              </div>
                              <div className="text-right shrink-0">
                                <div className="font-mono font-black text-emerald-700">
                                  ${r.amountSinIva.toLocaleString('es-MX')}
                                </div>
                                <div className="text-[9px] font-bold text-slate-400 uppercase">SIN IVA</div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-[11px] text-amber-700 m-0">
                        Sin rutas registradas aún. Haz clic en <strong>Configurar Rutas</strong> para cargar las tarifas SIN IVA de este transportista.
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })()}
      </section>

      {/* Botón Guardar inferior para no tener que subir hasta arriba */}
      <div className="flex justify-end pt-1">
        <button
          type="button"
          onClick={handleSave}
          className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[#6a9a04] hover:bg-[#5a8503] text-white text-sm font-black border-none cursor-pointer shadow-md"
        >
          <Save className="w-4 h-4" />
          <span>Guardar Perfil del Importador</span>
        </button>
      </div>
    </div>
  );
}
