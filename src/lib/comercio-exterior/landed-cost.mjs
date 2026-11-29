function sumCents(amounts) {
  let total = 0;
  for (const amount of amounts) {
    if (!Number.isSafeInteger(amount) || amount < 0) {
      throw new RangeError('Amounts must be nonnegative integer cents');
    }
    total += amount;
    if (!Number.isSafeInteger(total)) {
      throw new RangeError('The total exceeds the supported monetary range');
    }
  }
  return total;
}

function allocateByWeight(amountCents, weights) {
  const totalWeight = weights.reduce((sum, w) => sum + w, 0n);
  if (totalWeight <= 0n || amountCents === 0) return weights.map(() => 0);

  const shares = weights.map((weight, index) => {
    const numerator = BigInt(amountCents) * weight;
    return {
      index,
      cents: Number(numerator / totalWeight),
      remainder: numerator % totalWeight,
    };
  });
  const remaining = amountCents - sumCents(shares.map(({ cents }) => cents));
  const ranked = [...shares].sort((a, b) => {
    if (a.remainder === b.remainder) return a.index - b.index;
    return a.remainder > b.remainder ? -1 : 1;
  });
  for (const share of ranked.slice(0, remaining)) share.cents += 1;
  return shares.map(({ cents }) => cents);
}

