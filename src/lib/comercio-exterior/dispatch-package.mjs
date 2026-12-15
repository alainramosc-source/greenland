// Engine for Foreign Trade Dispatch Packages to Customs Broker (Agente Aduanal)
// Mirrors real-world executive Outlook format: Subject with //, Blue 7-col MBL/POL/POD/ETD/ETA table,
// automatic BL/revalidation status, Art. 65 LA incrementables, and Armado de Fulles/Sencillos with DESTINO column.

import { SHIPPING_LINES, inferProductCategoryLabel } from './customs-clearance.mjs';

export function parseEmailList(raw = '') {
  return String(raw || '')
    .split(/[,;\n\r]+/)
    .map((e) => e.trim())
    .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
}

function escapeHtml(str = '') {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtMoney(val) {
  const num = Number(val);
  if (!Number.isFinite(num) || num === 0) return '0.00';
  return num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const PORT_UNLOCODE_MAP = {
  '160': { locode: 'MXZLO', pod: 'MANZANILLO', city: 'Manzanillo' },
  '510': { locode: 'MXLZC', pod: 'LAZARO CARDENAS', city: 'Lázaro Cárdenas' },
  '810': { locode: 'MXATM', pod: 'ALTAMIRA', city: 'Altamira' },
  '430': { locode: 'MXVER', pod: 'VERACRUZ', city: 'Veracruz' },
  '240': { locode: 'MXNLD', pod: 'NUEVO LAREDO', city: 'Nuevo Laredo' },
  '470': { locode: 'MXMEX', pod: 'AICM', city: 'AICM' },
};

const DESTINATION_CITY_MAP = {
  VITO: 'SALTILLO',
  SLW: 'SALTILLO',
  SALTILLO: 'SALTILLO',
  ECH: 'SALTILLO',
  TL: 'TLALNEPANTLA',
  TLALNEPANTLA: 'TLALNEPANTLA',
  MRO: 'MORELIA',
  MORELIA: 'MORELIA',
  QRO: 'QUERETARO',
  ALT: 'ALTAMIRA',
};

const MONTHS_ES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

function formatDateDmy(iso = '') {
  const m = String(iso || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(iso || '—').trim() || '—';
  return `${m[3]}/${m[2]}/${m[1]}`;
}

function formatDateHumanEs(iso = '') {
  const m = String(iso || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(iso || 'próxima fecha').trim() || 'próxima fecha';
  const day = Number(m[3]);
  const monthName = MONTHS_ES[Number(m[2]) - 1] || m[2];
  return `${day} de ${monthName}`;
}

function extractOpNumberDigits(raw = '') {
  const m = String(raw || '').match(/(\d+)/);
  return m ? m[1] : '';
}

function getCarrierShortName(code = '') {
  const c = String(code || '').toUpperCase().trim();
  const shortMap = {
    WHL: 'WHL',
    WHLC: 'WHL',
    ZIMU: 'ZIM',
    ONE: 'ONE',
    ONEY: 'ONE',
    MAEU: 'MAERSK',
    MSC: 'MSC',
    MSCU: 'MSC',
    COSU: 'COSCO',
    CMDU: 'CMA CGM',
    CMAU: 'CMA CGM',
    HLCU: 'HAPAG-LLOYD',
    EGLV: 'EVERGREEN',
    OOLU: 'OOCL',
    PIL: 'PIL',
    PCIU: 'PIL',
    HDMU: 'HMM',
    YMLU: 'YANG MING',
    TSLU: 'T.S. LINES',
    CULU: 'CU LINES',
    KMTC: 'KMTC',
    SITC: 'SITC',
    SELD: 'SEA LEAD',
    APLU: 'APL',
  };
  if (shortMap[c]) return shortMap[c];
  const found = SHIPPING_LINES.find((s) => s.code === c);
  return found ? found.name.split('(')[0].trim().toUpperCase() : c || 'NAVIERA';
}

function cleanPolName(rawPort = '') {
  const s = String(rawPort || '').trim();
  if (!s) return 'POR CONFIRMAR';
  return s.split(',')[0].replace(/\s+PORT$/i, '').trim().toUpperCase();
}

function cleanImporterShortName(fullName = '') {
  return String(fullName || 'IMPORTADOR')
    .replace(/,?\s*S\.?\s*A\.?\s*DE\s*C\.?\s*V\.?/gi, '')
    .replace(/,?\s*S\.?\s*DE\s*R\.?\s*L\.?\s*DE\s*C\.?\s*V\.?/gi, '')
    .trim()
    .toUpperCase();
}

function utf8ToBase64(str = '') {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(String(str), 'utf8').toString('base64');
  }
  const bytes = new TextEncoder().encode(String(str));
  return bytesToBase64(bytes);
}

export function bytesToBase64(bytes) {
  if (!bytes) return '';
  if (typeof Buffer !== 'undefined' && Buffer.isBuffer(bytes)) {
    return bytes.toString('base64');
  }
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(arr).toString('base64');
  }
  const CHUNK = 0x8000;
  let binary = '';
  for (let i = 0; i < arr.length; i += CHUNK) {
    binary += String.fromCharCode.apply(null, arr.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

function wrapBase64(b64 = '', lineLen = 76) {
  const clean = String(b64 || '').replace(/\s+/g, '');
  const lines = [];
  for (let i = 0; i < clean.length; i += lineLen) {
    lines.push(clean.slice(i, i + lineLen));
  }
  return lines.join('\r\n');
}

function encodeRfc2047(text = '') {
  const str = String(text || '');
  if (/^[\x20-\x7E]*$/.test(str)) return str;
  return `=?UTF-8?B?${utf8ToBase64(str)}?=`;
}

function sanitizeHeaderFileName(name = 'documento.pdf') {
  return String(name || 'documento.pdf')
    .replace(/[\r\n"]/g, '')
    .replace(/[^\x20-\x7E]/g, '_')
    .trim() || 'documento.pdf';
}

export function resolveDefaultDestinationCity(po = {}) {
  const code = String(po.destination_code || '').toUpperCase().trim();
  return DESTINATION_CITY_MAP[code] || (code || 'SALTILLO');
}

export function buildBrokerEmailDraft({
  po = {},
  supplier = null,
  ambiente = {},
  dispatch = null,
  allDispatches = [],
  includeAllDispatches = false,
  dispatchDestinations = {},
  poItems = [],
  importerProfile = {},
  selectedBroker = null,
  selectedOffice = null,
  selectedTerminal = null,
  customInstructions = '',
  attachedFileNames = [],
  attachedDocTypes = [], // e.g. ['invoice', 'packing_list', 'bl', 'debit_note', 'carta_318', 'no_previo', 'aclaratoria']
}) {
  const officeCode = String(selectedOffice?.code || ambiente.customsOfficeCode || '160').trim();
  const portInfo = PORT_UNLOCODE_MAP[officeCode] || {
    locode: `MX${officeCode}`,
    pod: String(selectedOffice?.shortName || `ADUANA ${officeCode}`).toUpperCase(),
    city: selectedOffice?.label || `Aduana ${officeCode}`,
  };

  const baseRef = String(ambiente.customsBrokerRef || po.po_number || 'IMPORTACION').replace(
    /-\d{2}$/,
    ''
  );
  const dispatchCode = dispatch?.dispatchCode || '-00';
  const fullRef = includeAllDispatches
    ? baseRef
    : ambiente.customsBrokerRef
    ? `${baseRef}${dispatchCode}`
    : baseRef;

  const opLabel = ambiente.operationNumber || po.po_number || 'Operación';
  const opDigits = extractOpNumberDigits(ambiente.operationNumber);
  const allScopeClearance = ambiente.clearanceByScope?.ALL || ambiente.clearance || {};
  const etaIso =
    allScopeClearance.vesselArrivalDate ||
    allScopeClearance.etaDate ||
    ambiente.etaDate ||
    '';
  const etdIso = ambiente.etdDate || '';
  const yearStr =
    (etaIso.match(/^(\d{4})/) || etdIso.match(/^(\d{4})/) || [null, String(new Date().getFullYear())])[1];

  const blNum = String(ambiente.blNumber || '').trim() || 'PENDIENTE';
  const carrierShort = getCarrierShortName(
    ambiente.shippingLineCode || allScopeClearance.shippingLineCode || ''
  );
  const productCategory = inferProductCategoryLabel(poItems) || 'MERCANCÍA GENERAL';
  const importerShort = cleanImporterShortName(importerProfile?.name || 'GREENLAND PRODUCTS');
  const defaultDestCity = resolveDefaultDestinationCity(po);

  // Determine which dispatches are included in the email (single dispatch vs all fulles/sencillos in shipment)
  const activeDispatches =
    includeAllDispatches && Array.isArray(allDispatches) && allDispatches.length > 0
      ? allDispatches
      : dispatch
      ? [dispatch]
      : Array.isArray(allDispatches) && allDispatches.length > 0
      ? allDispatches
      : [
          {
            dispatchCode: '-00',
            containers: ambiente.containers || [],
            totalGrossWeightKg: (ambiente.containers || []).reduce(
              (s, c) => s + (Number(c.grossWeightKg) || 0),
              0
            ),
            totalPackages: (ambiente.containers || []).reduce(
              (s, c) => s + (Number(c.packages) || 0),
              0
            ),
          },
        ];

  const normalizeContainerForEmail = (c = {}, idx = 0) => ({
    idx: idx + 1,
    containerNo: String(c.containerNumber || c.containerNo || '').trim() || `CNT-${idx + 1}`,
    sealNo: String(c.sealNumber || c.sealNo || '').trim() || '—',
    packages: Number(c.packages) || 0,
    grossWeightKg: Number(c.grossWeightKg) || 0,
    skusText: String(c.skuBreakdownText || c.skusText || '').trim() || '—',
  });

  const allContainersList = activeDispatches.flatMap((d) =>
    Array.isArray(d.containers) ? d.containers.map((c, idx) => normalizeContainerForEmail(c, idx)) : []
  );
  const totalContainerCount = allContainersList.length || 1;

  // Count Fulles (2+ containers) vs Sencillos (1 container)
  const dispatchGroups = activeDispatches.map((d, gIdx) => {
    const cnts = Array.isArray(d.containers) ? d.containers : [];
    const modality = cnts.length >= 2 ? 'FULL' : 'SENCILLO';
    const destCity = String(
      dispatchDestinations[d.dispatchCode] || defaultDestCity || 'SALTILLO'
    )
      .trim()
      .toUpperCase();
    return {
      dispatchCode: d.dispatchCode || `-0${gIdx}`,
      modality,
      destCity,
      destLabel: `${modality} A ${destCity}`,
      containers: cnts.map((c, idx) => normalizeContainerForEmail(c, idx)),
    };
  });

  const fullCount = dispatchGroups.filter((g) => g.modality === 'FULL').length;
  const sencilloCount = dispatchGroups.filter((g) => g.modality === 'SENCILLO').length;
  const armadoSummaryParts = [];
  if (fullCount > 0) armadoSummaryParts.push(`${fullCount} ${fullCount === 1 ? 'full' : 'fulles'}`);
  if (sencilloCount > 0) armadoSummaryParts.push(`${sencilloCount} ${sencilloCount === 1 ? 'sencillo' : 'sencillos'}`);
  const armadoSentence =
    armadoSummaryParts.length > 0
      ? `Se despacha${fullCount + sencilloCount > 1 ? 'n' : ''} ${armadoSummaryParts.join(' y ')}, les dejo abajo el armado.`
      : 'Les dejo abajo el armado del despacho.';

  // Exact real-world Subject format:
  // IMPORTACIÓN #43 2026 MXZLO // ZIM ZIMUNGB21003703 // MESAS Y SILLAS PLEGABLES // **GREENLAND PRODUCTS**
  const subjectPrefix = opDigits
    ? `IMPORTACIÓN #${opDigits} ${yearStr} ${portInfo.locode}`
    : `IMPORTACIÓN ${opLabel} ${yearStr} ${portInfo.locode}`;
  const blToken = blNum !== 'PENDIENTE' ? `${carrierShort} ${blNum}` : `${carrierShort} BL PENDIENTE`;
  const subject = `${subjectPrefix} // ${blToken} // ${productCategory.toUpperCase()} // **${importerShort}**`;

  // Incrementables (total for included scope)
  const fleteUsd = includeAllDispatches
    ? Number(ambiente.oceanFreightPureUsd) || 0
    : dispatch?.allocatedOceanPureUsd != null && dispatch.allocatedOceanPureUsd > 0
    ? dispatch.allocatedOceanPureUsd
    : Number(ambiente.oceanFreightPureUsd) || 0;
  const seguroUsd = includeAllDispatches
    ? Number(ambiente.insuranceUsd) || 0
    : dispatch?.allocatedInsuranceUsd != null && dispatch.allocatedInsuranceUsd > 0
    ? dispatch.allocatedInsuranceUsd
    : Number(ambiente.insuranceUsd) || 0;

  const supplierName = supplier?.name || supplier?.company_name || '—';
  const polName = cleanPolName(
    ambiente.portOfLoading || ambiente.loadingPort || ambiente.incotermPort
  );
  const etdFormatted = formatDateDmy(etdIso);
  const etaFormatted = formatDateDmy(etaIso);
  const etaHuman = formatDateHumanEs(etaIso);

  // Natural Spanish attachment description + automatic BL/revalidation status
  const docLabelMap = {
    invoice: 'la factura',
    packing_list: 'packing list',
    carta_318: 'carta 3.1.8',
    aclaratoria: 'carta aclaratoria',
    no_previo: 'carta de no previo',
    debit_note: 'debit note del forwarder',
    bl: 'BL',
    pi_confirmation: 'proforma / confirmación de OC',
  };
  const attachedHumanLabels = [];
  for (const key of ['invoice', 'packing_list', 'carta_318', 'aclaratoria', 'no_previo', 'debit_note', 'bl']) {
    if (attachedDocTypes.includes(key)) {
      attachedHumanLabels.push(docLabelMap[key]);
    }
  }
  const hasBlAttached = attachedDocTypes.includes('bl');
  const formatSpanishList = (arr) => {
    if (arr.length === 0) return 'el expediente documental del embarque';
    if (arr.length === 1) return arr[0];
    return `${arr.slice(0, -1).join(', ')} y ${arr[arr.length - 1]}`;
  };
  const docsSentence = `Les estoy adjuntando aquí ${formatSpanishList(attachedHumanLabels)}.`;
  const blStatusSentence = hasBlAttached
    ? 'El BL ya viene adjunto, por lo que les pido apoyo para tramitar revalidación.'
    : 'Aún tengo pendiente el BL para revalidar, en cuanto esté listo les comparto BL y les pido apoyo para solicitar revalidación.';

  const splitIncrNote =
    totalContainerCount > 1
      ? '(las siguientes cantidades son los totales de flete y seguro, hay que repartirlos por contenedor)'
      : '';

  const extraInstructions = String(customInstructions || '').trim();
  const productLower = productCategory.charAt(0).toUpperCase() + productCategory.slice(1).toLowerCase();

  // Plain Text Version
  const textLines = [
    'Equipo, buen día,',
    '',
    `Tenemos ${totalContainerCount} ${totalContainerCount === 1 ? 'contenedor' : 'contenedores'} con ${productLower} con fecha de llegada a ${portInfo.city} para el día ${etaHuman}, viene con la naviera ${carrierShort}.`,
    '',
    `MBL: ${blNum} | PROVEEDOR: ${supplierName} | POL: ${polName} | POD: ${portInfo.pod} | ETD: ${etdFormatted} | ETA: ${etaFormatted}`,
    `CONTENEDORES: ${allContainersList.map((c) => c.containerNo).filter(Boolean).join(', ') || 'PENDIENTE'}`,
    selectedTerminal?.name ? `TERMINAL: ${selectedTerminal.name}` : null,
    '',
    docsSentence,
    blStatusSentence,
    '',
    'Considerar los siguientes incrementables:',
    splitIncrNote || null,
    `TOTAL OCEAN FREIGHT: USD $${fmtMoney(fleteUsd)}`,
    `INSURANCE FEE: USD $${fmtMoney(seguroUsd)}`,
    '',
    'Agradeceré su apoyo para compartir referencia, proforma y cotización.',
    armadoSentence,
    '',
    ...dispatchGroups.flatMap((g) => [
      `--- ${g.destLabel} (${g.dispatchCode}) ---`,
      ...g.containers.map(
        (c) =>
          `  • ${c.containerNo} / Sello ${c.sealNo} | Bultos: ${c.packages} | Peso Bruto: ${c.grossWeightKg} kg | ${c.skusText}`
      ),
    ]),
    extraInstructions ? `\nInstrucciones adicionales:\n${extraInstructions}` : null,
  ].filter((x) => x !== null);

  const textBody = textLines.join('\n');

  // HTML Version (Classic Outlook Word-engine compatible, matching Alain's exact blue table & Armado de Fulles!)
  const contCellHtml =
    allContainersList.length > 0
      ? allContainersList
          .map((c) => `<div style="font-family:Consolas,Calibri,monospace;">${escapeHtml(c.containerNo || '—')}</div>`)
          .join('')
      : 'PENDIENTE';

  const armadoRowsHtml = dispatchGroups
    .map((group) => {
      const cnts = group.containers.length > 0
        ? group.containers
        : [{ containerNo: 'POR ASIGNAR', sealNo: '—', packages: 0, grossWeightKg: 0, skusText: '—' }];
      return cnts
        .map((c, cIdx) => {
          const destCell =
            cIdx === 0
              ? `<td rowspan="${cnts.length}" align="center" valign="middle" style="border:1px solid #334155;padding:8px 10px;font-weight:bold;font-size:12px;background:#f8fafc;color:#0f172a;text-align:center;vertical-align:middle;width:110px;">
                  ${escapeHtml(group.modality)}<br/>A<br/>${escapeHtml(group.destCity)}
                </td>`
              : '';
          return `
            <tr>
              <td style="border:1px solid #334155;padding:6px 8px;vertical-align:top;">
                <div style="font-weight:bold;font-family:Consolas,Calibri,monospace;color:#0f172a;">${escapeHtml(c.containerNo)}<span style="font-weight:normal;color:#475569;"> / ${escapeHtml(c.sealNo)}</span></div>
                <div style="font-size:11px;color:#334155;margin-top:2px;">${escapeHtml(c.skusText)}</div>
              </td>
              <td align="right" style="border:1px solid #334155;padding:6px 8px;font-family:Consolas,Calibri,monospace;vertical-align:middle;">${Number(c.packages || 0).toLocaleString('es-MX')}</td>
              <td align="right" style="border:1px solid #334155;padding:6px 8px;font-family:Consolas,Calibri,monospace;vertical-align:middle;">${Number(c.grossWeightKg || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
              ${destCell}
            </tr>`;
        })
        .join('');
    })
    .join('');

  const extraInstructionsHtml = extraInstructions
    ? `<p style="margin:14px 0;padding:10px 12px;background:#fefce8;border-left:4px solid #ca8a04;font-size:12.5px;color:#422006;">
        <strong>Nota adicional:</strong> ${escapeHtml(extraInstructions).replace(/\n/g, '<br/>')}
      </p>`
    : '';

  const htmlBody = `<!DOCTYPE html>
<html lang="es">
<head><meta charset="UTF-8"/></head>
<body style="font-family:Aptos,Calibri,Arial,sans-serif;font-size:13px;color:#111827;line-height:1.45;margin:0;padding:0;">
  <p style="margin:0 0 10px 0;">Equipo, buen día,</p>
  <p style="margin:0 0 14px 0;">
    Tenemos <strong>${totalContainerCount} ${totalContainerCount === 1 ? 'contenedor' : 'contenedores'}</strong> con ${escapeHtml(productLower)} con fecha de llegada a <strong>${escapeHtml(portInfo.city)}</strong> para el día <strong>${escapeHtml(etaHuman)}</strong>, viene con la naviera <strong>${escapeHtml(carrierShort)}</strong>${selectedTerminal?.name ? ` (Terminal: <strong>${escapeHtml(selectedTerminal.name)}</strong>)` : ''}.
  </p>

  <!-- Tabla Resumen Estilo Ejecutivo (MBL | PROVEEDOR | CONT | POL | POD | ETD | ETA) -->
  <table cellpadding="6" cellspacing="0" border="1" style="border-collapse:collapse;width:100%;max-width:780px;border:1px solid #1e293b;font-size:11.5px;margin-bottom:16px;">
    <thead>
      <tr style="background:#4f81bd;color:#ffffff;font-weight:bold;text-align:center;">
        <th style="border:1px solid #1e293b;padding:6px 8px;">MBL</th>
        <th style="border:1px solid #1e293b;padding:6px 8px;">PROVEEDOR</th>
        <th style="border:1px solid #1e293b;padding:6px 8px;">CONTENEDORES</th>
        <th style="border:1px solid #1e293b;padding:6px 8px;">POL</th>
        <th style="border:1px solid #1e293b;padding:6px 8px;">POD</th>
        <th style="border:1px solid #1e293b;padding:6px 8px;">ETD</th>
        <th style="border:1px solid #1e293b;padding:6px 8px;">ETA</th>
      </tr>
    </thead>
    <tbody>
      <tr style="background:#dce6f1;color:#0f172a;text-align:center;">
        <td style="border:1px solid #1e293b;padding:8px;font-family:Consolas,Calibri,monospace;font-weight:bold;vertical-align:middle;">${escapeHtml(blNum)}</td>
        <td style="border:1px solid #1e293b;padding:8px;vertical-align:middle;">${escapeHtml(supplierName)}</td>
        <td style="border:1px solid #1e293b;padding:8px;vertical-align:middle;">${contCellHtml}</td>
        <td style="border:1px solid #1e293b;padding:8px;vertical-align:middle;">${escapeHtml(polName)}</td>
        <td style="border:1px solid #1e293b;padding:8px;vertical-align:middle;">${escapeHtml(portInfo.pod)}</td>
        <td style="border:1px solid #1e293b;padding:8px;font-family:Consolas,Calibri,monospace;vertical-align:middle;">${escapeHtml(etdFormatted)}</td>
        <td style="border:1px solid #1e293b;padding:8px;font-family:Consolas,Calibri,monospace;vertical-align:middle;">${escapeHtml(etaFormatted)}</td>
      </tr>
    </tbody>
  </table>

  <p style="margin:0 0 4px 0;">${escapeHtml(docsSentence)}</p>
  <p style="margin:0 0 14px 0;">${escapeHtml(blStatusSentence)}</p>

  <p style="margin:0 0 2px 0;"><strong>Considerar los siguientes incrementables:</strong></p>
  ${splitIncrNote ? `<p style="margin:0 0 4px 0;font-size:12px;color:#334155;">${escapeHtml(splitIncrNote)}</p>` : ''}
  <p style="margin:0;font-family:Consolas,Calibri,monospace;"><strong>TOTAL OCEAN FREIGHT:</strong> USD $${fmtMoney(fleteUsd)}</p>
  <p style="margin:0 0 14px 0;font-family:Consolas,Calibri,monospace;"><strong>INSURANCE FEE:</strong> USD $${fmtMoney(seguroUsd)}</p>

  ${extraInstructionsHtml}

  <p style="margin:0 0 4px 0;">Agradeceré su apoyo para compartir referencia, proforma y cotización.</p>
  <p style="margin:0 0 10px 0;"><strong>${escapeHtml(armadoSentence)}</strong></p>

  <!-- Armado de Despachos (Contenedores / Sello / SKUs / Bultos / G.W. / DESTINO) -->
  <table cellpadding="6" cellspacing="0" border="1" style="border-collapse:collapse;width:100%;max-width:780px;border:1px solid #334155;font-size:11.5px;margin-bottom:14px;">
    <thead>
      <tr style="background:#f1f5f9;color:#0f172a;font-weight:bold;">
        <th align="left" style="border:1px solid #334155;padding:6px 8px;">CONTENEDOR / SELLO / CONTENIDO (SKUs)</th>
        <th align="right" style="border:1px solid #334155;padding:6px 8px;width:90px;">CTNS / BULTOS</th>
        <th align="right" style="border:1px solid #334155;padding:6px 8px;width:105px;">G.W. (KGS)</th>
        <th align="center" style="border:1px solid #334155;padding:6px 8px;width:110px;">DESTINO</th>
      </tr>
    </thead>
    <tbody>
      ${armadoRowsHtml}
    </tbody>
  </table>
</body>
</html>`;

  return {
    subject,
    textBody,
    htmlBody,
    fullRef,
    opLabel,
    dispatchGroups,
  };
}

// Builds a standard RFC-2822 MIME .eml file with X-Unsent: 1 so Windows Classic Outlook opens it directly as an editable Draft ready to sign & send!
export function buildOutlookUnsentEml({
  from = '',
  to = [],
  cc = [],
  subject = '',
  htmlBody = '',
  textBody = '',
  attachments = [], // [{ fileName, mimeType, bytes (Uint8Array) OR base64 }]
}) {
  const toList = Array.isArray(to) ? to : parseEmailList(to);
  const ccList = Array.isArray(cc) ? cc : parseEmailList(cc);
  const stamp = Date.now().toString(36);
  const mixedBoundary = `----=_GL_Mixed_${stamp}`;
  const altBoundary = `----=_GL_Alt_${stamp}`;

  const headers = [
    `X-Unsent: 1`,
    `MIME-Version: 1.0`,
    `Date: ${new Date().toUTCString()}`,
    from ? `From: ${from}` : null,
    toList.length > 0 ? `To: ${toList.join(', ')}` : `To: `,
    ccList.length > 0 ? `Cc: ${ccList.join(', ')}` : null,
    `Subject: ${encodeRfc2047(subject)}`,
    `Content-Type: multipart/mixed; boundary="${mixedBoundary}"`,
  ].filter(Boolean);

  const parts = [];

  // Body part (multipart/alternative: plain + html)
  parts.push(
    [
      `--${mixedBoundary}`,
      `Content-Type: multipart/alternative; boundary="${altBoundary}"`,
      ``,
      `--${altBoundary}`,
      `Content-Type: text/plain; charset="UTF-8"`,
      `Content-Transfer-Encoding: base64`,
      ``,
      wrapBase64(utf8ToBase64(textBody || '')),
      ``,
      `--${altBoundary}`,
      `Content-Type: text/html; charset="UTF-8"`,
      `Content-Transfer-Encoding: base64`,
      ``,
      wrapBase64(utf8ToBase64(htmlBody || '')),
      ``,
      `--${altBoundary}--`,
    ].join('\r\n')
  );

  // Binary attachments
  for (const att of attachments || []) {
    const safeName = sanitizeHeaderFileName(att.fileName || 'adjunto.pdf');
    const mime = att.mimeType || 'application/pdf';
    const b64 = att.base64 || bytesToBase64(att.bytes);
    if (!b64) continue;
    parts.push(
      [
        `--${mixedBoundary}`,
        `Content-Type: ${mime}; name="${safeName}"`,
        `Content-Transfer-Encoding: base64`,
        `Content-Disposition: attachment; filename="${safeName}"`,
        ``,
        wrapBase64(b64),
      ].join('\r\n')
    );
  }

  parts.push(`--${mixedBoundary}--`);

  return `${headers.join('\r\n')}\r\n\r\n${parts.join('\r\n')}\r\n`;
}
