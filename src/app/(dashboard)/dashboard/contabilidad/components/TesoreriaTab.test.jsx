import React from 'react';
import { render, screen } from '@testing-library/react';
import TesoreriaTab from './TesoreriaTab';

describe('TesoreriaTab bank opening & book balance cards', () => {
  const banks = [
    {
      code: 'B-PROVISIONAL',
      currency: 'MXN',
      label: 'Cuenta Operativa',
      bank_name: 'Banco A',
      account_code: '1102',
      is_active: true,
      account_number_last4: '1234',
      has_clabe: false,
      opening_date: '2027-01-01',
      opening_status: 'provisional',
      opening_balance: 500000,
      net_movement: -125000,
      book_balance: 375000,
    },
    {
      code: 'B-FINAL',
      currency: 'USD',
      label: 'Cuenta Divisas',
      bank_name: 'Banco B',
      account_code: '1104',
      is_active: true,
      account_number_last4: '5678',
      has_clabe: true,
      clabe_last4: '9999',
      opening_date: '2027-01-01',
      opening_status: 'final',
      opening_balance: 1000,
      net_movement: 250,
      book_balance: 1250,
    },
    {
      code: 'B-NONE',
      currency: 'MXN',
      label: 'Cuenta Sin Apertura',
      bank_name: 'Banco C',
      account_code: '1105',
      is_active: true,
      account_number_last4: '0001',
      has_clabe: false,
      opening_date: null,
      opening_status: null,
      opening_balance: null,
      net_movement: 0,
      book_balance: null,
    },
  ];

  test('renders provisional, final and Sin apertura bank states with book balances and reconciliation notice', () => {
    render(
      <TesoreriaTab
        banks={banks}
        banksByCode={{}}
        accounts={[]}
        groupedTransactions={[]}
        canCapture={false}
        hasOrganization={true}
        hasOpenPeriods={true}
        onOpenCapture={jest.fn()}
        onSaveBank={jest.fn()}
      />
    );

    expect(screen.getByText('Apertura Provisional · 2027-01-01')).toBeTruthy();
    expect(screen.getByText('$500,000.00 MXN')).toBeTruthy();
    expect(screen.getByText('-$125,000.00 MXN')).toBeTruthy();
    expect(screen.getByText('$375,000.00 MXN')).toBeTruthy();

    expect(screen.getByText('Apertura Definitiva · 2027-01-01')).toBeTruthy();
    expect(screen.getByText('$1,250.00 USD')).toBeTruthy();

    // Null opening_balance and book_balance render "Sin apertura" cleanly
    expect(screen.getAllByText('Sin apertura').length).toBeGreaterThanOrEqual(3);
    expect(screen.getAllByText(/no implica conciliación bancaria/i).length).toBe(3);
  });
});
