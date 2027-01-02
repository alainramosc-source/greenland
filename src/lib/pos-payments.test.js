import {
  normalizePosPaymentMethod,
  toStoredPosPaymentMethod,
  isPosCashPayment,
  isPosCardPayment,
  formatPosPaymentLabel,
  formatSatPaymentFormLabel,
  validateCardVoucherReference,
  summarizePosSalesCut,
} from './pos-payments.mjs';

describe('pos-payments canonical storage, unified formatting, PCI guard, and sales cut', () => {
  test('standardizes cards as credit_card / debit_card while keeping full legacy compatibility', () => {
    expect(toStoredPosPaymentMethod('Tarjeta de crédito')).toBe('credit_card');
    expect(toStoredPosPaymentMethod('Tarjeta de débito')).toBe('debit_card');
    expect(toStoredPosPaymentMethod('credit_card')).toBe('credit_card');
    expect(toStoredPosPaymentMethod('debit_card')).toBe('debit_card');
    expect(toStoredPosPaymentMethod('Efectivo')).toBe('Efectivo');
    expect(toStoredPosPaymentMethod('cash')).toBe('Efectivo');
    expect(toStoredPosPaymentMethod('Transferencia')).toBe('Transferencia');
    expect(toStoredPosPaymentMethod('transfer')).toBe('Transferencia');
    expect(toStoredPosPaymentMethod('desconocido')).toBeNull();

    expect(normalizePosPaymentMethod('04')).toBe('credit_card');
    expect(normalizePosPaymentMethod('28')).toBe('debit_card');
    expect(isPosCashPayment('Efectivo')).toBe(true);
    expect(isPosCashPayment('credit_card')).toBe(false);
    expect(isPosCardPayment('credit_card')).toBe(true);
    expect(isPosCardPayment('Tarjeta de débito')).toBe(true);
    expect(isPosCardPayment('Transferencia')).toBe(false);
  });

  test('formats POS labels and SAT payment form codes consistently without bank brand names', () => {
    expect(formatPosPaymentLabel('Efectivo')).toBe('Efectivo');
    expect(formatPosPaymentLabel('cash')).toBe('Efectivo');
    expect(formatPosPaymentLabel('Transferencia')).toBe('Transferencia');
    expect(formatPosPaymentLabel('credit_card')).toBe('Tarjeta de Crédito');
    expect(formatPosPaymentLabel('Tarjeta de crédito')).toBe('Tarjeta de Crédito');
    expect(formatPosPaymentLabel('debit_card')).toBe('Tarjeta de Débito');
    expect(formatPosPaymentLabel('Tarjeta de débito')).toBe('Tarjeta de Débito');
    expect(formatPosPaymentLabel('credit_card', { withSatCode: true })).toBe('04 · Tarjeta de Crédito');

    expect(formatSatPaymentFormLabel('01')).toBe('01 · Efectivo');
    expect(formatSatPaymentFormLabel('03')).toBe('03 · Transferencia electrónica de fondos');
    expect(formatSatPaymentFormLabel('04')).toBe('04 · Tarjeta de crédito');
    expect(formatSatPaymentFormLabel('28')).toBe('28 · Tarjeta de débito');
    expect(formatSatPaymentFormLabel('')).toBe('—');
  });

  test('validates optional voucher reference and blocks full card numbers / CVV', () => {
    expect(validateCardVoucherReference('')).toEqual({ valid: true, cleaned: '', error: null });
    expect(validateCardVoucherReference('aut-482910')).toEqual({ valid: true, cleaned: 'AUT-482910', error: null });

    const panCheck = validateCardVoucherReference('4152 3130 1234 5678');
    expect(panCheck.valid).toBe(false);
    expect(panCheck.error).toMatch(/números completos de tarjeta/i);

    const cvvCheck = validateCardVoucherReference('CVV 412');
    expect(cvvCheck.valid).toBe(false);
    expect(cvvCheck.error).toMatch(/CVV/i);

    const longCheck = validateCardVoucherReference('A'.repeat(33));
    expect(longCheck.valid).toBe(false);
  });

  test('summarizes independent 4-method sales cut and keeps cards strictly outside physical cash drawer', () => {
    const cut = summarizePosSalesCut([
      { status: 'completed', payment_method: 'Efectivo', total: 200 },
      { status: 'completed', payment_method: 'cash', total: 100 },
      { status: 'completed', payment_method: 'Transferencia', total: 400 },
      { status: 'completed', payment_method: 'credit_card', total: 500 },
      { status: 'completed', payment_method: 'Tarjeta de crédito', total: 150 },
      { status: 'completed', payment_method: 'debit_card', total: 350 },
      { status: 'cancelled', payment_method: 'Efectivo', total: 999 },
    ]);

    expect(cut.completedCount).toBe(6);
    expect(cut.cancelledCount).toBe(1);
    expect(cut.buckets.efectivo).toMatchObject({ count: 2, total: 300, affectsCashDrawer: true });
    expect(cut.buckets.transferencia).toMatchObject({ count: 1, total: 400, affectsCashDrawer: false });
    expect(cut.buckets.credit_card).toMatchObject({ count: 2, total: 650, affectsCashDrawer: false });
    expect(cut.buckets.debit_card).toMatchObject({ count: 1, total: 350, affectsCashDrawer: false });
    expect(cut.cashDrawerTotal).toBe(300);
    expect(cut.cardsTotal).toBe(1000);
    expect(cut.nonCashTotal).toBe(1400);
    expect(cut.grandTotal).toBe(1700);
  });
});
