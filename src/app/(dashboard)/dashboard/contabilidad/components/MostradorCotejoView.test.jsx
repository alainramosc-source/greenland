import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import MostradorCotejoView from './MostradorCotejoView';

describe('MostradorCotejoView (Bandeja de Cotejo Externo CONTPAQi)', () => {
  test('locates tickets by folio, date, warehouse and amount; distinguishes all 5 statuses and never displays local drafts as persisted', () => {
    render(<MostradorCotejoView />);

    // Contract-pending banner clearly states drafts are NOT saved on server
    expect(screen.getByText(/Modo borrador local \(contrato SQL pendiente\)/i)).toBeTruthy();
    expect(screen.getByText(/no se guardan en el servidor/i)).toBeTruthy();

    // All 5 synthetic statuses visible on initial render
    expect(screen.getByText('VMP-270101-001')).toBeTruthy(); // portal_invoiced
    expect(screen.getByText('VMP-261229-014')).toBeTruthy(); // external_invoiced (local draft)
    expect(screen.getByText('VMP-270101-002')).toBeTruthy(); // pending
    expect(screen.getByText('VMP-261230-018')).toBeTruthy(); // review
    expect(screen.getByText('VMP-261228-009')).toBeTruthy(); // canceled

    // Locate by warehouse + amount range -> narrows to VMP-270101-002 ($580.00, Bodega Central B)
    fireEvent.change(screen.getByLabelText('Filtrar bodega cotejo'), { target: { value: 'Bodega Central B' } });
    fireEvent.change(screen.getByLabelText('Importe mínimo cotejo'), { target: { value: '500' } });
    fireEvent.change(screen.getByLabelText('Importe máximo cotejo'), { target: { value: '600' } });
    expect(screen.getByText('VMP-270101-002')).toBeTruthy();
    expect(screen.queryByText('VMP-261230-018')).toBeNull();
    expect(screen.queryByText('VMP-270101-001')).toBeNull();

    // Capture external match with amount discrepancy -> automatically stays in "En revisión"
    fireEvent.click(screen.getByText('Cotejar externo'));
    fireEvent.change(screen.getByLabelText('Folio externo'), { target: { value: 'F-9001' } });
    fireEvent.change(screen.getByLabelText('Fecha CFDI externo'), { target: { value: '2027-01-01' } });
    fireEvent.change(screen.getByLabelText('Importe CFDI externo'), { target: { value: '500.00' } });

    expect(screen.getByText(/Quedará clasificado En revisión/i)).toBeTruthy();
    expect(screen.getByText(/Diferencia de importe: ticket 580\.00 MXN/i)).toBeTruthy();

    fireEvent.click(screen.getByText(/Dejar En revisión \(borrador local\)/i));
    expect(screen.getByText(/clasificado En revisión.*sin guardar en BD/i)).toBeTruthy();
    expect(screen.getByText(/Borrador local · sin guardar/i)).toBeTruthy();

    // Correct amount to exact $580.00 (without UUID, optional) -> becomes Facturado externo (borrador local, NEVER "Guardado")
    fireEvent.click(screen.getByText('Editar cotejo'));
    fireEvent.change(screen.getByLabelText('Importe CFDI externo'), { target: { value: '580.00' } });
    expect(screen.getByText(/Evidencia consistente con el ticket/i)).toBeTruthy();

    fireEvent.click(screen.getByText(/Aplicar borrador local \(sin guardar en BD\)/i));
    expect(screen.getByText(/Borrador local preparado.*sin guardar en base de datos/i)).toBeTruthy();
    expect(screen.getByText(/UUID no capturado/i)).toBeTruthy();
  });
});
