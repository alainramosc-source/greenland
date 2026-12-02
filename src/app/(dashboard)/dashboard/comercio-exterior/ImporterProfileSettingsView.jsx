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
} from 'lucide-react';
import { getDefaultImporterProfile } from '@/lib/comercio-exterior/operation-ambiente.mjs';

export default function ImporterProfileSettingsView({
  importerProfile = null,
  onSaveProfile,
}) {
  const [draft, setDraft] = useState(() => getDefaultImporterProfile(importerProfile || {}));
  const [newBrand, setNewBrand] = useState('');
  const [newOffice, setNewOffice] = useState({ code: '', label: '', titular: '', cargo: '' });
  const [newBroker, setNewBroker] = useState({ patent: '', name: '', agency: '' });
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
        },
      ],
    }));
    setNewBroker({ patent: '', name: '', agency: '' });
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
                className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-xs"
              >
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
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-xs">
            <input
              type="text"
              placeholder="No. Patente (ej. 3772)"
              value={newBroker.patent}
              onChange={(e) => setNewBroker((f) => ({ ...f, patent: e.target.value }))}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono text-xs"
            />
            <input
              type="text"
              placeholder="Agencia / Puerto (opcional)"
              value={newBroker.agency}
              onChange={(e) => setNewBroker((f) => ({ ...f, agency: e.target.value }))}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
            />
            <input
              type="text"
              placeholder="Nombre Agente Aduanal (ej. MARIO H. VENEGAS CUBERO)"
              value={newBroker.name}
              onChange={(e) => setNewBroker((f) => ({ ...f, name: e.target.value }))}
              className="col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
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
