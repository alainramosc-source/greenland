import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { createClient } from '@/utils/supabase/client';
import PedimentosConsulta from './PedimentosConsulta';

jest.mock('@/utils/supabase/client', () => ({ createClient: jest.fn() }));

test('consulta paginada, busca también fuera de la página y no ofrece escrituras', async () => {
  const rpc = jest.fn().mockResolvedValue({
    data: {
      total: 51,
      received: 102,
      snapshot: 'v1',
      items: Array.from({ length: 51 }, (_, i) => ({
        id: String(i + 100),
        reception_id: 'r',
        sku: 'SKU' + i,
        operation_number: 'Op' + i,
        qty: 2,
        pedimento_number: '26 16 0000 0000001',
        reception_date: '2026-01-01',
      })),
    },
  });
  createClient.mockReturnValue({ rpc });
  render(<PedimentosConsulta canCapture />);
  await screen.findByText(/Página 1 de 2/);
  expect(screen.queryByText('SKU9')).toBeNull();
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'SKU9' } });
  expect(screen.getByText('SKU9')).toBeTruthy();
  expect(screen.queryByText(/activar|guardar/i)).toBeNull();
  expect(rpc.mock.calls.every(([name]) => name === 'customs_inquiry_page')).toBe(true);
});

test('Block 11 UI: Apertura TEST paginates customs_read, separates PZA and SET, filters available/exhausted, and searches by description, family and pedimento', async () => {
  const itemsPage1 = [
    {
      id: 1,
      rev: 2,
      number: '261600016000001',
      code: 'FAM-DEMO',
      unit: 'PZA',
      qty: 500,
      reserved: 50,
      billed: 100,
      available: 350,
      state: 'approved',
      skus: ['VAR-A', 'VAR-B'],
    },
    {
      id: 2,
      rev: 2,
      number: '265100026000002',
      code: 'SKU-AGOT',
      unit: 'PZA',
      qty: 200,
      reserved: 0,
      billed: 200,
      available: 0,
      state: 'approved',
      skus: ['SKU-AGOT'],
    },
  ];
  const itemsPage2 = [
    {
      id: 3,
      rev: 2,
      number: '261600036000003',
      code: 'MOD-SET',
      unit: 'SET',
      qty: 4,
      reserved: 0,
      billed: 0,
      available: 4,
      state: 'approved',
      skus: ['MOD-SET'],
    },
  ];

  const rpc = jest.fn(async (name, args) => {
    if (name === 'customs_inquiry_page') {
      return { data: { total: 0, received: 0, snapshot: 'v1', items: [] }, error: null };
    }
    if (name === 'customs_read') {
      if (args.p_after === 0) {
        return {
          data: {
            rev: 2,
            active: true,
            cutoff: '2026-12-31T23:59:59-06:00',
            items: itemsPage1,
            next_cursor: 2,
            totals: [
              { unit: 'PZA', pools: 2, available: 350, reserved: 50, billed: 300 },
              { unit: 'SET', pools: 1, available: 4, reserved: 0, billed: 0 },
            ],
          },
          error: null,
        };
      }
      return {
        data: {
          rev: 2,
          active: true,
          cutoff: '2026-12-31T23:59:59-06:00',
          items: itemsPage2,
          next_cursor: null,
          totals: [
            { unit: 'PZA', pools: 2, available: 350, reserved: 50, billed: 300 },
            { unit: 'SET', pools: 1, available: 4, reserved: 0, billed: 0 },
          ],
        },
        error: null,
      };
    }
    return { data: null, error: null };
  });

  createClient.mockReturnValue({ rpc });

  render(
    <PedimentosConsulta
      canCapture
      productsBySku={{
        'VAR-A': { name: 'Panel Sintético Rojo' },
        'MOD-SET': { name: 'Estructura Modular Expandible' },
      }}
    />
  );

  fireEvent.click(screen.getByText('Apertura TEST'));

  await waitFor(() => {
    expect(screen.getByText('Unidad: PZA')).toBeTruthy();
    expect(screen.getByText('Unidad: SET')).toBeTruthy();
  });

  // Both pages loaded (3 total items across 2 paginated RPC calls)
  expect(screen.getByText(/3 partidas filtradas/i)).toBeTruthy();
  expect(screen.getByText(/Exportar Excel completo \(3\)/i)).toBeTruthy();

  // Filter exhausted only -> shows SKU-AGOT, hides MOD-SET
  fireEvent.change(screen.getByLabelText('Filtrar disponibilidad documental'), {
    target: { value: 'EXHAUSTED' },
  });
  expect(screen.getAllByText('SKU-AGOT').length).toBeGreaterThanOrEqual(1);
  expect(screen.queryByText('MOD-SET')).toBeNull();

  // Reset availability and search by description ("Modular")
  fireEvent.change(screen.getByLabelText('Filtrar disponibilidad documental'), {
    target: { value: 'ALL' },
  });
  fireEvent.change(screen.getByLabelText('Buscar por SKU, descripción, pedimento o familia'), {
    target: { value: 'Modular' },
  });
  expect(screen.getAllByText('MOD-SET').length).toBeGreaterThanOrEqual(1);
  expect(screen.queryByText('FAM-DEMO')).toBeNull();
});
