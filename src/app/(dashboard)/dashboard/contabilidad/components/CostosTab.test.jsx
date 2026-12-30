import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import CostosTab from './CostosTab';

describe('CostosTab', () => {
  const sampleCosts = [
    {
      product_id: 'p-1',
      sku: 'GL01',
      name: 'Mesa Plegable 1.80',
      book_cost: 124,
      central_avg_cost: 100,
      central_units: 1000,
      replacement_cost: null,
      pending: null,
      pro_layers: [
        {
          pro_id: 'pro-1',
          warehouse_id: 'wh-mro',
          origin_line: 'line-1',
          qty: 400,
          cost: 130,
          price: 145,
        },
      ],
    },
    {
      product_id: 'p-2',
      sku: 'GL99',
      name: 'Producto Nuevo',
      book_cost: 80,
      central_avg_cost: null,
      central_units: null,
      replacement_cost: null,
      pending: 'opening_required',
      pro_layers: null,
    },
  ];

  test('displays active central cost, expandable PRO layers, and marks pending items cleanly without inventing margins', () => {
    render(
      <CostosTab
        costs={sampleCosts}
        holds={[{ product_id: 'p-2', sku: 'GL99', first_seq: 12, reason: 'opening_required' }]}
        exceptions={[{ id: 1, source_table: 'orders', source_id: 'o-1', reason: 'concurrent_cost_review', evidence: {} }]}
        warehousesById={{ 'wh-mro': 'Morelia' }}
        distributorsById={{ 'pro-1': 'Distribuidor Morelia' }}
      />
    );

    expect(screen.getByText('GL01')).toBeTruthy();
    expect(screen.getByText('$124.00')).toBeTruthy();
    expect(screen.getByText('$100.00')).toBeTruthy();
    expect(screen.getByText('Pendiente')).toBeTruthy();
    expect(screen.getAllByText('Apertura pendiente').length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole('button', { name: /1 capa/i }));
    expect(screen.getByText('Morelia')).toBeTruthy();
    expect(screen.getByText(/Distribuidor Morelia/i)).toBeTruthy();
    expect(screen.getByText(/Margen capa: \$15\.00/i)).toBeTruthy();
  });
});
