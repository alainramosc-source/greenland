jest.mock('@/utils/supabase/client',()=>({createClient:()=>({rpc:async()=>({data:{items:[],next_cursor:null}})})}));
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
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

  test('navigates Remisiones inbox, enforces explicit Fiscal Receptor confirmation on mixed consolidation, hides live links on synthetic rows, and renders POS / PRO / PPD channels', () => {
    render(<FacturacionCfdiTab canCapture={true} />);

    // Open Remisiones inbox (6 synthetic rows including 1 unreconciled historical order)
    fireEvent.click(screen.getByText(/Remisiones \(6\)/i));
    expect(screen.getByText('ORD-DEMO-101')).toBeTruthy();
    expect(screen.getByText('ORD-HIST-099')).toBeTruthy();
    expect(screen.getByText(/Sin Cotejar \(Histórico\)/i)).toBeTruthy();

    // Unreconciled historical order cannot be selected for invoicing
    expect(screen.getByLabelText('Seleccionar remisión ORD-HIST-099').disabled).toBe(true);

    // Open ficha of synthetic row -> no live link to /dashboard/pedidos/ord-demo-101
    fireEvent.click(screen.getAllByText('Ficha')[0]);
    expect(screen.getByText(/Hoja de carga \(solo pedidos reales\)/i).closest('button').disabled).toBe(true);

    // Consolidating ORD-DEMO-101 (suggested cli-demo-2) + ORD-DEMO-103 (no receptor) WITHOUT confirming receptor is rejected
    fireEvent.click(screen.getByLabelText('Seleccionar remisión ORD-DEMO-101'));
    fireEvent.click(screen.getByLabelText('Seleccionar remisión ORD-DEMO-103'));
    fireEvent.click(screen.getByText(/Consolidar en 1 Factura CFDI/i));
    expect(screen.getByRole('alert').textContent).toMatch(/Confirma explícitamente el receptor final/i);

    // Explicitly choose final Fiscal Receptor and consolidate cleanly
    fireEvent.change(screen.getByLabelText('Receptor fiscal final para consolidación'), {
      target: { value: 'cli-demo-2' },
    });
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

  test('Contract 02: consumes live billing_orders / billing_order / billing_set_boundary, locks reserved POS tickets, and pre-fills existing portal distributors in Clientes Fiscales', async () => {
    const onLoadBillingOrders = jest.fn(async ({ filters }) => {
      if (filters.source_type === 'pos') {
        return {
          ok: true,
          rpcMissing: false,
          data: {
            snapshot: 'snap-pos-1',
            next_cursor: null,
            summary: { total_count: 2, currency: 'MXN', pending_total: 116, pending_units: 2, historical_count: 0, review_count: 0 },
            items: [
              {
                source_type: 'pos',
                source_id: '00000000-0000-4000-8000-000000000001',
                order_folio: 'T-LIVE-1',
                day: '2026-12-06',
                pos_form: '01',
                commercial_name: 'Cliente Mostrador',
                operational_status: 'completed',
                payment_status: 'paid',
                billing_status: 'pending',
                gross: 116,
                currency: 'MXN',
                version: 'v1',
                pending_units: 2,
                pending_total: 116,
              },
              {
                source_type: 'pos',
                source_id: '00000000-0000-4000-8000-000000000002',
                order_folio: 'T-LIVE-RESERVED',
                day: '2026-12-06',
                commercial_name: 'Cliente Autofactura',
                operational_status: 'completed',
                payment_status: 'paid',
                billing_status: 'reserved',
                gross: 116,
                currency: 'MXN',
                version: 'v2',
                pending_units: 0,
                pending_total: 0,
              },
            ],
          },
        };
      }
      return {
        ok: true,
        rpcMissing: false,
        data: {
          snapshot: 'snap-ord-1',
          next_cursor: null,
          summary: { total_count: 1, currency: 'MXN', pending_total: 0, pending_units: 0, historical_count: 1, review_count: 0 },
          items: [
            {
              source_type: 'order',
              source_id: '00000000-0000-4000-8000-000000000024',
              order_folio: 'ORD-LIVE-HIST',
              day: '2026-11-20',
              commercial_name: 'DISTRIBUIDOR REAL',
              operational_status: 'shipped',
              payment_status: 'paid',
              billing_status: 'historical',
              gross: 116,
              currency: 'MXN',
              version: 'vh',
              pending_units: null,
              pending_total: null,
            },
          ],
        },
      };
    });

    const onSetBillingBoundary = jest.fn(async (day) => ({ ok: true, day }));

    render(
      <FacturacionCfdiTab
        canCapture={true}
        canApprove={true}
        activeDistributors={[{ id: 'd-1', full_name: 'Distribuidor Existente Demo', email: 'dist@ejemplo.test' }]}
        onLoadBillingOrders={onLoadBillingOrders}
        onSetBillingBoundary={onSetBillingBoundary}
      />
    );

    // Remisiones loads from live RPC and shows Dirección-only immutable boundary control
    fireEvent.click(screen.getByText(/Remisiones \(/i));
    await waitFor(() => {
      expect(screen.getByText('ORD-LIVE-HIST')).toBeTruthy();
      expect(screen.getByText(/Frontera histórica de facturación/i)).toBeTruthy();
    });
    expect(screen.getByLabelText('Seleccionar remisión ORD-LIVE-HIST').disabled).toBe(true);

    // Mostrador loads live POS tickets and locks reserved ticket out of selection
    fireEvent.click(screen.getByText(/Mostrador \(/i));
    await waitFor(() => {
      expect(screen.getByText('T-LIVE-1')).toBeTruthy();
      expect(screen.getByText('T-LIVE-RESERVED')).toBeTruthy();
    });
    expect(screen.getByLabelText('Seleccionar ticket T-LIVE-1').disabled).toBe(false);
    expect(screen.getByLabelText('Seleccionar ticket T-LIVE-RESERVED').disabled).toBe(true);

    // Clientes Fiscales offers 1-click prefill from existing portal distributors
    fireEvent.click(screen.getByText(/Clientes Fiscales/i));
    fireEvent.click(screen.getByText(/\+ Distribuidor Existente Demo/i));
    expect(screen.getByLabelText('Razón social cliente').value).toBe('DISTRIBUIDOR EXISTENTE DEMO');
  });

  test('Entrega 03: persistent Clientes Fiscales uses billing_profile_hint and prevents duplicates; Series locks code/kind on edit', async () => {
    const distId = '00000000-0000-4000-8000-0000000000d1';
    const cliId = '00000000-0000-4000-8000-0000000000c1';
    const serId = '00000000-0000-4000-8000-0000000000s1';

    const onLoadBillingCatalog = jest.fn(async ({ kind, filters }) => {
      if (kind === 'clients' && filters?.profile_id === distId) {
        return { ok: true, rpcMissing: false, data: { items: [], total_count: 0, pending_count: 0, next_cursor: null } };
      }
      if (kind === 'clients') {
        return {
          ok: true,
          rpcMissing: false,
          data: {
            items: [
              {
                id: cliId,
                profile_id: null,
                rfc: 'BBB010101BBB',
                legal_name: 'CLIENTE INDEPENDIENTE UNO',
                tax_regime: '601',
                zip_code: '25000',
                email: 'uno@ejemplo.test',
                revision: 1,
              },
            ],
            total_count: 1,
            pending_count: 0,
            next_cursor: null,
          },
        };
      }
      if (kind === 'series') {
        return {
          ok: true,
          rpcMissing: false,
          data: {
            items: [
              {
                id: serId,
                series: 'FA',
                kind: 'I',
                next_folio: 10,
                zip_code: '25000',
                active: true,
                revision: 1,
              },
            ],
            total_count: 1,
            pending_count: 0,
            next_cursor: null,
          },
        };
      }
      return { ok: true, rpcMissing: false, data: { items: [], total_count: 0, pending_count: 0, next_cursor: null } };
    });

    const onLoadBillingProfileHint = jest.fn(async (pid) => ({
      ok: true,
      rpcMissing: false,
      data: {
        profile_id: pid,
        rfc: 'CCC010101CCC',
        tax_regime: '612',
        legal_name: 'DISTRIBUIDOR PRECARGADO SA',
        email: 'fiscal@dist.test',
        zip_code: '25100',
      },
    }));

    const onSaveBillingCatalog = jest.fn(async (kind, rows) => ({
      ok: true,
      saved: rows.map((r) => ({ id: r.id, revision: r.revision + 1 })),
      error: null,
      uncertain: false,
      rpcMissing: false,
    }));

    render(
      <FacturacionCfdiTab
        canCapture={true}
        activeDistributors={[{ id: distId, full_name: 'Dist Portal Norte', email: 'd@norte.test' }]}
        onLoadBillingCatalog={onLoadBillingCatalog}
        onLoadBillingProfileHint={onLoadBillingProfileHint}
        onSaveBillingCatalog={onSaveBillingCatalog}
      />
    );

    fireEvent.click(screen.getByText(/Clientes Fiscales/i));
    await waitFor(() => {
      expect(screen.getByText('CLIENTE INDEPENDIENTE UNO')).toBeTruthy();
    });

    // Click distributor -> checks existing profile_id then calls billing_profile_hint
    fireEvent.click(screen.getByText(/\+ Dist Portal Norte/i));
    await waitFor(() => {
      expect(onLoadBillingProfileHint).toHaveBeenCalledWith(distId);
      expect(screen.getByLabelText('RFC cliente').value).toBe('CCC010101CCC');
      expect(screen.getByLabelText('CP fiscal cliente').value).toBe('25100');
    });

    fireEvent.click(screen.getByText(/Guardar cliente fiscal/i));
    await waitFor(() => {
      expect(onSaveBillingCatalog).toHaveBeenCalledWith(
        'clients',
        expect.arrayContaining([
          expect.objectContaining({
            profile_id: distId,
            rfc: 'CCC010101CCC',
            tax_regime: '612',
            zip_code: '25100',
            revision: 0,
          }),
        ])
      );
    });

    // Series y Folios -> Edit locks series code & kind
    fireEvent.click(screen.getByText(/Series y Folios/i));
    await waitFor(() => {
      expect(screen.getByText(/Serie FA · Siguiente folio: #10/i)).toBeTruthy();
    });
    fireEvent.click(screen.getByText('Editar'));
    expect(screen.getByLabelText('Código serie').disabled).toBe(true);
    expect(screen.getByLabelText('Tipo serie').disabled).toBe(true);
  });

  test('Entrega 04: loads paginated billing_customs_options and retries billing_prepare with identical UUID and customs on uncertain response', async () => {
    const prodId = '00000000-0000-4000-8000-0000000000p1';
    const orderId = '00000000-0000-4000-8000-0000000000o1';
    const lineId = '00000000-0000-4000-8000-0000000000l1';

    const onLoadBillingOrders = jest.fn(async () => ({
      ok: true,
      rpcMissing: false,
      data: {
        snapshot: 'snap-e4',
        next_cursor: null,
        summary: { total_count: 1, currency: 'MXN', pending_total: 1160, pending_units: 10, historical_count: 0, review_count: 0 },
        items: [
          {
            source_type: 'order',
            source_id: orderId,
            order_folio: 'ORD-E4-01',
            day: '2026-12-30',
            commercial_name: 'CLIENTE E4',
            operational_status: 'delivered',
            payment_status: 'paid',
            billing_status: 'pending',
            gross: 1160,
            currency: 'MXN',
            version: 'v-e4',
            pending_units: 10,
            pending_total: 1160,
            items: [
              {
                line_id: lineId,
                product_id: prodId,
                sku: 'SKU-E4',
                description: 'Producto Importado E4',
                product_key: '56101519',
                unit_key: 'H87',
                unit_label: 'PZA',
                tax_object: '02',
                iva_rate: 0.16,
                tax_included: true,
                original_qty: 10,
                invoiced_qty: 0,
                reserved_qty: 0,
                pending_qty: 10,
                unit_price: 116,
                requires_pedimento: true,
              },
            ],
          },
        ],
      },
    }));

    const onLoadBillingCustomsOptions = jest.fn(async ({ after }) => {
      if (after === '15') {
        return {
          ok: true,
          rpcMissing: false,
          items: [{ id: '23', number: '261600000000002', unit: 'PZA', code: 'FAM-E4', shared: true, available: 50 }],
          available: 54,
          nextCursor: null,
          error: null,
        };
      }
      return {
        ok: true,
        rpcMissing: false,
        items: [{ id: '15', number: '261600000000001', unit: 'PZA', code: 'FAM-E4', shared: true, available: 4 }],
        available: 54,
        nextCursor: '15',
        error: null,
      };
    });

    const onPrepareBillingRequest = jest
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        data: null,
        error: 'Timeout de red',
        uncertain: true,
        rpcMissing: false,
      })
      .mockResolvedValueOnce({
        ok: true,
        data: { request_id: 'same-id', state: 'reserved', gross: 1160, currency: 'MXN', test: true },
        error: null,
        uncertain: false,
        rpcMissing: false,
      });

    render(
      <FacturacionCfdiTab
        canCapture={true}
        onLoadBillingOrders={onLoadBillingOrders}
        onLoadBillingCustomsOptions={onLoadBillingCustomsOptions}
        onPrepareBillingRequest={onPrepareBillingRequest}
      />
    );

    // Go to Remisiones and click Facturar on ORD-E4-01
    fireEvent.click(screen.getByText(/Remisiones \(/i));
    await waitFor(() => expect(screen.getByText('ORD-E4-01')).toBeTruthy());
    fireEvent.click(screen.getByText('Facturar'));

    // Now on Nueva Factura: select client, open picker, paginate page 2, assign 4 from #15 and 6 from #23
    await waitFor(() => expect(screen.getByText(/Asignar pedimentos \(0\/10\)/i)).toBeTruthy());
    fireEvent.click(screen.getByText(/Facturar a Público en General/i));
    fireEvent.click(screen.getByText(/Asignar pedimentos \(0\/10\)/i));

    await waitFor(() => expect(screen.getByText('ID #15')).toBeTruthy());
    fireEvent.click(screen.getByText(/Cargar más saldos documentales/i));
    await waitFor(() => expect(screen.getByText('ID #23')).toBeTruthy());

    fireEvent.change(screen.getByLabelText('Asignar pedimento 26  16  0000  0000001', { normalizer: (s) => s }), {
      target: { value: '4' },
    });
    fireEvent.change(screen.getByLabelText('Asignar pedimento 26  16  0000  0000002', { normalizer: (s) => s }), {
      target: { value: '6' },
    });
    fireEvent.click(screen.getByText(/Confirmar asignación/i));

    expect(screen.getByText(/2 pedimento\(s\).*10\/10/i)).toBeTruthy();
    expect(screen.queryByText(/Asignar pedimentos \(0\/10\)/i)).toBeNull();

    // Prepare TEST reservation -> first call returns uncertain -> retry reuses exact same requestId & customs
    fireEvent.click(screen.getByText(/Preparar reserva TEST/i));
    await waitFor(() => expect(screen.getByText(/Reintentar reserva TEST \(mismo UUID\)/i)).toBeTruthy());
    fireEvent.click(screen.getByText(/Reintentar reserva TEST \(mismo UUID\)/i));

    await waitFor(() => expect(screen.getByText(/Reserva TEST creada/i)).toBeTruthy());
    expect(onPrepareBillingRequest).toHaveBeenCalledTimes(2);
    const firstArg = onPrepareBillingRequest.mock.calls[0][0];
    const secondArg = onPrepareBillingRequest.mock.calls[1][0];
    expect(secondArg.requestId).toBe(firstArg.requestId);
    expect(secondArg.sources).toEqual([
      expect.objectContaining({
        source_type: 'order',
        source_id: orderId,
        line_id: lineId,
        version: 'v-e4',
        qty: 10,
        customs: [
          { id: '15', qty: 4 },
          { id: '23', qty: 6 },
        ],
      }),
    ]);
  });

  test('Entrega 05: requires explicit confirmation to Emitir CFDI TEST, preserves UUID on 202 uncertain for Consultar resultado, and triggers XML/PDF downloads with original request_id', async () => {
    window.localStorage.clear();
    const prodId = '00000000-0000-4000-8000-0000000000e5';
    const orderId = '00000000-0000-4000-8000-0000000000e6';
    const lineId = '00000000-0000-4000-8000-0000000000e7';
    const issuedUuid = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

    const onLoadBillingOrders = jest.fn(async () => ({
      ok: true,
      rpcMissing: false,
      data: {
        snapshot: 'snap-e5',
        next_cursor: null,
        summary: { total_count: 1, currency: 'MXN', pending_total: 1160, pending_units: 10, historical_count: 0, review_count: 0 },
        items: [
          {
            source_type: 'order',
            source_id: orderId,
            order_folio: 'ORD-E5-01',
            day: '2026-12-30',
            commercial_name: 'DISTRIBUIDORA EJEMPLO DEL NORTE',
            operational_status: 'delivered',
            payment_status: 'paid',
            billing_status: 'pending',
            gross: 1160,
            currency: 'MXN',
            version: 'v-e5',
            pending_units: 10,
            pending_total: 1160,
            items: [
              {
                line_id: lineId,
                product_id: prodId,
                sku: 'SKU-E5-NAT',
                description: 'Producto Nacional E5',
                product_key: '56101519',
                unit_key: 'H87',
                unit_label: 'PZA',
                tax_object: '02',
                iva_rate: '0.16',
                tax_included: true,
                original_qty: 10,
                invoiced_qty: 0,
                reserved_qty: 0,
                pending_qty: 10,
                unit_price: 116,
                requires_pedimento: false,
              },
            ],
          },
        ],
      },
    }));

    const onPrepareBillingRequest = jest.fn(async ({ requestId }) => ({
      ok: true,
      data: { request_id: requestId, state: 'reserved', gross: 1160, currency: 'MXN', test: true },
      error: null,
      uncertain: false,
      rpcMissing: false,
    }));

    const onIssueTestCfdi = jest
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 202,
        state: 'uncertain',
        uncertain: true,
        disabled: false,
        data: { state: 'uncertain' },
        error: 'Conserva la solicitud. Reintenta con el mismo identificador para consultar el resultado.',
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        state: 'issued',
        uncertain: false,
        disabled: false,
        data: { state: 'issued', test: true, uuid: issuedUuid, series: 'FT', folio: 1001 },
        error: null,
      });

    const onDownloadTestCfdiFile = jest.fn(async () => ({ ok: true, error: null }));

    render(
      <FacturacionCfdiTab
        canCapture={true}
        onLoadBillingOrders={onLoadBillingOrders}
        onPrepareBillingRequest={onPrepareBillingRequest}
        onIssueTestCfdi={onIssueTestCfdi}
        onDownloadTestCfdiFile={onDownloadTestCfdiFile}
      />
    );

    // Prepare reservation from Remisiones with specific receptor (cli-demo-2, AAA010101AAA)
    fireEvent.click(screen.getByText(/Remisiones \(/i));
    await waitFor(() => expect(screen.getByText('ORD-E5-01')).toBeTruthy());
    fireEvent.click(screen.getByText('Facturar'));

    await waitFor(() => expect(screen.getByLabelText('Cliente receptor')).toBeTruthy());
    fireEvent.change(screen.getByLabelText('Cliente receptor'), { target: { value: 'cli-demo-2' } });
    fireEvent.click(screen.getByText(/Preparar reserva TEST/i));
    await waitFor(() => expect(screen.getByText(/Reserva TEST creada/i)).toBeTruthy());

    // Emitir CFDI TEST is disabled until explicit confirmation checkbox is checked
    const emitBtn = screen.getByText('Emitir CFDI TEST').closest('button');
    expect(emitBtn.disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: /Confirmo emitir CFDI 4\.0 en ambiente/i }));
    expect(emitBtn.disabled).toBe(false);

    // 1st click -> HTTP 202 uncertain -> locks payment controls and shows Consultar resultado
    fireEvent.click(emitBtn);
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: 'Consultar resultado' }).length).toBeGreaterThan(0)
    );
    expect(screen.getByLabelText('Método de pago').disabled).toBe(true);
    expect(screen.getByLabelText('Uso CFDI').disabled).toBe(true);

    // 2nd click (Consultar resultado) -> sends exact same body & request_id -> HTTP 200 issued
    fireEvent.click(screen.getAllByRole('button', { name: 'Consultar resultado' })[0]);
    await waitFor(() => expect(screen.getByText(/TEST · SIN VALIDEZ FISCAL/i)).toBeTruthy());
    expect(screen.getByText(issuedUuid)).toBeTruthy();

    expect(onIssueTestCfdi).toHaveBeenCalledTimes(2);
    expect(onIssueTestCfdi.mock.calls[1][0]).toEqual({action:'status',request_id:onIssueTestCfdi.mock.calls[0][0].request_id});
    const originalRequestId = onIssueTestCfdi.mock.calls[0][0].request_id;
    expect(onIssueTestCfdi.mock.calls[0][0]).toEqual({
      action: 'issue',
      request_id: originalRequestId,
      confirm_test: true,
      payment_method: 'PUE',
      payment_form: '03',
      use: 'G01',
    });

    // Descargar XML and Descargar PDF use the original request_id (never a provider id)
    fireEvent.click(screen.getByText('Descargar XML'));
    await waitFor(() => expect(onDownloadTestCfdiFile).toHaveBeenCalledWith(originalRequestId, 'xml', issuedUuid));
    fireEvent.click(screen.getByText('Descargar PDF'));
    await waitFor(() => expect(onDownloadTestCfdiFile).toHaveBeenCalledWith(originalRequestId, 'pdf', issuedUuid));
  });

  test('Entrega 06: full-portal Remisiones click hydrates billing_order + billing_catalog(products) + preloaded clients/series without visiting sub-tabs first', async () => {
    window.localStorage.clear();
    const prodId = '00000000-0000-4000-8000-0000000000f1';
    const orderId = '00000000-0000-4000-8000-0000000000f2';
    const lineId = '00000000-0000-4000-8000-0000000000f3';
    const cliId = '00000000-0000-4000-8000-0000000000f4';
    const serId = '00000000-0000-4000-8000-0000000000f5';

    // Lightweight summary row from billing_orders (NO `items` array, matching PostgreSQL RPC!)
    const onLoadBillingOrders = jest.fn(async () => ({
      ok: true,
      rpcMissing: false,
      data: {
        snapshot: 'snap-e6',
        next_cursor: null,
        summary: { total_count: 1, currency: 'MXN', pending_total: 11600, pending_units: 100, historical_count: 0, review_count: 0 },
        items: [
          {
            source_type: 'order',
            source_id: orderId,
            order_folio: 'ORD-LAB-100',
            day: '2026-12-31',
            commercial_name: 'DISTRIBUIDOR LAB',
            operational_status: 'delivered',
            payment_status: 'paid',
            billing_status: 'pending',
            gross: 11600,
            currency: 'MXN',
            version: 'v-e6',
            pending_units: 100,
            pending_total: 11600,
          },
        ],
      },
    }));

    // Full detail from billing_order (raw operational items without SAT keys)
    const onLoadBillingOrderDetail = jest.fn(async () => ({
      ok: true,
      rpcMissing: false,
      data: {
        source_type: 'order',
        source_id: orderId,
        order_folio: 'ORD-LAB-100',
        day: '2026-12-31',
        commercial_name: 'DISTRIBUIDOR LAB',
        operational_status: 'delivered',
        payment_status: 'paid',
        billing_status: 'pending',
        gross: 11600,
        currency: 'MXN',
        version: 'v-e6',
        pending_units: 100,
        pending_total: 11600,
        items: [
          {
            line_id: lineId,
            product_id: prodId,
            sku: 'SKU-LAB-01',
            description: 'Articulo Lab Importado',
            original_qty: 100,
            invoiced_qty: 0,
            reserved_qty: 0,
            pending_qty: 100,
            unit_price: 116,
            tax_included: true,
          },
        ],
      },
    }));

    // Persisted catalogs (preloaded clients/series + on-demand product fiscal sheet)
    const onLoadBillingCatalog = jest.fn(async ({ kind, filters }) => {
      if (kind === 'clients') {
        return {
          ok: true,
          rpcMissing: false,
          data: {
            items: [{ id: cliId, profile_id: null, rfc: 'DDD010101DDD', legal_name: 'RECEPTOR LAB SA', tax_regime: '601', zip_code: '25100', email: '', revision: 1 }],
            total_count: 1,
            pending_count: 0,
            next_cursor: null,
          },
        };
      }
      if (kind === 'series') {
        return {
          ok: true,
          rpcMissing: false,
          data: {
            items: [{ id: serId, series: 'LAB', kind: 'I', next_folio: 2, zip_code: '25100', active: true, revision: 2 }],
            total_count: 1,
            pending_count: 0,
            next_cursor: null,
          },
        };
      }
      if (kind === 'products' && filters?.id === prodId) {
        return {
          ok: true,
          rpcMissing: false,
          data: {
            items: [{ id: prodId, sku: 'SKU-LAB-01', name: 'Articulo Lab Importado', product_key: '56121403', unit_key: 'H87', tax_object: '02', iva_rate: '0.16', procedencia: 'imported', ready: true, revision: 1 }],
            total_count: 1,
            pending_count: 0,
            next_cursor: null,
          },
        };
      }
      return { ok: true, rpcMissing: false, data: { items: [], total_count: 0, pending_count: 0, next_cursor: null } };
    });

    render(
      <FacturacionCfdiTab
        actorId="00000000-0000-4000-8000-0000000000a1"
        organization={{ company: 'RFC-TEST-01', label: 'EMPRESA LAB' }}
        canCapture={true}
        onLoadBillingOrders={onLoadBillingOrders}
        onLoadBillingOrderDetail={onLoadBillingOrderDetail}
        onLoadBillingCatalog={onLoadBillingCatalog}
      />
    );

    // Preloaded series LAB-2 and client RECEPTOR LAB SA appear immediately without clicking Clientes/Series tabs
    await waitFor(() => {
      expect(screen.getByText(/LAB-2 \(I\) · CP 25100/i)).toBeTruthy();
      expect(screen.getByText(/DDD010101DDD · RECEPTOR LAB SA/i)).toBeTruthy();
    });

    // Click Remisiones -> Facturar directly without expanding Ficha first
    fireEvent.click(screen.getByText(/Remisiones \(/i));
    await waitFor(() => expect(screen.getByText('ORD-LAB-100')).toBeTruthy());
    fireEvent.click(screen.getByText('Facturar'));

    // Hydrated both billing_order AND billing_catalog('products') -> imported product requires pedimento (0/100)!
    await waitFor(() => {
      expect(onLoadBillingOrderDetail).toHaveBeenCalledWith('order', orderId);
      expect(screen.getByText(/Asignar pedimentos \(0\/100\)/i)).toBeTruthy();
      expect(screen.getByText(/SAT 56121403 · H87/i)).toBeTruthy();
    });

    // Print preview shows tax-exclusive unit price ($100.00 MXN) coherent with $10,000.00 Importe and origin reference ORD-LAB-100
    fireEvent.click(screen.getByText('Vista Previa CFDI'));
    expect(screen.getByText(/P\. Unitario \(sin IVA\)/i)).toBeTruthy();
    expect(screen.getByText(/100\.00 MXN/)).toBeTruthy();
    expect(screen.getByText(/Ref: ORD-LAB-100/)).toBeTruthy();
    expect(screen.getByText(/Referencias de origen \(control interno/i)).toBeTruthy();
  });

  test('Entrega 06 UX: Mostrador derives Jan 2027 Global period & locks individual POS payment, while Remisiones exposes independent distributor request workflow', async () => {
    const posId = '00000000-0000-4000-8000-0000000000p2';
    const onLoadBillingOrders = jest.fn(async ({ filters }) => {
      if (filters?.source_type === 'pos') {
        return {
          ok: true,
          rpcMissing: false,
          data: {
            snapshot: 'snap-pos-jan',
            next_cursor: null,
            summary: { total_count: 1, currency: 'MXN', pending_total: 232, pending_units: 2, historical_count: 0, review_count: 0 },
            items: [
              {
                source_type: 'pos',
                source_id: posId,
                order_folio: 'POS-002',
                day: '2027-01-01',
                commercial_name: 'Mostrador',
                operational_status: 'completed',
                payment_status: 'paid',
                billing_status: 'pending',
                gross: 232,
                currency: 'MXN',
                version: 'vp2',
                pending_units: 2,
                pending_total: 232,
              },
            ],
          },
        };
      }
      return { ok: true, rpcMissing: false, data: { snapshot: 's', next_cursor: null, summary: { total_count: 0 }, items: [] } };
    });

    const onLoadBillingOrderDetail = jest.fn(async () => ({
      ok: true,
      rpcMissing: false,
      data: {
        source_type: 'pos',
        source_id: posId,
        order_folio: 'POS-002',
        day: '2027-01-01',
        pos_form: '04',
        commercial_name: 'Mostrador',
        operational_status: 'completed',
        payment_status: 'paid',
        billing_status: 'pending',
        gross: 232,
        currency: 'MXN',
        version: 'vp2',
        pending_units: 2,
        pending_total: 232,
        items: [
          {
            line_id: '1',
            product_id: '00000000-0000-4000-8000-000000000099',
            sku: 'SKU-POS-1',
            description: 'Producto POS',
            original_qty: 2,
            invoiced_qty: 0,
            reserved_qty: 0,
            pending_qty: 2,
            unit_price: 116,
            tax_included: true,
          },
        ],
      },
    }));

    render(
      <FacturacionCfdiTab
        canCapture={true}
        onLoadBillingOrders={onLoadBillingOrders}
        onLoadBillingOrderDetail={onLoadBillingOrderDetail}
      />
    );

    // Mostrador derives 2027 / Mes 01 dynamically from POS-002 (never hardcoded 2026-12!)
    fireEvent.click(screen.getByText(/Mostrador \(/i));
    await waitFor(() => expect(screen.getByText('POS-002')).toBeTruthy());
    await waitFor(() => {
      expect(screen.getByLabelText('Mes Factura Global').value).toBe('01');
      expect(screen.getByLabelText('Año Factura Global').value).toBe('2027');
    });

    // Individual POS ticket inherits PUE / 04 (credit card) from pos_form and locks both dropdowns
    fireEvent.click(screen.getByText('Facturar ticket'));
    await waitFor(() => {
      expect(screen.getByLabelText('Método de pago').value).toBe('PUE');
      expect(screen.getByLabelText('Método de pago').disabled).toBe(true);
      expect(screen.getByLabelText('Forma de pago').value).toBe('04');
      expect(screen.getByLabelText('Forma de pago').disabled).toBe(true);
    });
  });

  test('Entrega 07 UI: Mostrador Factura Global eligibility, full-period bulk selection, breakdown preview, bidirectional Historial navigation, and ZIP download from Remisiones', async () => {
    const pos1Id = '00000000-0000-4000-8000-0000000000p1';
    const pos2Id = '00000000-0000-4000-8000-0000000000p2';
    const ordId = '00000000-0000-4000-8000-0000000000o9';
    const reqZipId = '00000000-0000-4000-8000-0000000000r9';

    const onLoadBillingOrders = jest.fn(async ({ filters }) => {
      if (filters?.source_type === 'pos') {
        return {
          ok: true,
          rpcMissing: false,
          data: {
            snapshot: 'snap-global-1',
            next_cursor: 'cursor-page-2',
            summary: {
              total_count: 80,
              eligible_count: 75,
              currency: 'MXN',
              pending_total: 15000,
              pending_units: 75,
              historical_count: 0,
              review_count: 0,
            },
            items: [
              {
                source_type: 'pos',
                source_id: pos1Id,
                order_folio: 'POS-001',
                day: '2027-01-01',
                pos_form: '01',
                commercial_name: 'Mostrador Efectivo',
                operational_status: 'completed',
                payment_status: 'paid',
                billing_status: 'invoiced',
                related_cfdi: { series: 'LAB', folio: 6 },
                gross: 116,
                currency: 'MXN',
                version: 'v1',
                pending_units: 0,
                pending_total: 0,
              },
              {
                source_type: 'pos',
                source_id: pos2Id,
                order_folio: 'POS-002',
                day: '2027-01-01',
                pos_form: '03',
                commercial_name: 'Mostrador Transferencia',
                operational_status: 'completed',
                payment_status: 'paid',
                billing_status: 'pending',
                gross: 232,
                currency: 'MXN',
                version: 'v2',
                pending_units: 2,
                pending_total: 232,
              },
            ],
          },
        };
      }
      return {
        ok: true,
        rpcMissing: false,
        data: {
          snapshot: 'snap-rem-zip',
          next_cursor: null,
          summary: { total_count: 1, currency: 'MXN', pending_total: 0, pending_units: 0, historical_count: 0, review_count: 0 },
          items: [
            {
              source_type: 'order',
              source_id: ordId,
              order_folio: 'ORD-ZIP-01',
              day: '2027-01-01',
              commercial_name: 'DISTRIBUIDOR DEMO ZIP',
              operational_status: 'delivered',
              payment_status: 'paid',
              billing_status: 'invoiced',
              gross: 11600,
              currency: 'MXN',
              version: 'vz1',
              pending_units: 0,
              pending_total: 0,
              items: [],
            },
          ],
        },
      };
    });

    const onDownloadTestCfdiFile = jest.fn(async () => ({ ok: true, filename: 'TEST-demo.zip', error: null }));

    render(
      <FacturacionCfdiTab
        canCapture={true}
        onLoadBillingOrders={onLoadBillingOrders}
        onDownloadTestCfdiFile={onDownloadTestCfdiFile}
      />
    );

    // 1. Mostrador: shows POS-001 excluded (already invoiced) and POS-002 eligible
    fireEvent.click(screen.getByText(/Mostrador \(/i));
    await waitFor(() => {
      expect(screen.getByText('POS-001')).toBeTruthy();
      expect(screen.getByText('POS-002')).toBeTruthy();
    });
    expect(screen.getByLabelText('Seleccionar ticket POS-001').disabled).toBe(true);
    expect(screen.getByText(/Excluido: Ya facturado individualmente/i)).toBeTruthy();
    expect(screen.getByText(/Elegible Global/i)).toBeTruthy();

    // 2. Full-period bulk selection selects all 75 server-eligible tickets across pages
    fireEvent.click(screen.getByText(/Seleccionar todos los elegibles del periodo \(75\)/i));
    expect(screen.getByText(/Desglose previo \(75\)/i)).toBeTruthy();

    // Manually exclude POS-002 -> count drops from 75 to 74 across full period
    fireEvent.click(screen.getByLabelText('Seleccionar ticket POS-002'));
    expect(screen.getByText(/Desglose previo \(74\)/i)).toBeTruthy();

    // Re-include POS-002 and open pre-issuance breakdown modal
    fireEvent.click(screen.getByLabelText('Seleccionar ticket POS-002'));
    fireEvent.click(screen.getByText(/Desglose previo \(75\)/i));
    expect(screen.getByRole('dialog', { name: 'Desglose previo Factura Global' })).toBeTruthy();
    expect(screen.getByText(/1\. Desglose por Forma de Pago SAT/i)).toBeTruthy();
    expect(screen.getByText(/Selección de periodo completo activa \(75 tickets en servidor\)/i)).toBeTruthy();
    fireEvent.click(screen.getByText('Cerrar'));

    // 3. Bidirectional navigation: Mostrador invoiced ticket -> Ver CFDI LAB-6 -> Historial filtered by LAB-6
    fireEvent.click(screen.getByText(/Ver CFDI LAB-6/i));
    expect(screen.getByLabelText('Buscar en historial CFDI').value).toBe('LAB-6');

    // Clear filter and expand synthetic Global CFDI FT-999 -> Ver en Mostrador jumps back with highlight
    fireEvent.change(screen.getByLabelText('Buscar en historial CFDI'), { target: { value: '' } });
    fireEvent.click(screen.getByText(/Ver tickets incluidos \(2\)/i));
    expect(screen.getByText('POS-2026-0039')).toBeTruthy();
    fireEvent.click(screen.getAllByText('Ver en Mostrador')[0]);
    expect(screen.getByText(/Navegación desde Historial/i)).toBeTruthy();
    expect(screen.getByText('POS-2026-0039')).toBeTruthy();

    // 4. Remisiones: verify local persistence badge on Distributor Invoice Requests
    fireEvent.click(screen.getByText(/Remisiones \(/i));
    await waitFor(() => expect(screen.getByText('ORD-ZIP-01')).toBeTruthy());
    expect(screen.getByText(/Solicitudes distribuidor: vista local/i)).toBeTruthy();
    fireEvent.click(screen.getByText('Ficha'));
    expect(screen.getByText(/Borrador local \(pendiente de persistencia SQL\)/i)).toBeTruthy();
    expect(screen.getByText(/nunca se incorporan automáticamente a Factura Global/i)).toBeTruthy();

    // Direct OrderReceipts ZIP test via FacturacionRemisionesView
    const FacturacionRemisionesView = (await import('./FacturacionRemisionesView')).default;
    const { unmount } = render(
      <FacturacionRemisionesView
        canCapture={true}
        remisiones={[
          {
            order_id: ordId,
            order_folio: 'ORD-ZIP-DIRECT',
            date: '2027-01-01',
            warehouse: 'Central',
            commercial_client: 'CLIENTE ZIP',
            fiscal_receptor_label: 'Receptor',
            currency: 'MXN',
            operational_status: 'delivered',
            payment_status: 'paid',
            billing_status: 'invoiced',
            total_amount: 11600,
            pending_total: 0,
            paid_amount: 11600,
            items: [],
          },
        ]}
        onLoadOrderReceipts={jest.fn(async () => ({
          total_count: 1,
          next_cursor: null,
          items: [
            {
              request_id: reqZipId,
              uuid: '163ae468-39a6-41f6-b8a6-b4432bce77b5',
              series: 'LAB',
              folio: 2,
              total: 11600,
              applied: 11600,
            },
          ],
        }))}
        onDownloadTestCfdiFile={onDownloadTestCfdiFile}
      />
    );

    const fichaBtns = screen.getAllByText('Ficha');
    fireEvent.click(fichaBtns[fichaBtns.length - 1]);
    await waitFor(() => expect(screen.getByText('ZIP (XML+PDF)')).toBeTruthy());
    fireEvent.click(screen.getByText('ZIP (XML+PDF)'));
    await waitFor(() => {
      expect(onDownloadTestCfdiFile).toHaveBeenCalledWith(
        reqZipId,
        'zip',
        '163ae468-39a6-41f6-b8a6-b4432bce77b5'
      );
    });
    unmount();

    // 5. separateGlobal=true avoids duplicating Global POS TEST UI inside Mostrador
    const FacturacionCanalesView = (await import('./FacturacionCanalesView')).default;
    const onOpenGlobalPos = jest.fn();
    const { unmount: unmountCanales } = render(
      <FacturacionCanalesView
        mode="mostrador"
        separateGlobal={true}
        onOpenGlobalPos={onOpenGlobalPos}
        posTickets={[
          {
            id: 'pos-sep-1',
            folio: 'POS-SEP-01',
            date: '2027-01-01',
            pos_form: '28',
            total: 232,
            billing_status: 'pending',
          },
        ]}
      />
    );
    expect(screen.getByText(/Para el cierre mensual abre/i)).toBeTruthy();
    expect(screen.queryByLabelText('Mes Factura Global')).toBeNull();
    expect(screen.queryByLabelText('Seleccionar ticket POS-SEP-01')).toBeNull();
    fireEvent.click(screen.getByText('Abrir Global POS TEST'));
    expect(onOpenGlobalPos).toHaveBeenCalledTimes(1);
    unmountCanales();
  });
});