// Inputs are MXN cents. Include each cash charge once, with its recoverable portion.
// Supports:
//  - Direct per-line IGI / taxes (line.directChargeCents) when allocationMode !== 'value_only'
//  - Freight/handling allocation by CBM (m3) when allocationMode === 'hybrid_cbm' and all active lines have unitCbm > 0
//  - Automatic fallback to purchase value allocation when any active line lacks validated CBM
//  - Per-line and aggregate sales revenue, gross profit, unit profit, and profit margin
export function calculateLandedCost({ lines, charges, allocationMode = 'hybrid_cbm' }) {
  for (const line of lines) {
    const { quantity, purchaseValueCents } = line;
    const directChargeCents = line.directChargeCents ?? 0;
    if (
      !Number.isSafeInteger(quantity) ||
      quantity < 0 ||
      (quantity === 0 && (purchaseValueCents !== 0 || directChargeCents !== 0))
    ) {
      throw new RangeError('Each line must have a valid quantity and purchase value');
    }
    sumCents([purchaseValueCents, directChargeCents]);
  }

  for (const charge of charges) {
    const { amountCents } = charge;
    const recoverableCents = charge.recoverableCents ?? 0;
    sumCents([amountCents, recoverableCents]);
    if (recoverableCents > amountCents) {
      throw new RangeError('The recoverable portion cannot exceed the charge');
    }
  }

  const purchaseCents = sumCents(lines.map(({ purchaseValueCents }) => purchaseValueCents));
  const directLinesCents = sumCents(lines.map((line) => line.directChargeCents ?? 0));
  const chargeCents = sumCents(charges.map(({ amountCents }) => amountCents));
  const recoverableCents = sumCents(charges.map((charge) => charge.recoverableCents ?? 0));
  const cashOutlayCents = sumCents([purchaseCents, directLinesCents, chargeCents]);
  const landedCostCents = cashOutlayCents - recoverableCents;

  const activeLines = lines.filter((l) => l.quantity > 0);
  const cbmPendingSkus = activeLines
    .filter((l) => !(Number(l.unitCbm) > 0))
    .map((l) => l.sku || l.name || l.id);
  const canUseCbm =
    allocationMode === 'hybrid_cbm' &&
    activeLines.length > 0 &&
    cbmPendingSkus.length === 0;

  const valueWeights = lines.map((l) => BigInt(l.quantity > 0 ? l.purchaseValueCents : 0));
  const cbmWeights = lines.map((l) => {
    if (l.quantity <= 0 || !(Number(l.unitCbm) > 0)) return 0n;
    return BigInt(Math.round(l.quantity * Number(l.unitCbm) * 1000000));
  });

  // Separate charges by allocation basis ('cbm' for freight/port vs 'value' for ad-valorem/general)
  let cbmPoolCents = 0;
  let valuePoolCents = 0;
  for (const charge of charges) {
    const netCents = charge.amountCents - (charge.recoverableCents ?? 0);
    if (canUseCbm && charge.basis === 'cbm') {
      cbmPoolCents += netCents;
    } else {
      valuePoolCents += netCents;
    }
  }

  // If classic value_only mode is selected, even directChargeCents are pooled by value
  const useDirectLineCharges = allocationMode !== 'value_only';
  if (!useDirectLineCharges) {
    valuePoolCents += directLinesCents;
  }

  const valueAllocations = allocateByWeight(valuePoolCents, valueWeights);
  const cbmAllocations = allocateByWeight(cbmPoolCents, cbmWeights);

  const totalCbm = lines.reduce(
    (sum, l) => sum + (l.quantity > 0 && Number(l.unitCbm) > 0 ? l.quantity * Number(l.unitCbm) : 0),
    0
  );

  let totalSaleCents = 0;
  const computedLines = lines.map((line, index) => {
    const directCents = useDirectLineCharges ? (line.directChargeCents ?? 0) : 0;
    const allocatedValueCents = valueAllocations[index];
    const allocatedCbmCents = cbmAllocations[index];
    const allocatedTotalCents = directCents + allocatedValueCents + allocatedCbmCents;
    const lineCostCents = line.purchaseValueCents + allocatedTotalCents;
    const unitCostExact =
      line.quantity > 0 && purchaseCents > 0 ? lineCostCents / 100 / line.quantity : null;
    const unitCostCents =
      line.quantity > 0 && purchaseCents > 0 ? Math.round(lineCostCents / line.quantity) : null;

    const salePriceCents =
      line.salePriceCents != null && Number.isSafeInteger(line.salePriceCents) && line.salePriceCents >= 0
        ? line.salePriceCents
        : null;
    const lineSaleCents =
      line.quantity > 0 && salePriceCents != null ? line.quantity * salePriceCents : 0;
    totalSaleCents += lineSaleCents;

    const unitProfitExact =
      unitCostExact != null && salePriceCents != null && salePriceCents > 0
        ? salePriceCents / 100 - unitCostExact
        : null;
    const marginPct =
      unitProfitExact != null && salePriceCents > 0
        ? (unitProfitExact / (salePriceCents / 100)) * 100
        : null;
    const valueSharePct =
      purchaseCents > 0 && line.quantity > 0 ? (line.purchaseValueCents / purchaseCents) * 100 : 0;
    const lineCbm =
      line.quantity > 0 && Number(line.unitCbm) > 0 ? line.quantity * Number(line.unitCbm) : 0;
    const cbmSharePct = totalCbm > 0 && lineCbm > 0 ? (lineCbm / totalCbm) * 100 : 0;

    return {
      ...line,
      directCents,
      allocatedValueCents,
      allocatedCbmCents,
      lineCostCents,
      unitCostCents,
      unitCostExact,
      lineSaleCents,
      unitProfitExact,
      marginPct,
      valueSharePct,
      lineCbm,
      cbmSharePct,
    };
  });

  const grossProfitCents = totalSaleCents > 0 ? totalSaleCents - landedCostCents : null;
  const overallMarginPct =
    totalSaleCents > 0 && grossProfitCents != null ? (grossProfitCents / totalSaleCents) * 100 : null;

  return {
    cashOutlayCents,
    recoverableCents,
    landedCostCents,
    purchaseCents,
    totalSaleCents,
    grossProfitCents,
    overallMarginPct,
    totalCbm,
    usedCbmAllocation: canUseCbm,
    cbmPendingSkus,
    unallocatedCents: purchaseCents === 0 ? landedCostCents - purchaseCents : 0,
    lines: computedLines,
  };
}
