import { buildCustomsLetterModel } from './operation-ambiente.mjs';

export const DEFAULT_CUSTOM_LETTERHEAD_SAFE_ZONES = Object.freeze({
  topRatio: 0.165,
  bottomRatio: 0.765,
  topPct: 16.5,
  bottomPct: 23.5,
  detected: false,
});

export const DEFAULT_CORPORATE_SAFE_ZONES = Object.freeze({
  topRatio: 36 / 279.4,
  bottomRatio: (279.4 - 24) / 279.4,
  topPct: Number(((36 / 279.4) * 100).toFixed(2)),
  bottomPct: Number(((24 / 279.4) * 100).toFixed(2)),
  detected: false,
});

const safeZoneCache = new Map();

function clampNum(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

/**
 * Pure, deterministic safe-zone calculator given per-row ink ratios (0..1) across
 * the printable text column of a full-page letterhead image.
 * Scans the top band (0..34%) for the lowest artwork row and the bottom band (60..100%)
 * for the highest artwork row, adding breathing buffers so body text & signatures
 * NEVER overlap letterhead logos, side graphics, or footer text.
 */
export function computeSafeZonesFromRowInkRatios(
  rowInkRatios = [],
  {
    inkThreshold = 0.004,
    topScanMaxRatio = 0.34,
    bottomScanMinRatio = 0.6,
    topBufferRatio = 0.018,
    bottomBufferRatio = 0.02,
    minTopRatio = 0.145,
    maxTopRatio = 0.3,
    minBottomRatio = 0.64,
    maxBottomRatio = 0.835,
  } = {}
) {
  if (!Array.isArray(rowInkRatios) || rowInkRatios.length < 10) {
    return { ...DEFAULT_CUSTOM_LETTERHEAD_SAFE_ZONES };
  }

  const h = rowInkRatios.length;
  const topLimit = Math.min(h - 1, Math.floor(h * topScanMaxRatio));
  const bottomLimit = Math.max(0, Math.floor(h * bottomScanMinRatio));

  let headerEndRow = -1;
  for (let y = 0; y <= topLimit; y++) {
    if (Number(rowInkRatios[y] || 0) >= inkThreshold) {
      headerEndRow = y;
    }
  }

  let footerStartRow = -1;
  for (let y = h - 1; y >= bottomLimit; y--) {
    if (Number(rowInkRatios[y] || 0) >= inkThreshold) {
      footerStartRow = y;
    }
  }

  const rawTop =
    headerEndRow >= 0
      ? (headerEndRow + 1) / h + topBufferRatio
      : DEFAULT_CUSTOM_LETTERHEAD_SAFE_ZONES.topRatio;
  const rawBottom =
    footerStartRow >= 0
      ? footerStartRow / h - bottomBufferRatio
      : DEFAULT_CUSTOM_LETTERHEAD_SAFE_ZONES.bottomRatio;

  let topRatio = clampNum(rawTop, minTopRatio, maxTopRatio);
  let bottomRatio = clampNum(rawBottom, minBottomRatio, maxBottomRatio);

  // Guarantee a usable middle writing band of at least 40% of page height
  if (bottomRatio - topRatio < 0.4) {
    const mid = (topRatio + bottomRatio) / 2;
    topRatio = clampNum(mid - 0.2, minTopRatio, maxTopRatio);
    bottomRatio = clampNum(mid + 0.2, minBottomRatio, maxBottomRatio);
  }

  return {
    topRatio: Number(topRatio.toFixed(4)),
    bottomRatio: Number(bottomRatio.toFixed(4)),
    topPct: Number((topRatio * 100).toFixed(2)),
    bottomPct: Number(((1 - bottomRatio) * 100).toFixed(2)),
    detected: headerEndRow >= 0 || footerStartRow >= 0,
  };
}

/**
 * Pure 2-pass auto-fit scale selector.
 * Finds the largest readable typography scale (between minScale and maxScale) that fits
 * the entire letter (body + table + signature) cleanly on 1 page inside the letterhead
 * safe zone; if the letter is genuinely too long for 1 page (e.g. 20+ invoice rows),
 * returns a comfortable multi-page scale so pagination breaks cleanly above the footer.
 */
export function chooseOptimalLetterScale(
  measureFn,
  { minScale = 0.74, maxScale = 1.0, step = 0.02, fallbackMultiPageScale = 0.92 } = {}
) {
  if (typeof measureFn !== 'function') {
    return { scale: maxScale, singlePage: true, pageCount: 1 };
  }

  const full = measureFn(maxScale);
  if (full && full.pageCount === 1 && full.fits) {
    return { scale: maxScale, singlePage: true, pageCount: 1, finalY: full.finalY };
  }

  // Step down from maxScale - step to minScale to pick the largest crisp single-page fit
  const stepsCount = Math.round((maxScale - minScale) / step);
  for (let i = 1; i <= stepsCount; i++) {
    const candidate = Number((maxScale - i * step).toFixed(3));
    if (candidate < minScale - 1e-6) break;
    const res = measureFn(candidate);
    if (res && res.pageCount === 1 && res.fits) {
      return { scale: candidate, singlePage: true, pageCount: 1, finalY: res.finalY };
    }
  }

  const multi = measureFn(fallbackMultiPageScale);
  return {
    scale: fallbackMultiPageScale,
    singlePage: false,
    pageCount: multi?.pageCount || 2,
    finalY: multi?.finalY,
  };
}

/**
 * Inspects a full-page letterhead image on an offscreen canvas to detect the exact
 * vertical safe zone between top header artwork and bottom footer artwork/diamonds.
 * Shared by BOTH the official PDF generator and the live HTML preview so they match 1-to-1.
 */
export async function detectLetterheadSafeZones(srcOrImgObj) {
  const dataUrl =
    typeof srcOrImgObj === 'string' ? srcOrImgObj : srcOrImgObj?.dataUrl || '';
  if (!dataUrl) {
    return { ...DEFAULT_CORPORATE_SAFE_ZONES };
  }

  const cacheKey = `${dataUrl.slice(0, 96)}:${dataUrl.length}`;
  if (safeZoneCache.has(cacheKey)) {
    return safeZoneCache.get(cacheKey);
  }

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return { ...DEFAULT_CUSTOM_LETTERHEAD_SAFE_ZONES };
  }

  const detected = await new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const natW = img.naturalWidth || 612;
        const natH = img.naturalHeight || 792;
        const cw = 240;
        const ch = Math.max(120, Math.round((cw * natH) / Math.max(natW, 1)));
        const canvas = document.createElement('canvas');
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({ ...DEFAULT_CUSTOM_LETTERHEAD_SAFE_ZONES });
          return;
        }
        // Paint white first so transparent PNG regions read as clean white background
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, cw, ch);
        ctx.drawImage(img, 0, 0, cw, ch);
        const { data } = ctx.getImageData(0, 0, cw, ch);

        // Scan the exact printable text column (marginX ≈ 9.26% on Letter) with slight safety pad
        const xStart = Math.floor(cw * 0.085);
        const xEnd = Math.ceil(cw * 0.915);
        const spanW = Math.max(1, xEnd - xStart);
        const rowInkRatios = new Array(ch);

        for (let y = 0; y < ch; y++) {
          let inkCount = 0;
          const rowOffset = y * cw * 4;
          for (let x = xStart; x < xEnd; x++) {
            const idx = rowOffset + x * 4;
            const r = data[idx];
            const g = data[idx + 1];
            const b = data[idx + 2];
            const a = data[idx + 3];
            // Ignore near-white pixels & very faint watermarks; catch real logos, text & colored artwork
            if (a >= 30 && (r < 228 || g < 228 || b < 228)) {
              inkCount++;
            }
          }
          rowInkRatios[y] = inkCount / spanW;
        }

        resolve(computeSafeZonesFromRowInkRatios(rowInkRatios));
      } catch {
        resolve({ ...DEFAULT_CUSTOM_LETTERHEAD_SAFE_ZONES });
      }
    };
    img.onerror = () => resolve({ ...DEFAULT_CUSTOM_LETTERHEAD_SAFE_ZONES });
    img.src = dataUrl;
  });

  safeZoneCache.set(cacheKey, detected);
  return detected;
}

