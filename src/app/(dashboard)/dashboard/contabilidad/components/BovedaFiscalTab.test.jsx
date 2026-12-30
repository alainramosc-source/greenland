import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import BovedaFiscalTab from './BovedaFiscalTab';

describe('BovedaFiscalTab', () => {
  test('shows pending migration notice when 071000 is missing and allows entering synthetic preview mode', async () => {
    const missing = jest.fn(async () => ({ ok: false, rpcMissing: true, error: 'Could not find the function' }));

    render(
      <BovedaFiscalTab
        canCapture={true}
        onLoadFiscalDocuments={missing}
        onLoadFiscalSummary={missing}
        onLoadFiscalDocument={missing}
        onImportFiscalFiles={jest.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText(/espera de migración SQL 071000/i)).toBeTruthy();
    });

    fireEvent.click(screen.getByText(/Previsualizar interfaz con datos sintéticos/i));

    await waitFor(() => {
      expect(screen.getByText(/MODO VISTA PREVIA CON DATOS SINTÉTICOS/i)).toBeTruthy();
    });

    // Separate currencies MXN and USD rendered, REP P separated from I
    expect(screen.getByText('Moneda: MXN')).toBeTruthy();
    expect(screen.getByText('Moneda: USD')).toBeTruthy();

    // Open REP detail viewer and verify REP applications table
    const viewButtons = screen.getAllByText('Ver CFDI');
    fireEvent.click(viewButtons[1]); // REP 310
    await waitFor(() => {
      expect(screen.getByText(/Aplicaciones de Complemento de Pago \(REP\)/i)).toBeTruthy();
    });
  });

  test('renders server-paginated documents, currency-separated server summary, and hides upload dropzone without capture permission', async () => {
    const onLoadFiscalDocuments = jest.fn(async () => ({
      ok: true,
      rpcMissing: false,
      items: [
        {
          uuid: 'AAAA1111-2222-4333-8444-555555555599',
          issued_at: '2026-10-10T10:00:00-06:00',
          stamped_at: '2026-10-10T10:00:03-06:00',
          direction: 'received',
          type: 'I',
          series: 'F',
          folio: '701',
          issuer_rfc: 'AAA010101AAA',
          issuer_name: 'PROVEEDOR PRUEBA',
          receiver_rfc: 'EKU9003173C9',
          receiver_name: 'EMPRESA PRUEBA',
          currency: 'MXN',
          subtotal: 1000,
          tax_transferred: 160,
          tax_withheld: 0,
          total: 1160,
          sat_status: 'unverified',
        },
      ],
      nextCursor: 'cursor-page-2',
    }));

    const onLoadFiscalSummary = jest.fn(async () => ({
      ok: true,
      rpcMissing: false,
      data: {
        total_count: 150,
        unverified_count: 150,
        by_group: [
          { currency: 'MXN', direction: 'received', type: 'I', count: 150, subtotal: 150000, tax_transferred: 24000, tax_withheld: 0, total: 174000 },
        ],
      },
    }));

    render(
      <BovedaFiscalTab
        canCapture={false}
        onLoadFiscalDocuments={onLoadFiscalDocuments}
        onLoadFiscalSummary={onLoadFiscalSummary}
        onLoadFiscalDocument={jest.fn()}
        onImportFiscalFiles={jest.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('PROVEEDOR PRUEBA')).toBeTruthy();
    });

    // Server total count (150) displayed even though page only shows 1 item
    expect(screen.getByText(/Indicadores Fiscales del Filtro Completo \(150 comprobantes\)/i)).toBeTruthy();
    // Upload dropzone hidden when canCapture is false
    expect(screen.queryByText(/Carga Masiva de Comprobantes XML/i)).toBeNull();
    // Next page button enabled because nextCursor exists
    const nextBtn = screen.getByText('Siguiente').closest('button');
    expect(nextBtn.disabled).toBe(false);
  });
});
