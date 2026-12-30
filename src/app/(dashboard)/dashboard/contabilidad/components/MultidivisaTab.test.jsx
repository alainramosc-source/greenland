import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import MultidivisaTab from './MultidivisaTab';

describe('MultidivisaTab', () => {
  test('ignora la tasa anterior cuando la consulta tarda más que la nueva', async () => {
    let resolveFirst;
    const rates = jest.fn().mockImplementationOnce(() => new Promise(resolve => {resolveFirst = resolve;}))
      .mockResolvedValue({ok:true,data:{available:true,observation:{rate:17.1234}}});
    render(<MultidivisaTab onLoadFxObligations={rates} />);
    const input = screen.getByLabelText('Fecha para solventar obligaciones');
    fireEvent.change(input,{target:{value:'2006-01-07'}});
    await screen.findByText(/17\.1234/);
    await act(async () => resolveFirst({ok:true,data:{available:true,observation:{rate:19.9876}}}));
    expect(screen.queryByText(/19\.9876/)).toBeNull();
    expect(screen.getByText(/17\.1234/)).toBeTruthy();
    fireEvent.change(input,{target:{value:''}});
    expect(screen.queryByText(/17\.1234/)).toBeNull();
  });
  test('renders SF60653 exact rate, simulation notice, bank USD auxiliary, linked allocations and supplier invoices', async () => {
    const onLoadFxObligations = jest.fn(async (day) => ({
      ok: true,
      rpcMissing: false,
      data: {
        day,
        series: 'SF60653',
        available: true,
        observation: {
          id: 42,
          series: 'SF60653',
          day,
          rate: 19.5815,
          title: 'Tipo de cambio para solventar obligaciones denominadas en moneda extranjera',
          fetched_at: '2026-12-30T14:00:00Z',
        },
      },
    }));

    const onLoadFxHistory = jest.fn(async () => ({
      ok: true,
      rpcMissing: false,
      data: [
        {
          id: 42,
          series: 'SF60653',
          day: '2027-01-31',
          rate: 19.5815,
          title: 'Tipo de cambio para solventar obligaciones',
          fetched_at: '2026-12-30T14:00:00Z',
        },
      ],
    }));

    const onLoadFxPreview = jest.fn(async () => ({
      ok: true,
      rpcMissing: false,
      missingOpening: false,
      data: {
        opening_revision: 1,
        status: 'provisional',
        day: '2027-01-31',
        close_id: 42,
        close_rate: 19.5815,
        preview_only: true,
        banks: [
          {
            bank: 'USD-1',
            issue: null,
            usd: 1000,
            mxn: 19000,
            avg_rate: 19,
            closing_gain_mxn: 581.5,
          },
        ],
        transactions: [
          {
            bank: 'USD-1',
            id: 'pay-1',
            day: '2027-01-15',
            kind: 'payment',
            delta_usd: -500,
            purchase_mxn: null,
            fee_mxn: null,
            bank_cost_mxn: 9500,
            basis_mxn: 9700,
            gain_mxn: 200,
            usd: 1000,
            mxn: 19000,
          },
        ],
        invoices: [
          {
            id: 'inv-1',
            supplier: 'Fabricante A',
            folio: 'INV-99',
            base_rate: 19.2,
            usd: 300,
            mxn: 5760,
            closing_gain_mxn: -114.45,
          },
        ],
      },
    }));

    render(
      <MultidivisaTab
        openingState={{ opening: { starts: '2027-01-01', revision: 1, status: 'provisional' } }}
        banksByCode={{ 'USD-1': { label: 'Cuenta Divisas USD' } }}
        allocations={[{ payment_id: 'pay-1', invoice_id: 'inv-0', supplier: 'Fabricante A', folio: 'INV-88', amount: 500 }]}
        onLoadFxObligations={onLoadFxObligations}
        onLoadFxHistory={onLoadFxHistory}
        onLoadFxPreview={onLoadFxPreview}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('$19.5815')).toBeTruthy();
    });

    expect(screen.getByText(/No sumar simulaciones mensuales/i)).toBeTruthy();
    expect(screen.getAllByText('Cuenta Divisas USD').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/INV-88/)).toBeTruthy();
    expect(screen.getByText('Fabricante A')).toBeTruthy();
    expect(screen.getByText('INV-99')).toBeTruthy();
  });

  test('displays "Sin dato para esta fecha" when SF60653 is unavailable and hides bank totals on bank issue', async () => {
    const onLoadFxObligations = jest.fn(async (day) => ({
      ok: true,
      rpcMissing: false,
      data: { day, series: 'SF60653', available: false, observation: null },
    }));
    const onLoadFxHistory = jest.fn(async () => ({ ok: true, rpcMissing: false, data: [] }));
    const onLoadFxPreview = jest.fn(async () => ({
      ok: true,
      rpcMissing: false,
      missingOpening: false,
      data: {
        opening_revision: 1,
        status: 'provisional',
        day: '2027-01-10',
        close_id: null,
        close_rate: null,
        preview_only: true,
        banks: [
          {
            bank: 'USD-1',
            issue: 'insufficient_usd',
            usd: null,
            mxn: null,
            avg_rate: null,
            closing_gain_mxn: null,
          },
        ],
        transactions: [],
        invoices: [],
      },
    }));

    render(
      <MultidivisaTab
        openingState={{ opening: { starts: '2027-01-01', revision: 1, status: 'provisional' } }}
        banksByCode={{}}
        allocations={[]}
        onLoadFxObligations={onLoadFxObligations}
        onLoadFxHistory={onLoadFxHistory}
        onLoadFxPreview={onLoadFxPreview}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Sin dato para esta fecha')).toBeTruthy();
    });
    expect(screen.getByText(/Totales de bancos ocultos por incidencia/i)).toBeTruthy();
    expect(screen.getByText(/Incidencia: insufficient_usd/i)).toBeTruthy();
  });

  test('shows clean pending migration notice when 070900 RPCs are not deployed yet', async () => {
    const missing = jest.fn(async () => ({ ok: false, rpcMissing: true, error: 'Could not find the function' }));
    render(
      <MultidivisaTab
        onLoadFxObligations={missing}
        onLoadFxHistory={missing}
        onLoadFxPreview={missing}
      />
    );

    await waitFor(() => {
      expect(screen.getByText(/espera de migración SQL 070900/i)).toBeTruthy();
    });
  });
});
