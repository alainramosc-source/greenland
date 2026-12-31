import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import FacturacionCfdiTab from './FacturacionCfdiTab';

describe('FacturacionCfdiTab (CFDI 4.0 TEST local design)', () => {
  test('auto-assigns single sufficient pedimento silently, opens picker for multi-pedimento line, enforces PPD=99, and keeps real stamping disabled', () => {
    render(
      <FacturacionCfdiTab
        organization={{ company: 'RFC-EJEMPLO-01', label: 'EMPRESA EJEMPLO SA' }}
        canCapture={true}
      />
    );

    // Local TEST banner & disabled stamping
    expect(screen.getByText(/Facturación CFDI 4\.0 · Ambiente TEST/i)).toBeTruthy();
    expect(screen.getByText(/Timbrar TEST \(Pendiente\)/i).closest('button').disabled).toBe(true);

    // Single-pedimento SKU auto-assigned without opening modal
    expect(screen.getByText(/Auto-asignado \(pedimento único\)/i)).toBeTruthy();

    // Switching payment method to PPD automatically forces payment form 99
    fireEvent.change(screen.getByLabelText('Método de pago'), { target: { value: 'PPD' } });
    expect(screen.getByLabelText('Forma de pago').value).toBe('99');
    expect(screen.getByLabelText('Forma de pago').disabled).toBe(true);

    // Open PedimentoAllocationPicker for multi-pedimento line
    fireEvent.click(screen.getByText(/2 pedimento\(s\) · 100\/100/i));
    expect(screen.getByRole('dialog', { name: 'Selector de Pedimentos' })).toBeTruthy();
    fireEvent.click(screen.getByText('Cerrar'));

    // Open Print Preview modal with SAT pedimentos & TEST watermark
    fireEvent.click(screen.getByText('Vista Previa CFDI'));
    expect(screen.getByRole('dialog', { name: 'Vista previa de factura CFDI 4.0' })).toBeTruthy();
    expect(screen.getByText('EMPRESA EJEMPLO SA')).toBeTruthy();
    expect(screen.getByText(/BORRADOR TEST · SIN TIMBRAR/i)).toBeTruthy();
  });

  test('manages configurable fiscal clients, series/folios, and paginated CFDI history', () => {
    render(<FacturacionCfdiTab canCapture={true} />);

    // Add a client
    fireEvent.click(screen.getByText(/Clientes Fiscales/i));
    fireEvent.change(screen.getByLabelText('RFC cliente'), { target: { value: 'BBB020202BBB' } });
    fireEvent.change(screen.getByLabelText('CP fiscal cliente'), { target: { value: '64000' } });
    fireEvent.change(screen.getByLabelText('Razón social cliente'), { target: { value: 'COMERCIAL DEMO' } });
    fireEvent.click(screen.getByText(/Agregar cliente/i));
    expect(screen.getByText('COMERCIAL DEMO')).toBeTruthy();

    // Add a series
    fireEvent.click(screen.getByText(/Series y Folios/i));
    fireEvent.change(screen.getByLabelText('Código serie'), { target: { value: 'FB' } });
    fireEvent.change(screen.getByLabelText('Folio siguiente'), { target: { value: '50' } });
    fireEvent.change(screen.getByLabelText('CP expedición serie'), { target: { value: '25000' } });
    fireEvent.click(screen.getByText(/Registrar serie/i));
    expect(screen.getByText(/Serie FB · Siguiente folio: #50/i)).toBeTruthy();

    // View paginated history
    fireEvent.click(screen.getByText(/Historial/i));
    expect(screen.getByText(/Total Vigente \(MXN\) · Excluye cancelados/i)).toBeTruthy();
    expect(screen.getByText('Pág. 1 / 1')).toBeTruthy();
  });

  test('navigates Remisiones inbox, converts partial/consolidated orders with independent Fiscal Receptor (Público en General), and renders POS / PRO / PPD channels', () => {
    render(<FacturacionCfdiTab canCapture={true} />);

    // Open Remisiones inbox
    fireEvent.click(screen.getByText(/Remisiones \(5\)/i));
    expect(screen.getByText('ORD-DEMO-101')).toBeTruthy();
    expect(screen.getByText('ORD-DEMO-102')).toBeTruthy();

    // Consolidate 2 remisiones into 1 invoice (N -> 1)
    fireEvent.click(screen.getByLabelText('Seleccionar remisión ORD-DEMO-101'));
    fireEvent.click(screen.getByLabelText('Seleccionar remisión ORD-DEMO-103'));
    fireEvent.click(screen.getByText(/Consolidar en 1 Factura CFDI/i));

    // Origin banner shows both source orders and allows switching Fiscal Receptor to Público en General
    expect(screen.getByText(/ORD-DEMO-101, ORD-DEMO-103/i)).toBeTruthy();
    fireEvent.click(screen.getByText(/Facturar a Público en General \(XAXX010101000\)/i));
    expect(screen.getByLabelText('Uso CFDI').value).toBe('S01');

    // Check Mostrador POS & Consignación PRO channels
    fireEvent.click(screen.getByText(/Mostrador \(2\)/i));
    expect(screen.getByText('POS-2026-0041')).toBeTruthy();

    fireEvent.click(screen.getByText(/Consignación PRO \(1\)/i));
    expect(screen.getByText(/Inv\. Consignación/i)).toBeTruthy();
    expect(screen.getByText(/Vendido por PRO/i)).toBeTruthy();
    expect(screen.getByText(/Pend\. Facturar/i)).toBeTruthy();

    fireEvent.click(screen.getByText(/Complementos PPD \(1\)/i));
    expect(screen.getByText(/FT-998/i)).toBeTruthy();
  });
});
