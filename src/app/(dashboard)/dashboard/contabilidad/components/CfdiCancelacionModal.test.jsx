import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import CfdiCancelacionModal from './CfdiCancelacionModal';
import { createSyntheticCancellationScenarios } from '@/lib/cfdi-cancellation.mjs';

describe('CfdiCancelacionModal (Bloque 15 UI)', () => {
  const [active, pending, rejected, accepted] = createSyntheticCancellationScenarios();

  test('validates reason 01 substitution UUID, displays strict custody guard, and never releases customs balances from frontend', () => {
    render(<CfdiCancelacionModal cfdi={active} canCapture={true} onClose={jest.fn()} />);

    expect(screen.getByText(/nunca libera saldos documentales de pedimentos ni habilita refacturación/i)).toBeTruthy();

    // Select reason 01 -> requires UUID de sustitución
    fireEvent.change(screen.getByLabelText('Motivo de cancelación SAT'), { target: { value: '01' } });
    expect(screen.getByLabelText('UUID de sustitución')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toMatch(/motivo 01 exige/i);

    // Fill distinct valid UUID -> enables local validation notice (awaiting SQL/PAC contract)
    fireEvent.change(screen.getByLabelText('UUID de sustitución'), {
      target: { value: '88888888-8888-4888-8888-888888888888' },
    });
    fireEvent.click(screen.getByText(/Validar solicitud \(contrato SQL\/PAC pendiente\)/i));
    expect(screen.getByRole('status').textContent).toMatch(/contrato SQL\/PAC pendiente/i);
  });

  test('renders pending_acceptance, rejected, and accepted statuses with SAT acuse viewer', () => {
    const onDownloadAck = jest.fn();

    const { rerender } = render(
      <CfdiCancelacionModal cfdi={pending} canCapture={true} onClose={jest.fn()} />
    );
    expect(screen.getByText('Cancelación pendiente de aceptación')).toBeTruthy();
    expect(screen.queryByLabelText('Motivo de cancelación SAT')).toBeNull();

    rerender(<CfdiCancelacionModal cfdi={rejected} canCapture={true} onClose={jest.fn()} />);
    expect(screen.getByText('Cancelación rechazada por receptor')).toBeTruthy();
    expect(screen.getByText(/El receptor rechazó la solicitud/i)).toBeTruthy();
    expect(screen.getByLabelText('Motivo de cancelación SAT')).toBeTruthy();

    rerender(
      <CfdiCancelacionModal
        cfdi={accepted}
        canCapture={true}
        onClose={jest.fn()}
        onDownloadCancellationAck={onDownloadAck}
      />
    );
    expect(screen.getByText('Cancelación aceptada (SAT)')).toBeTruthy();
    expect(screen.getByText('ACUSE-SAT-DEMO-004')).toBeTruthy();
    fireEvent.click(screen.getByText('Descargar Acuse'));
    expect(onDownloadAck).toHaveBeenCalledWith('req-c-4');
  });
});
