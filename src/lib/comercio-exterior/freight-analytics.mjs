// Ocean & Inland Freight Normalization & Monthly History Engine
// Auto-detects container counts from ISO 6346 codes in container_label (e.g. ONEU4822727 / TCNU6894371)
// so historical receptions from 2025-2026+ normalize cleanly to USD / container without extra manual fields.

const ISO_CONTAINER_REGEX = /[A-Z]{4}\s*-?\s*\d{7}/gi;

const MONTH_SHORT_ES = [
  'Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun',
  'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic',
];

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/**
 * Extracts normalized unique ISO 6346 container numbers (4 letters + 7 digits) from a container label string.
 */
export function extractContainerCodes(containerLabel = '') {
  const raw = String(containerLabel || '').toUpperCase();
  if (!raw.trim()) return [];
  const matches = raw.match(ISO_CONTAINER_REGEX) || [];
  const unique = [];
  const seen = new Set();
  for (const m of matches) {
    const clean = m.replace(/[\s-]+/g, '');
    if (clean.length === 11 && !seen.has(clean)) {
      seen.add(clean);
      unique.push(clean);
    }
  }
  return unique;
}

/**
 * Counts containers represented by a reception's container_label.
 * Priority:
 *  1) Valid ISO 6346 container codes (AAAA1234567)
 *  2) Explicit separator-delimited segments (when non-ISO labels are used, e.g. "Ctr 1 / Ctr 2")
 *  3) 0 when empty or "Sin etiqueta"
 */
