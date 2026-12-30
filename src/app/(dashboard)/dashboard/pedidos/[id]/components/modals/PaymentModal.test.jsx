import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import PaymentModal from './PaymentModal';

const baseForm = {
  amount: '100000',
  payment_method: 'transferencia',
  reference: 'SPEI-999',
  payment_date: '2027-01-03',
  notes: 'Pago cliente único',
};

describe('PaymentModal', () => {
  test('locks all form inputs and shows reconciliation actions when an uncertain pending payment exists', () => {
    const handleRegisterPayment = jest.fn();
    const handleDiscardPendingPayment = jest.fn();
    const closePaymentModal = jest.fn();

    render(
      <PaymentModal
        showPaymentModal={true}
        closePaymentModal={closePaymentModal}
        paymentForm={baseForm}
        setPaymentForm={jest.fn()}
        paymentFile={null}
        handleSelectPaymentFile={jest.fn()}
        handleRegisterPayment={handleRegisterPayment}
        pendingDirectPayment={{
          requestId: '22222222-2222-4222-8222-222222222222',
          status: 'uncertain',
          args: {
            p_amount: 100000,
            p_payment_method: 'transferencia',
            p_receipt_url: 'direct-orders/owner/order/2222.pdf',
          },
          receiptName: 'comprobante_spei.pdf',
        }}
        handleDiscardPendingPayment={handleDiscardPendingPayment}
        actionLoading={null}
        balance={100000}
      />
    );

    expect(screen.getByText(/Cobro pendiente de confirmación/i)).toBeTruthy();
    expect(screen.getByDisplayValue('100000').disabled).toBe(true);
    expect(screen.getByDisplayValue('SPEI-999').disabled).toBe(true);
    expect(screen.getByText('comprobante_spei.pdf')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Verificar \/ Reintentar/i }));
    expect(handleRegisterPayment).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Descartar y capturar nuevo/i }));
    expect(handleDiscardPendingPayment).toHaveBeenCalledTimes(1);
  });
});
