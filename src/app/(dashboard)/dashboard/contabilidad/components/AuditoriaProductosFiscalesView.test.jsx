import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import AuditoriaProductosFiscalesView from './AuditoriaProductosFiscalesView';

describe('AuditoriaProductosFiscalesView (Bloque 12 UI)', () => {
  test('renders all 5 bulk fiscal audit views, switches between tabs, and enforces zero-inference notice', () => {
    render(<AuditoriaProductosFiscalesView />);

    expect(screen.getByText(/Sin inferencia automática/i)).toBeTruthy();
    expect(screen.getByText(/Nunca infiere ni rellena automáticamente/i)).toBeTruthy();

    // Default bucket: Importados sin ficha SAT
    expect(screen.getByText('IMP-NOSAT')).toBeTruthy();
    expect(screen.getByText('VAR-AZUL')).toBeTruthy();

    // Switch to SKUs sin correspondencia
    fireEvent.click(screen.getByText('SKUs sin correspondencia'));
    expect(screen.getByText('SKU-HUERFANO')).toBeTruthy();
    expect(screen.getByText('VAR-VERDE')).toBeTruthy();

    // Switch to Familias compartidas -> single balance (420 PZA, never 1,260)
    fireEvent.click(screen.getByText('Familias compartidas'));
    expect(screen.getByText(/FAM-PANEL \(3 variantes\)/i)).toBeTruthy();
    expect(screen.getByText(/420 PZA/i)).toBeTruthy();

    // Switch to Discrepancias de unidad
    fireEvent.click(screen.getByText('Discrepancias de unidad'));
    expect(screen.getByText('MOD-SET-1')).toBeTruthy();
    expect(screen.getByText('SET')).toBeTruthy();
    expect(screen.getByText('H87')).toBeTruthy();

    // Switch to Nacionales sin pedimento
    fireEvent.click(screen.getByText('Nacionales sin pedimento'));
    expect(screen.getByText('SRV-FLETE')).toBeTruthy();
    expect(screen.getByText(/no requiere pedimento documental/i)).toBeTruthy();
  });
});
