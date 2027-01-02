import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import ComplementosPpdView from './ComplementosPpdView';

describe('ComplementosPpdView (Bloque 16 UI)', () => {
  test('separates commercial collection from fiscal application, applies multi-invoice partial payment updating partiality #2 & insoluto, and opens REP Type P draft preview', () => {
    render(<ComplementosPpdView />);

    expect(screen.getByText(/Cobranza comercial y aplicación fiscal se mantienen separadas/i)).toBeTruthy();
    expect(screen.getByText('FT-998')).toBeTruthy();
    expect(screen.getByText('FT-997')).toBeTruthy();
    expect(screen.getByText(/Emitir REP Tipo P \(Pendiente\)/i).closest('button').disabled).toBe(true);

    // Select 2nd commercial payment (SPEI-DEMO-1002, $5,000 unapplied)
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }));

    // Apply $3,000 to FT-998 and $2,000 to FT-997 (settling FT-997 completely and partial #2 on FT-998)
    fireEvent.change(screen.getByLabelText('Importe a aplicar a FT-998'), { target: { value: '3000' } });
    fireEvent.change(screen.getByLabelText('Importe a aplicar a FT-997'), { target: { value: '2000' } });
    fireEvent.click(screen.getByText(/Aplicar pago a PPD \(borrador REP\)/i));

    expect(screen.getByRole('status').textContent).toMatch(/Aplicación fiscal preparada/i);
    expect(screen.getAllByText(/Parc\. #2/i).length).toBeGreaterThanOrEqual(2);

    // Open Borrador REP preview dialog
    fireEvent.click(screen.getAllByText('Borrador REP')[0]);
    expect(screen.getByRole('dialog', { name: 'Vista previa borrador Complemento de Pago' })).toBeTruthy();
    expect(screen.getByText(/Borrador Complemento de Pago \(CFDI Tipo P/i)).toBeTruthy();
  });
});
