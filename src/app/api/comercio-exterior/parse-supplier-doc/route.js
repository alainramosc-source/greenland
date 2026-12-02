import { NextResponse } from 'next/server';
import zlib from 'zlib';
import * as XLSX from 'xlsx';
import { GoogleGenerativeAI } from '@google/generative-ai';

export const runtime = 'nodejs';

function normalizeToIsoDate(val) {
  if (!val) return '';
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, '0');
    const d = String(val.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const s = String(val).trim();
  if (!s) return '';

  // YYYY-MM-DD or YYYY/MM/DD or YYYY.MM.DD
  let m = s.match(/\b(20\d{2})[./-](\d{1,2})[./-](\d{1,2})\b/);
  if (m) {
    return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  }
  // DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
  m = s.match(/\b(\d{1,2})[./-](\d{1,2})[./-](20\d{2})\b/);
  if (m) {
    const p1 = Number(m[1]);
    const p2 = Number(m[2]);
    // If second number > 12, assume MM/DD/YYYY; otherwise DD/MM/YYYY
    const day = p2 > 12 ? p2 : p1;
    const month = p2 > 12 ? p1 : p2;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${m[3]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  // Month name formats: e.g. "Oct 22, 2026" or "22 Oct 2026" or "September 10, 2026"
  const months = {
    JAN: '01', FEB: '02', MAR: '03', APR: '04', MAY: '05', JUN: '06',
    JUL: '07', AUG: '08', SEP: '09', OCT: '10', NOV: '11', DEC: '12',
    ENE: '01', ABR: '04', AGO: '08', DIC: '12',
  };
  m = s.toUpperCase().match(/\b(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC|ENE|ABR|AGO|DIC)[A-Z]*\.?\s+(\d{1,2}),?\s+(20\d{2})\b/);
  if (m && months[m[1]]) {
    return `${m[3]}-${months[m[1]]}-${m[2].padStart(2, '0')}`;
  }
  m = s.toUpperCase().match(/\b(\d{1,2})\s+(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC|ENE|ABR|AGO|DIC)[A-Z]*\.?,?\s+(20\d{2})\b/);
  if (m && months[m[2]]) {
    return `${m[3]}-${months[m[2]]}-${m[1].padStart(2, '0')}`;
  }
  return '';
}

function extractTextFromPdfBuffer(buffer) {
  const binary = buffer.toString('latin1');
  const pieces = [];

  const extractBtEtStrings = (content) => {
    const blocks = content.match(/\bBT\b[\s\S]*?\bET\b/g) || [];
    for (const block of blocks) {
      const strs = [];
      const regex = /\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
      let match;
      while ((match = regex.exec(block)) !== null) {
        const cleaned = match[1]
          .replace(/\\n/g, ' ')
          .replace(/\\r/g, ' ')
          .replace(/\\t/g, ' ')
          .replace(/\\\(/g, '(')
          .replace(/\\\)/g, ')')
          .replace(/\\\\/g, '\\');
        if (cleaned.trim()) strs.push(cleaned);
      }
      if (strs.length) pieces.push(strs.join(' '));
    }
  };

  // Scan all streams (both FlateDecode and plain text)
  const streamRegex = /<<([\s\S]*?)>>\s*stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let m;
  while ((m = streamRegex.exec(binary)) !== null) {
    const dict = m[1];
    const rawStream = m[2];
    if (/FlateDecode/i.test(dict)) {
      try {
        const inflated = zlib.inflateSync(Buffer.from(rawStream, 'latin1')).toString('latin1');
        extractBtEtStrings(inflated);
      } catch {
        // Ignore non-text or malformed compressed streams
      }
    } else {
      extractBtEtStrings(rawStream);
    }
  }

  return pieces.join('\n').replace(/[ \t]+/g, ' ').trim();
}

function matchSupplierPort(rawText = '', loadingPorts = []) {
  const upper = String(rawText || '').toUpperCase();
  if (!upper) return '';
  for (const port of loadingPorts || []) {
    const clean = String(port || '').trim();
    if (!clean) continue;
    const tokens = clean
      .toUpperCase()
      .split(/[,/-\s]+/)
      .filter((t) => t.length >= 4 && !['PORT', 'CHINA', 'CITY'].includes(t));
    if (tokens.some((tok) => upper.includes(tok))) {
      return clean;
    }
  }
  return '';
}

function parseInvoiceAndContainersFromText(text = '', loadingPorts = [], poSkus = []) {
  const result = {
    invoiceNumber: '',
    invoiceDateIso: '',
    incoterm: '',
    portOfLoading: '',
    blNumber: '',
    containers: [],
  };
  if (!text) return result;

  // 1. Invoice Number
  const invPatterns = [
    /(?:COMMERCIAL\s+)?INVOICE\s*(?:NO\.?|NUMBER|#|:)\s*[:#]?\s*([A-Z0-9][A-Z0-9\-/_]{3,28})/i,
    /\bINV(?:OICE)?\.?\s*(?:NO\.?|#)\s*[:.]?\s*([A-Z0-9][A-Z0-9\-/_]{3,28})/i,
    /\bFACTURA\s*(?:NO\.?|#|:)\s*[:#]?\s*([A-Z0-9][A-Z0-9\-/_]{3,28})/i,
  ];
  for (const rx of invPatterns) {
    const m = text.match(rx);
    if (m && m[1] && !/^(DATE|NO|NUMBER|VALUE|TOTAL|USD|FOB|CIF|CHINA)$/i.test(m[1])) {
      result.invoiceNumber = m[1].trim().toUpperCase();
      break;
    }
  }

  // 2. Invoice Date
  const dateLabelRx = /(?:INVOICE\s+)?DATE\s*[:.]?\s*([^\n]{6,30})/i;
  const dateLabelMatch = text.match(dateLabelRx);
  if (dateLabelMatch) {
    result.invoiceDateIso = normalizeToIsoDate(dateLabelMatch[1]);
  }
  if (!result.invoiceDateIso) {
    result.invoiceDateIso = normalizeToIsoDate(text);
  }

  // 3. INCOTERM
  const incotermMatch = text.match(/\b(?:INCOTERMS?|TERMS?\s+OF\s+(?:DELIVERY|TRADE|PRICE)|PRICE\s+TERM)\s*[:.]?\s*(FOB|EXW|CIF|CFR|DDP)\b/i)
    || text.match(/\b(FOB|CIF|EXW|CFR)\s+(?:SHENZHEN|SHEKOU|YANTIAN|NINGBO|SHANGHAI|QINGDAO|NANSHA|GUANGZHOU|XIAMEN|CHINA)/i);
  if (incotermMatch) {
    result.incoterm = incotermMatch[1].toUpperCase();
  }

  // 4. Port of Loading
  const polLabelMatch = text.match(/(?:PORT\s+OF\s+LOADING|LOADING\s+PORT|FROM\s+PORT|SHIPPED\s+FROM)\s*[:.]?\s*([A-Za-z][A-Za-z\s,.-]{2,40})/i);
  if (polLabelMatch) {
    const matched = matchSupplierPort(polLabelMatch[1], loadingPorts);
    result.portOfLoading = matched || polLabelMatch[1].split(/\n|TO\s*:/i)[0].trim().replace(/[.,]+$/, '');
  }
  if (!result.portOfLoading && loadingPorts.length > 0) {
    result.portOfLoading = matchSupplierPort(text, loadingPorts);
  }

  // 5. B/L Number (if present)
  const blMatch = text.match(/(?:B\/L|BILL\s+OF\s+LADING)\s*(?:NO\.?|#|:)\s*[:#]?\s*([A-Z0-9]{6,22})/i);
  if (blMatch) {
    result.blNumber = blMatch[1].toUpperCase();
  }

  // 6. Containers (ISO 6346 format: 4 letters + 7 digits)
  const containerRegex = /\b([A-Z]{4}\d{7})\b/g;
  const seen = new Set();
  const lines = text.split(/\r?\n/);
  for (const line of lines) {
    let cm;
    while ((cm = containerRegex.exec(line)) !== null) {
      const cntNo = cm[1];
      if (seen.has(cntNo)) continue;
      seen.add(cntNo);

      const typeMatch = line.match(/\b(20GP|40GP|40HQ|40HC|45HQ)\b/i);
      const weightMatch = line.match(/\b(\d{1,2},?\d{3}(?:\.\d{1,2})?)\s*(?:KGS?|KG)\b/i);
      const pkgMatch = line.match(/\b(\d{2,5})\s*(?:CTNS?|CARTONS?|PKGS?|PACKAGES?|PCS|BULTOS)\b/i);

      const skuHits = [];
      for (const sku of poSkus || []) {
        if (!sku) continue;
        const sRx = new RegExp(`\\b${sku.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
        if (sRx.test(line)) skuHits.push(sku);
      }

      const idx = seen.size;
      result.containers.push({
        id: `auto-cnt-${Date.now()}-${idx}`,
        containerNumber: cntNo,
        sealNumber: '',
        type: typeMatch ? (typeMatch[1].toUpperCase() === '40HC' ? '40HQ' : typeMatch[1].toUpperCase()) : '40HQ',
        packages: pkgMatch ? pkgMatch[1].replace(/,/g, '') : '',
        grossWeightKg: weightMatch ? weightMatch[1].replace(/,/g, '') : '',
        netWeightKg: '',
        cbm: '',
        dispatchCode: idx <= 2 ? '-00' : '-01',
        skuBreakdownText: skuHits.join(', '),
      });
    }
  }

  return result;
}

function parseExcelWorkbookBuffer(buffer, loadingPorts = [], poSkus = []) {
  const wb = XLSX.read(buffer, { type: 'buffer', cellDates: true });
  const textChunks = [];
  const containersMap = new Map();

  let invoiceNumber = '';
  let invoiceDateIso = '';
  let incoterm = '';
  let portOfLoading = '';

  const num = (v) => {
    const n = Number(String(v ?? '').replace(/[^0-9.-]/g, ''));
    return Number.isFinite(n) ? n : 0;
  };

  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '' });

    let activeContainer = '';
    for (let r = 0; r < rows.length; r++) {
      const row = (rows[r] || []).map((cell) => String(cell ?? '').trim());
      const nonEmpty = row.filter(Boolean);
      if (nonEmpty.length === 0) continue;

      const joined = nonEmpty.join(' | ');
      textChunks.push(joined);

      // Cell-by-cell label -> right-neighbor extraction (super accurate for Excel CI!)
      for (let c = 0; c < row.length; c++) {
        const cellUpper = row[c].toUpperCase();
        const nextVal = row.slice(c + 1).find((x) => x.length > 0) || '';

        if (
          !invoiceNumber &&
          /(?:INVOICE\s*NO|INV\.?\s*NO|COMMERCIAL\s*INVOICE\s*NO|FACTURA\s*NO)/i.test(cellUpper)
        ) {
          const inline = row[c].split(/[:#]/).slice(1).join(':').trim();
          const candidate = inline || nextVal;
          if (candidate && candidate.length >= 4 && !/^(DATE|TOTAL|USD)$/i.test(candidate)) {
            invoiceNumber = candidate.toUpperCase();
          }
        }

        if (!invoiceDateIso && /\b(?:INVOICE\s*DATE|DATE|FECHA)\b/i.test(cellUpper)) {
          const inline = row[c].split(':').slice(1).join(':').trim();
          const iso = normalizeToIsoDate(inline) || normalizeToIsoDate(nextVal);
          if (iso) invoiceDateIso = iso;
        }

        if (!incoterm && /\b(?:INCOTERM|TRADE\s*TERM|PRICE\s*TERM|DELIVERY\s*TERM)\b/i.test(cellUpper)) {
          const m = `${row[c]} ${nextVal}`.match(/\b(FOB|EXW|CIF|CFR|DDP)\b/i);
          if (m) incoterm = m[1].toUpperCase();
        }

        if (!portOfLoading && /\b(?:PORT\s+OF\s+LOADING|LOADING\s+PORT|POL)\b/i.test(cellUpper)) {
          const inline = row[c].split(':').slice(1).join(':').trim();
          const candidate = inline || nextVal;
          if (candidate) {
            portOfLoading = matchSupplierPort(candidate, loadingPorts) || candidate;
          }
        }
      }

      // Container detection across Excel rows (Container Breakdown tab / Packing List)
      const cntMatch = joined.toUpperCase().match(/\b([A-Z]{4}\d{7})\b/);
      if (cntMatch) {
        activeContainer = cntMatch[1];
        if (!containersMap.has(activeContainer)) {
          const idx = containersMap.size + 1;
          containersMap.set(activeContainer, {
            id: `xlsx-cnt-${Date.now()}-${idx}`,
            containerNumber: activeContainer,
            sealNumber: '',
            type: '40HQ',
            packages: 0,
            grossWeightKg: 0,
            netWeightKg: 0,
            cbm: '',
            dispatchCode: idx <= 2 ? '-00' : '-01',
            skuItems: [],
          });
        }
      }

      if (activeContainer && containersMap.has(activeContainer)) {
        const entry = containersMap.get(activeContainer);
        const typeM = joined.match(/\b(20GP|40GP|40HQ|40HC|45HQ)\b/i);
        if (typeM) entry.type = typeM[1].toUpperCase() === '40HC' ? '40HQ' : typeM[1].toUpperCase();

        // Look for matched SKU in this row
        const rowUpper = joined.toUpperCase();
        let matchedSku = '';
        for (const sku of poSkus || []) {
          if (sku && rowUpper.includes(String(sku).toUpperCase())) {
            matchedSku = String(sku).toUpperCase();
            break;
          }
        }
        if (!matchedSku) {
          const genericSku = row.find((c) => /^GL\d{1,3}[A-Z0-9-]*$/i.test(c));
          if (genericSku) matchedSku = genericSku.toUpperCase();
        }

        if (matchedSku) {
          const rowNums = row.map((c) => num(c)).filter((n) => n > 0 && n < 1000000);
          const qty = rowNums[0] || 0;
          if (qty > 0) {
            entry.skuItems.push({ sku: matchedSku, qty });
          }
        }
      }
    }
  }

  const fullText = textChunks.join('\n');
  const textFallback = parseInvoiceAndContainersFromText(fullText, loadingPorts, poSkus);

  const excelContainers = Array.from(containersMap.values()).map((c) => ({
    ...c,
    packages: c.packages ? String(c.packages) : '',
    grossWeightKg: c.grossWeightKg ? String(c.grossWeightKg) : '',
    netWeightKg: c.netWeightKg ? String(c.netWeightKg) : '',
    skuBreakdownText: c.skuItems.map((s) => `${s.sku}: ${s.qty}`).join(', '),
  }));

  // Merge Excel container details with regex-extracted container weights/packages
  const mergedContainers =
    excelContainers.length > 0
      ? excelContainers.map((ec) => {
          const tf = textFallback.containers.find((t) => t.containerNumber === ec.containerNumber);
          return {
            ...ec,
            packages: ec.packages || tf?.packages || '',
            grossWeightKg: ec.grossWeightKg || tf?.grossWeightKg || '',
          };
        })
      : textFallback.containers;

  return {
    invoiceNumber: invoiceNumber || textFallback.invoiceNumber,
    invoiceDateIso: invoiceDateIso || textFallback.invoiceDateIso,
    incoterm: incoterm || textFallback.incoterm,
    portOfLoading: portOfLoading || textFallback.portOfLoading,
    blNumber: textFallback.blNumber,
    containers: mergedContainers,
    extractedTextPreview: fullText.slice(0, 4000),
  };
}

export async function POST(request) {
  try {
    const formData = await request.formData();
    const file = formData.get('file');
    const docType = String(formData.get('docType') || 'invoice');
    const loadingPortsRaw = String(formData.get('loadingPorts') || '[]');
    const poSkusRaw = String(formData.get('poSkus') || '[]');

    if (!file || typeof file.arrayBuffer !== 'function') {
      return NextResponse.json({ error: 'No file uploaded' }, { status: 400 });
    }

    let loadingPorts = [];
    let poSkus = [];
    try {
      loadingPorts = JSON.parse(loadingPortsRaw);
    } catch {}
    try {
      poSkus = JSON.parse(poSkusRaw);
    } catch {}

    const fileName = String(file.name || '').toLowerCase();
    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    let extracted = null;
    let method = 'deterministic';

    if (fileName.endsWith('.xlsx') || fileName.endsWith('.xls') || fileName.endsWith('.csv')) {
      method = 'excel_deterministic';
      extracted = parseExcelWorkbookBuffer(buffer, loadingPorts, poSkus);
    } else if (fileName.endsWith('.pdf')) {
      method = 'pdf_deterministic';
      const pdfText = extractTextFromPdfBuffer(buffer);
      extracted = {
        ...parseInvoiceAndContainersFromText(pdfText, loadingPorts, poSkus),
        extractedTextPreview: pdfText.slice(0, 4000),
      };
    } else {
      return NextResponse.json({
        method: 'unsupported_preview',
        fields: {},
      });
    }

    // Optional AI fallback ONLY if key invoice fields weren't found deterministically and GEMINI_API_KEY is available
    const needsAiFallback =
      (docType === 'invoice' && (!extracted.invoiceNumber || !extracted.invoiceDateIso)) ||
      (docType === 'packing_list' && (!extracted.containers || extracted.containers.length === 0));

    if (needsAiFallback && process.env.GEMINI_API_KEY && extracted.extractedTextPreview) {
      try {
        const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
        const model = genAI.getGenerativeModel({ model: 'gemini-2.5-flash' });
        const prompt = [
          'Extract commercial shipping fields from this international export document text and return ONLY valid JSON with no markdown fences:',
          '{"invoiceNumber":"","invoiceDateIso":"YYYY-MM-DD","incoterm":"FOB|EXW|CIF|CFR|DDP or empty","portOfLoading":"","blNumber":"","containers":[{"containerNumber":"","sealNumber":"","type":"40HQ","packages":"","grossWeightKg":"","skuBreakdownText":""}]}',
          loadingPorts.length ? `Preferred Port of Loading values: ${loadingPorts.join(', ')}` : '',
          poSkus.length ? `Expected SKUs: ${poSkus.join(', ')}` : '',
          'DOCUMENT TEXT:',
          extracted.extractedTextPreview,
        ].join('\n');

        const aiRes = await model.generateContent(prompt);
        const rawJson = aiRes.response
          .text()
          .replace(/^```json\s*/i, '')
          .replace(/^```\s*/i, '')
          .replace(/```$/i, '')
          .trim();
        const parsed = JSON.parse(rawJson);
        if (parsed && typeof parsed === 'object') {
          method = `${method}+ai_fallback`;
          extracted.invoiceNumber = extracted.invoiceNumber || String(parsed.invoiceNumber || '').toUpperCase();
          extracted.invoiceDateIso = extracted.invoiceDateIso || normalizeToIsoDate(parsed.invoiceDateIso);
          extracted.incoterm = extracted.incoterm || String(parsed.incoterm || '').toUpperCase();
          extracted.portOfLoading =
            extracted.portOfLoading ||
            matchSupplierPort(parsed.portOfLoading, loadingPorts) ||
            String(parsed.portOfLoading || '');
          extracted.blNumber = extracted.blNumber || String(parsed.blNumber || '').toUpperCase();
          if ((!extracted.containers || extracted.containers.length === 0) && Array.isArray(parsed.containers)) {
            extracted.containers = parsed.containers
              .filter((c) => c && c.containerNumber)
              .map((c, idx) => ({
                id: `ai-cnt-${Date.now()}-${idx + 1}`,
                containerNumber: String(c.containerNumber || '').toUpperCase(),
                sealNumber: String(c.sealNumber || ''),
                type: String(c.type || '40HQ'),
                packages: String(c.packages || ''),
                grossWeightKg: String(c.grossWeightKg || ''),
                netWeightKg: '',
                cbm: '',
                dispatchCode: idx < 2 ? '-00' : '-01',
                skuBreakdownText: String(c.skuBreakdownText || ''),
              }));
          }
        }
      } catch {
        // Keep deterministic extraction silently if AI fallback is unavailable
      }
    }

    const { extractedTextPreview, ...cleanFields } = extracted;
    return NextResponse.json({
      method,
      fields: cleanFields,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err?.message || 'Error parsing supplier document' },
      { status: 500 }
    );
  }
}
