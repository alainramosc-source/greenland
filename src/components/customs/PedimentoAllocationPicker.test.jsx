import React, { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import PedimentoAllocationPicker from './PedimentoAllocationPicker';

const SAMPLE_POOLS = [
  { id: 1, number: '261600000000011', date: '2026-05-18', available: 13 },
  { id: 2, number: '265100000000012', date: '2026-06-16', available: 365, sharedFamily: true, familyCode: 'FAM-DEMO' },
  { id: 3, number: '261600000000014', date: '2026-06-19', available: 1227 },
];

function StatefulHarness({ requestedQty = 100, initialAlloc = {}, initialMode = 'manual', onConfirm = jest.fn() }) {
  const [alloc, setAlloc] = useState(initialAlloc);
  const [mode, setMode] = useState(initialMode);
  return (
    <PedimentoAllocationPicker
      sku="SKU-DEMO"
      description="Artículo prueba"
      requestedQty={requestedQty}
      pools={SAMPLE_POOLS}
      allocationsById={alloc}
      mode={mode}
      onChange={setAlloc}
      onModeChange={setMode}
      onConfirm={onConfirm}
    />
  );
}

describe('PedimentoAllocationPicker (reusable Remisión & Facturación component)', () => {
  test('supports FIFO Redistribuir, manual editing, Autocompletar restante, and blocks unbalanced or over-available confirmation', () => {
    const onConfirm = jest.fn();
    render(<StatefulHarness requestedQty={100} onConfirm={onConfirm} />);

    const confirmBtn = screen.getByText(/Confirmar asignación/i).closest('button');
    expect(confirmBtn.disabled).toBe(true);

    // Redistribuir FIFO fills 13 from oldest + 87 from second = 100
    fireEvent.click(screen.getByText(/Redistribuir \(FIFO\)/i));
    expect(screen.getByText(/100 de 100 PZA asignadas · Pendientes: 0/i)).toBeTruthy();
    expect(confirmBtn.disabled).toBe(false);

    // Manual edit exceeding availability (20 > 13) disables confirmation and shows alert
    const firstInput = screen.getByLabelText('Asignar pedimento 26  16  0000  0000011', {
      normalizer: (str) => str,
    });
    fireEvent.change(firstInput, { target: { value: '20' } });
    expect(confirmBtn.disabled).toBe(true);
    expect(screen.getByRole('alert').textContent).toMatch(/excede la disponibilidad/i);

    // Clear and manually set 10 on first row, then click Autocompletar restante (adds 90 on second)
    fireEvent.click(screen.getByText(/Limpiar/i));
    fireEvent.change(firstInput, { target: { value: '10' } });
    expect(confirmBtn.disabled).toBe(true);
    fireEvent.click(screen.getByText(/Autocompletar restante/i));
    expect(screen.getByText(/100 de 100 PZA asignadas · Pendientes: 0/i)).toBeTruthy();
    expect(confirmBtn.disabled).toBe(false);

    fireEvent.click(confirmBtn);
    expect(onConfirm).toHaveBeenCalledWith(
      { '1': 10, '2': 90 },
      expect.objectContaining({ valid: true, assignedTotal: 100 })
    );
  });

  test('locks inherited remisión pedimentos to guarantee zero double deduction', () => {
    render(
      <PedimentoAllocationPicker
        sku="SKU-DEMO"
        description="Desde Remisión"
        requestedQty={20}
        pools={SAMPLE_POOLS}
        sourceRemisionFolio="REM-DEMO-001"
        inheritedAllocations={[
          { pool_id: 1, number: '261600000000011', date: '2026-05-18', qty: 13 },
          { pool_id: 2, number: '265100000000012', date: '2026-06-16', qty: 7 },
        ]}
      />
    );

    expect(screen.getByText(/Pedimentos heredados de Remisión \(REM-DEMO-001\)/i)).toBeTruthy();
    expect(screen.getAllByText(/Sin doble descuento/i).length).toBe(2);
    expect(screen.queryByText(/Redistribuir/i)).toBeNull();
  });

  test('Entrega 04: server pools without documentary dates enforce manual selection, show textual pool IDs, paginate, and block mixed procedencia', () => {
    const onLoadMore = jest.fn();
    const serverPools = [
      { id: '15', number: '261600000000001', date: null, unit: 'PZA', code: 'FAM-X', shared: true, available: 13 },
      { id: '23', number: '261600000000002', date: null, unit: 'PZA', code: 'FAM-X', shared: true, available: 87 },
    ];

    const { rerender } = render(
      <PedimentoAllocationPicker
        sku="SKU-IMP"
        description="Producto importado"
        unitKey="H87"
        procedencia="imported"
        requestedQty={100}
        pools={serverPools}
        allocationsById={{ '15': 13, '23': 87 }}
        mode="manual"
        hasConfirmedDates={false}
        serverAvailableTotal={250}
        canLoadMore={true}
        onLoadMore={onLoadMore}
      />
    );

    // FIFO controls hidden when no confirmed documentary date exists
    expect(screen.queryByText(/Redistribuir \(FIFO\)/i)).toBeNull();
    expect(screen.getByText(/Selección manual · Orden por ID/i)).toBeTruthy();
    expect(screen.getByText('ID #15')).toBeTruthy();
    expect(screen.getByText('ID #23')).toBeTruthy();
    expect(screen.getAllByText(/Saldo compartido · FAM-X/i).length).toBe(2);
    expect(screen.getByText('250')).toBeTruthy();

    fireEvent.click(screen.getByText(/Cargar más saldos documentales/i));
    expect(onLoadMore).toHaveBeenCalledTimes(1);

    // Mixed procedencia is blocked explicitly
    rerender(
      <PedimentoAllocationPicker
        sku="SKU-MIX"
        description="Producto mixto"
        unitKey="H87"
        procedencia="mixed"
        requestedQty={10}
        pools={serverPools}
        allocationsById={{}}
        hasConfirmedDates={false}
      />
    );
    expect(screen.getAllByRole('alert')[0].textContent).toMatch(/procedencia mixta/i);
  });
});
