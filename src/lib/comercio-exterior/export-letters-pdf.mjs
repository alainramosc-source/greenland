import { buildCustomsLetterModel } from './operation-ambiente.mjs';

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

  const drawLetterhead = () => {
    if (bgImg?.dataUrl) {
      doc.addImage(bgImg.dataUrl, detectJsPdfImgFormat(bgImg.dataUrl), 0, 0, pageW, pageH);
      return 41;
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
    return 36;
  };

  let y = drawLetterhead();
  const maxBodyY = bgImg?.dataUrl ? pageH - 36 : pageH - 24;
  // Keep right-aligned date line clear of top-right diagonal letterhead graphics
  const dateRightEdgeX = bgImg?.dataUrl ? pageW - 38 : pageW - marginX;

  const ensureSpace = (neededMm) => {
    if (y + neededMm > maxBodyY) {
      doc.addPage();
      y = drawLetterhead();
    }
  };

  const writeParagraph = (
    text,
    { fontSize = 9.5, bold = false, gapAfter = 3.2, align = 'left', lineHeight = 4.4, rightX = null } = {}
  ) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(fontSize);
    doc.setTextColor(15, 23, 42);
    const lines = doc.splitTextToSize(String(text || ''), contentW);
    ensureSpace(lines.length * lineHeight + gapAfter);
    if (align === 'right') {
      doc.text(lines, rightX ?? pageW - marginX, y, { align: 'right' });
    } else if (align === 'center') {
      doc.text(lines, pageW / 2, y, { align: 'center' });
    } else {
      doc.text(lines, marginX, y, { maxWidth: contentW, align: align === 'justify' ? 'justify' : 'left' });
    }
    y += lines.length * lineHeight + gapAfter;
  };

  const writeKeyValue = (label, value, { fontSize = 9.0, lineHeight = 3.9, gapAfter = 0.8 } = {}) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(fontSize);
    const labelStr = `${label} `;
    const labelW = doc.getTextWidth(labelStr);
    const restW = Math.max(contentW - labelW, 40);
    doc.setFont('helvetica', 'normal');
    const valLines = doc.splitTextToSize(String(value || '—'), restW);
    ensureSpace(valLines.length * lineHeight + gapAfter);

    doc.setFont('helvetica', 'bold');
    doc.text(labelStr, marginX, y);
    doc.setFont('helvetica', 'normal');
    doc.text(valLines[0] || '', marginX + labelW, y);
    for (let i = 1; i < valLines.length; i++) {
      y += lineHeight;
      doc.text(valLines[i], marginX, y);
    }
    y += lineHeight + gapAfter;
  };

  const drawSignatureBlock = ({
    showAtentamente = false,
    showLine = false,
    includeRepRfc = false,
    compact = false,
  } = {}) => {
    const needed =
      (showAtentamente ? (compact ? 4 : 5) : 0) +
      (includeRepRfc ? (compact ? 3.5 : 4) : 0) +
      (compact ? 22 : 27);
    ensureSpace(needed);
    y += compact ? 0.8 : 1.5;
    if (showAtentamente) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(compact ? 8.6 : 9.2);
      doc.text('ATENTAMENTE', pageW / 2, y, { align: 'center' });
      y += compact ? 2.5 : 3.5;
    }

    if (sigImg?.dataUrl) {
      const sigMaxH = compact ? 14.5 : 17.5;
      const ratio = sigImg.width / Math.max(sigImg.height, 1);
      const drawW = Math.min(compact ? 40 : 46, sigMaxH * ratio);
      const drawH = drawW / Math.max(ratio, 0.1);
      doc.addImage(
        sigImg.dataUrl,
        detectJsPdfImgFormat(sigImg.dataUrl),
        (pageW - drawW) / 2,
        y,
        drawW,
        drawH
      );
      y += drawH + (compact ? 0.8 : 1.2);
    } else {
      y += compact ? 10 : 12;
    }

    if (showLine) {
      doc.setDrawColor(71, 85, 105);
      doc.setLineWidth(0.3);
      doc.line(pageW / 2 - 34, y, pageW / 2 + 34, y);
      y += compact ? 3.2 : 3.8;
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(compact ? 8.8 : 9.2);
    doc.text(m.importer.legalRepName, pageW / 2, y, { align: 'center' });
    y += compact ? 3.3 : 3.8;

    if (includeRepRfc && m.importer.legalRepRfc) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(compact ? 8.2 : 8.8);
      doc.text(m.importer.legalRepRfc, pageW / 2, y, { align: 'center' });
      y += compact ? 3.2 : 3.8;
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(compact ? 8.2 : 8.8);
    doc.text(`Representante Legal de ${m.importer.name}`, pageW / 2, y, { align: 'center' });
    y += compact ? 3 : 4;
  };

  if (m.letterType === 'carta_318') {
    writeParagraph(m.dateLine, { align: 'right', rightX: dateRightEdgeX, fontSize: 9.4, lineHeight: 4.1, gapAfter: 3.5 });
    writeParagraph('AGENCIA NACIONAL DE ADUANAS DE MEXICO', { bold: true, fontSize: 9.4, lineHeight: 4.1, gapAfter: 0.5 });
    writeParagraph('SECRETARIA DE HACIENDA Y CREDITO PUBLICO', { bold: true, fontSize: 9.4, lineHeight: 4.1, gapAfter: 0.5 });
    writeParagraph(m.customsOffice.titular, { bold: true, fontSize: 9.4, lineHeight: 4.1, gapAfter: 0.5 });
    writeParagraph(m.customsOffice.cargo, { bold: true, fontSize: 9.4, lineHeight: 4.1, gapAfter: 0.5 });
    writeParagraph('PRESENTE', { bold: true, fontSize: 9.4, lineHeight: 4.1, gapAfter: 4.0 });

    writeParagraph(
      `Yo ${m.importer.legalRepName} en mi carácter de representante legal de la empresa ${m.importer.name} con RFC: ${m.importer.rfc} domicilio fiscal ubicado en ${m.importer.address} comparezco y expongo bajo protesta de decir verdad`,
      { align: 'justify', fontSize: 9.2, lineHeight: 4.0, gapAfter: 3.5 }
    );

    writeParagraph(
      'Traducción y desglose conforme al Art 65 y Art 36-A fracción I de la Ley Aduanera en Vigor y Regla 3.1.8 de las Reglas Generales de Comercio Exterior vigentes:',
      { bold: true, fontSize: 9.2, lineHeight: 4.0, gapAfter: 3.5 }
    );

    const kvOpts = { fontSize: 9.0, lineHeight: 3.85, gapAfter: 0.85 };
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

    y += 2.0;
    writeParagraph('Declaro bajo protesta de decir verdad:', { bold: true, fontSize: 9.2, lineHeight: 4.0, gapAfter: 1.8 });
    if (m.extraNote318) {
      writeParagraph(m.extraNote318, { align: 'justify', fontSize: 8.9, lineHeight: 3.8, gapAfter: 2.2 });
    }
    writeParagraph('Sin más por el momento protesto lo necesario', { fontSize: 9.2, lineHeight: 4.0, gapAfter: 3.5 });
    drawSignatureBlock({ showAtentamente: false, showLine: false, includeRepRfc: false, compact: false });
  } else if (m.letterType === 'aclaratoria') {
    writeParagraph('CARTA ACLARATORIA', { bold: true, fontSize: 12, align: 'center', gapAfter: 2 });
    writeParagraph(m.dateLine, { align: 'right', rightX: dateRightEdgeX, fontSize: 9.5, gapAfter: 4 });

    writeParagraph('AGENCIA NACIONAL DE ADUANAS DE MEXICO', { bold: true, fontSize: 9.5, gapAfter: 0.6 });
    writeParagraph('SECRETARIA DE HACIENDA Y CREDITO PUBLICO', { bold: true, fontSize: 9.5, gapAfter: 0.6 });
    writeParagraph(m.customsOffice.titular, { bold: true, fontSize: 9.5, gapAfter: 0.6 });
    writeParagraph(m.customsOffice.cargo, { bold: true, fontSize: 9.5, gapAfter: 0.6 });
    writeParagraph('P r e s e n t e.', { bold: true, fontSize: 9.5, gapAfter: 5 });

    writeParagraph(
      `${m.importer.legalRepTitlePrefix ? `${m.importer.legalRepTitlePrefix} ` : ''}${m.importer.legalRepName}, representante legal de la empresa ${m.importer.name} con RFC ${m.importer.rfc} y con domicilio fiscal en ${m.importer.address} así como para oír y recibir todo tipo de notificaciones con número de teléfono ${m.importer.phone}, con personalidad que acredito bajo ${m.importer.notaryDeed} y con correo electrónico ${m.importer.email}, comparezco ante Ud para hacer de su conocimiento lo siguiente:`,
      { align: 'justify', gapAfter: 4.5 }
    );

    writeKeyValue('Factura:', m.invoiceNumber);
    if (m.includePo) {
      writeKeyValue('Orden de Compra (PO):', m.poNumber);
    }
    writeKeyValue('Proveedor:', m.supplier.name);

    y += 2;
    writeParagraph('Así mismo que estamos importando:', { gapAfter: 2.5 });
    writeKeyValue('FRACCION:', m.clarification.fraction);
    writeKeyValue('DESCRIPCION:', m.clarification.description);
    writeParagraph(`Mismos que se encuentran sujetos a ${m.clarification.nomFull}`, {
      bold: true,
      gapAfter: 4,
    });

    writeParagraph(
      `El presente es con el fin de aclarar que nuestro producto no se encuentra sujeto a dicha ${m.clarification.nomShort} toda vez que ${m.clarification.reason}.`,
      { align: 'justify', gapAfter: 3 }
    );
    writeParagraph(`Así mismo que el uso del producto es: ${m.clarification.use}`, {
      bold: true,
      gapAfter: 4,
    });
    writeParagraph(
      'Sin más por el momento me reitero a sus órdenes para cualquier duda o aclaración.',
      { gapAfter: 4 }
    );

    drawSignatureBlock({ showAtentamente: true, showLine: false, includeRepRfc: false });
  } else {
    // Carta de No Previo (compact typography so multi-line invoice table + full signature always fit cleanly on 1 page)
    const npPara = { fontSize: 7.9, lineHeight: 3.3, align: 'justify', gapAfter: 1.7 };
    writeParagraph(m.dateLine, { align: 'right', rightX: dateRightEdgeX, fontSize: 8.8, lineHeight: 3.6, gapAfter: 1.8 });
    writeParagraph(`A.A. ${m.broker.name}`, { bold: true, fontSize: 8.8, lineHeight: 3.6, gapAfter: 0.4 });
    writeParagraph(`Patente ${m.broker.patent}`, { bold: true, fontSize: 8.8, lineHeight: 3.6, gapAfter: 2.2 });

    writeParagraph(
      `${m.importer.name} representada por ${m.importer.legalRepName} con domicilio fiscal ubicado en: ${m.importer.address} y RFC: ${m.importer.rfc} acreditando conforme el artículo 19 del Código Fiscal de la Federación mediante ${m.importer.notaryDeed} Por medio del presente expongo la siguiente solicitud: En relación con el despacho aduanero de IMPORTACION que le hemos encomendado por la ${m.customsOffice.label} de la mercancía amparada por las facturas números:`,
      { ...npPara, gapAfter: 2.2 }
    );

    // Table: FACTURA | DESCRIPCION | VALOR USD (matching official letterhead table format)
    const col1W = 36;
    const col3W = 40;
    const col2W = contentW - col1W - col3W;
    const rowH = 5.6;

    ensureSpace((m.noPrevioRows.length + 2) * rowH + 4);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(51, 65, 85);
    doc.setLineWidth(0.25);
    doc.rect(marginX, y, col1W, rowH, 'FD');
    doc.rect(marginX + col1W, y, col2W, rowH, 'FD');
    doc.rect(marginX + col1W + col2W, y, col3W, rowH, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.text('FACTURA', marginX + col1W / 2, y + 3.9, { align: 'center' });
    doc.text('DESCRIPCION', marginX + col1W + col2W / 2, y + 3.9, { align: 'center' });
    doc.text('VALOR USD', marginX + col1W + col2W + col3W / 2, y + 3.9, { align: 'center' });
    y += rowH;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    for (const row of m.noPrevioRows) {
      doc.rect(marginX, y, col1W, rowH);
      doc.rect(marginX + col1W, y, col2W, rowH);
      doc.rect(marginX + col1W + col2W, y, col3W, rowH);
      doc.text(String(row.factura || '—').slice(0, 22), marginX + col1W / 2, y + 3.9, { align: 'center' });
      doc.text(String(row.descripcion || '—').slice(0, 62), marginX + col1W + 2.2, y + 3.9);
      doc.text(fmtMoney(row.valorUsd), marginX + col1W + col2W + col3W / 2, y + 3.9, {
        align: 'center',
      });
      y += rowH;
    }

    // Total box ONLY under VALOR USD column (exact match to official template)
    doc.rect(marginX + col1W + col2W, y, col3W, rowH);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.text(
      `TOTAL: ${fmtMoney(m.noPrevioTotalUsd)} USD`,
      marginX + col1W + col2W + col3W / 2,
      y + 3.9,
      { align: 'center' }
    );
    y += rowH + 2.8;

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

    writeParagraph('Sin más por el momento quedo de usted.', { fontSize: 7.9, lineHeight: 3.3, gapAfter: 1.2 });
    drawSignatureBlock({ showAtentamente: true, showLine: true, includeRepRfc: true, compact: true });
  }

  const fileSlugMap = {
    carta_318: 'Carta_Regla_3_1_8',
    no_previo: 'Carta_No_Previo',
    aclaratoria: 'Carta_Aclaratoria_NOM',
  };
  const safeInv = String(m.invoiceNumber || m.poNumber || 'Operacion').replace(/[^A-Za-z0-9_-]/g, '_');
  const fileName = `${fileSlugMap[m.letterType] || 'Carta_Aduanal'}_${safeInv}.pdf`;
  return { doc, fileName };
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
