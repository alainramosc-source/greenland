import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import OrderPaymentsCard from './OrderPaymentsCard';

const baseOrder = {
  id: '11111111-1111-4111-8111-111111111111',
  status: 'confirmed',
  total_amount: 1000,
};

const samplePayments = [
  {
    id: 'pay-1',
    amount: 400,
    payment_method: 'transferencia',
    reference: 'SPEI-001',
    payment_date: '2027-01-03',
    notes: 'Pago único',
    receipt_url: 'direct-orders/owner/order/req.pdf',
  },
  {
    id: 'pay-2',
    amount: 200,
    payment_method: 'efectivo',
    reference: null,
    payment_date: '2027-01-04',
    notes: null,
    receipt_url: null,
  },
];

describe('OrderPaymentsCard', () => {
  test('shows Registrar Pago and Comprobante only when explicit permissions are granted', () => {
    const openPaymentModal = jest.fn();
    const handleViewPaymentReceipt = jest.fn();

    render(
      <OrderPaymentsCard
        order={baseOrder}
        payments={samplePayments}
        canRegisterDirectPayment={true}
        canReadDirectReceipt={true}
        openPaymentModal={openPaymentModal}
        handleViewPaymentReceipt={handleViewPaymentReceipt}
        openingReceiptId={null}
      />
    );

    const registerBtn = screen.getByRole('button', { name: /Registrar Pago/i });
    fireEvent.click(registerBtn);
    expect(openPaymentModal).toHaveBeenCalledTimes(1);

    const receiptBtns = screen.getAllByRole('button', { name: /Comprobante/i });
    expect(receiptBtns).toHaveLength(1);
    fireEvent.click(receiptBtns[0]);
    expect(handleViewPaymentReceipt).toHaveBeenCalledWith(samplePayments[0]);
  });

  test('hides Registrar Pago for accountant while allowing private receipt read', () => {
    render(
      <OrderPaymentsCard
        order={baseOrder}
        payments={samplePayments}
        canRegisterDirectPayment={false}
        canReadDirectReceipt={true}
        openPaymentModal={jest.fn()}
        handleViewPaymentReceipt={jest.fn()}
        openingReceiptId={null}
      />
    );

    expect(screen.queryByRole('button', { name: /Registrar Pago/i })).toBeNull();
    expect(screen.getAllByRole('button', { name: /Comprobante/i })).toHaveLength(1);
  });

  test('hides both Registrar Pago and Comprobante for unauthorized users (other Super Admin / distributor)', () => {
    render(
      <OrderPaymentsCard
        order={baseOrder}
        payments={samplePayments}
        canRegisterDirectPayment={false}
        canReadDirectReceipt={false}
        openPaymentModal={jest.fn()}
        handleViewPaymentReceipt={jest.fn()}
        openingReceiptId={null}
      />
    );

    expect(screen.queryByRole('button', { name: /Registrar Pago/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Comprobante/i })).toBeNull();
  });

  test('hides Registrar Pago when order is cancelled or rejected even for authorized owner', () => {
    const { rerender } = render(
      <OrderPaymentsCard
        order={{ ...baseOrder, status: 'cancelled' }}
        payments={samplePayments}
        canRegisterDirectPayment={true}
        canReadDirectReceipt={true}
        openPaymentModal={jest.fn()}
        handleViewPaymentReceipt={jest.fn()}
        openingReceiptId={null}
      />
    );
    expect(screen.queryByRole('button', { name: /Registrar Pago/i })).toBeNull();

    rerender(
      <OrderPaymentsCard
        order={{ ...baseOrder, status: 'rejected' }}
        payments={samplePayments}
        canRegisterDirectPayment={true}
        canReadDirectReceipt={true}
        openPaymentModal={jest.fn()}
        handleViewPaymentReceipt={jest.fn()}
        openingReceiptId={null}
      />
    );
    expect(screen.queryByRole('button', { name: /Registrar Pago/i })).toBeNull();
  });

  test('highlights pending uncertain payment on button so operator resumes same requestId', () => {
    const openPaymentModal = jest.fn();
    render(
      <OrderPaymentsCard
        order={baseOrder}
        payments={samplePayments}
        canRegisterDirectPayment={true}
        canReadDirectReceipt={true}
        pendingDirectPayment={{ requestId: '22222222-2222-4222-8222-222222222222', status: 'uncertain' }}
        openPaymentModal={openPaymentModal}
        handleViewPaymentReceipt={jest.fn()}
        openingReceiptId={null}
      />
    );

    const pendingBtn = screen.getByRole('button', { name: /Cobro Pendiente/i });
    fireEvent.click(pendingBtn);
    expect(openPaymentModal).toHaveBeenCalledTimes(1);
  });
});
