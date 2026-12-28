import { fireEvent, render, screen } from '@testing-library/react';
import LandedCostsCard from './LandedCostsCard';
import {
  buildDynamicInlandTariffs,
  computeInlandFiscalSummary,
  embedInlandRoutesInNotes,
} from '@/lib/comercio-exterior/inland-freight.mjs';
import {
  countContainersFromLabel,
  buildMonthlyOceanFreightHistory,
} from '@/lib/comercio-exterior/freight-analytics.mjs';

describe('Recepciones LandedCostsCard (NIF C-4 SIN IVA + GLO Order Separation)', () => {
  test('strips 16% VAT via ÷1.16 buttons and loads dynamic SIN IVA GLO routes while displaying payable GLO order total', () => {
    let formState = {
      freight_maritime: '12500',
      shipping_line_charges: '1460',
      cargo_insurance: '201',
      freight_national: '107500',
      freight_order_tax_mode: 'with_iva',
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
        amountSinIva: 92672.41,
        retentionRate: 0,
        tariffYear: '2026',
      },
    ]);
    const { groups } = buildDynamicInlandTariffs([
      {
        id: 'sup-glo',
        company_name: 'GLO Shipping & Services',
        short_name: 'GLO',
        service_types: ['flete'],
        notes: gloNotes,
        is_active: true,
      },
    ]);

    // GLO invoices under Servicio Logístico (81141601): +16% IVA, 0% retention -> 92,672.41 * 1.16 = 107,500.00
    const freightOrderAmt = computeInlandFiscalSummary(92672.41, 0.16, 0).netPayableToCarrierMxn;
    expect(freightOrderAmt).toBe(107500);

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

    // Verify all 3 separate USD fields render cleanly without mixing Ocean Freight with carrier charges or insurance
    expect(screen.getByText('Flete Marítimo Puro (USD)')).toBeInTheDocument();
    expect(screen.getByText('Cargos de Naviera / Forwarder (USD)')).toBeInTheDocument();
    expect(screen.getByText('Seguro de Mercancía (USD)')).toBeInTheDocument();
    expect(screen.getByText(/\$14,161\.00 USD/i)).toBeInTheDocument();

    // Click ÷1.16 buttons (order: Flete Nacional, Maniobras, Despacho)
    const stripButtons = screen.getAllByRole('button', { name: '÷1.16' });
    expect(stripButtons).toHaveLength(3);

    fireEvent.click(stripButtons[0]); // 107500 / 1.16 = 92672.41
    expect(formState.freight_national).toBe('92672.41');

    fireEvent.click(stripButtons[1]); // 36709 / 1.16 = 31645.69
    expect(formState.port_handling).toBe('31645.69');

    fireEvent.click(stripButtons[2]); // 17392 / 1.16 = 14993.1
    expect(formState.customs_broker).toBe('14993.1');

    // Select GLO SIN IVA route -> populates exact 92672.41 SIN IVA for inventory + with_iva (0% ret) for GLO order
    const routeSelect = screen.getByLabelText('Seleccionar tarifa de flete nacional SIN IVA');
    fireEvent.change(routeSelect, { target: { value: 'sup-glo::glo-slw-full' } });
    expect(formState.freight_national).toBe('92672.41');
    expect(formState.freight_order_tax_mode).toBe('with_iva');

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
    expect(screen.getByText(/Orden GLO: \$107,500\.00/i)).toBeInTheDocument();
  });

  test('auto-detects ISO container count from container_label and computes weighted monthly USD/container freight history', () => {
    const detected = countContainersFromLabel('ONEU4822727 / TCNU6894371 / GCXU5508548 / ONEU4822218');
    expect(detected.count).toBe(4);
    expect(detected.isIso).toBe(true);
    expect(detected.codes).toEqual(['ONEU4822727', 'TCNU6894371', 'GCXU5508548', 'ONEU4822218']);

    const { rerender } = render(
      <LandedCostsCard
        form={{
          container_label: 'ONEU4822727 / TCNU6894371 / GCXU5508548 / ONEU4822218',
          freight_maritime: '20400',
          shipping_line_charges: '395',
          cargo_insurance: '220',
          freight_national: '185344.83',
          freight_order_tax_mode: 'with_iva',
          freight_external: false,
          exchange_rate_freight: '20',
        }}
        setForm={jest.fn()}
        totalAdditionalCosts={0}
        inlandTariffGroups={[]}
        freightServiceOrderAmount={215000}
        isCompleted={false}
        isAuthorized={true}
      />
    );
    expect(screen.getByText(/4 contenedores detectados · \$5,100\.00 USD \/ ctr/i)).toBeInTheDocument();
    expect(screen.getByText(/\$5,253\.75 USD\/ctr \(4 ctrs\)/i)).toBeInTheDocument();

    const history = buildMonthlyOceanFreightHistory([
      {
        id: 'r1',
        status: 'completed',
        reception_date: '2026-12-03',
        operation_number: 'Op47',
        container_label: 'ONEU4822727 / TCNU6894371 / GCXU5508548 / ONEU4822218',
        freight_maritime: 20400,
        shipping_line_charges: 395,
        cargo_insurance: 220,
      },
      {
        id: 'r2',
        status: 'completed',
        reception_date: '2026-12-15',
        operation_number: 'Op51',
        container_label: 'WHSU5777319',
        freight_maritime: 4600,
        shipping_line_charges: 105,
        cargo_insurance: 80,
      },
      {
        id: 'r3',
        status: 'draft',
        reception_date: '2026-12-20',
        operation_number: 'Op52',
        container_label: 'WHSU6822794',
        freight_maritime: 9999,
      },
    ]);

    expect(history.years).toEqual(['2026']);
    expect(history.months).toHaveLength(1);
    // Weighted avg = (20400 + 4600) / (4 + 1) = 25000 / 5 = 5000.00 USD/ctr (draft ignored)
    expect(history.months[0].containersCount).toBe(5);
    expect(history.months[0].weightedAvgFreightPerCtrUsd).toBe(5000);
    expect(history.months[0].weightedAvgChargesPerCtrUsd).toBe(100);
    expect(history.totals.weightedAvgFreightPerCtrUsd).toBe(5000);
    rerender(<div />);
  });

  test('supports multi-leg GLO freight (Full + Sencillo) with per-leg tariff selection, ÷1.16, and combined SIN IVA sum', () => {
    const gloNotes = embedInlandRoutesInNotes('', [
      {
        id: 'glo-tlal-full',
        originPort: 'Lázaro Cárdenas (510)',
        originShort: 'LZC',
        destination: 'Tlalnepantla',
        mode: 'FULL',
        amountSinIva: 79000,
        retentionRate: 0,
        tariffYear: '2026',
      },
      {
        id: 'glo-tlal-sencillo',
        originPort: 'Lázaro Cárdenas (510)',
        originShort: 'LZC',
        destination: 'Tlalnepantla',
        mode: 'SENCILLO',
        amountSinIva: 56000,
        retentionRate: 0,
        tariffYear: '2026',
      },
    ]);
    const { groups } = buildDynamicInlandTariffs([
      {
        id: 'sup-glo',
        company_name: 'GLO Shipping & Services',
        short_name: 'GLO',
        service_types: ['flete'],
        notes: gloNotes,
        is_active: true,
      },
    ]);

    const enableMultiFreightLegs = jest.fn();
    const disableMultiFreightLegs = jest.fn();
    const addFreightLeg = jest.fn();
    const updateFreightLeg = jest.fn();
    const removeFreightLeg = jest.fn();

    const legs = [
      {
        id: 'leg_1',
        label: 'Full (-00)',
        containers: 'PCIU9184336 / BSIU8139387',
        customsRef: 'LZ26-1675-00',
        amountSinIva: '79000',
        taxMode: 'with_iva',
      },
      {
        id: 'leg_2',
        label: 'Sencillo (-01)',
        containers: 'PIDU4091629',
        customsRef: 'LZ26-1675-01',
        amountSinIva: '64960', // User typed total WITH 16% IVA -> ÷1.16 should convert to 56000
        taxMode: 'with_iva',
      },
    ];

    render(
      <LandedCostsCard
        form={{
          freight_national: '143960',
          freight_external: false,
          freight_order_tax_mode: 'with_iva',
        }}
        setForm={jest.fn()}
        totalAdditionalCosts={143960}
        inlandTariffGroups={groups}
        freightServiceOrderAmount={166993.6}
        freightLegs={legs}
        isMultiFreight={true}
        enableMultiFreightLegs={enableMultiFreightLegs}
        disableMultiFreightLegs={disableMultiFreightLegs}
        addFreightLeg={addFreightLeg}
        updateFreightLeg={updateFreightLeg}
        removeFreightLeg={removeFreightLeg}
        isCompleted={false}
        isAuthorized={true}
      />
    );

    expect(screen.getByText(/Órdenes de Servicio GLO por Viaje \(2 viajes independientes\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Orden GLO Viaje 1: \$91,640\.00/i)).toBeInTheDocument();
    expect(screen.getByText(/Total Órdenes GLO \(2\): \$166,993\.60/i)).toBeInTheDocument();

    // Clicking ÷1.16 on Viaje 2 converts 64960 -> 56000
    const legStripBtns = screen.getAllByRole('button', { name: '÷1.16' });
    expect(legStripBtns).toHaveLength(2);
    fireEvent.click(legStripBtns[1]);
    expect(updateFreightLeg).toHaveBeenCalledWith('leg_2', { amountSinIva: '56000' });

    // Selecting a GLO tariff on Viaje 1 updates leg_1
    const leg1TariffSelect = screen.getByLabelText('Tarifa GLO viaje 1');
    fireEvent.change(leg1TariffSelect, { target: { value: 'sup-glo::glo-tlal-full' } });
    expect(updateFreightLeg).toHaveBeenCalledWith('leg_1', {
      amountSinIva: '79000',
      taxMode: 'with_iva',
    });

    // Adding a 3rd trip and collapsing back work
    fireEvent.click(screen.getByRole('button', { name: /Agregar otro viaje/i }));
    expect(addFreightLeg).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Volver a 1 solo flete/i }));
    expect(disableMultiFreightLegs).toHaveBeenCalledTimes(1);
  });
});
