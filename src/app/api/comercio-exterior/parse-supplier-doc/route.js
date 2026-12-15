import { NextResponse } from 'next/server';
import zlib from 'zlib';
import * as XLSX from 'xlsx';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { createClient } from '@/utils/supabase/server';
import {
  authorizeForeignTradeProfile,
  validateForeignTradeUpload,
  MAX_FOREIGN_TRADE_UPLOAD_BYTES,
  MAX_JSON_META_CHARS,
} from '@/lib/comercio-exterior/api-auth.mjs';
import {
  matchSupplierSkuTokenInText,
  matchAllSupplierSkuTokensInText,
} from '@/lib/comercio-exterior/operation-ambiente.mjs';

export const runtime = 'nodejs';

const GEMINI_MODELS = [
  'gemini-2.5-flash',
  'gemini-3-flash-preview',
  'gemini-2.0-flash',
];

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
    const day = p2 > 12 ? p2 : p1;
    const month = p2 > 12 ? p1 : p2;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${m[3]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  // Month name formats: e.g. "Oct 22, 2026", "22 Oct 2026", "10-Sep-26", "10/Sep/2026"
  const months = {
    JAN: '01', FEB: '02', MAR: '03', APR: '04', MAY: '05', JUN: '06',
    JUL: '07', AUG: '08', SEP: '09', OCT: '10', NOV: '11', DEC: '12',
    ENE: '01', ABR: '04', AGO: '08', DIC: '12',
  };
  const expandYear = (y) => (String(y).length === 2 ? `20${y}` : String(y));
  m = s
    .toUpperCase()
    .match(
      /\b(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC|ENE|ABR|AGO|DIC)[A-Z]*\.?[\s/.-]+(\d{1,2})(?:ST|ND|RD|TH)?,?[\s/.-]+(20\d{2}|\d{2})\b/
    );
  if (m && months[m[1]]) {
    return `${expandYear(m[3])}-${months[m[1]]}-${m[2].padStart(2, '0')}`;
  }
  m = s
    .toUpperCase()
    .match(
      /\b(\d{1,2})(?:ST|ND|RD|TH)?[\s/.-]+(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC|ENE|ABR|AGO|DIC)[A-Z]*\.?,?[\s/.-]+(20\d{2}|\d{2})\b/
    );
  if (m && months[m[2]]) {
    return `${expandYear(m[3])}-${months[m[2]]}-${m[1].padStart(2, '0')}`;
  }
  return '';
}

function isContainerNumberLike(val = '') {
  const s = String(val || '').trim().toUpperCase();
  // ISO 6346 container numbers (e.g. HPCU5348463, WHSU6958796, HPFU5348463) are 4 letters + 7 digits
  return /^[A-Z]{4}\d{7}$/.test(s);
}

// --- Full CIDFont / ToUnicode CMap + FlateDecode + Plain Text PDF Decoder ---
function decodePdfHexToken(hexStr, cmap) {
  const cleanHex = String(hexStr || '').replace(/\s+/g, '');
  if (!cleanHex) return '';
  if (cleanHex.length % 4 === 0) {
    let out = '';
    for (let i = 0; i < cleanHex.length; i += 4) {
      const gid = parseInt(cleanHex.slice(i, i + 4), 16);
      if (!Number.isFinite(gid)) continue;
      if (cmap.has(gid)) {
        out += cmap.get(gid);
      } else if (gid >= 32 && gid <= 126) {
        out += String.fromCharCode(gid);
      }
    }
    return out;
  }
  if (cleanHex.length % 2 === 0) {
    let out = '';
    for (let i = 0; i < cleanHex.length; i += 2) {
      const b = parseInt(cleanHex.slice(i, i + 2), 16);
      if (Number.isFinite(b) && b >= 32 && b <= 126) {
        out += String.fromCharCode(b);
      }
    }
    return out;
  }
  return '';
}

function parseCMapFromStreams(decompressedStreams) {
  const cmap = new Map();
  for (const str of decompressedStreams) {
    if (str.includes('beginbfchar')) {
      const bfCharBlocks = str.match(/beginbfchar[\s\S]*?endbfchar/g) || [];
      for (const block of bfCharBlocks) {
        const pairRegex = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
        let m;
        while ((m = pairRegex.exec(block))) {
          const gid = parseInt(m[1], 16);
          const targetHex = m[2];
          if (Number.isFinite(gid) && targetHex.length >= 2) {
            let chars = '';
            for (let i = 0; i < targetHex.length; i += 4) {
              const code = parseInt(targetHex.slice(i, i + 4), 16);
              if (Number.isFinite(code) && code > 0) chars += String.fromCharCode(code);
            }
            if (chars) cmap.set(gid, chars);
          }
        }
      }
    }
    if (str.includes('beginbfrange')) {
      const bfRangeBlocks = str.match(/beginbfrange[\s\S]*?endbfrange/g) || [];
      for (const block of bfRangeBlocks) {
        const rangeRegex = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
        let m;
        while ((m = rangeRegex.exec(block))) {
          const startGid = parseInt(m[1], 16);
          const endGid = parseInt(m[2], 16);
          const startUni = parseInt(m[3], 16);
          if (
            Number.isFinite(startGid) &&
            Number.isFinite(endGid) &&
            Number.isFinite(startUni) &&
            endGid >= startGid &&
            endGid - startGid <= 512
          ) {
            for (let g = startGid; g <= endGid; g++) {
              cmap.set(g, String.fromCharCode(startUni + (g - startGid)));
            }
          }
        }
      }
    }
  }
  return cmap;
}