export function countContainersFromLabel(containerLabel = '') {
  const raw = String(containerLabel || '').trim();
  if (!raw || /^sin\s+etiqueta$/i.test(raw) || raw === '-' || raw === '—') {
    return { count: 0, codes: [], method: 'none', isIso: false };
  }

  const isoCodes = extractContainerCodes(raw);
  if (isoCodes.length > 0) {
    return { count: isoCodes.length, codes: isoCodes, method: 'iso', isIso: true };
  }

  const segments = raw
    .split(/[\/,;|+\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 3 && !/^sin\s+etiqueta$/i.test(s));

  if (segments.length > 0) {
    return { count: segments.length, codes: segments, method: 'split', isIso: false };
  }

  return { count: 1, codes: [raw], method: 'fallback', isIso: false };
}

/**
 * Computes clean normalized freight metrics (totals + per-container rates) for a single reception.
 */
export function computeReceptionFreightMetrics(reception = {}) {
  const detected = countContainersFromLabel(reception.container_label);
  const freightMaritimeUsd = round2(Number(reception.freight_maritime) || 0);
  const shippingLineChargesUsd = round2(Number(reception.shipping_line_charges) || 0);
  const cargoInsuranceUsd = round2(Number(reception.cargo_insurance) || 0);
  const totalMaritimeUsd = round2(freightMaritimeUsd + shippingLineChargesUsd + cargoInsuranceUsd);
  const freightNationalMxn = round2(Number(reception.freight_national) || 0);
  const exchangeRateFreight = Number(reception.exchange_rate_freight) || 1;

  // Fallback to 1 container for rate math only when maritime freight was captured but label is blank
  const containerCount =
    detected.count > 0
      ? detected.count
      : freightMaritimeUsd > 0 || totalMaritimeUsd > 0
      ? 1
      : 0;

  const dateRaw = String(reception.reception_date || reception.created_at || '').slice(0, 10);
  const dateMatch = dateRaw.match(/^(\d{4})-(\d{2})/);
  const year = dateMatch ? dateMatch[1] : null;
  const monthKey = dateMatch ? `${dateMatch[1]}-${dateMatch[2]}` : null;
  const monthNum = dateMatch ? Number(dateMatch[2]) : null;
  const monthLabel =
    monthKey && monthNum >= 1 && monthNum <= 12
      ? `${MONTH_SHORT_ES[monthNum - 1]} ${year}`
      : 'Sin fecha';

  return {
    containerCount,
    detectedContainerCount: detected.count,
    containerCodes: detected.codes,
    isIsoDetected: detected.isIso,
    freightMaritimeUsd,
    shippingLineChargesUsd,
    cargoInsuranceUsd,
    totalMaritimeUsd,
    freightPerContainerUsd: containerCount > 0 ? round2(freightMaritimeUsd / containerCount) : 0,
    chargesPerContainerUsd: containerCount > 0 ? round2(shippingLineChargesUsd / containerCount) : 0,
    insurancePerContainerUsd: containerCount > 0 ? round2(cargoInsuranceUsd / containerCount) : 0,
    totalMaritimePerContainerUsd: containerCount > 0 ? round2(totalMaritimeUsd / containerCount) : 0,
    freightNationalMxn,
    freightNationalPerContainerMxn: containerCount > 0 ? round2(freightNationalMxn / containerCount) : 0,
    exchangeRateFreight,
    dateRaw,
    year,
    monthKey,
    monthLabel,
  };
}

/**
 * Aggregates historical ocean freight month-by-month with true container-weighted average rates (USD/container).
 */
export function buildMonthlyOceanFreightHistory(
  receptions = [],
  { year = null, includeDrafts = false } = {}
) {
  const eligible = [];
  const yearsSet = new Set();

  for (const r of Array.isArray(receptions) ? receptions : []) {
    if (!r) continue;
    if (r.status === 'cancelled') continue;
    if (!includeDrafts && r.status !== 'completed') continue;

    const metrics = computeReceptionFreightMetrics(r);
    if (metrics.freightMaritimeUsd <= 0 && metrics.totalMaritimeUsd <= 0) continue;
    if (!metrics.monthKey || !metrics.year) continue;

    yearsSet.add(metrics.year);
    if (year && year !== 'all' && metrics.year !== String(year)) continue;

    eligible.push({ reception: r, metrics });
  }

  const years = Array.from(yearsSet).sort((a, b) => b.localeCompare(a));
  const byMonth = new Map();

  for (const { reception: r, metrics: m } of eligible) {
    let bucket = byMonth.get(m.monthKey);
    if (!bucket) {
      bucket = {
        monthKey: m.monthKey,
        monthLabel: m.monthLabel,
        year: m.year,
        operationsCount: 0,
        containersCount: 0,
        totalFreightUsd: 0,
        totalChargesUsd: 0,
        totalInsuranceUsd: 0,
        totalMaritimeUsd: 0,
        minFreightPerCtrUsd: Infinity,
        maxFreightPerCtrUsd: 0,
        operations: [],
      };
      byMonth.set(m.monthKey, bucket);
    }

    bucket.operationsCount += 1;
    bucket.containersCount += m.containerCount;
    bucket.totalFreightUsd = round2(bucket.totalFreightUsd + m.freightMaritimeUsd);
    bucket.totalChargesUsd = round2(bucket.totalChargesUsd + m.shippingLineChargesUsd);
    bucket.totalInsuranceUsd = round2(bucket.totalInsuranceUsd + m.cargoInsuranceUsd);
    bucket.totalMaritimeUsd = round2(bucket.totalMaritimeUsd + m.totalMaritimeUsd);
    if (m.freightPerContainerUsd > 0) {
      bucket.minFreightPerCtrUsd = Math.min(bucket.minFreightPerCtrUsd, m.freightPerContainerUsd);
      bucket.maxFreightPerCtrUsd = Math.max(bucket.maxFreightPerCtrUsd, m.freightPerContainerUsd);
    }
    bucket.operations.push({
      id: r.id,
      operationNumber: r.operation_number || 'S/N',
      containerLabel: r.container_label || 'Sin etiqueta',
      date: m.dateRaw,
      status: r.status,
      containersCount: m.containerCount,
      freightMaritimeUsd: m.freightMaritimeUsd,
      freightPerContainerUsd: m.freightPerContainerUsd,
      shippingLineChargesUsd: m.shippingLineChargesUsd,
      cargoInsuranceUsd: m.cargoInsuranceUsd,
      totalMaritimePerContainerUsd: m.totalMaritimePerContainerUsd,
    });
  }

  const months = Array.from(byMonth.values())
    .sort((a, b) => a.monthKey.localeCompare(b.monthKey))
    .map((b) => ({
      ...b,
      minFreightPerCtrUsd: b.minFreightPerCtrUsd === Infinity ? 0 : round2(b.minFreightPerCtrUsd),
      maxFreightPerCtrUsd: round2(b.maxFreightPerCtrUsd),
      weightedAvgFreightPerCtrUsd: b.containersCount > 0 ? round2(b.totalFreightUsd / b.containersCount) : 0,
      weightedAvgChargesPerCtrUsd: b.containersCount > 0 ? round2(b.totalChargesUsd / b.containersCount) : 0,
      weightedAvgTotalPerCtrUsd: b.containersCount > 0 ? round2(b.totalMaritimeUsd / b.containersCount) : 0,
    }));

  const totalOps = months.reduce((s, m) => s + m.operationsCount, 0);
  const totalContainers = months.reduce((s, m) => s + m.containersCount, 0);
  const totalFreightUsd = round2(months.reduce((s, m) => s + m.totalFreightUsd, 0));
  const totalChargesUsd = round2(months.reduce((s, m) => s + m.totalChargesUsd, 0));
  const totalInsuranceUsd = round2(months.reduce((s, m) => s + m.totalInsuranceUsd, 0));
  const totalMaritimeUsd = round2(months.reduce((s, m) => s + m.totalMaritimeUsd, 0));

  return {
    years,
    months,
    totals: {
      operationsCount: totalOps,
      containersCount: totalContainers,
      totalFreightUsd,
      totalChargesUsd,
      totalInsuranceUsd,
      totalMaritimeUsd,
      weightedAvgFreightPerCtrUsd: totalContainers > 0 ? round2(totalFreightUsd / totalContainers) : 0,
      weightedAvgChargesPerCtrUsd: totalContainers > 0 ? round2(totalChargesUsd / totalContainers) : 0,
      weightedAvgTotalPerCtrUsd: totalContainers > 0 ? round2(totalMaritimeUsd / totalContainers) : 0,
    },
  };
}
