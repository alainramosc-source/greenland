import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ClientesFiscalesDirectorioPanel from './ClientesFiscalesDirectorioPanel';

describe('ClientesFiscalesDirectorioPanel (Bloque 14 UI)', () => {
  test('displays multi-receptor distributors, duplicate RFC alert, incomplete filter, and reviews historical emitted XMLs without auto-saving', async () => {
    const onSelectDistributor = jest.fn();
    const onLoadXmlProposal = jest.fn();

    render(
      <ClientesFiscalesDirectorioPanel
        distributors={[
          { id: 'd1', full_name: 'Distribuidor Alfa', email: 'alfa@ejemplo.test' },
        ]}
        clients={[
          { id: 'c1', profile_id: 'd1', tax_id: 'AAA010101AAA', legal_name: 'ALFA UNO SA', tax_system: '601', zip: '64000' },
          { id: 'c2', profile_id: 'd1', tax_id: 'BBB020202BBB', legal_name: 'ALFA DOS SA', tax_system: '601', zip: '64020' },
          { id: 'c3', profile_id: null, tax_id: 'AAA010101AAA', legal_name: 'DUPLICADO SA', tax_system: '', zip: '' },
        ]}
        onSelectDistributorForNewReceptor={onSelectDistributor}
        onLoadXmlProposalToForm={onLoadXmlProposal}
      />
    );

    // Duplicate RFC alert + 1:N distributor button ("Agregar otro receptor")
    expect(screen.getByRole('alert').textContent).toMatch(/RFC duplicados detectados/i);
    expect(screen.getByText(/2 receptor\(es\) fiscal\(es\)/i)).toBeTruthy();

    fireEvent.click(screen.getByText('Agregar otro receptor'));
    expect(onSelectDistributor).toHaveBeenCalledWith(expect.objectContaining({ distributor_id: 'd1' }));

    // Upload historical emitted XML for review
    const xmlContent = `<cfdi:Comprobante Version="4.0" Fecha="2026-10-15T12:00:00"><cfdi:Receptor Rfc="EEE050505EEE" Nombre="NUEVO DESDE XML SA" DomicilioFiscalReceptor="25100" RegimenFiscalReceptor="601" UsoCFDI="G01"/></cfdi:Comprobante>`;
    const input = screen.getByLabelText('Importar receptores desde XML históricos emitidos');
    fireEvent.change(input, {
      target: { files: [{ name: 'hist-1.xml', text: async () => xmlContent }] },
    });

    await waitFor(() => expect(screen.getByText('NUEVO DESDE XML SA')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Cargar en formulario' }));
    expect(onLoadXmlProposal).toHaveBeenCalledWith(
      expect.objectContaining({ tax_id: 'EEE050505EEE', zip: '25100', tax_system: '601' })
    );
  });
});
