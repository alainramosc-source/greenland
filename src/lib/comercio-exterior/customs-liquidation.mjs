function requireNonnegativeInteger(value, name) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a nonnegative safe integer`);
  }
}

// Bases are MXN cents. Rates are exact fractions, such as 8/1000.
// Each entry represents one independently rounded amount on the pedimento.
export function calculateCustomsLiquidation(entries) {
  const totalsByConcept = new Map();
  let totalCents = 0;

  const lines = entries.map((entry) => {
    const { concept, fixedCents, baseCents, rate, roundingCents = 1 } = entry;
    if (typeof concept !== 'string' || !concept.trim()) {
      throw new TypeError('A contribution concept is required');
    }
    requireNonnegativeInteger(roundingCents, 'Rounding increment');
    if (roundingCents === 0) throw new RangeError('The rounding increment must be positive');

    let amountCents;
    if (fixedCents != null) {
      if (baseCents != null || rate != null) {
        throw new TypeError('Use either a fixed amount or a base and rate');
      }
      requireNonnegativeInteger(fixedCents, 'Fixed amount');
      amountCents = fixedCents;
    } else {
      requireNonnegativeInteger(baseCents, 'Tax base');
      requireNonnegativeInteger(rate?.numerator, 'Rate numerator');
      requireNonnegativeInteger(rate?.denominator, 'Rate denominator');
      if (rate.denominator === 0) throw new RangeError('The rate denominator must be positive');

      const scaled = BigInt(baseCents) * BigInt(rate.numerator);
      const divisor = BigInt(rate.denominator) * BigInt(roundingCents);
      const roundedUnits = (2n * scaled + divisor) / (2n * divisor);
      amountCents = Number(roundedUnits * BigInt(roundingCents));
      requireNonnegativeInteger(amountCents, 'Contribution amount');
    }

    totalCents += amountCents;
    requireNonnegativeInteger(totalCents, 'Liquidation total');
    totalsByConcept.set(concept, (totalsByConcept.get(concept) ?? 0) + amountCents);
    return { ...entry, amountCents };
  });

  return { lines, totalsByConcept: Object.fromEntries(totalsByConcept), totalCents };
}
