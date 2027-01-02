import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import FacturacionCfdiTab from './FacturacionCfdiTab';
import MostradorCotejoView from './MostradorCotejoView';

const BASE_CLIENTS = [
  {
    id: '00000000-0000-4000-8000-000000000c01',
    profile_id: null,
    rfc: 'DIS010101DIS',
    legal_name: 'DISTRIBUIDOR COMERCIAL UNO SA',
    tax_regime: '601',
    zip_code: '25100',
    email: 'dist@ejemplo.test',
    revision: 1,
  },
  {
    id: '00000000-0000-4000-8000-000000000c02',
    profile_id: null,
    rfc: 'TER020202TER',
    legal_name: 'RAZON SOCIAL TERCERO SA',
    tax_regime: '601',
    zip_code: '64000',
    email: 'tercero@ejemplo.test',
    revision: 1,
  },
];

const BASE_SERIES = [
  {
    id: '00000000-0000-4000-8000-000000000s01',
    series: 'LAB',
    kind: 'I',
    next_folio: 10,
    zip_code: '25100',
    active: true,
    revision: 1,
  },
];

function makeCatalogLoader(productRows = []) {
  return jest.fn(async ({ kind, filters }) => {
    if (kind === 'clients') {
      return {
        ok: true,
        rpcMissing: false,
        data: { items: BASE_CLIENTS, total_count: BASE_CLIENTS.length, pending_count: 0, next_cursor: null },
      };
    }
    if (kind === 'series') {
      return {
        ok: true,
        rpcMissing: false,
        data: { items: BASE_SERIES, total_count: BASE_SERIES.length, pending_count: 0, next_cursor: null },
      };
    }
    if (kind === 'products') {
      const items = filters?.id
        ? productRows.filter((p) => p.id === filters.id)
        : productRows;
      return {
        ok: true,
        rpcMissing: false,
        data: { items, total_count: items.length, pending_count: 0, next_cursor: null },
      };
    }
    return { ok: true, rpcMissing: false, data: { items: [], total_count: 0, pending_count: 0, next_cursor: null } };
  });
}