async function loadImageAsDataUrl(src) {
  if (!src) return null;
  if (typeof src === 'string' && src.startsWith('data:image/')) {
    return await getImageDimensions(src);
  }
  if (typeof window === 'undefined') return null;
  try {
    const res = await fetch(src);
    if (!res.ok) return null;
    const blob = await res.blob();
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    return await getImageDimensions(dataUrl);
  } catch {
    return null;
  }
}

function getImageDimensions(dataUrl) {
  return new Promise((resolve) => {
    if (typeof Image === 'undefined') {
      resolve({ dataUrl, width: 300, height: 100 });
      return;
    }
    const img = new Image();
    img.onload = () =>
      resolve({
        dataUrl,
        width: img.naturalWidth || 300,
        height: img.naturalHeight || 100,
      });
    img.onerror = () => resolve({ dataUrl, width: 300, height: 100 });
    img.src = dataUrl;
  });
}

function stripWhiteBackgroundToTransparentPng(imgObj) {
  if (typeof document === 'undefined' || !imgObj?.dataUrl) return Promise.resolve(imgObj);
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const w = img.naturalWidth || imgObj.width || 300;
        const h = img.naturalHeight || imgObj.height || 100;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        const imageData = ctx.getImageData(0, 0, w, h);
        const d = imageData.data;
        for (let i = 0; i < d.length; i += 4) {
          const r = d[i];
          const g = d[i + 1];
          const b = d[i + 2];
          // Turn near-white background pixels transparent cleanly
          if (r > 235 && g > 235 && b > 235) {
            d[i + 3] = 0;
          } else if (r > 210 && g > 210 && b > 210) {
            const avg = (r + g + b) / 3;
            d[i + 3] = Math.round(((235 - avg) / 25) * d[i + 3]);
          }
        }
        ctx.putImageData(imageData, 0, 0);
        resolve({
          dataUrl: canvas.toDataURL('image/png'),
          width: w,
          height: h,
        });
      } catch {
        resolve(imgObj);
      }
    };
    img.onerror = () => resolve(imgObj);
    img.src = imgObj.dataUrl;
  });
}

