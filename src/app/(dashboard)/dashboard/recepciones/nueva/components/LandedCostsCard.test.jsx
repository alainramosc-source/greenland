import { fireEvent, render, screen } from '@testing-library/react';
import LandedCostsCard from './LandedCostsCard';
import {
  buildDynamicInlandTariffs,
  computeInlandFiscalSummary,
  embedInlandRoutesInNotes,
} from '@/lib/comercio-exterior/inland-freight.mjs';

describe('Recepciones LandedCostsCard (NIF C-4 SIN IVA + GLO Order Separation)', () => {
  test('strips 16% VAT via ÷1.16 buttons and loads dynamic SIN IVA GLO routes while displaying payable GLO order total', () => {
    let formState = {
      freight_maritime: '14161',
      freight_national: '107500',
      freight_order_tax_mode: 'net_with_ret',
      freight_external: false,
      import_taxes: '246127',
      port_handling: '36709',
      customs_broker: '17392',
      other_costs: '0',
      exchange_rate_goods: '19.8',
      exchange_rate_freight: '19.8',
    };
    const setForm = jest.fn((updater) => {
      formState = typeof updater === 'function' ? updater(formState) : updater;
    });

    const gloNotes = embedInlandRoutesInNotes('', [
      {
        id: 'glo-slw-full',
        originPort: 'Manzanillo (160)',
        originShort: 'MZN',
        destination: 'Saltillo',
        mode: 'FULL',
        amountSinIva: 92000,
        retentionRate: 0.04,
        tariffYear: '2026',
      },
    ]);
    const { groups } = buildDynamicInlandTariffs([
      {
        id: 'sup-glo',
        company_name: 'GLO Logística',
        short_name: 'GLO',
        service_types: ['flete'],
        notes: gloNotes,
        is_active: true,
      },
    ]);

    const freightOrderAmt = computeInlandFiscalSummary(92000, 0.16, 0.04).netPayableToCarrierMxn;
    expect(freightOrderAmt).toBe(103040);

    const { rerender } = render(
      <LandedCostsCard
        form={formState}
        setForm={setForm}
        totalAdditionalCosts={0}
        inlandTariffGroups={groups}
        freightServiceOrderAmount={freightOrderAmt}
        isCompleted={false}
        isAuthorized={true}
      />
    );

    // Click ÷1.16 buttons (order: Flete Nacional, Maniobras, Despacho)
    const stripButtons = screen.getAllByRole('button', { name: '÷1.16' });
    expect(stripButtons).toHaveLength(3);

    fireEvent.click(stripButtons[0]); // 107500 / 1.16 = 92672.41
    expect(formState.freight_national).toBe('92672.41');

    fireEvent.click(stripButtons[1]); // 36709 / 1.16 = 31645.69
    expect(formState.port_handling).toBe('31645.69');

    fireEvent.click(stripButtons[2]); // 17392 / 1.16 = 14993.1
    expect(formState.customs_broker).toBe('14993.1');

    // Select GLO SIN IVA route -> populates exact 92000 SIN IVA for inventory + net_with_ret for GLO order
    const routeSelect = screen.getByLabelText('Seleccionar tarifa de flete nacional SIN IVA');
    fireEvent.change(routeSelect, { target: { value: 'sup-glo::glo-slw-full' } });
    expect(formState.freight_national).toBe('92000');
    expect(formState.freight_order_tax_mode).toBe('net_with_ret');

    rerender(
      <LandedCostsCard
        form={formState}
        setForm={setForm}
        totalAdditionalCosts={0}
        inlandTariffGroups={groups}
        freightServiceOrderAmount={freightOrderAmt}
        isCompleted={false}
        isAuthorized={true}
      />
    );
    expect(screen.getByText(/Orden GLO: \$103,040\.00/i)).toBeInTheDocument();
  });
});
