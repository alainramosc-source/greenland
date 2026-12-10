import { NextResponse } from 'next/server';
import zlib from 'zlib';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { createClient } from '@/utils/supabase/server';
import { parseProformaText } from '@/lib/comercio-exterior/glosa.mjs';
import {
  authorizeForeignTradeProfile,
  validateForeignTradeUpload,
  MAX_FOREIGN_TRADE_UPLOAD_BYTES,
  MAX_PROFORMA_TEXT_CHARS,
} from '@/lib/comercio-exterior/api-auth.mjs';

const GEMINI_MODELS = [
  'gemini-2.5-flash',
  'gemini-3.5-flash',
  'gemini-3.6-flash',
  'gemini-3.7-flash',
  'gemini-3-flash-preview',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
];

function decodePdfHexToken(hexStr, cmap, mode = 'auto') {
  const cleanHex = String(hexStr || '').replace(/\s+/g, '');
  if (!cleanHex) return '';

  // 4-digit glyph IDs (Identity-H / CID)
  if (cleanHex.length % 4 === 0) {
    let out = '';
    for (let i = 0; i < cleanHex.length; i += 4) {
      const gid = parseInt(cleanHex.slice(i, i + 4), 16);
      if (!Number.isFinite(gid)) continue;
      if (mode !== 'offset29' && cmap.has(gid)) {
        out += cmap.get(gid);
      } else if (mode !== 'cmapOnly' && gid >= 3 && gid <= 220) {
        out += String.fromCharCode(gid + 29);
      } else if (gid >= 32 && gid <= 255) {
        out += String.fromCharCode(gid);
      }
    }
    return out;
  }

  // 2-digit byte hex string
  if (cleanHex.length % 2 === 0) {
    let out = '';
    for (let i = 0; i < cleanHex.length; i += 2) {
      const b = parseInt(cleanHex.slice(i, i + 2), 16);
      if (Number.isFinite(b) && b >= 32 && b <= 255) {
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

function decodeBtBlocks(decompressedStreams, cmap, mode = 'auto') {
  const lines = [];
  for (const str of decompressedStreams) {
    if (!/\bBT\b/.test(str) || !/\bET\b/.test(str)) continue;
    const btBlocks = str.match(/\bBT\b[\s\S]*?\bET\b/g) || [];
    for (const block of btBlocks) {
      const tjOps =
        block.match(
          /\[[^\]]*\]\s*TJ|\([^()\\]*(?:\\.[^()\\]*)*\)\s*(?:Tj|'|")|<[0-9A-Fa-f\s]+>\s*Tj/g
        ) || [block];
      const cellStrings = [];
      for (const op of tjOps) {
        let lineText = '';
        const tokenRegex =
          /<([0-9A-Fa-f\s]+)>|(-?\d+(?:\.\d+)?)|\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
        let tm;
        while ((tm = tokenRegex.exec(op))) {
          if (tm[1]) {
            lineText += decodePdfHexToken(tm[1], cmap, mode);
          } else if (tm[2]) {
            // Only treat negative numbers as kerning jumps inside [...] TJ arrays
            if (op.trim().startsWith('[')) {
              const kern = Number(tm[2]);
              if (kern < -180 && !lineText.endsWith(' ')) {
                lineText += ' ';
              }
            }
          } else if (tm[3]) {
            lineText += tm[3]
              .replace(/\\n/g, '\n')
              .replace(/\\r/g, '\n')
              .replace(/\\t/g, ' ')
              .replace(/\\\(/g, '(')
              .replace(/\\\)/g, ')')
              .replace(/\\\\/g, '\\');
          }
        }
        const cleaned = lineText.replace(/\s+/g, ' ').trim();
        if (cleaned) {
          cellStrings.push(cleaned);
        }
      }
      if (cellStrings.length > 0) {
        lines.push(cellStrings.join(' '));
      }
    }
  }
  return lines.join('\n');
}

// Decompresses FlateDecode streams (or reads plain uncompressed streams) inside a PDF buffer and decodes both Identity-H hex glyphs (<XXXX...>) and literal strings
export function extractDecompressedTextFromPdf(buffer) {
  const rawLatin = buffer.toString('latin1');
  const decompressedStreams = [];

  const streamStartRegex = /stream(?:\r\n|\r|\n)/g;
  let match;
  while ((match = streamStartRegex.exec(rawLatin))) {
    const startByte = match.index + match[0].length;
    const endIdx = rawLatin.indexOf('endstream', startByte);
    if (endIdx === -1) break;

    let endByte = endIdx;
    if (rawLatin[endByte - 2] === '\r' && rawLatin[endByte - 1] === '\n') endByte -= 2;
    else if (rawLatin[endByte - 1] === '\n' || rawLatin[endByte - 1] === '\r') endByte -= 1;

    if (endByte > startByte) {
      const subBuf = buffer.subarray(startByte, endByte);
      let streamStr = null;
      try {
        streamStr = zlib.inflateSync(subBuf).toString('latin1');
      } catch {
        try {
          streamStr = zlib.inflateRawSync(subBuf).toString('latin1');
        } catch {
          // Uncompressed plain-text PDF stream (e.g. << /Length ... >> without /Filter /FlateDecode)
          const rawStream = subBuf.toString('latin1');
          if (/\bBT\b/.test(rawStream) || rawStream.includes('beginbf')) {
            streamStr = rawStream;
          }
        }
      }
      if (streamStr) {
        decompressedStreams.push(streamStr);
      }
    }
    streamStartRegex.lastIndex = endIdx + 9;
  }

  const cmap = parseCMapFromStreams(decompressedStreams);
  const autoText = decodeBtBlocks(decompressedStreams, cmap, 'auto');
  const hasPedimentoKeywords = (txt) =>
    /PEDIMENTO|VALOR\s+ADUANA|PARTIDAS|FRACCION|CONTRIBUCIONES/i.test(String(txt || ''));

  // Never concatenate autoText + offset29Text (that duplicated the entire PDF and doubled PARTIDAS!).
  // Use autoText when readable; only fall back to offset29Text if CMap decoding did not yield readable pedimento keywords.
  if (hasPedimentoKeywords(autoText)) {
    return autoText;
  }
  const offset29Text =
    cmap.size > 0 ? decodeBtBlocks(decompressedStreams, cmap, 'offset29') : '';
  if (hasPedimentoKeywords(offset29Text)) {
    return offset29Text;
  }
  return autoText || offset29Text;
}

export async function POST(request) {
  try {
    // 1. Authenticate session and enforce Foreign Trade Admin role BEFORE reading formData/files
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
    const authz = authorizeForeignTradeProfile(profile, { allowSupplier: false });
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
    const rawText = formData.get('text');

    if (rawText && String(rawText).trim()) {
      const textStr = String(rawText);
      if (textStr.length > MAX_PROFORMA_TEXT_CHARS) {
        return NextResponse.json(
          { error: 'El texto pegado excede el tamaño máximo permitido.' },
          { status: 413 }
        );
      }
      const parsed = parseProformaText(textStr);
      return NextResponse.json({ fields: parsed, source: 'text' });
    }

    const fileCheck = validateForeignTradeUpload({
      file,
      maxBytes: MAX_FOREIGN_TRADE_UPLOAD_BYTES,
      allowedExtensions: ['.pdf'],
      actorRole: authz.actorRole,
    });
    if (!fileCheck.ok) {
      return NextResponse.json({ error: fileCheck.error }, { status: fileCheck.status });
    }

    const arrayBuffer = await file.arrayBuffer();
    if (arrayBuffer.byteLength > MAX_FOREIGN_TRADE_UPLOAD_BYTES) {
      return NextResponse.json(
        { error: 'El archivo PDF supera el límite máximo permitido de 15 MB.' },
        { status: 413 }
      );
    }
    const buffer = Buffer.from(arrayBuffer);

    // 1. Decompress PDF streams and decode glyph tables deterministically
    const decompressedText = extractDecompressedTextFromPdf(buffer);
    const regexFields = parseProformaText(decompressedText);

    // 2. If deterministic PDF extraction already got the core proforma fields, return immediately
    if (Object.keys(regexFields).length >= 5) {
      return NextResponse.json({
        fields: regexFields,
        source: 'pdf-zlib',
      });
    }

    // 3. Fallback / supplement with Gemini multimodal PDF extraction if API key is configured
    let aiFields = {};
    const apiKey = process.env.GOOGLE_GEMINI_API_KEY;
    if (apiKey) {
      const genAI = new GoogleGenerativeAI(apiKey);
      const prompt = `Extrae los datos declarados en esta Proforma de Pedimento Aduanal Mexicano (Anexo 22) y devuélvelos ÚNICAMENTE en un objeto JSON válido (sin markdown) con estas llaves exactas (usa string vacío "" si algún dato no aparece, y números sin comas ni signos de pesos):
{
  "pedimentoNumber": "",
  "operationType": "IMP",
  "pedimentoKey": "A1",
  "destinationKey": "IMD",
  "customsOffice": "",
  "declaredEntryDate": "",
  "declaredPaymentDate": "",
  "declaredTdcPedimento": "",
  "declaredValorDolares": "",
  "declaredValorAduanaMxn": "",
  "declaredValorComercialMxn": "",
  "declaredFleteMxn": "",
  "declaredSeguroMxn": "",
  "declaredObsFleteUsd": "",
  "declaredObsSeguroUsd": "",
  "declaredCcMxn": "",
  "declaredTotalLiquidationMxn": "",
  "declaredGrossWeightKg": "",
  "declaredPackages": "",
  "declaredBlNumber": "",
  "declaredContainers": "",
  "declaredInvoiceNumber": "",
  "declaredCoveNumber": "",
  "declaredInvoiceDate": "",
  "declaredIncoterm": "",
  "declaredValMonFactUsd": "",
  "declaredSupplierName": "",
  "declaredSupplierTaxId": "",
  "declaredSupplierAddress": "",
  "declaredVinculacion": "",
  "declaredImporterRfc": "",
  "declaredImporterAddress": "",
  "declaredPartidas": [
    {
      "seq": 1,
      "fraction": "",
      "nico": "",
      "igiRate": 0,
      "qty": 0,
      "ccMxn": 0,
      "nom": ""
    }
  ]
}`;

      for (const modelName of GEMINI_MODELS) {
        try {
          const model = genAI.getGenerativeModel({ model: modelName });
          const result = await model.generateContent([
            {
              inlineData: {
                data: buffer.toString('base64'),
                mimeType: file.type || 'application/pdf',
              },
            },
            prompt,
          ]);
          const responseText = result.response.text();
          const jsonMatch = responseText.match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            aiFields = JSON.parse(jsonMatch[0]);
            break;
          }
        } catch (aiErr) {
          console.warn(`Gemini (${modelName}) fallback:`, aiErr?.message);
        }
      }
    }

    const merged = { ...regexFields };
    for (const [k, v] of Object.entries(aiFields)) {
      if (k === 'declaredPartidas' && Array.isArray(v) && v.length > 0 && !merged.declaredPartidas) {
        merged.declaredPartidas = v;
        continue;
      }
      if (v !== '' && v != null && !Array.isArray(v)) {
        merged[k] = String(v).replace(/,/g, '').trim();
      }
    }

    return NextResponse.json({
      fields: merged,
      source: Object.keys(aiFields).length > 0 ? 'hybrid-ai-pdf' : 'pdf-zlib',
    });
  } catch (err) {
    return NextResponse.json(
      { error: err?.message || 'Error al procesar la proforma' },
      { status: 500 }
    );
  }
}