function detectJsPdfImgFormat(dataUrl = '') {
  if (/^data:image\/jpe?g/i.test(dataUrl)) return 'JPEG';
  if (/^data:image\/webp/i.test(dataUrl)) return 'WEBP';
  return 'PNG';
}

const fmtMoney = (v) =>
  `$${Number(v || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

async function renderOfficialCustomsLetterDoc(params = {}) {
  const { jsPDF } = await import('jspdf');
  const m = buildCustomsLetterModel(params);
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'letter', // 215.9 x 279.4 mm
  });

  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const marginX = 20;
  const contentW = pageW - marginX * 2;

  // 1. Official Letterhead (either custom full-page stationery image OR corporate logo header + footer)
  const bgImg = m.importer.letterheadBgDataUrl
    ? await loadImageAsDataUrl(m.importer.letterheadBgDataUrl)
    : null;
  const logoImg = !bgImg
    ? await loadImageAsDataUrl(m.importer.letterheadLogoUrl || '/greenland-logo.png')
    : null;
  const rawSigImg = m.importer.signatureDataUrl
    ? await loadImageAsDataUrl(m.importer.signatureDataUrl)
    : null;
  const sigImg = rawSigImg ? await stripWhiteBackgroundToTransparentPng(rawSigImg) : null;

  // Automatically detect exact white safe zone between header & footer graphics of the uploaded letterhead
  const safeZones = bgImg?.dataUrl
    ? await detectLetterheadSafeZones(bgImg)
    : DEFAULT_CORPORATE_SAFE_ZONES;

  const topSafeMm = Number((safeZones.topRatio * pageH).toFixed(2));
  const bottomSafeMm = Number((safeZones.bottomRatio * pageH).toFixed(2));
  // Because topSafeMm already clears top letterhead artwork, right edge aligns cleanly with marginX
  const dateRightEdgeX = pageW - marginX;

  const drawLetterhead = () => {
    if (bgImg?.dataUrl) {
      doc.addImage(bgImg.dataUrl, detectJsPdfImgFormat(bgImg.dataUrl), 0, 0, pageW, pageH);
      return topSafeMm;
    }

    // Corporate Header
    if (logoImg?.dataUrl) {
      const maxLogoH = 15;
      const ratio = logoImg.width / Math.max(logoImg.height, 1);
      const drawW = Math.min(48, maxLogoH * ratio);
      const drawH = drawW / Math.max(ratio, 0.1);
      doc.addImage(
        logoImg.dataUrl,
        detectJsPdfImgFormat(logoImg.dataUrl),
        marginX,
        11,
        drawW,
        drawH
      );
    } else {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13);
      doc.setTextColor(106, 154, 4);
      doc.text(m.importer.name, marginX, 18);
    }

    // Right corporate block
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(30, 41, 59);
    doc.text(m.importer.name, pageW - marginX, 14, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(`RFC: ${m.importer.rfc}`, pageW - marginX, 18, { align: 'right' });
    if (m.importer.phone || m.importer.email) {
      doc.text(
        [m.importer.phone, m.importer.email].filter(Boolean).join('  |  '),
        pageW - marginX,
        22,
        { align: 'right' }
      );
    }

    // Brand accent bar
    doc.setDrawColor(106, 154, 4);
    doc.setLineWidth(0.7);
    doc.line(marginX, 27.5, pageW - marginX, 27.5);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(marginX, 28.5, pageW - marginX, 28.5);

    // Corporate Footer
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.line(marginX, pageH - 18, pageW - marginX, pageH - 18);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    const footerLines = doc.splitTextToSize(
      `${m.importer.name} · RFC ${m.importer.rfc} · ${m.importer.address}`,
      contentW
    );
    doc.text(footerLines, pageW / 2, pageH - 13.5, { align: 'center' });

    doc.setTextColor(15, 23, 42);
    return topSafeMm;
  };

  // Unified 2-pass layout engine: pass 1 (dryRun: true) measures exact height & page count;
  // pass 2 (dryRun: false) draws with the exact optimal typography scale so NO text or
  // signature ever collides with the letterhead header or footer.
  const runLayoutPass = (scale = 1.0, { dryRun = false } = {}) => {
    const s = (v) => v * scale;
    let pageCount = 1;
    let y = dryRun ? topSafeMm : drawLetterhead();

    const startNextPage = () => {
      pageCount += 1;
      if (!dryRun) {
        doc.addPage();
        y = drawLetterhead();
      } else {
        y = topSafeMm;
      }
    };

    const ensureSpace = (neededMm) => {
      if (y + neededMm > bottomSafeMm && y > topSafeMm + 1) {
        startNextPage();
      }
    };

    const writeParagraph = (
      text,
      {
        fontSize = 9.4,
        bold = false,
        gapAfter = 3.0,
        align = 'left',
        lineHeight = 4.2,
        rightX = null,
      } = {}
    ) => {
      const fSize = s(fontSize);
      const lH = s(lineHeight);
      const gAfter = s(gapAfter);
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setFontSize(fSize);
      const lines = doc.splitTextToSize(String(text || ''), contentW);
      const blockH = lines.length * lH;
      ensureSpace(blockH);
      if (!dryRun) {
        doc.setTextColor(15, 23, 42);
        if (align === 'right') {
          doc.text(lines, rightX ?? pageW - marginX, y, { align: 'right' });
        } else if (align === 'center') {
          doc.text(lines, pageW / 2, y, { align: 'center' });
        } else {
          doc.text(lines, marginX, y, {
            maxWidth: contentW,
            align: align === 'justify' ? 'justify' : 'left',
          });
        }
      }
      y += blockH + gAfter;
    };

    const writeKeyValue = (
      label,
      value,
      { fontSize = 9.0, lineHeight = 3.85, gapAfter = 0.8 } = {}
    ) => {
      const fSize = s(fontSize);
      const lH = s(lineHeight);
      const gAfter = s(gapAfter);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(fSize);
      const labelStr = `${label} `;
      const labelW = doc.getTextWidth(labelStr);
      const restW = Math.max(contentW - labelW, 40);
      doc.setFont('helvetica', 'normal');
      const valLines = doc.splitTextToSize(String(value || '—'), restW);
      const blockH = valLines.length * lH;
      ensureSpace(blockH);

      if (!dryRun) {
        doc.setTextColor(15, 23, 42);
        doc.setFont('helvetica', 'bold');
        doc.text(labelStr, marginX, y);
        doc.setFont('helvetica', 'normal');
        doc.text(valLines[0] || '', marginX + labelW, y);
        for (let i = 1; i < valLines.length; i++) {
          y += lH;
          doc.text(valLines[i], marginX, y);
        }
        y += lH + gAfter;
      } else {
        y += blockH + gAfter;
      }
    };

    const drawSignatureBlock = ({
      showAtentamente = false,
      showLine = false,
      includeRepRfc = false,
      compact = false,
    } = {}) => {
      const topLead = s(compact ? 0.8 : 1.5);
      const atentamenteH = showAtentamente ? s(compact ? 3.2 : 4.2) : 0;

      let sigDrawW = 0;
      let sigDrawH = 0;
      let sigBlockH = 0;
      if (sigImg?.dataUrl) {
        const sigMaxH = s(compact ? 14.5 : 17.5);
        const ratio = sigImg.width / Math.max(sigImg.height, 1);
        sigDrawW = Math.min(s(compact ? 40 : 46), sigMaxH * ratio);
        sigDrawH = sigDrawW / Math.max(ratio, 0.1);
        sigBlockH = sigDrawH + s(compact ? 1.0 : 1.4);
      } else {
        sigBlockH = s(compact ? 9.5 : 11.5);
      }

      const lineH = showLine ? s(compact ? 3.2 : 3.8) : 0;
      const nameH = s(compact ? 3.3 : 3.8);
      const rfcH = includeRepRfc && m.importer.legalRepRfc ? s(compact ? 3.2 : 3.8) : 0;
      const roleH = s(compact ? 3.2 : 3.8);
      const totalNeeded = topLead + atentamenteH + sigBlockH + lineH + nameH + rfcH + roleH;

      // Keep the entire signature block atomic so it NEVER splits or touches the letterhead footer
      ensureSpace(totalNeeded);

      y += topLead;
      if (showAtentamente) {
        if (!dryRun) {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(s(compact ? 8.6 : 9.2));
          doc.setTextColor(15, 23, 42);
          doc.text('ATENTAMENTE', pageW / 2, y, { align: 'center' });
        }
        y += atentamenteH;
      }

      if (sigImg?.dataUrl) {
        if (!dryRun) {
          doc.addImage(
            sigImg.dataUrl,
            detectJsPdfImgFormat(sigImg.dataUrl),
            (pageW - sigDrawW) / 2,
            y,
            sigDrawW,
            sigDrawH
          );
        }
        y += sigBlockH;
      } else {
        y += sigBlockH;
      }

      if (showLine) {
        if (!dryRun) {
          doc.setDrawColor(71, 85, 105);
          doc.setLineWidth(0.3);
          doc.line(pageW / 2 - s(34), y, pageW / 2 + s(34), y);
        }
        y += lineH;
      }

      if (!dryRun) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(s(compact ? 8.8 : 9.2));
        doc.setTextColor(15, 23, 42);
        doc.text(m.importer.legalRepName, pageW / 2, y, { align: 'center' });
      }
      y += nameH;

      if (includeRepRfc && m.importer.legalRepRfc) {
        if (!dryRun) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(s(compact ? 8.2 : 8.8));
          doc.setTextColor(15, 23, 42);
          doc.text(m.importer.legalRepRfc, pageW / 2, y, { align: 'center' });
        }
        y += rfcH;
      }

      if (!dryRun) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(s(compact ? 8.2 : 8.8));
        doc.setTextColor(15, 23, 42);
        doc.text(`Representante Legal de ${m.importer.name}`, pageW / 2, y, { align: 'center' });
      }
      y += roleH;
    };

    if (m.letterType === 'carta_318') {
      writeParagraph(m.dateLine, { align: 'right', rightX: dateRightEdgeX, fontSize: 9.4, lineHeight: 4.1, gapAfter: 3.2 });
      writeParagraph('AGENCIA NACIONAL DE ADUANAS DE MEXICO', { bold: true, fontSize: 9.4, lineHeight: 4.1, gapAfter: 0.45 });
      writeParagraph('SECRETARIA DE HACIENDA Y CREDITO PUBLICO', { bold: true, fontSize: 9.4, lineHeight: 4.1, gapAfter: 0.45 });
      writeParagraph(m.customsOffice.titular, { bold: true, fontSize: 9.4, lineHeight: 4.1, gapAfter: 0.45 });
      writeParagraph(m.customsOffice.cargo, { bold: true, fontSize: 9.4, lineHeight: 4.1, gapAfter: 0.45 });
      writeParagraph('PRESENTE', { bold: true, fontSize: 9.4, lineHeight: 4.1, gapAfter: 3.6 });

      writeParagraph(
        `Yo ${m.importer.legalRepName} en mi carácter de representante legal de la empresa ${m.importer.name} con RFC: ${m.importer.rfc} domicilio fiscal ubicado en ${m.importer.address} comparezco y expongo bajo protesta de decir verdad`,
        { align: 'justify', fontSize: 9.2, lineHeight: 4.0, gapAfter: 3.2 }
      );

      writeParagraph(
        'Traducción y desglose conforme al Art 65 y Art 36-A fracción I de la Ley Aduanera en Vigor y Regla 3.1.8 de las Reglas Generales de Comercio Exterior vigentes:',
        { bold: true, fontSize: 9.2, lineHeight: 4.0, gapAfter: 3.2 }
      );

      const kvOpts = { fontSize: 9.0, lineHeight: 3.85, gapAfter: 0.8 };
      writeKeyValue('Importador:', m.importer.name, kvOpts);
      writeKeyValue('Domicilio fiscal:', `${m.importer.address}.`, kvOpts);
      writeKeyValue('RFC:', m.importer.rfc, kvOpts);
      writeKeyValue('Factura Comercial No:', `${m.invoiceNumber} de fecha: ${m.invoiceDate}`, kvOpts);
      if (m.includePo) {
        writeKeyValue('Orden de Compra (PO):', m.poNumber, kvOpts);
      }
      writeKeyValue('Proveedor:', m.supplier.name, kvOpts);
      writeKeyValue('Domicilio:', `${m.supplier.address}.`, kvOpts);
      writeKeyValue('Tax ID:', m.supplier.taxId, kvOpts);
      writeKeyValue('Origen:', m.originCountry, kvOpts);
      writeKeyValue('Incoterm:', m.incoterm, kvOpts);
      writeKeyValue('Marca:', m.brand, kvOpts);
      writeKeyValue('UMC:', m.umc, kvOpts);
      writeKeyValue('Fletes:', `${fmtMoney(m.fleteUsd)} USD`, kvOpts);
      writeKeyValue('Seguro:', `${fmtMoney(m.seguroUsd)} USD`, kvOpts);

      y += s(1.8);
      writeParagraph('Declaro bajo protesta de decir verdad:', { bold: true, fontSize: 9.2, lineHeight: 4.0, gapAfter: 1.6 });
      if (m.extraNote318) {
        writeParagraph(m.extraNote318, { align: 'justify', fontSize: 8.9, lineHeight: 3.8, gapAfter: 2.0 });
      }
      writeParagraph('Sin más por el momento protesto lo necesario', { fontSize: 9.2, lineHeight: 4.0, gapAfter: 3.0 });
      drawSignatureBlock({ showAtentamente: false, showLine: false, includeRepRfc: false, compact: false });
    } else if (m.letterType === 'aclaratoria') {
      writeParagraph('CARTA ACLARATORIA', { bold: true, fontSize: 11.8, lineHeight: 4.8, align: 'center', gapAfter: 2.0 });
      writeParagraph(m.dateLine, { align: 'right', rightX: dateRightEdgeX, fontSize: 9.4, lineHeight: 4.1, gapAfter: 3.4 });

      writeParagraph('AGENCIA NACIONAL DE ADUANAS DE MEXICO', { bold: true, fontSize: 9.4, lineHeight: 4.1, gapAfter: 0.5 });
      writeParagraph('SECRETARIA DE HACIENDA Y CREDITO PUBLICO', { bold: true, fontSize: 9.4, lineHeight: 4.1, gapAfter: 0.5 });
      writeParagraph(m.customsOffice.titular, { bold: true, fontSize: 9.4, lineHeight: 4.1, gapAfter: 0.5 });
      writeParagraph(m.customsOffice.cargo, { bold: true, fontSize: 9.4, lineHeight: 4.1, gapAfter: 0.5 });
      writeParagraph('P r e s e n t e.', { bold: true, fontSize: 9.4, lineHeight: 4.1, gapAfter: 4.2 });

      writeParagraph(
        `${m.importer.legalRepTitlePrefix ? `${m.importer.legalRepTitlePrefix} ` : ''}${m.importer.legalRepName}, representante legal de la empresa ${m.importer.name} con RFC ${m.importer.rfc} y con domicilio fiscal en ${m.importer.address} así como para oír y recibir todo tipo de notificaciones con número de teléfono ${m.importer.phone}, con personalidad que acredito bajo ${m.importer.notaryDeed} y con correo electrónico ${m.importer.email}, comparezco ante Ud para hacer de su conocimiento lo siguiente:`,
        { align: 'justify', fontSize: 9.3, lineHeight: 4.2, gapAfter: 4.0 }
      );

      writeKeyValue('Factura:', m.invoiceNumber);
      if (m.includePo) {
        writeKeyValue('Orden de Compra (PO):', m.poNumber);
      }
      writeKeyValue('Proveedor:', m.supplier.name);

      y += s(1.8);
      writeParagraph('Así mismo que estamos importando:', { fontSize: 9.3, lineHeight: 4.1, gapAfter: 2.0 });
      writeKeyValue('FRACCION:', m.clarification.fraction);
      writeKeyValue('DESCRIPCION:', m.clarification.description);
      writeParagraph(`Mismos que se encuentran sujetos a ${m.clarification.nomFull}`, {
        bold: true,
        fontSize: 9.3,
        lineHeight: 4.1,
        gapAfter: 3.5,
      });

      writeParagraph(
        `El presente es con el fin de aclarar que nuestro producto no se encuentra sujeto a dicha ${m.clarification.nomShort} toda vez que ${m.clarification.reason}.`,
        { align: 'justify', fontSize: 9.3, lineHeight: 4.1, gapAfter: 2.8 }
      );
      writeParagraph(`Así mismo que el uso del producto es: ${m.clarification.use}`, {
        bold: true,
        fontSize: 9.3,
        lineHeight: 4.1,
        gapAfter: 3.5,
      });
      writeParagraph(
        'Sin más por el momento me reitero a sus órdenes para cualquier duda o aclaración.',
        { fontSize: 9.3, lineHeight: 4.1, gapAfter: 3.5 }
      );

      drawSignatureBlock({ showAtentamente: true, showLine: false, includeRepRfc: false, compact: false });
    } else {
      // Carta de No Previo (adaptive typography + multi-line wrapping table + safe pagination)
      const npPara = { fontSize: 8.1, lineHeight: 3.45, align: 'justify', gapAfter: 1.8 };
      writeParagraph(m.dateLine, { align: 'right', rightX: dateRightEdgeX, fontSize: 8.8, lineHeight: 3.6, gapAfter: 1.8 });
      writeParagraph(`A.A. ${m.broker.name}`, { bold: true, fontSize: 8.8, lineHeight: 3.6, gapAfter: 0.4 });
      writeParagraph(`Patente ${m.broker.patent}`, { bold: true, fontSize: 8.8, lineHeight: 3.6, gapAfter: 2.2 });

      writeParagraph(
        `${m.importer.name} representada por ${m.importer.legalRepName} con domicilio fiscal ubicado en: ${m.importer.address} y RFC: ${m.importer.rfc} acreditando conforme el artículo 19 del Código Fiscal de la Federación mediante ${m.importer.notaryDeed} Por medio del presente expongo la siguiente solicitud: En relación con el despacho aduanero de IMPORTACION que le hemos encomendado por la ${m.customsOffice.label} de la mercancía amparada por las facturas números:`,
        { ...npPara, gapAfter: 2.2 }
      );

      // Table: FACTURA | DESCRIPCION | VALOR USD (supports wrapped descriptions & clean page breaks)
      const col1W = 36;
      const col3W = 40;
      const col2W = contentW - col1W - col3W;
      const headerRowH = s(5.6);
      const cellFontSize = s(7.6);
      const cellLineH = s(3.25);
      const cellPadV = s(1.3);

      const drawTableHeader = () => {
        ensureSpace(headerRowH * 2);
        if (!dryRun) {
          doc.setFillColor(248, 250, 252);
          doc.setDrawColor(51, 65, 85);
          doc.setLineWidth(0.25);
          doc.rect(marginX, y, col1W, headerRowH, 'FD');
          doc.rect(marginX + col1W, y, col2W, headerRowH, 'FD');
          doc.rect(marginX + col1W + col2W, y, col3W, headerRowH, 'FD');

          doc.setFont('helvetica', 'bold');
          doc.setFontSize(s(7.8));
          doc.setTextColor(15, 23, 42);
          const textY = y + headerRowH / 2 + s(1.1);
          doc.text('FACTURA', marginX + col1W / 2, textY, { align: 'center' });
          doc.text('DESCRIPCION', marginX + col1W + col2W / 2, textY, { align: 'center' });
          doc.text('VALOR USD', marginX + col1W + col2W + col3W / 2, textY, { align: 'center' });
        }
        y += headerRowH;
      };

      drawTableHeader();

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(cellFontSize);
      for (const row of m.noPrevioRows) {
        const invLines = doc.splitTextToSize(String(row.factura || '—'), col1W - 3);
        const descLines = doc.splitTextToSize(String(row.descripcion || '—'), col2W - 4);
        const maxLines = Math.max(1, invLines.length, descLines.length);
        const dynRowH = Math.max(headerRowH, maxLines * cellLineH + cellPadV * 2);

        if (y + dynRowH > bottomSafeMm && y > topSafeMm + 1) {
          startNextPage();
          drawTableHeader();
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(cellFontSize);
        }

        if (!dryRun) {
          doc.setDrawColor(51, 65, 85);
          doc.setLineWidth(0.25);
          doc.rect(marginX, y, col1W, dynRowH);
          doc.rect(marginX + col1W, y, col2W, dynRowH);
          doc.rect(marginX + col1W + col2W, y, col3W, dynRowH);

          doc.setTextColor(15, 23, 42);
          const centerY = y + dynRowH / 2 + s(1.0);
          const invStartY = y + (dynRowH - invLines.length * cellLineH) / 2 + cellLineH * 0.78;
          const descStartY = y + (dynRowH - descLines.length * cellLineH) / 2 + cellLineH * 0.78;

          doc.text(invLines, marginX + col1W / 2, invStartY, { align: 'center' });
          doc.text(descLines, marginX + col1W + 2.0, descStartY);
          doc.text(fmtMoney(row.valorUsd), marginX + col1W + col2W + col3W / 2, centerY, {
            align: 'center',
          });
        }
        y += dynRowH;
      }

      // Total box ONLY under VALOR USD column (exact match to official template)
      ensureSpace(headerRowH + s(2.6));
      if (!dryRun) {
        doc.setDrawColor(51, 65, 85);
        doc.setLineWidth(0.25);
        doc.rect(marginX + col1W + col2W, y, col3W, headerRowH);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(cellFontSize);
        doc.setTextColor(15, 23, 42);
        doc.text(
          `TOTAL: ${fmtMoney(m.noPrevioTotalUsd)} USD`,
          marginX + col1W + col2W + col3W / 2,
          y + headerRowH / 2 + s(1.0),
          { align: 'center' }
        );
      }
      y += headerRowH + s(2.6);

      writeParagraph(
        `Corresponden a la mercancía importada en los siguientes contenedores: ${m.containerList}, amparados con el B/L Máster // House: ${m.blNumber}${m.includePo ? ` (Orden de Compra: ${m.poNumber})` : ''}.`,
        npPara
      );

      writeParagraph(
        'En virtud de que la naturaleza y características de esas mercancías no hace factible realizar la manipulación necesaria para llevar a cabo un reconocimiento previo de las mismas sin que con ello se le ocasionen daños tanto al producto como a su empaque, a través de la presente solicitamos y autorizamos a usted lleve a cabo el trámite de dicha IMPORTACION siguiendo las instrucciones que a continuación detallamos:',
        npPara
      );

      writeParagraph(
        'Deberá efectuar el despacho de esos contenedores SIN EFECTUARLES RECONOCIMIENTO PREVIO, en el entendido de que, mi representada reconoce que usted y su personal al seguir esta instrucción no podrán corroborar físicamente que las cantidades de mercancías y sus descripciones detalladas en las facturas corresponden a las que vienen contenidas en los bultos, ni que los números de identificación individual que le proporcionamos en el listado corresponden total o parcialmente en efecto a los que vienen señalados en las mercancías cuyo despacho le hemos encomendado, misma situación con los sellos de los contenedores asignados desde origen y que no pueden ser corroborados por dicha instrucción de no realizar reconocimiento previo.',
        npPara
      );

      writeParagraph(
        'Se expresa pleno conocimiento de que ustedes como mi agente aduanal autorizado mediante encargo conferido se acogen a los beneficios de excluyentes de responsabilidad expresados en el artículo 54 de la Ley Aduanera en vigor.',
        npPara
      );

      writeParagraph(
        'En este sentido, le manifiesto que conozco las consecuencias legales que pudieran generarse de existir diferencias entre las mercancías declaradas en los documentos y aquellas que físicamente se presenten al despacho, así como los gastos inherentes al contenedor, motivo por el cual, la empresa que represento asume cualquier responsabilidad de carácter económico o legal que de tal inexactitud se pudiera generar, dentro de lo cual se incluye nuestro compromiso de efectuar el pago de las multas y omisión de contribuciones que llegaran a imponerse.',
        npPara
      );

      writeParagraph('Sin más por el momento quedo de usted.', { fontSize: 8.1, lineHeight: 3.45, gapAfter: 1.4 });
      drawSignatureBlock({ showAtentamente: true, showLine: true, includeRepRfc: true, compact: true });
    }

    return {
      pageCount,
      finalY: y,
      fits: pageCount === 1 && y <= bottomSafeMm,
    };
  };

  // Pass 1: Measure & pick largest crisp scale that fits cleanly inside [topSafeMm, bottomSafeMm]
  const chosen = chooseOptimalLetterScale(
    (candidateScale) => runLayoutPass(candidateScale, { dryRun: true }),
    { minScale: 0.74, maxScale: 1.0, step: 0.02, fallbackMultiPageScale: 0.92 }
  );

  // Pass 2: Render official PDF with chosen optimal scale (guaranteed zero overlap with header/footer)
  runLayoutPass(chosen.scale, { dryRun: false });

  const fileSlugMap = {
    carta_318: 'Carta_Regla_3_1_8',
    no_previo: 'Carta_No_Previo',
    aclaratoria: 'Carta_Aclaratoria_NOM',
  };
  const safeInv = String(m.invoiceNumber || m.poNumber || 'Operacion').replace(/[^A-Za-z0-9_-]/g, '_');
  const fileName = `${fileSlugMap[m.letterType] || 'Carta_Aduanal'}_${safeInv}.pdf`;
  return { doc, fileName, layoutMeta: { ...chosen, topSafeMm, bottomSafeMm, safeZones } };
}

export async function downloadOfficialCustomsLetterPdf(params = {}) {
  const { doc, fileName } = await renderOfficialCustomsLetterDoc(params);
  doc.save(fileName);
  return fileName;
}

export async function buildOfficialCustomsLetterPdf(params = {}) {
  const { doc, fileName } = await renderOfficialCustomsLetterDoc(params);
  const arrayBuffer = doc.output('arraybuffer');
  return {
    fileName,
    mimeType: 'application/pdf',
    bytes: new Uint8Array(arrayBuffer),
  };
}
