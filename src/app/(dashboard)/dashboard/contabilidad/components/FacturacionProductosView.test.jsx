import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import FacturacionProductosView from './FacturacionProductosView';

describe('FacturacionProductosView (Entrega 03)', () => {
  const prod1 = {
    id: '00000000-0000-4000-8000-000000000001',
    sku: 'SKU-A',
    name: 'Articulo Pendiente',
    product_key: null,
    unit_key: 'H87',
    tax_object: '02',
    iva_rate: '0.16',
    procedencia: 'imported',
    ready: false,
    revision: 1,
  };
  const prod2 = {
    id: '00000000-0000-4000-8000-000000000002',
    sku: 'SKU-B',
    name: 'Articulo Listo',
    product_key: '56101519',
    unit_key: 'H87',
    tax_object: '02',
    iva_rate: '0.16',
    procedencia: 'national',
    ready: true,
    revision: 2,
  };

  test('loads paginated catalog, filters pending SAT, clears iva_rate when tax_object!=02, and preserves edits on batch error', async () => {
    const onLoadBillingCatalog = jest.fn(async ({ filters }) => {
      const items = filters?.pending ? [prod1] : [prod1, prod2];
      return {
        ok: true,
        rpcMissing: false,
        data: { items, total_count: items.length, pending_count: 1, next_cursor: null },
      };
    });

    const onSaveBillingCatalog = jest
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        saved: [],
        error: 'Revisión desactualizada',
        uncertain: false,
        rpcMissing: false,
      })
      .mockResolvedValueOnce({
        ok: true,
        saved: [{ id: prod1.id, revision: 2 }],
        error: null,
        uncertain: false,
        rpcMissing: false,
      });

    render(
      <FacturacionProductosView
        canCapture={true}
        onLoadBillingCatalog={onLoadBillingCatalog}
        onSaveBillingCatalog={onSaveBillingCatalog}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('SKU-A')).toBeTruthy();
      expect(screen.getByText('SKU-B')).toBeTruthy();
    });

    // Toggle Pendientes de configurar SAT
    fireEvent.click(screen.getByRole('checkbox', { name: /Pendientes de configurar SAT/i }));
    await waitFor(() => {
      expect(onLoadBillingCatalog).toHaveBeenCalledWith(
        expect.objectContaining({ kind: 'products', filters: expect.objectContaining({ pending: true }) })
      );
    });

    // Edit SKU-A: set product_key and switch tax_object to 01 -> iva_rate becomes null
    fireEvent.change(screen.getByLabelText('Clave SAT SKU-A'), { target: { value: '30151800' } });
    fireEvent.change(screen.getByLabelText('Objeto impuesto SKU-A'), { target: { value: '01' } });
    expect(screen.getByLabelText('Tasa IVA SKU-A').disabled).toBe(true);

    // First save fails -> preserves edit and alerts user
    fireEvent.click(screen.getByText(/Guardar cambios \(1\)/i));
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toMatch(/Revisión desactualizada/i);
    });
    expect(screen.getByText(/Guardar cambios \(1\)/i)).toBeTruthy();

    // Retry succeeds with explicit iva_rate: null
    fireEvent.click(screen.getByText(/Guardar cambios \(1\)/i));
    await waitFor(() => {
      expect(onSaveBillingCatalog).toHaveBeenLastCalledWith('products', [
        expect.objectContaining({
          id: prod1.id,
          sku: 'SKU-A',
          revision: 1,
          product_key: '30151800',
          tax_object: '01',
          iva_rate: null,
        }),
      ]);
    });
  });

  test('bulk CONTPAQi TXT importer uses equivalence rules and sends ONLY { id, sku, revision, product_key }', async () => {
    const onLoadBillingCatalog = jest.fn(async () => ({
      ok: true,
      rpcMissing: false,
      data: { items: [prod1], total_count: 1, pending_count: 1, next_cursor: null },
    }));
    const onLoadAllBillingCatalogProducts = jest.fn(async () => ({
      ok: true,
      items: [prod1, prod2],
      error: null,
      rpcMissing: false,
    }));
    const onSaveBillingCatalog = jest.fn(async (_kind, rows) => ({
      ok: true,
      saved: rows.map((r) => ({ id: r.id, revision: r.revision + 1 })),
      error: null,
      uncertain: false,
      rpcMissing: false,
    }));

    render(
      <FacturacionProductosView
        canCapture={true}
        onLoadBillingCatalog={onLoadBillingCatalog}
        onLoadAllBillingCatalogProducts={onLoadAllBillingCatalogProducts}
        onSaveBillingCatalog={onSaveBillingCatalog}
      />
    );

    await waitFor(() => expect(screen.getByText('SKU-A')).toBeTruthy());

    fireEvent.click(screen.getByText(/Importar Claves SAT/i));
    await waitFor(() => expect(onLoadAllBillingCatalogProducts).toHaveBeenCalled());

    fireEvent.change(screen.getByLabelText(/Contenido TXT o CSV/i), {
      target: { value: 'Codigo\tNombre\tClave SAT\tImpuesto 1\nFAM-HIST\tFamilia\t30151800\t0' },
    });
    fireEvent.change(screen.getByLabelText(/Reglas de equivalencia/i), {
      target: { value: 'FAM-HIST=SKU-A' },
    });

    await waitFor(() => {
      expect(screen.getByText(/Guardar claves confirmadas \(1\)/i)).toBeTruthy();
    });

    fireEvent.click(screen.getByText(/Guardar claves confirmadas \(1\)/i));
    await waitFor(() => {
      expect(onSaveBillingCatalog).toHaveBeenCalledWith('products', [
        {
          id: prod1.id,
          sku: 'SKU-A',
          revision: 1,
          product_key: '30151800',
        },
      ]);
    });
  });
});
