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
});