describe('Block 7 — Auditoría UI de 8 flujos excepcionales CFDI 4.0', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  test('Caso 1: Ticket previamente facturado en CONTPAQi queda excluido de Global POS, bloqueado para facturación individual y distinguido en cotejo', async () => {
    const onLoadBillingOrders = jest.fn(async ({ filters }) => {
      if (filters?.source_type === 'pos') {
        return {
          ok: true,
          rpcMissing: false,
          data: {
            snapshot: 'snap-ext-1',
            next_cursor: null,
            summary: { total_count: 2, eligible_count: 1, currency: 'MXN', pending_total: 116, pending_units: 1, historical_count: 0, review_count: 0 },
            items: [
              {
                source_type: 'pos',
                source_id: '00000000-0000-4000-8000-000000000p01',
                order_folio: 'POS-EXT-01',
                day: '2027-01-02',
                pos_form: '01',
                commercial_name: 'Mostrador Externo',
                operational_status: 'completed',
                payment_status: 'paid',
                billing_status: 'external_invoiced',
                external_folio: 'F-CONTPAQ-2401',
                gross: 232,
                currency: 'MXN',
                version: 've1',
                pending_units: 0,
                pending_total: 0,
              },
              {
                source_type: 'pos',
                source_id: '00000000-0000-4000-8000-000000000p02',
                order_folio: 'POS-PEND-02',
                day: '2027-01-02',
                pos_form: '01',
                commercial_name: 'Mostrador Pendiente',
                operational_status: 'completed',
                payment_status: 'paid',
                billing_status: 'pending',
                gross: 116,
                currency: 'MXN',
                version: 've2',
                pending_units: 1,
                pending_total: 116,
              },
            ],
          },
        };
      }
      return { ok: true, rpcMissing: false, data: { snapshot: 's', next_cursor: null, summary: { total_count: 0 }, items: [] } };
    });

    const { unmount } = render(
      <FacturacionCfdiTab
        canCapture={true}
        onLoadBillingOrders={onLoadBillingOrders}
        onLoadBillingCatalog={makeCatalogLoader()}
      />
    );

    fireEvent.click(screen.getByText(/Mostrador \(/i));
    await waitFor(() => expect(screen.getByText('POS-EXT-01')).toBeTruthy());

    // Excluded from Global POS & checkbox disabled
    expect(screen.getByLabelText('Seleccionar ticket POS-EXT-01').disabled).toBe(true);
    expect(screen.getByText(/Excluido: Facturado externamente \(CONTPAQi\)/i)).toBeTruthy();

    // Individual "Facturar ticket" button is disabled on POS-EXT-01 and enabled on POS-PEND-02
    const facturarBtns = screen.getAllByRole('button', { name: /Facturar ticket/i });
    expect(facturarBtns[0].disabled).toBe(true);
    expect(facturarBtns[1].disabled).toBe(false);
    unmount();

    // External reconciliation tray distinguishes CONTPAQi tickets without marking local drafts as persisted
    render(<MostradorCotejoView />);
    expect(screen.getByText(/Modo borrador local \(contrato SQL pendiente\)/i)).toBeTruthy();
    expect(screen.getByText('VMP-261229-014')).toBeTruthy();
  });

  test('Caso 2: Pedido parcialmente facturado muestra avance y prepara reserva únicamente por la cantidad pendiente', async () => {
    const orderId = '00000000-0000-4000-8000-000000000o02';
    const lineId = '00000000-0000-4000-8000-000000000l02';
    const prodId = '00000000-0000-4000-8000-000000000pr2';

    const onLoadBillingOrders = jest.fn(async () => ({
      ok: true,
      rpcMissing: false,
      data: {
        snapshot: 'snap-part',
        next_cursor: null,
        summary: { total_count: 1, currency: 'MXN', pending_total: 1160, pending_units: 10, historical_count: 0, review_count: 0 },
        items: [
          {
            source_type: 'order',
            source_id: orderId,
            order_folio: 'ORD-PARCIAL-02',
            day: '2027-01-02',
            commercial_name: 'DISTRIBUIDOR COMERCIAL UNO SA',
            operational_status: 'delivered',
            payment_status: 'paid',
            billing_status: 'partial',
            gross: 2320,
            currency: 'MXN',
            version: 'vp2',
            pending_units: 10,
            pending_total: 1160,
            items: [
              {
                line_id: lineId,
                product_id: prodId,
                sku: 'SKU-NAT-P2',
                description: 'Producto Nacional Parcial',
                product_key: '56101519',
                unit_key: 'H87',
                unit_label: 'PZA',
                tax_object: '02',
                iva_rate: '0.16',
                tax_included: true,
                original_qty: 20,
                invoiced_qty: 8,
                reserved_qty: 2,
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

    render(
      <FacturacionCfdiTab
        canCapture={true}
        onLoadBillingOrders={onLoadBillingOrders}
        onLoadBillingCatalog={makeCatalogLoader()}
        onPrepareBillingRequest={onPrepareBillingRequest}
      />
    );

    fireEvent.click(screen.getByText(/Remisiones \(/i));
    await waitFor(() => expect(screen.getByText('ORD-PARCIAL-02')).toBeTruthy());
    expect(screen.getAllByText('Parcial').length).toBeGreaterThanOrEqual(2);

    fireEvent.click(screen.getByText('Facturar'));
    await waitFor(() => expect(screen.getByText(/Preparar reserva TEST/i)).toBeTruthy());
    fireEvent.change(screen.getByLabelText('Cliente receptor'), { target: { value: BASE_CLIENTS[0].id } });
    fireEvent.click(screen.getByText(/Preparar reserva TEST/i));

    await waitFor(() => expect(onPrepareBillingRequest).toHaveBeenCalledTimes(1));
    expect(onPrepareBillingRequest.mock.calls[0][0].sources).toEqual([
      expect.objectContaining({
        source_type: 'order',
        source_id: orderId,
        line_id: lineId,
        qty: 10,
      }),
    ]);
  });

  test('Caso 3: Producto sin clave SAT bloquea la preparación CFDI localmente sin invocar billing_prepare', async () => {
    const orderId = '00000000-0000-4000-8000-000000000o03';
    const lineId = '00000000-0000-4000-8000-000000000l03';
    const prodId = '00000000-0000-4000-8000-000000000pr3';

    const onLoadBillingOrders = jest.fn(async () => ({
      ok: true,
      rpcMissing: false,
      data: {
        snapshot: 'snap-nosat',
        next_cursor: null,
        summary: { total_count: 1, currency: 'MXN', pending_total: 580, pending_units: 5, historical_count: 0, review_count: 0 },
        items: [
          {
            source_type: 'order',
            source_id: orderId,
            order_folio: 'ORD-SIN-SAT-03',
            day: '2027-01-02',
            commercial_name: 'DISTRIBUIDOR COMERCIAL UNO SA',
            operational_status: 'delivered',
            payment_status: 'paid',
            billing_status: 'pending',
            gross: 580,
            currency: 'MXN',
            version: 'vs3',
            pending_units: 5,
            pending_total: 580,
            items: [
              {
                line_id: lineId,
                product_id: prodId,
                sku: 'SKU-SIN-SAT',
                description: 'Producto Sin Clave SAT',
                product_key: '',
                unit_key: 'H87',
                unit_label: 'PZA',
                tax_object: '02',
                iva_rate: '0.16',
                tax_included: true,
                original_qty: 5,
                invoiced_qty: 0,
                reserved_qty: 0,
                pending_qty: 5,
                unit_price: 116,
                requires_pedimento: false,
              },
            ],
          },
        ],
      },
    }));

    const onPrepareBillingRequest = jest.fn();

    render(
      <FacturacionCfdiTab
        canCapture={true}
        onLoadBillingOrders={onLoadBillingOrders}
        onLoadBillingCatalog={makeCatalogLoader()}
        onPrepareBillingRequest={onPrepareBillingRequest}
      />
    );

    fireEvent.click(screen.getByText(/Remisiones \(/i));
    await waitFor(() => expect(screen.getByText('ORD-SIN-SAT-03')).toBeTruthy());
    fireEvent.click(screen.getByText('Facturar'));

    await waitFor(() => expect(screen.getByText(/la clave SAT de producto\/servicio debe tener 8 dígitos/i)).toBeTruthy());
    fireEvent.change(screen.getByLabelText('Cliente receptor'), { target: { value: BASE_CLIENTS[0].id } });
    fireEvent.click(screen.getByText(/Preparar reserva TEST/i));

    expect(
      screen.getAllByRole('alert').some((el) => /Falta clave SAT válida \(8 dígitos\) para SKU-SIN-SAT/i.test(el.textContent))
    ).toBe(true);
    expect(onPrepareBillingRequest).not.toHaveBeenCalled();
  });

  test('Caso 4: Producto importado sin saldo documental suficiente impide confirmar asignación y bloquea la reserva', async () => {
    const orderId = '00000000-0000-4000-8000-000000000o04';
    const lineId = '00000000-0000-4000-8000-000000000l04';
    const prodId = '00000000-0000-4000-8000-000000000pr4';

    const onLoadBillingOrders = jest.fn(async () => ({
      ok: true,
      rpcMissing: false,
      data: {
        snapshot: 'snap-short',
        next_cursor: null,
        summary: { total_count: 1, currency: 'MXN', pending_total: 5800, pending_units: 50, historical_count: 0, review_count: 0 },
        items: [
          {
            source_type: 'order',
            source_id: orderId,
            order_folio: 'ORD-IMP-CORTO-04',
            day: '2027-01-02',
            commercial_name: 'DISTRIBUIDOR COMERCIAL UNO SA',
            operational_status: 'delivered',
            payment_status: 'paid',
            billing_status: 'pending',
            gross: 5800,
            currency: 'MXN',
            version: 'v4',
            pending_units: 50,
            pending_total: 5800,
            items: [
              {
                line_id: lineId,
                product_id: prodId,
                sku: 'SKU-IMP-CORTO',
                description: 'Producto Importado Sin Saldo',
                product_key: '56101519',
                unit_key: 'H87',
                unit_label: 'PZA',
                tax_object: '02',
                iva_rate: '0.16',
                tax_included: true,
                original_qty: 50,
                invoiced_qty: 0,
                reserved_qty: 0,
                pending_qty: 50,
                unit_price: 116,
                requires_pedimento: true,
              },
            ],
          },
        ],
      },
    }));

    const onLoadBillingCustomsOptions = jest.fn(async () => ({
      ok: true,
      rpcMissing: false,
      available: 12,
      nextCursor: null,
      items: [
        {
          id: '401',
          number: '261600000000401',
          code: 'FAM-CORTO',
          unit: 'PZA',
          available: 12,
          shared: false,
          skus: ['SKU-IMP-CORTO'],
        },
      ],
    }));

    const onPrepareBillingRequest = jest.fn();

    render(
      <FacturacionCfdiTab
        canCapture={true}
        onLoadBillingOrders={onLoadBillingOrders}
        onLoadBillingCatalog={makeCatalogLoader()}
        onLoadBillingCustomsOptions={onLoadBillingCustomsOptions}
        onPrepareBillingRequest={onPrepareBillingRequest}
      />
    );

    fireEvent.click(screen.getByText(/Remisiones \(/i));
    await waitFor(() => expect(screen.getByText('ORD-IMP-CORTO-04')).toBeTruthy());
    fireEvent.click(screen.getByText('Facturar'));

    await waitFor(() => expect(screen.getByText(/Asignar pedimentos \(0\/50\)/i)).toBeTruthy());
    fireEvent.click(screen.getByText(/Asignar pedimentos \(0\/50\)/i));

    await waitFor(() => expect(screen.getByText('ID #401')).toBeTruthy());
    fireEvent.change(screen.getByLabelText('Asignar pedimento 26  16  0000  0000401', { normalizer: (s) => s }), {
      target: { value: '12' },
    });
    expect(screen.getAllByRole('alert').some((el) => /38|Faltan/i.test(el.textContent))).toBe(true);
    expect(screen.getByText(/Confirmar asignación/i).closest('button').disabled).toBe(true);
    fireEvent.click(screen.getByText('Cerrar'));

    fireEvent.change(screen.getByLabelText('Cliente receptor'), { target: { value: BASE_CLIENTS[0].id } });
    fireEvent.click(screen.getByText(/Preparar reserva TEST/i));
    expect(screen.getAllByRole('alert').length).toBeGreaterThanOrEqual(1);
    expect(onPrepareBillingRequest).not.toHaveBeenCalled();
  });

  test('Caso 5 y Caso 6: Factura mixta (nacional + importado) con receptor fiscal distinto al distribuidor comercial', async () => {
    const orderId = '00000000-0000-4000-8000-000000000o05';
    const lineNat = '00000000-0000-4000-8000-000000000l5a';
    const lineImp = '00000000-0000-4000-8000-000000000l5b';
    const prodNat = '00000000-0000-4000-8000-000000000p5a';
    const prodImp = '00000000-0000-4000-8000-000000000p5b';

    const onLoadBillingOrders = jest.fn(async () => ({
      ok: true,
      rpcMissing: false,
      data: {
        snapshot: 'snap-mix',
        next_cursor: null,
        summary: { total_count: 1, currency: 'MXN', pending_total: 2320, pending_units: 15, historical_count: 0, review_count: 0 },
        items: [
          {
            source_type: 'order',
            source_id: orderId,
            order_folio: 'ORD-MIXTA-05',
            day: '2027-01-02',
            commercial_name: 'DISTRIBUIDOR COMERCIAL UNO SA',
            operational_status: 'delivered',
            payment_status: 'paid',
            billing_status: 'pending',
            gross: 2320,
            currency: 'MXN',
            version: 'v5',
            pending_units: 15,
            pending_total: 2320,
            items: [
              {
                line_id: lineNat,
                product_id: prodNat,
                sku: 'SKU-NAC-5',
                description: 'Servicio Nacional',
                product_key: '78101800',
                unit_key: 'E48',
                unit_label: 'SRV',
                tax_object: '02',
                iva_rate: '0.16',
                tax_included: true,
                original_qty: 5,
                invoiced_qty: 0,
                reserved_qty: 0,
                pending_qty: 5,
                unit_price: 232,
                requires_pedimento: false,
              },
              {
                line_id: lineImp,
                product_id: prodImp,
                sku: 'SKU-IMP-5',
                description: 'Mercancía Importada',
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
                requires_pedimento: true,
              },
            ],
          },
        ],
      },
    }));

    const onLoadBillingCustomsOptions = jest.fn(async () => ({
      ok: true,
      rpcMissing: false,
      available: 40,
      nextCursor: null,
      items: [
        {
          id: '77',
          number: '261600000000077',
          code: 'SKU-IMP-5',
          unit: 'PZA',
          available: 40,
          shared: false,
          skus: ['SKU-IMP-5'],
        },
      ],
    }));

    const onPrepareBillingRequest = jest.fn(async ({ requestId }) => ({
      ok: true,
      data: { request_id: requestId, state: 'reserved', gross: 2320, currency: 'MXN', test: true },
      error: null,
      uncertain: false,
      rpcMissing: false,
    }));

    render(
      <FacturacionCfdiTab
        canCapture={true}
        onLoadBillingOrders={onLoadBillingOrders}
        onLoadBillingCatalog={makeCatalogLoader()}
        onLoadBillingCustomsOptions={onLoadBillingCustomsOptions}
        onPrepareBillingRequest={onPrepareBillingRequest}
      />
    );

    fireEvent.click(screen.getByText(/Remisiones \(/i));
    await waitFor(() => expect(screen.getByText('ORD-MIXTA-05')).toBeTruthy());
    fireEvent.click(screen.getByText('Facturar'));

    // Imported line requires pedimento while national line does not
    await waitFor(() => expect(screen.getByText(/Asignar pedimentos \(0\/10\)/i)).toBeTruthy());
    expect(screen.getByText(/Nacional \/ Servicio \(sin pedimento\)/i)).toBeTruthy();

    fireEvent.click(screen.getByText(/Asignar pedimentos \(0\/10\)/i));
    await waitFor(() => expect(screen.getByText('ID #77')).toBeTruthy());
    fireEvent.change(screen.getByLabelText('Asignar pedimento 26  16  0000  0000077', { normalizer: (s) => s }), {
      target: { value: '10' },
    });
    fireEvent.click(screen.getByText(/Confirmar asignación/i));

    // Caso 6: Select a DIFFERENT fiscal receptor (RAZON SOCIAL TERCERO SA) instead of commercial distributor
    fireEvent.change(screen.getByLabelText('Cliente receptor'), { target: { value: BASE_CLIENTS[1].id } });
    fireEvent.click(screen.getByText(/Preparar reserva TEST/i));

    await waitFor(() => expect(onPrepareBillingRequest).toHaveBeenCalledTimes(1));
    const call = onPrepareBillingRequest.mock.calls[0][0];
    expect(call.receiverId).toBe(BASE_CLIENTS[1].id);
    const natSource = call.sources.find((s) => s.line_id === lineNat);
    const impSource = call.sources.find((s) => s.line_id === lineImp);
    expect(natSource.customs).toBeUndefined();
    expect(impSource.customs).toEqual([{ id: '77', qty: 10 }]);
  });

  test('Caso 7 y Caso 8: Respuesta incierta usa action=status sin re-timbrar, y doble facturación del mismo origen queda bloqueada en UI y en 409', async () => {
    const orderInvoicedId = '00000000-0000-4000-8000-000000000o8a';
    const orderLiveId = '00000000-0000-4000-8000-000000000o8b';
    const lineId = '00000000-0000-4000-8000-000000000l8b';
    const prodId = '00000000-0000-4000-8000-000000000p8b';
    const issuedUuid = '11111111-2222-4333-8444-555555555555';

    const onLoadBillingOrders = jest.fn(async () => ({
      ok: true,
      rpcMissing: false,
      data: {
        snapshot: 'snap-dup',
        next_cursor: null,
        summary: { total_count: 2, currency: 'MXN', pending_total: 1160, pending_units: 10, historical_count: 0, review_count: 0 },
        items: [
          {
            source_type: 'order',
            source_id: orderInvoicedId,
            order_folio: 'ORD-YA-FACT-8A',
            day: '2027-01-01',
            commercial_name: 'DISTRIBUIDOR COMERCIAL UNO SA',
            operational_status: 'delivered',
            payment_status: 'paid',
            billing_status: 'invoiced',
            gross: 1160,
            currency: 'MXN',
            version: 'v8a',
            pending_units: 0,
            pending_total: 0,
            items: [],
          },
          {
            source_type: 'order',
            source_id: orderLiveId,
            order_folio: 'ORD-INC-8B',
            day: '2027-01-02',
            commercial_name: 'DISTRIBUIDOR COMERCIAL UNO SA',
            operational_status: 'delivered',
            payment_status: 'paid',
            billing_status: 'pending',
            gross: 1160,
            currency: 'MXN',
            version: 'v8b',
            pending_units: 10,
            pending_total: 1160,
            items: [
              {
                line_id: lineId,
                product_id: prodId,
                sku: 'SKU-NAT-8',
                description: 'Producto Nacional 8',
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

    const onPrepareBillingRequest = jest
      .fn()
      // 1st attempt simulates concurrent duplicate conflict (409)
      .mockResolvedValueOnce({
        ok: false,
        data: null,
        error: 'Conflicto: este origen ya fue reservado o facturado en otra solicitud.',
        uncertain: false,
        rpcMissing: false,
      })
      // 2nd attempt succeeds cleanly
      .mockImplementationOnce(async ({ requestId }) => ({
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
        error: 'Respuesta incierta del PAC. Consulta el resultado con el mismo UUID.',
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        state: 'issued',
        uncertain: false,
        disabled: false,
        data: { state: 'issued', test: true, uuid: issuedUuid, series: 'LAB', folio: 10 },
        error: null,
      });

    render(
      <FacturacionCfdiTab
        actorId="00000000-0000-4000-8000-000000000a88"
        organization={{ company: 'RFC-TEST-88', label: 'EMPRESA DEMO' }}
        canCapture={true}
        onLoadBillingOrders={onLoadBillingOrders}
        onLoadBillingCatalog={makeCatalogLoader()}
        onPrepareBillingRequest={onPrepareBillingRequest}
        onIssueTestCfdi={onIssueTestCfdi}
      />
    );

    // Caso 8a: Already invoiced order cannot be selected again
    fireEvent.click(screen.getByText(/Remisiones \(/i));
    await waitFor(() => expect(screen.getByText('ORD-YA-FACT-8A')).toBeTruthy());
    expect(screen.getByLabelText('Seleccionar remisión ORD-YA-FACT-8A').disabled).toBe(true);

    // Open ORD-INC-8B -> 1st prepare returns duplicate conflict alert (409) without advancing to emission
    fireEvent.click(screen.getAllByText('Facturar')[0]);
    await waitFor(() => expect(screen.getByLabelText('Cliente receptor')).toBeTruthy());
    fireEvent.change(screen.getByLabelText('Cliente receptor'), { target: { value: BASE_CLIENTS[0].id } });
    fireEvent.click(screen.getByText(/Preparar reserva TEST/i));
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toMatch(/ya fue reservado o facturado/i)
    );
    expect(screen.queryByText('Emitir CFDI TEST')).toBeNull();

    // 2nd prepare succeeds -> button becomes disabled "Reserva TEST registrada" (prevents double reserve)
    fireEvent.click(screen.getByText(/Preparar reserva TEST/i));
    await waitFor(() => expect(screen.getByText('Reserva TEST registrada').closest('button').disabled).toBe(true));

    // Caso 7: Uncertain 202 response locks controls and Consultar resultado sends action:'status' (NEVER re-issues!)
    fireEvent.click(screen.getByRole('checkbox', { name: /Confirmo emitir CFDI 4\.0 en ambiente/i }));
    fireEvent.click(screen.getByText('Emitir CFDI TEST'));

    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: 'Consultar resultado' }).length).toBeGreaterThan(0)
    );
    expect(screen.getByLabelText('Método de pago').disabled).toBe(true);

    fireEvent.click(screen.getAllByRole('button', { name: 'Consultar resultado' })[0]);
    await waitFor(() => expect(screen.getByText(issuedUuid)).toBeTruthy());
    expect(onIssueTestCfdi).toHaveBeenCalledTimes(2);
    expect(onIssueTestCfdi.mock.calls[0][0].action).toBe('issue');
    expect(onIssueTestCfdi.mock.calls[1][0]).toEqual({
      action: 'status',
      request_id: onIssueTestCfdi.mock.calls[0][0].request_id,
    });
  });
});
