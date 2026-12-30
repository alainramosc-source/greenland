import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import AperturaTab from './AperturaTab';

const BASE_PROPS = {
  openingState: {
    opening: {
      revision: 1,
      starts: '2027-01-01',
      status: 'provisional',
      body: {
        starts: '2027-01-01',
        banks: [
          { code: 'B-MXN', amount: 1000, rate: 1 },
          { code: 'B-USD', amount: 10, rate: 20 },
        ],
        lines: [{ code: '3101', debit: 0, credit: 1200, section: 'capital', reference: 'AP-1', detail: 'Inicial' }],
        channels: [
          { warehouse_id: 'wh-1', channel: 'central', pro_id: null },
        ],
        stock: [],
      },
      lines: [
        { code: '1102', debit: 1000, credit: 0 },
        { code: '1104', debit: 200, credit: 0 },
        { code: '3101', debit: 0, credit: 1200 },
      ],
      debit: 1200,
      credit: 1200,
    },
    inventory_active: false,
    holds: 0,
    warehouses: [{ id: 'wh-1', name: 'Bodega Central' }],
  },
  banks: [
    { code: 'B-MXN', currency: 'MXN', account_code: '1102', label: 'Banco MXN', bank_name: 'Banco A', is_active: true },
    { code: 'B-USD', currency: 'USD', account_code: '1104', label: 'Banco USD', bank_name: 'Banco B', is_active: true },
  ],
  accounts: [
    { code: '1102', label: 'Banco MXN', nature: 'debit', postable: true },
    { code: '1104', label: 'Banco USD', nature: 'debit', postable: true },
    { code: '1131', label: 'Inventario Central', nature: 'debit', postable: true },
    { code: '3101', label: 'Capital Social', nature: 'credit', postable: true },
  ],
  openPeriods: [{ month_start: '2027-01-01', closed: false }],
  costs: [],
  activeDistributors: [{ id: 'dist-1', full_name: 'Distribuidor Demo' }],
  onLoadOpeningStock: jest.fn(async () => ({ ok: true, data: [], preCutoff: false })),
  onSaveOpening: jest.fn(async () => ({ ok: true, data: null })),
};

describe('AperturaTab UI permissions and balance bar', () => {
  test('accountant sees provisional save but NOT director-only activation or final certification buttons', () => {
    render(<AperturaTab {...BASE_PROPS} canCapture={true} canApprove={false} />);

    expect(screen.getByText('Guardar Borrador Provisional')).toBeTruthy();
    expect(screen.queryByText('Activar Costos de Inventario')).toBeNull();
    expect(screen.queryByText('Certificar Apertura Definitiva')).toBeNull();
    expect(screen.getByText('Provisional · Rev. #1')).toBeTruthy();
    expect(screen.getByText('Cuadrada')).toBeTruthy();
  });

  test('director sees activation and final buttons and gets explicit confirmation modal before activating', () => {
    render(<AperturaTab {...BASE_PROPS} canCapture={true} canApprove={true} />);

    const activateBtn = screen.getByText('Activar Costos de Inventario').closest('button');
    expect(activateBtn).toBeTruthy();
    expect(activateBtn.disabled).toBe(false);

    fireEvent.click(activateBtn);
    expect(screen.getByText('Confirmar Activación de Costos de Inventario')).toBeTruthy();

    // Final button remains disabled until inventory_active is true
    const finalBtn = screen.getByText('Certificar Apertura Definitiva').closest('button');
    expect(finalBtn.disabled).toBe(true);
  });

  test('final opening locks editing and hides mutation buttons', () => {
    const finalProps = {
      ...BASE_PROPS,
      openingState: {
        ...BASE_PROPS.openingState,
        inventory_active: true,
        opening: {
          ...BASE_PROPS.openingState.opening,
          status: 'final',
        },
      },
    };
    render(<AperturaTab {...finalProps} canCapture={true} canApprove={true} />);

    expect(screen.getByText('Definitiva · Rev. #1')).toBeTruthy();
    expect(screen.queryByText('Guardar Borrador Provisional')).toBeNull();
    expect(screen.queryByText('Certificar Apertura Definitiva')).toBeNull();
  });

  test('renders migration pending notice cleanly when 070800 is not deployed yet', () => {
    render(<AperturaTab {...BASE_PROPS} openingPendingMigration={true} canCapture={true} canApprove={true} />);
    expect(screen.getByText(/espera de migración SQL 070800/i)).toBeTruthy();
  });
});
