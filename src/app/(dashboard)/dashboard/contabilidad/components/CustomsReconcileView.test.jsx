import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import CustomsReconcileView from './CustomsReconcileView';
import { createSyntheticReconcilePreviewData } from '@/lib/accounting-customs.mjs';

describe('CustomsReconcileView (Phase 2 diagnostic UI)', () => {
  test('renders 3-level separated summary, distinguishes unknown qty (null) from exhausted (0), and shows pending & shared families', () => {
    const diagnostic = createSyntheticReconcilePreviewData();
    render(<CustomsReconcileView diagnostic={diagnostic} />);

    expect(screen.getByText(/Todas las partidas permanecen bloqueadas/i)).toBeTruthy();
    expect(screen.getByText(/Nivel 1 · Por Número de Pedimento/i)).toBeTruthy();
    expect(screen.getByText(/Nivel 2 · Por Par Documental/i)).toBeTruthy();
    expect(screen.getByText(/Nivel 3 · Bloques de Almacén y Pendientes/i)).toBeTruthy();

    // Unknown qty rendered strictly as "Desconocido", exhausted rendered as "0 (Agotado)"
    expect(screen.getByText('Desconocido')).toBeTruthy();
    expect(screen.getByText('0 (Agotado)')).toBeTruthy();

    // Pending split_required and historical_sku_and_opening_required shown separately
    expect(screen.getByText(/Bandeja Separada de Pendientes Bloqueantes \(2\)/i)).toBeTruthy();
    expect(screen.getByText(/Visualización de Equivalencias Compartidas por Familia \(1\)/i)).toBeTruthy();

    // Filter strictly to unknown qty rows
    fireEvent.change(screen.getByLabelText('Filtrar saldo'), { target: { value: 'UNKNOWN' } });
    expect(screen.getByText(/Bandeja de Conciliación y Excepciones \(1 pares\)/i)).toBeTruthy();
    expect(screen.getAllByText('ITEM-SIN-CONFIRMAR').length).toBeGreaterThanOrEqual(1);
  });

  test('renders clean empty state when no server diagnostic is loaded yet', () => {
    render(<CustomsReconcileView diagnostic={null} />);
    expect(screen.getByText(/Sin diagnóstico de conciliación cargado todavía/i)).toBeTruthy();
  });

  test('uploads binary .xls to prevalidation handler, rejects .xlsx locally, and renders erp_only_preview with receipts_pending and separate proposal', async () => {
    const onRunDiagnostic = jest.fn(async () => {});
    const { rerender } = render(
      <CustomsReconcileView diagnostic={null} canCapture={true} onRunDiagnostic={onRunDiagnostic} />
    );

    const fileInput = screen.getByLabelText('Seleccionar archivo XLS de Pedimentos');

    // Reject .xlsx locally without calling server
    const badFile = new File(['abc'], 'Pedimentos.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    fireEvent.change(fileInput, { target: { files: [badFile] } });
    expect(onRunDiagnostic).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toMatch(/binario \.xls/i);

    // Accept binary .xls
    const goodFile = new File(['dummy-xls-bytes'], 'Pedimentos.xls', { type: 'application/octet-stream' });
    fireEvent.change(fileInput, { target: { files: [goodFile] } });
    expect(onRunDiagnostic).toHaveBeenCalledWith(goodFile);

    // Render server erp_only_preview response
    rerender(
      <CustomsReconcileView
        canCapture={true}
        fileName="Pedimentos.xls"
        onRunDiagnostic={onRunDiagnostic}
        diagnostic={{
          stage: 'erp_only_preview',
          blockCount: 1194,
          sha256: 'd'.repeat(64),
          officeIssues: [
            { number: '265100000000005', code: 'ITEM-B', warehouse: 'BOD-1', label: 'MANZANILLO', expected: '51', reported: '16', reason: 'office_mismatch' },
          ],
          pools: [
            {
              number: '265100000000005',
              code: 'ITEM-B',
              unit: 'PZA',
              qty: 290,
              state: 'blocked',
              source: 'erp',
              purchased: 290,
              received: null,
              skus: [],
              proposal: { skus: ['SKU-PROP-1'], evidence: 'rev-doc' },
              reasons: ['office_mismatch', 'receipts_pending'],
              evidence: 'd'.repeat(64),
            },
          ],
          pending: [],
        }}
      />
    );

    expect(screen.getAllByText(/Solo CONTPAQi · falta cruzar recepciones/i).length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('1,194').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Sin SKU vinculado')).toBeTruthy();
    expect(screen.getByText('SKU-PROP-1')).toBeTruthy();
  });

  test('renders HTTP 413 error clearly and disables upload without capture permission', () => {
    render(
      <CustomsReconcileView
        diagnostic={null}
        canCapture={false}
        onRunDiagnostic={jest.fn()}
        error={{ status: 413, message: 'Diagnóstico demasiado grande para vista previa. Sin resultados parciales.' }}
      />
    );

    expect(screen.getByRole('alert').textContent).toMatch(/HTTP 413/);
    expect(screen.getByRole('alert').textContent).toMatch(/Sin resultados parciales/i);
    expect(screen.getByText(/Cargar XLS para prevalidación/i).closest('button').disabled).toBe(true);
  });

  test('triggers second action with ?cutoff date, renders receipt_exact_preview, and paginates 55 pending items (50/page)', async () => {
    const onRunDiagnostic = jest.fn(async () => {});
    const { rerender } = render(
      <CustomsReconcileView diagnostic={null} canCapture={true} onRunDiagnostic={onRunDiagnostic} />
    );

    const fileInput = screen.getByLabelText('Seleccionar archivo XLS de Pedimentos');
    const xls = new File(['xls-bytes'], 'Pedimentos.xls', { type: 'application/octet-stream' });
    fireEvent.change(fileInput, { target: { files: [xls] } });
    expect(onRunDiagnostic).toHaveBeenLastCalledWith(xls);

    // Triggering cross-check without a cutoff date shows validation alert
    fireEvent.click(screen.getByText(/Cruzar con recepciones al corte/i));
    expect(screen.getByRole('alert').textContent).toMatch(/fecha de corte/i);

    // Choose operator cutoff date and run second action with retained file
    fireEvent.change(screen.getByLabelText('Fecha de corte elegida por operador'), {
      target: { value: '2026-12-31' },
    });
    fireEvent.click(screen.getByText(/Cruzar con recepciones al corte/i));
    expect(onRunDiagnostic).toHaveBeenLastCalledWith(xls, { cutoff: '2026-12-31' });

    // Build 55 pending items to verify visual pagination (50 + 5) and preserved original fields
    const pendingItems = Array.from({ length: 55 }, (_, i) => ({
      id: `line-${i + 1}`,
      reception_id: `rec-${i + 1}`,
      operation_number: `Op${100 + i}`,
      pedimento_number: i === 0 ? '26 16 0001 / 26 16 0002' : '26 16 0000 0000009',
      sku: `SKU-${i + 1}`,
      qty: 10 + i,
      reception_date: '2026-12-30',
      reason: i === 0 ? 'number_or_split_required' : i === 1 ? 'already_claimed' : 'date_required',
    }));

    rerender(
      <CustomsReconcileView
        canCapture={true}
        fileName="Pedimentos.xls"
        onRunDiagnostic={onRunDiagnostic}
        diagnostic={{
          stage: 'receipt_exact_preview',
          day: '2026-12-31',
          snapshot: 'deadbeef1234567890abcdef12345678',
          lineCount: 1001,
          blockCount: 572,
          sha256: 'e'.repeat(64),
          officeIssues: [],
          pools: [
            {
              number: '261600000000001',
              code: 'SKU-A',
              unit: 'PZA',
              qty: 50,
              state: 'blocked',
              source: 'erp',
              purchased: 50,
              received: 50,
              skus: ['SKU-A'],
              reasons: ['unit_unverified'],
              evidence: 'e'.repeat(64),
            },
            {
              number: '261600000000002',
              code: 'SKU-B',
              unit: 'PZA',
              qty: 20,
              state: 'blocked',
              source: 'erp',
              purchased: 20,
              received: null,
              skus: [],
              reasons: ['no_exact_match'],
              evidence: 'e'.repeat(64),
            },
          ],
          pending: pendingItems,
        }}
      />
    );

    expect(screen.getByText(/Corte elegido por operador: 2026-12-31 \(no certificado por XLS\)/i)).toBeTruthy();
    expect(screen.getByText(/Snapshot \(solo control de consistencia\)/i)).toBeTruthy();
    expect(screen.getAllByText(/Unidad documental por confirmar/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/Falta cruce exacto con recepción/i).length).toBeGreaterThanOrEqual(1);

    // Pending queue page 1 shows Op100 (line-1 / rec-1) and NOT Op154 (page 2)
    expect(screen.getByText('Op100')).toBeTruthy();
    expect(screen.getByText(/Línea: line-1 · Recepción: rec-1/i)).toBeTruthy();
    expect(screen.queryByText('Op154')).toBeNull();
    expect(screen.getByText('Pág. 1 / 2')).toBeTruthy();

    fireEvent.click(screen.getByLabelText('Página siguiente de pendientes'));
    expect(screen.getByText('Op154')).toBeTruthy();
    expect(screen.queryByText('Op100')).toBeNull();
  });
});

test('al abrir el CSV se retira el error del XLS y se marca la unidad pendiente',async()=>{
 const clear=jest.fn();
 render(<CustomsReconcileView canCapture localOnly onClearDiagnostic={clear} error={{status:404,message:'Fallo anterior'}}/>);
 expect(screen.getByText(/Fallo anterior/)).toBeTruthy();
 const csv='Pedimento,Código origen,Unidad,Clasificación,Compra ERP,Recibido portal,Disponible ERP,Por verificar fuera ERP,SKU recepción,Operación,Observación,Estado\n26 16 0001 6000006,ITEM-UNI,PZA,Compra cotejada,200,200,180,,ITEM-UNI,Op-S5,Unidad portal por confirmar,Sin activar';
 const file={name:'prueba.csv',text:async()=>csv};
 fireEvent.change(screen.getByLabelText('Seleccionar archivo CSV de cotejo documental'),{target:{files:[file]}});
 await screen.findByText('prueba.csv');
 expect(clear).toHaveBeenCalled();
 expect(screen.queryByText(/Fallo anterior/)).toBeNull();
});