function extractTextFromPdfBuffer(buffer) {
  const binary = buffer.toString('latin1');
  const streams = [];
  const streamRegex = /<<([\s\S]*?)>>\s*stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let m;
  while ((m = streamRegex.exec(binary)) !== null) {
    const dict = m[1];
    const rawStream = m[2];
    if (/FlateDecode/i.test(dict)) {
      try {
        streams.push(zlib.inflateSync(Buffer.from(rawStream, 'latin1')).toString('latin1'));
      } catch {
        // Ignore image / malformed compressed streams
      }
    } else if (/\bBT\b/.test(rawStream) || rawStream.includes('beginbfchar')) {
      streams.push(rawStream);
    }
  }

  const cmap = parseCMapFromStreams(streams);
  const lines = [];

  for (const str of streams) {
    if (!/\bBT\b/.test(str) || !/\bET\b/.test(str)) continue;
    const btBlocks = str.match(/\bBT\b[\s\S]*?\bET\b/g) || [];
    for (const block of btBlocks) {
      const tjOps =
        block.match(
          /\[[^\]]*\]\s*TJ|\([^()\\]*(?:\\.[^()\\]*)*\)\s*(?:Tj|'|")|<[0-9A-Fa-f\s]+>\s*Tj/g
        ) || [block];
      const parts = [];
      for (const op of tjOps) {
        let seg = '';
        const tokenRegex =
          /<([0-9A-Fa-f\s]+)>|\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
        let tm;
        while ((tm = tokenRegex.exec(op))) {
          if (tm[1]) {
            seg += decodePdfHexToken(tm[1], cmap);
          } else if (tm[2]) {
            seg += tm[2]
              .replace(/\\n/g, ' ')
              .replace(/\\r/g, ' ')
              .replace(/\\t/g, ' ')
              .replace(/\\\(/g, '(')
              .replace(/\\\)/g, ')')
              .replace(/\\\\/g, '\\');
          }
        }
        if (seg.trim()) parts.push(seg.trim());
      }
      if (parts.length > 0) lines.push(parts.join(' '));
    }
  }

  return lines.join('\n').replace(/[ \t]+/g, ' ').trim();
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

function extractInvoiceNumberFromFilename(fileName = '') {
  const base = String(fileName || '').replace(/\.[^.]+$/, '');
  const matches = base.match(/\b([A-Z]{2,4}[-_]?20?\d{2}[A-Z0-9-]{2,15})\b/gi) || [];
  for (const cand of matches) {
    const up = cand.toUpperCase();
    if (!isContainerNumberLike(up) && !/^PO[-_]?\d/i.test(up)) {
      return up;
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
    finalInvoiceTotalUsd: '',
    blNumber: '',
    containers: [],
  };
  if (!text) return result;

  // 1. Invoice Number (never match Container No., Booking No., PO No., Seal No., or ISO container IDs!)
  const invPatterns = [
    /(?:COMMERCIAL\s+)?INVOICE\s*(?:NO\.?|NUMBER|#|:)\s*[:#]?\s*([A-Z0-9][A-Z0-9\-/_]{3,28})/i,
    /\bINV(?:OICE)?\.?\s*(?:NO\.?|#)\s*[:.]?\s*([A-Z0-9][A-Z0-9\-/_]{3,28})/i,
    /\b(?:PI|PROFORMA|CONTRACT|FACTURA)\s*(?:NO\.?|#|:)\s*[:#]?\s*([A-Z0-9][A-Z0-9\-/_]{3,28})/i,
  ];
  for (const rx of invPatterns) {
    const m = text.match(rx);
    if (
      m &&
      m[1] &&
      !/^(DATE|NO|NUMBER|VALUE|TOTAL|USD|FOB|CIF|CHINA|PACKING|LIST)$/i.test(m[1]) &&
      !isContainerNumberLike(m[1]) &&
      /\d/.test(m[1])
    ) {
      result.invoiceNumber = m[1].trim().toUpperCase();
      break;
    }
  }

  // 2. Invoice Date
  const dateLabelRx = /(?:INVOICE\s+)?DATE\s*[:.]?\s*([^\n]{6,32})/i;
  const dateLabelMatch = text.match(dateLabelRx);
  if (dateLabelMatch) {
    result.invoiceDateIso = normalizeToIsoDate(dateLabelMatch[1]);
  }
  if (!result.invoiceDateIso) {
    result.invoiceDateIso = normalizeToIsoDate(text);
  }

  // 3. INCOTERM
  const incotermMatch =
    text.match(
      /\b(?:INCOTERMS?|TERMS?\s+OF\s+(?:DELIVERY|TRADE|PRICE)|PRICE\s+TERM)\s*[:.]?\s*(FOB|EXW|CIF|CFR|DDP)\b/i
    ) ||
    text.match(
      /\b(FOB|CIF|EXW|CFR)\s+(?:SHENZHEN|SHEKOU|YANTIAN|NINGBO|SHANGHAI|QINGDAO|NANSHA|GUANGZHOU|XIAMEN|CHINA)/i
    );
  if (incotermMatch) {
    result.incoterm = incotermMatch[1].toUpperCase();
  }

  // 4. Port of Loading
  const polLabelMatch = text.match(
    /(?:PORT\s+OF\s+LOADING|LOADING\s+PORT|FROM\s+PORT|SHIPPED\s+FROM)\s*[:.]?\s*([A-Za-z][A-Za-z\s,.-]{2,40})/i
  );
  if (polLabelMatch) {
    const matched = matchSupplierPort(polLabelMatch[1], loadingPorts);
    result.portOfLoading =
      matched || polLabelMatch[1].split(/\n|TO\s*:/i)[0].trim().replace(/[.,]+$/, '');
  }
  if (!result.portOfLoading && loadingPorts.length > 0) {
    result.portOfLoading = matchSupplierPort(text, loadingPorts);
  }

  // 5. Final Total Amount USD
  const totalMatch = text.match(
    /\b(?:TOTAL\s+(?:AMOUNT|VALUE|FOB|CIF|USD)|GRAND\s+TOTAL)\s*[:.]?\s*(?:US?\$|USD)?\s*([\d,]+\.\d{2})\b/i
  );
  if (totalMatch) {
    result.finalInvoiceTotalUsd = totalMatch[1].replace(/,/g, '');
  }

  // 6. B/L Number
  const blMatch = text.match(
    /(?:B\/L|BILL\s+OF\s+LADING)\s*(?:NO\.?|#|:)\s*[:#]?\s*([A-Z0-9]{6,22})/i
  );
  if (blMatch) {
    result.blNumber = blMatch[1].toUpperCase();
  }

  // 7. Containers (ISO 6346: 4 letters + 7 digits)
  const containerRegex = /\b([A-Z]{4}\d{7})(?:\s*[/\\-]\s*([A-Z0-9]{4,18}))?\b/g;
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

      const skuHits = matchAllSupplierSkuTokensInText(line, poSkus || []);

      const idx = seen.size;
      result.containers.push({
        id: `auto-cnt-${Date.now()}-${idx}`,
        containerNumber: cntNo,
        sealNumber: cm[2] || '',
        type: typeMatch
          ? typeMatch[1].toUpperCase() === '40HC'
            ? '40HQ'
            : typeMatch[1].toUpperCase()
          : '40HQ',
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
  let finalInvoiceTotalUsd = '';

  const num = (v) => {
    const n = Number(String(v ?? '').replace(/[^0-9.-]/g, ''));
    return Number.isFinite(n) ? n : 0;
  };

  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '' });

    let activeContainer = '';
    const sheetColMap = { ctns: -1, pcs: -1, gw: -1, nw: -1 };
    const isPureNum = (val) => {
      const s = String(val ?? '').trim();
      return Boolean(s) && /^[$€]?\s*-?\d{1,3}(?:,\d{3})*(?:\.\d+)?\s*(?:KG|KGS|PCS|CTNS?|CBM|M3)?$/i.test(s);
    };

    for (let r = 0; r < rows.length; r++) {
      const row = (rows[r] || []).map((cell) => String(cell ?? '').trim());
      const nonEmpty = row.filter(Boolean);
      if (nonEmpty.length === 0) continue;

      const joined = nonEmpty.join(' | ');
      textChunks.push(joined);

      // Detect column headers for CTNS / PCS / Total G.W. / Total N.W. so Excel uploads pick PCS (never CTNS!)
      const headerUpper = joined.toUpperCase();
      if (!/\b[A-Z]{4}\d{7}\b/.test(headerUpper) && /\b(CTNS?|CARTONS?|PCS|PIECES|G\.?\s*W|GROSS\s*WEIGHT|N\.?\s*W|NET\s*WEIGHT)\b/.test(headerUpper)) {
        row.forEach((rawCell, cIdx) => {
          const cu = rawCell.toUpperCase().replace(/\s+/g, ' ');
          if (!cu) return;
          if (/\b(CTNS?|CARTONS?|PKGS?|PACKAGES?)\b/.test(cu) && !/\/\s*(CTN|CARTON)|SIZE/.test(cu)) {
            sheetColMap.ctns = cIdx;
          } else if (/\b(PCS|PIECES|PIEZAS)\b/.test(cu) && !/UNIT|\/\s*CTN/.test(cu)) {
            sheetColMap.pcs = cIdx;
          } else if (/(G\.?\s*W|GROSS\s*WEIGHT)/.test(cu) && !/(UNIT|\/\s*CTN|PER\s*CTN)/.test(cu)) {
            sheetColMap.gw = cIdx;
          } else if (/(N\.?\s*W|NET\s*WEIGHT)/.test(cu) && !/(UNIT|\/\s*CTN|PER\s*CTN)/.test(cu)) {
            sheetColMap.nw = cIdx;
          }
        });
      }

      // Cell-by-cell label -> right-neighbor OR cell-below extraction
      for (let c = 0; c < row.length; c++) {
        const cellVal = row[c];
        if (!cellVal) continue;
        const cellUpper = cellVal.toUpperCase();
        const nextVal = row.slice(c + 1).find((x) => x.length > 0) || '';
        const belowVal = String(rows[r + 1]?.[c] ?? '').trim();

        if (
          !invoiceNumber &&
          (/(?:INVOICE\s*NO|INV\.?\s*NO|COMMERCIAL\s*INVOICE\s*NO|PI\.?\s*NO|PROFORMA\s*NO|FACTURA\s*NO)/i.test(
            cellUpper
          ) ||
            (r < 15 && /^NO\.?\s*:?$/i.test(cellUpper)))
        ) {
          const inline = cellVal.split(/[:#]/).slice(1).join(':').trim();
          const candidate = [inline, nextVal, belowVal].find(
            (v) => v && v.length >= 4 && /\d/.test(v) && !/^(DATE|TOTAL|USD|PAGE)$/i.test(v)
          );
          if (candidate) {
            invoiceNumber = candidate.toUpperCase();
          }
        }

        if (!invoiceDateIso && /\b(?:INVOICE\s*DATE|DATE|FECHA)\b/i.test(cellUpper)) {
          const inline = cellVal.split(':').slice(1).join(':').trim();
          const iso =
            normalizeToIsoDate(inline) ||
            normalizeToIsoDate(nextVal) ||
            normalizeToIsoDate(belowVal);
          if (iso) invoiceDateIso = iso;
        }

        if (
          !incoterm &&
          /\b(?:INCOTERM|TRADE\s*TERM|PRICE\s*TERM|DELIVERY\s*TERM)\b/i.test(cellUpper)
        ) {
          const m = `${cellVal} ${nextVal} ${belowVal}`.match(/\b(FOB|EXW|CIF|CFR|DDP)\b/i);
          if (m) incoterm = m[1].toUpperCase();
        }

        if (!portOfLoading && /\b(?:PORT\s+OF\s+LOADING|LOADING\s+PORT|POL)\b/i.test(cellUpper)) {
          const inline = cellVal.split(':').slice(1).join(':').trim();
          const candidate = inline || nextVal || belowVal;
          if (candidate) {
            portOfLoading = matchSupplierPort(candidate, loadingPorts) || candidate;
          }
        }

        if (/\b(?:TOTAL\s*AMOUNT|TOTAL\s*USD|GRAND\s*TOTAL)\b/i.test(cellUpper)) {
          const lastNum = [...row]
            .reverse()
            .map((x) => num(x))
            .find((n) => n > 100);
          if (lastNum) finalInvoiceTotalUsd = lastNum.toFixed(2);
        }
      }

      // Container detection across Excel rows
      const cntMatch = joined.toUpperCase().match(/\b([A-Z]{4}\d{7})(?:\s*[/\\-]\s*([A-Z0-9]{4,18}))?\b/);
      if (cntMatch) {
        activeContainer = cntMatch[1];
        if (!containersMap.has(activeContainer)) {
          const idx = containersMap.size + 1;
          containersMap.set(activeContainer, {
            id: `xlsx-cnt-${Date.now()}-${idx}`,
            containerNumber: activeContainer,
            sealNumber: cntMatch[2] || '',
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
        if (typeM)
          entry.type = typeM[1].toUpperCase() === '40HC' ? '40HQ' : typeM[1].toUpperCase();

        const rowUpper = joined.toUpperCase();
        const isTotalRow = /\b(GRAND\s+)?(SUB)?TOTAL\b/.test(rowUpper);
        let matchedSku = isTotalRow ? '' : matchSupplierSkuTokenInText(rowUpper, poSkus || []);
        if (!matchedSku && !isTotalRow) {
          const genericSku = row.find((c) => /^([A-Z]{2,5}-[A-Z0-9-]{3,14}|GL\d{1,3}[A-Z0-9-]*)$/i.test(c));
          if (genericSku) matchedSku = genericSku.toUpperCase();
        }

        if (matchedSku) {
          const pureNums = row.filter((c) => isPureNum(c)).map((c) => num(c)).filter((n) => n > 0 && n < 1000000);
          let rowCtns = sheetColMap.ctns >= 0 ? num(row[sheetColMap.ctns]) : 0;
          let rowPcs = sheetColMap.pcs >= 0 ? num(row[sheetColMap.pcs]) : 0;
          let rowGw = sheetColMap.gw >= 0 ? num(row[sheetColMap.gw]) : 0;
          let rowNw = sheetColMap.nw >= 0 ? num(row[sheetColMap.nw]) : 0;

          if (!rowPcs && pureNums.length > 0) {
            if (pureNums.length >= 6) {
              // Standard Chinese Packing List: [CTNS, PCS, Unit GW, Total GW, Unit NW, Total NW, CBM?]
              rowCtns = rowCtns || pureNums[0];
              rowPcs = pureNums[1];
              rowGw = rowGw || pureNums[3];
              rowNw = rowNw || pureNums[5];
            } else if (pureNums.length === 5) {
              rowCtns = rowCtns || pureNums[0];
              rowPcs = pureNums[1];
              rowGw = rowGw || pureNums[2];
              rowNw = rowNw || pureNums[3];
            } else {
              rowCtns = rowCtns || pureNums[0];
              rowPcs = pureNums[0];
            }
          }
          const qty = rowPcs || rowCtns || 0;
          if (qty > 0) {
            const existingSku = entry.skuItems.find((s) => s.sku === matchedSku);
            if (existingSku) existingSku.qty += qty;
            else entry.skuItems.push({ sku: matchedSku, qty });
          }
          if (rowCtns > 0) entry.packages = Number((entry.packages + rowCtns).toFixed(2));
          if (rowGw > 0) entry.grossWeightKg = Number((entry.grossWeightKg + rowGw).toFixed(2));
          if (rowNw > 0) entry.netWeightKg = Number((entry.netWeightKg + rowNw).toFixed(2));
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
    finalInvoiceTotalUsd: finalInvoiceTotalUsd || textFallback.finalInvoiceTotalUsd,
    blNumber: textFallback.blNumber,
    containers: mergedContainers,
    extractedTextPreview: fullText.slice(0, 6000),
  };
}

export async function POST(request) {
  try {
    // 1. Authenticate session and authorize active Foreign Trade Admin OR Supplier BEFORE reading payload
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: 'No autenticado.' }, { status: 401 });
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('role, sub_role, is_active')
      .eq('id', user.id)
      .single();
    const authz = authorizeForeignTradeProfile(profile, { allowSupplier: true });
    if (!authz.ok) {
      return NextResponse.json({ error: authz.error }, { status: authz.status });
    }

    const contentLength = Number(request.headers.get('content-length') || 0);
    if (contentLength > MAX_FOREIGN_TRADE_UPLOAD_BYTES + 512 * 1024) {
      return NextResponse.json(
        { error: 'La carga supera el límite máximo permitido de 15 MB.' },
        { status: 413 }
      );
    }

    const formData = await request.formData();
    const file = formData.get('file');
    const docType = String(formData.get('docType') || 'invoice');
    const loadingPortsRaw = String(formData.get('loadingPorts') || '[]');
    const poSkusRaw = String(formData.get('poSkus') || '[]');

    if (
      loadingPortsRaw.length > MAX_JSON_META_CHARS ||
      poSkusRaw.length > MAX_JSON_META_CHARS
    ) {
      return NextResponse.json(
        { error: 'Metadatos auxiliares exceden el límite permitido.' },
        { status: 413 }
      );
    }

    const fileCheck = validateForeignTradeUpload({
      file,
      maxBytes: MAX_FOREIGN_TRADE_UPLOAD_BYTES,
      docType,
      actorRole: authz.actorRole,
    });
    if (!fileCheck.ok) {
      return NextResponse.json({ error: fileCheck.error }, { status: fileCheck.status });
    }

    let loadingPorts = [];
    let poSkus = [];
    try {
      loadingPorts = JSON.parse(loadingPortsRaw);
    } catch {}
    try {
      poSkus = JSON.parse(poSkusRaw);
    } catch {}

    const rawFileName = String(file.name || '');
    const fileName = rawFileName.toLowerCase();
    const arrayBuffer = await file.arrayBuffer();
    if (arrayBuffer.byteLength > MAX_FOREIGN_TRADE_UPLOAD_BYTES) {
      return NextResponse.json(
        { error: 'El archivo supera el límite máximo permitido de 15 MB.' },
        { status: 413 }
      );
    }
    const buffer = Buffer.from(arrayBuffer);

    let extracted = null;
    let method = 'deterministic';
    const isPdf = fileName.endsWith('.pdf');
    const isExcel =
      fileName.endsWith('.xlsx') || fileName.endsWith('.xls') || fileName.endsWith('.csv');

    if (isExcel) {
      method = 'excel_deterministic';
      extracted = parseExcelWorkbookBuffer(buffer, loadingPorts, poSkus);
    } else if (isPdf) {
      method = 'pdf_deterministic';
      const pdfText = extractTextFromPdfBuffer(buffer);
      extracted = {
        ...parseInvoiceAndContainersFromText(pdfText, loadingPorts, poSkus),
        extractedTextPreview: pdfText.slice(0, 6000),
      };
    } else {
      return NextResponse.json({
        method: 'unsupported_preview',
        fields: {},
      });
    }

    // Gemini Multimodal Fallback (uses GOOGLE_GEMINI_API_KEY, sends native PDF bytes for CIDFont/Excel-PDF/BL!)
    const apiKey = process.env.GOOGLE_GEMINI_API_KEY || process.env.GEMINI_API_KEY;
    const isBlDoc = docType === 'bl';
    const isDebitDoc = docType === 'debit_note';
    const needsAiFallback =
      isBlDoc ||
      isDebitDoc ||
      ((docType === 'invoice' || docType === 'pi_confirmation') &&
        (!extracted.invoiceNumber || !extracted.invoiceDateIso || !extracted.finalInvoiceTotalUsd)) ||
      (docType === 'packing_list' && (!extracted.containers || extracted.containers.length === 0));

    if (needsAiFallback && apiKey) {
      const genAI = new GoogleGenerativeAI(apiKey);
      const prompt = isBlDoc
        ? [
            'Extract shipping fields from this Ocean Bill of Lading (MBL / HBL) PDF and return ONLY valid JSON with no markdown fences:',
            '{"blNumber":"","shippingLineCode":"WHL|ONE|MSC|MAEU|CMDU|COSU|HLCU|EGLV|OOLU|ZIMU|PIL|HDMU|YMLU|TSLU|CULU|KMTC|SITC|SELD|APLU or empty","vesselVoyage":"","etdDate":"YYYY-MM-DD","portOfLoading":"","portOfDischarge":"","customsOfficeCode":"160 for Manzanillo, 510 for Lazaro Cardenas, or empty","forwarderRef":"","containers":[{"containerNumber":"","sealNumber":"","type":"40HQ","packages":"","grossWeightKg":""}]}',
            'Rules: shippingLineCode must map carrier name (Wan Hai -> WHL, ONE -> ONE, MSC -> MSC, Maersk -> MAEU, CMA CGM -> CMDU, COSCO -> COSU, Hapag-Lloyd -> HLCU, Evergreen -> EGLV, OOCL -> OOLU, ZIM -> ZIMU, PIL / Pacific International Lines -> PIL, HMM / Hyundai -> HDMU, Yang Ming -> YMLU, T.S. Lines -> TSLU, CU Lines / China United -> CULU, KMTC -> KMTC, SITC -> SITC, Sea Lead -> SELD, APL -> APLU). etdDate is Shipped On Board date in YYYY-MM-DD. grossWeightKg & packages must be plain numbers with no units or commas.',
            !isPdf && extracted.extractedTextPreview
              ? `DOCUMENT TEXT:\n${extracted.extractedTextPreview}`
              : '',
          ]
            .filter(Boolean)
            .join('\n')
        : isDebitDoc
        ? [
            'Extract freight & incrementable charges from this Forwarder Debit Note / Ocean Freight Invoice and return ONLY valid JSON with no markdown fences:',
            '{"blNumber":"","forwarderRef":"","oceanFreightPureUsd":"","oceanCarrierChargesUsd":"","insuranceUsd":""}',
            'Rules: All USD fields must be plain numbers like "13616.00" with no $ or commas. oceanFreightPureUsd is Ocean Freight (O/F). oceanCarrierChargesUsd is sum of origin/destination carrier surcharges in USD (if itemized separately from O/F). insuranceUsd is cargo insurance in USD if present. forwarderRef is the Forwarder Job No., File No., Debit Note Ref, or Booking Ref (e.g. "002SZH2609090" or "036SZH2610008"). blNumber: ONLY return the carrier Master B/L (MBL) if explicitly distinct from forwarderRef; NEVER copy forwarderRef into blNumber.',
            !isPdf && extracted.extractedTextPreview
              ? `DOCUMENT TEXT:\n${extracted.extractedTextPreview}`
              : '',
          ]
            .filter(Boolean)
            .join('\n')
        : [
            'Extract commercial shipping fields from this international export document (Commercial Invoice, Proforma Invoice, or Packing List) and return ONLY valid JSON with no markdown fences:',
            '{"invoiceNumber":"","invoiceDateIso":"YYYY-MM-DD","incoterm":"FOB|EXW|CIF|CFR|DDP or empty","portOfLoading":"","finalInvoiceTotalUsd":"","blNumber":"","containers":[{"containerNumber":"","sealNumber":"","type":"40HQ","packages":"","grossWeightKg":"","skuBreakdownText":""}]}',
            'Rules: invoiceDateIso MUST be YYYY-MM-DD. finalInvoiceTotalUsd MUST be a plain number like "36354.00" with no $ or commas. containerNumber MUST be ISO 11-char code like WHSU8155936. portOfLoading: ONLY fill if the EXACT port/terminal name (e.g. Shekou, Yantian, Ningbo, Shanghai) is explicitly written on the document; if it only says a generic city like "Shenzhen" or is missing, return "" so the user selects it manually.',
            loadingPorts.length ? `Valid specific Port of Loading values (ONLY return one if explicitly named on the document — NEVER guess): ${loadingPorts.join(', ')}` : '',
            poSkus.length
              ? `Known SKUs (internal or supplier — ALWAYS pick the most specific color/variant match, e.g. "SN-C04 BLACK" when row says "SN-C04 FOLDING CHAIR BLACK" and "SN-C04" when WHITE; always report PCS quantity, never CTNS): ${poSkus.join(', ')}`
              : '',
            !isPdf && extracted.extractedTextPreview
              ? `DOCUMENT TEXT:\n${extracted.extractedTextPreview}`
              : '',
          ]
            .filter(Boolean)
            .join('\n');

      for (const modelName of GEMINI_MODELS) {
        try {
          const model = genAI.getGenerativeModel({ model: modelName });
          const contents = isPdf
            ? [
                {
                  inlineData: {
                    data: buffer.toString('base64'),
                    mimeType: 'application/pdf',
                  },
                },
                prompt,
              ]
            : [prompt];

          const aiRes = await model.generateContent(contents);
          const rawText = aiRes.response.text();
          const jsonMatch = rawText.match(/\{[\s\S]*\}/);
          if (!jsonMatch) continue;
          const parsed = JSON.parse(jsonMatch[0]);
          if (parsed && typeof parsed === 'object') {
            method = `${method}+gemini(${modelName})`;
            extracted.invoiceNumber =
              extracted.invoiceNumber || String(parsed.invoiceNumber || '').trim().toUpperCase();
            extracted.invoiceDateIso =
              extracted.invoiceDateIso || normalizeToIsoDate(parsed.invoiceDateIso);
            extracted.incoterm =
              extracted.incoterm || String(parsed.incoterm || '').trim().toUpperCase();
            extracted.portOfLoading =
              extracted.portOfLoading ||
              matchSupplierPort(parsed.portOfLoading, loadingPorts) ||
              String(parsed.portOfLoading || '').trim();
            if (!extracted.finalInvoiceTotalUsd && parsed.finalInvoiceTotalUsd) {
              const cleaned = String(parsed.finalInvoiceTotalUsd).replace(/[^0-9.]/g, '');
              if (Number(cleaned) > 0) extracted.finalInvoiceTotalUsd = cleaned;
            }
            extracted.blNumber =
              String(parsed.blNumber || '').trim().toUpperCase() || extracted.blNumber;

            // BL & Maritime fields
            if (parsed.shippingLineCode) {
              const rawCarrier = String(parsed.shippingLineCode).trim().toUpperCase();
              const carrierAliases = {
                PCIU: 'PIL',
                PILU: 'PIL',
                WHLC: 'WHL',
                ONEY: 'ONE',
                MSCU: 'MSC',
                CMAU: 'CMDU',
                OOCL: 'OOLU',
                HMM: 'HDMU',
                YML: 'YMLU',
                TSL: 'TSLU',
                CUL: 'CULU',
                APL: 'APLU',
              };
              extracted.shippingLineCode = carrierAliases[rawCarrier] || rawCarrier;
            }
            if (parsed.vesselVoyage) {
              extracted.vesselVoyage = String(parsed.vesselVoyage).trim().toUpperCase();
            }
            if (parsed.etdDate) {
              extracted.etdDate = normalizeToIsoDate(parsed.etdDate);
            }
            if (parsed.portOfDischarge) {
              extracted.portOfDischarge = String(parsed.portOfDischarge).trim().toUpperCase();
            }
            if (parsed.customsOfficeCode) {
              extracted.customsOfficeCode = String(parsed.customsOfficeCode).trim();
            }
            if (parsed.forwarderRef) {
              extracted.forwarderRef = String(parsed.forwarderRef).trim().toUpperCase();
            }
            // Debit Note / Freight fields
            for (const fKey of ['oceanFreightPureUsd', 'oceanCarrierChargesUsd', 'insuranceUsd']) {
              if (parsed[fKey]) {
                const cleaned = String(parsed[fKey]).replace(/[^0-9.]/g, '');
                if (Number(cleaned) > 0) extracted[fKey] = cleaned;
              }
            }

            if (Array.isArray(parsed.containers) && parsed.containers.length > 0) {
              const aiContainers = parsed.containers
                .filter((c) => c && c.containerNumber)
                .map((c, idx) => ({
                  id: `ai-cnt-${Date.now()}-${idx + 1}`,
                  containerNumber: String(c.containerNumber || '').trim().toUpperCase(),
                  sealNumber: String(c.sealNumber || '').trim(),
                  type: String(c.type || '40HQ').trim(),
                  packages: String(c.packages || '').replace(/,/g, '').trim(),
                  grossWeightKg: String(c.grossWeightKg || '').replace(/,/g, '').trim(),
                  netWeightKg: '',
                  cbm: '',
                  dispatchCode: idx < 2 ? '-00' : '-01',
                  skuBreakdownText: String(c.skuBreakdownText || '').trim(),
                }));
              if (aiContainers.length > 0 && (isBlDoc || !extracted.containers?.length)) {
                extracted.containers = aiContainers;
              }
            }
            break;
          }
        } catch (aiErr) {
          console.warn(`parse-supplier-doc Gemini (${modelName}) fallback:`, aiErr?.message);
        }
      }
    }

    // Never allow a container number (e.g. HPCU5348463 / HPFU5348463) or B/L number to leak into invoiceNumber
    if (
      extracted.invoiceNumber &&
      (isContainerNumberLike(extracted.invoiceNumber) ||
        (extracted.blNumber && extracted.invoiceNumber === extracted.blNumber) ||
        (extracted.containers || []).some(
          (c) => String(c.containerNumber || '').toUpperCase() === extracted.invoiceNumber
        ))
    ) {
      extracted.invoiceNumber = '';
    }

    // Last-resort filename hint for Invoice Number if still blank (strictly for Commercial Invoice / PI, never Packing List)
    if (!extracted.invoiceNumber && (docType === 'invoice' || docType === 'pi_confirmation')) {
      const fromName = extractInvoiceNumberFromFilename(rawFileName);
      if (fromName && !isContainerNumberLike(fromName)) extracted.invoiceNumber = fromName;
    }

    // Deterministic fallback for Forwarder Ref (Job/Booking/DN Ref like 002SZH2609090 or 036SZH2610007) from text or filename
    if (!extracted.forwarderRef) {
      const refText = `${extracted.extractedTextPreview || ''}\n${rawFileName || ''}`;
      const explicitRef =
        refText.match(
          /\b(?:JOB|FILE|OUR\s+REF|REF(?:ERENCE)?|DEBIT\s+NOTE|D\/N|BOOKING)\s*(?:NO\.?|#|:)\s*[:#]?\s*([0-9]{2,4}[A-Z]{2,5}[0-9]{6,10}|[A-Z0-9-]{7,18})\b/i
        ) ||
        refText.match(/\b(\d{3}[A-Z]{3}\d{7})\b/);
      if (explicitRef && explicitRef[1]) {
        const cand = explicitRef[1].trim().toUpperCase();
        if (
          !isContainerNumberLike(cand) &&
          cand !== extracted.blNumber &&
          cand !== extracted.invoiceNumber
        ) {
          extracted.forwarderRef = cand;
        }
      }
    }

    // Never allow a Forwarder Job/HBL ref (e.g. 036SZH2610008 / 002SZH2609090) to overwrite blNumber on Debit Notes
    if (
      extracted.blNumber &&
      (isDebitDoc ||
        (extracted.forwarderRef && extracted.blNumber === extracted.forwarderRef) ||
        /^\d{3}[A-Z]{3}\d{7}$/.test(extracted.blNumber))
    ) {
      if (/^\d{3}[A-Z]{3}\d{7}$/.test(extracted.blNumber) && !extracted.forwarderRef) {
        extracted.forwarderRef = extracted.blNumber;
      }
      if (
        isDebitDoc &&
        ((extracted.forwarderRef && extracted.blNumber === extracted.forwarderRef) ||
          /^\d{3}[A-Z]{3}\d{7}$/.test(extracted.blNumber))
      ) {
        extracted.blNumber = '';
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
